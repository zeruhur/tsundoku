import { inflateSync, unzlibSync } from 'fflate';
import { bytesOf, latin1, splitAuthorField, tidy, utf8 } from './bytes.js';
import type { EbookMetadata } from './types.js';

/**
 * PDF (SPEC 12.2): title and author from the document information
 * dictionary (or the XMP metadata when the dictionary has none), the exact
 * page count from the page tree, the language from the catalog. Objects in
 * compressed object streams are read too. Encrypted files keep their page
 * count; their strings cannot be read.
 */

type Value =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'name'; v: string }
  | { t: 'arr'; v: Value[] }
  | { t: 'dict'; v: Record<string, Value>; end: number }
  | { t: 'ref'; n: number }
  | { t: 'bool'; v: boolean }
  | { t: 'null' };

const NULL: Value = { t: 'null' };
const WS = new Set([' ', '\t', '\n', '\r', '\f', '\0']);
const DELIM = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);

class Parser {
  constructor(
    private s: string,
    public p: number,
  ) {}

  skip(): void {
    const s = this.s;
    while (this.p < s.length) {
      const c = s[this.p]!;
      if (WS.has(c)) this.p++;
      else if (c === '%') {
        while (this.p < s.length && s[this.p] !== '\n' && s[this.p] !== '\r') this.p++;
      } else break;
    }
  }

  private token(): string {
    const s = this.s;
    const start = this.p;
    while (this.p < s.length && !WS.has(s[this.p]!) && !DELIM.has(s[this.p]!)) this.p++;
    return s.slice(start, this.p);
  }

  value(depth = 0): Value {
    if (depth > 50) return NULL;
    this.skip();
    const s = this.s;
    const c = s[this.p];
    if (c === undefined) return NULL;
    if (c === '<' && s[this.p + 1] === '<') {
      this.p += 2;
      const v: Record<string, Value> = {};
      for (let guard = 0; guard < 10000; guard++) {
        this.skip();
        if (this.p >= s.length) break;
        if (s[this.p] === '>' && s[this.p + 1] === '>') {
          this.p += 2;
          break;
        }
        const key = this.value(depth + 1);
        if (key.t !== 'name') {
          this.p++;
          continue;
        }
        v[key.v] = this.value(depth + 1);
      }
      return { t: 'dict', v, end: this.p };
    }
    if (c === '<') {
      const end = s.indexOf('>', this.p);
      const hex = s.slice(this.p + 1, end < 0 ? s.length : end).replace(/[^0-9a-f]/gi, '');
      this.p = end < 0 ? s.length : end + 1;
      let out = '';
      for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt((hex.slice(i, i + 2) + '0').slice(0, 2), 16));
      return { t: 'str', v: out };
    }
    if (c === '(') return { t: 'str', v: this.literal() };
    if (c === '[') {
      this.p++;
      const v: Value[] = [];
      for (let guard = 0; guard < 100000; guard++) {
        this.skip();
        if (this.p >= s.length) break;
        if (s[this.p] === ']') {
          this.p++;
          break;
        }
        const before = this.p;
        v.push(this.value(depth + 1));
        if (this.p === before) this.p++;
      }
      return { t: 'arr', v };
    }
    if (c === '/') {
      this.p++;
      return { t: 'name', v: this.token().replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))) };
    }
    const tok = this.token();
    if (tok === '') {
      this.p++;
      return NULL;
    }
    if (tok === 'true' || tok === 'false') return { t: 'bool', v: tok === 'true' };
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
      // `n g R` is a reference.
      if (/^\d+$/.test(tok)) {
        const save = this.p;
        this.skip();
        const g = this.token();
        this.skip();
        if (/^\d+$/.test(g) && s[this.p] === 'R' && (this.p + 1 >= s.length || WS.has(s[this.p + 1]!) || DELIM.has(s[this.p + 1]!))) {
          this.p++;
          return { t: 'ref', n: Number(tok) };
        }
        this.p = save;
      }
      return { t: 'num', v: Number(tok) };
    }
    return NULL;
  }

  private literal(): string {
    const s = this.s;
    let depth = 0;
    let out = '';
    this.p++;
    while (this.p < s.length) {
      const c = s[this.p++]!;
      if (c === '\\') {
        const n = s[this.p++];
        if (n === undefined) break;
        const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
        if (map[n] !== undefined) out += map[n];
        else if (/[0-7]/.test(n)) {
          let oct = n;
          while (oct.length < 3 && /[0-7]/.test(s[this.p] ?? '')) oct += s[this.p++];
          out += String.fromCharCode(parseInt(oct, 8) & 0xff);
        } else if (n === '\r') {
          if (s[this.p] === '\n') this.p++;
        } else if (n !== '\n') out += n;
      } else if (c === '(') {
        depth++;
        out += c;
      } else if (c === ')') {
        if (depth === 0) break;
        depth--;
        out += c;
      } else out += c;
    }
    return out;
  }
}

/** A PDF text string: UTF-16BE or UTF-8 with a byte order mark, else PDFDocEncoding (close to Latin-1). */
export function pdfText(raw: string): string {
  if (raw.startsWith('þÿ')) {
    let out = '';
    for (let i = 2; i + 1 < raw.length; i += 2) out += String.fromCharCode((raw.charCodeAt(i) << 8) | raw.charCodeAt(i + 1));
    return out;
  }
  if (raw.startsWith('ï»¿')) return utf8(bytesOf(raw.slice(3)));
  return raw;
}

/** Titles that producers write instead of a real one. */
function junkTitle(t: string): boolean {
  return /^(untitled|unknown|title|document\d*|microsoft word\b.*|.*\.(docx?|pdf|indd|qxd|rtf|odt|tex|dvi|ps))$/i.test(t.trim());
}

class Pdf {
  private s: string;
  private direct = new Map<number, number>();
  private packed = new Map<number, { text: string; pos: number }>();
  private packedBuilt = false;

  constructor(private bytes: Uint8Array) {
    this.s = latin1(bytes);
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.s)) !== null) {
      const prev = this.s[m.index - 1];
      if (prev !== undefined && /\d/.test(prev)) continue;
      this.direct.set(Number(m[1]), m.index + m[0].length);
    }
  }

  get text(): string {
    return this.s;
  }

  objectCount(): number {
    return this.direct.size;
  }

  get(n: number): Value {
    const at = this.direct.get(n);
    if (at !== undefined) return new Parser(this.s, at).value();
    this.buildPacked();
    const p = this.packed.get(n);
    return p ? new Parser(p.text, p.pos).value() : NULL;
  }

  resolve(v: Value | undefined, depth = 0): Value {
    if (!v) return NULL;
    if (v.t === 'ref' && depth < 20) return this.resolve(this.get(v.n), depth + 1);
    return v;
  }

  /** The decoded bytes of the stream of a direct object, if its filters can be undone. */
  stream(n: number): Uint8Array | undefined {
    const at = this.direct.get(n);
    if (at === undefined) return undefined;
    const parser = new Parser(this.s, at);
    const dict = parser.value();
    if (dict.t !== 'dict') return undefined;
    return this.streamAfter(dict);
  }

  private streamAfter(dict: Extract<Value, { t: 'dict' }>): Uint8Array | undefined {
    const kw = this.s.indexOf('stream', dict.end);
    if (kw < 0 || kw - dict.end > 20) return undefined;
    let start = kw + 6;
    if (this.s[start] === '\r') start++;
    if (this.s[start] === '\n') start++;
    const len = this.resolve(dict.v['Length']);
    let end = len.t === 'num' && len.v >= 0 && start + len.v <= this.bytes.length ? start + len.v : this.s.indexOf('endstream', start);
    if (end < 0) end = this.bytes.length;
    const raw = this.bytes.subarray(start, end);
    const filter = this.resolve(dict.v['Filter']);
    const filters = filter.t === 'name' ? [filter.v] : filter.t === 'arr' ? filter.v.map((f) => (f.t === 'name' ? f.v : '')) : [];
    if (filters.length === 0) return raw;
    if (filters.length === 1 && (filters[0] === 'FlateDecode' || filters[0] === 'Fl')) {
      try {
        return unzlibSync(raw);
      } catch {
        try {
          return inflateSync(raw);
        } catch {
          return undefined;
        }
      }
    }
    return undefined;
  }

  /** Objects inside compressed object streams (PDF 1.5). */
  private buildPacked(): void {
    if (this.packedBuilt) return;
    this.packedBuilt = true;
    for (const at of this.direct.values()) {
      if (!/^\s*<<[^]{0,400}?\/Type\s*\/ObjStm/.test(this.s.slice(at, at + 500))) continue;
      const dict = new Parser(this.s, at).value();
      if (dict.t !== 'dict') continue;
      const data = this.streamAfter(dict);
      const first = this.resolve(dict.v['First']);
      const count = this.resolve(dict.v['N']);
      if (!data || first.t !== 'num' || count.t !== 'num') continue;
      const text = latin1(data);
      const head = text.slice(0, first.v).trim().split(/\s+/).map(Number);
      for (let i = 0; i + 1 < head.length && i / 2 < count.v; i += 2) {
        const num = head[i]!;
        if (!this.direct.has(num) && !this.packed.has(num)) this.packed.set(num, { text, pos: first.v + head[i + 1]! });
      }
    }
  }

  /** `/Root`, `/Info` and `/Encrypt` of the last trailer that has them (classic trailers and cross-reference streams). */
  trailer(): { root?: Value; info?: Value; encrypted: boolean } {
    const dicts: Record<string, Value>[] = [];
    let i = this.s.lastIndexOf('trailer');
    while (i >= 0) {
      const d = new Parser(this.s, i + 7).value();
      if (d.t === 'dict') dicts.push(d.v);
      i = i === 0 ? -1 : this.s.lastIndexOf('trailer', i - 1);
    }
    const re = /\/Type\s*\/XRef\b/g;
    const xrefs: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.s)) !== null) xrefs.push(m.index);
    for (const pos of xrefs.reverse()) {
      const objAt = this.s.lastIndexOf('obj', pos);
      if (objAt < 0) continue;
      const d = new Parser(this.s, objAt + 3).value();
      if (d.t === 'dict') dicts.push(d.v);
    }
    const out: { root?: Value; info?: Value; encrypted: boolean } = { encrypted: dicts.some((d) => d['Encrypt'] !== undefined) };
    for (const d of dicts) {
      if (!out.root && d['Root']) out.root = d['Root'];
      if (!out.info && d['Info']) out.info = d['Info'];
    }
    return out;
  }
}

function str(v: Value): string | undefined {
  return v.t === 'str' ? tidy(pdfText(v.v)) : undefined;
}

/** Title and creators from XMP (`dc:title`, `dc:creator`). */
function fromXmp(xml: string): { title?: string; authors: string[] } {
  const liOf = (tag: string) => {
    const block = new RegExp(`<dc:${tag}\\b[^>]*>([\\s\\S]*?)</dc:${tag}>`, 'i').exec(xml)?.[1] ?? '';
    return [...block.matchAll(/<rdf:li\b[^>]*>([\s\S]*?)<\/rdf:li>/gi)].map((m) => tidy(m[1]!.replace(/<[^>]*>/g, ''))).filter((x): x is string => x !== undefined);
  };
  const title = liOf('title')[0];
  return { ...(title ? { title } : {}), authors: liOf('creator').flatMap((a) => splitAuthorField(a)) };
}

export function readPdf(bytes: Uint8Array): EbookMetadata {
  const meta: EbookMetadata = { kind: 'pdf', authors: [], notes: [] };
  if (latin1(bytes, 0, Math.min(bytes.length, 1024)).indexOf('%PDF-') < 0) {
    meta.notes.push('not a PDF');
    return meta;
  }
  const pdf = new Pdf(bytes);
  const { root, info, encrypted } = pdf.trailer();
  const catalog = pdf.resolve(root);

  // Page count from the page tree, else the number of page objects.
  if (catalog.t === 'dict') {
    const pages = pdf.resolve(catalog.v['Pages']);
    const count = pages.t === 'dict' ? pdf.resolve(pages.v['Count']) : NULL;
    if (count.t === 'num' && count.v > 0) meta.pages = Math.round(count.v);
  }
  if (meta.pages === undefined) {
    const n = (pdf.text.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
    if (n > 0) meta.pages = n;
  }

  if (encrypted) {
    meta.notes.push('encrypted: title and author not readable');
    return meta;
  }

  const infoDict = pdf.resolve(info);
  if (infoDict.t === 'dict') {
    const title = str(pdf.resolve(infoDict.v['Title']));
    if (title && !junkTitle(title)) meta.title = title;
    else if (title) meta.notes.push(`placeholder title "${title}" ignored`);
    meta.authors = splitAuthorField(str(pdf.resolve(infoDict.v['Author'])));
  }
  if ((!meta.title || meta.authors.length === 0) && catalog.t === 'dict') {
    const md = catalog.v['Metadata'];
    const data = md?.t === 'ref' ? pdf.stream(md.n) : undefined;
    if (data) {
      const x = fromXmp(utf8(data));
      if (!meta.title && x.title && !junkTitle(x.title)) meta.title = x.title;
      if (meta.authors.length === 0) meta.authors = x.authors;
    }
  }
  if (catalog.t === 'dict') {
    const lang = str(pdf.resolve(catalog.v['Lang']));
    if (lang) meta.language = lang;
  }
  if (pdf.objectCount() === 0) meta.notes.push('no readable objects');
  return meta;
}
