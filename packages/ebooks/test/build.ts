/**
 * Builders for synthetic ebook files, used by the tests of this package and
 * of the CLI. Every book, author and identifier here is made up.
 */
import { strToU8, zipSync, zlibSync } from 'fflate';

const enc = new TextEncoder();

export interface EpubSpec {
  version: 2 | 3;
  title?: string;
  authors?: { name: string; role?: string }[];
  language?: string;
  isbn?: string;
  /** EPUB 3 collection. */
  collection?: { name: string; position: string; type?: string };
  /** Calibre series meta. */
  calibre?: { name: string; index: string };
  chapters?: string[];
  /** Puts the OPF in a subfolder, as most producers do. */
  opfDir?: string;
  rights?: boolean;
}

export function makeEpub(s: EpubSpec): Uint8Array {
  const dir = s.opfDir ?? 'OEBPS';
  const opfPath = dir ? `${dir}/content.opf` : 'content.opf';
  const meta: string[] = [];
  if (s.title !== undefined) meta.push(`<dc:title id="t1">${s.title}</dc:title>`);
  (s.authors ?? []).forEach((a, i) => {
    if (s.version === 2) meta.push(`<dc:creator${a.role ? ` opf:role="${a.role}"` : ''} opf:file-as="x">${a.name}</dc:creator>`);
    else {
      meta.push(`<dc:creator id="c${i}">${a.name}</dc:creator>`);
      if (a.role) meta.push(`<meta refines="#c${i}" property="role" scheme="marc:relators">${a.role}</meta>`);
    }
  });
  if (s.language) meta.push(`<dc:language>${s.language}</dc:language>`);
  meta.push('<dc:identifier id="uid">urn:uuid:12345678-1234-1234-1234-123456789012</dc:identifier>');
  if (s.isbn) meta.push(s.version === 2 ? `<dc:identifier opf:scheme="ISBN">${s.isbn}</dc:identifier>` : `<dc:identifier>urn:isbn:${s.isbn}</dc:identifier>`);
  if (s.collection) {
    meta.push(`<meta property="belongs-to-collection" id="col">${s.collection.name}</meta>`);
    meta.push(`<meta refines="#col" property="collection-type">${s.collection.type ?? 'series'}</meta>`);
    meta.push(`<meta refines="#col" property="group-position">${s.collection.position}</meta>`);
  }
  if (s.calibre) {
    meta.push(`<meta name="calibre:series" content="${s.calibre.name}"/>`);
    meta.push(`<meta name="calibre:series_index" content="${s.calibre.index}"/>`);
  }
  const chapters = s.chapters ?? ['<p>Hello world.</p>'];
  const manifest = chapters.map((_, i) => `<item id="ch${i}" href="text/ch${i}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const spine = chapters.map((_, i) => `<itemref idref="ch${i}"/>`).join('');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="${s.version}.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    ${meta.join('\n    ')}
  </metadata>
  <manifest>${manifest}<item id="css" href="style.css" media-type="text/css"/></manifest>
  <spine>${spine}</spine>
</package>`;
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="${opfPath}" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
    [opfPath]: strToU8(opf),
  };
  chapters.forEach((body, i) => {
    files[`${dir ? `${dir}/` : ''}text/ch${i}.xhtml`] = strToU8(
      `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ignored head words</title><style>p { color: red }</style></head><body>${body}</body></html>`,
    );
  });
  if (s.rights) files['META-INF/rights.xml'] = strToU8('<rights/>');
  return zipSync(files);
}

/** A PDF literal string. */
export function pdfString(s: string): string {
  return `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/** UTF-16BE hex string with a byte order mark. */
export function pdfUtf16(s: string): string {
  let hex = 'FEFF';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c > 0xffff) throw new Error('BMP only');
    hex += c.toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

export interface PdfSpec {
  pages: number;
  /** Raw PDF values for /Title and /Author. */
  title?: string;
  author?: string;
  /** XMP metadata stream instead of (or with) the info dictionary. */
  xmp?: { title?: string; creators?: string[] };
  /** Catalog /Lang. */
  lang?: string;
  /** Puts the catalog, page tree and info in a compressed object stream with a cross-reference stream (PDF 1.5). */
  objectStream?: boolean;
  encrypted?: boolean;
}

function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function makePdf(s: PdfSpec): Uint8Array {
  // Object numbers: 1 catalog, 2 page tree, 3 info, 4 xmp, 10.. pages.
  const pageNums = Array.from({ length: s.pages }, (_, i) => 10 + i);
  const objs = new Map<number, string>();
  const catalogExtra = [s.xmp ? '/Metadata 4 0 R' : '', s.lang ? `/Lang ${pdfString(s.lang)}` : ''].join(' ');
  objs.set(1, `<< /Type /Catalog /Pages 2 0 R ${catalogExtra} >>`);
  objs.set(2, `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${s.pages} >>`);
  const info = [s.title !== undefined ? `/Title ${s.title}` : '', s.author !== undefined ? `/Author ${s.author}` : '', '/Producer (Synthetic Writer 1.0)'].join(' ');
  objs.set(3, `<< ${info} >>`);
  for (const n of pageNums) objs.set(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>`);

  const parts: Uint8Array[] = [latin1Bytes('%PDF-1.7\n%âãÏÓ\n')];
  let offset = parts[0]!.length;
  const push = (s: string | Uint8Array) => {
    const b = typeof s === 'string' ? latin1Bytes(s) : s;
    parts.push(b);
    offset += b.length;
  };
  const xmpBytes = s.xmp
    ? enc.encode(
        `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/">` +
          (s.xmp.title ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${s.xmp.title}</rdf:li></rdf:Alt></dc:title>` : '') +
          (s.xmp.creators ? `<dc:creator><rdf:Seq>${s.xmp.creators.map((c) => `<rdf:li>${c}</rdf:li>`).join('')}</rdf:Seq></dc:creator>` : '') +
          `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`,
      )
    : undefined;

  if (!s.objectStream) {
    for (const [n, body] of [...objs].sort((a, b) => a[0] - b[0])) push(`${n} 0 obj\n${body}\nendobj\n`);
    if (xmpBytes) {
      push(`4 0 obj\n<< /Type /Metadata /Subtype /XML /Length ${xmpBytes.length} >>\nstream\n`);
      push(xmpBytes);
      push('\nendstream\nendobj\n');
    }
    const xref = offset;
    push(`xref\n0 1\n0000000000 65535 f \n`);
    push(`trailer\n<< /Size 100 /Root 1 0 R /Info 3 0 R${s.encrypted ? ' /Encrypt 5 0 R' : ''} /ID [<01> <01>] >>\nstartxref\n${xref}\n%%EOF\n`);
    return concat(parts);
  }

  // Object stream with 1, 2, 3 and the pages; the xref stream points at /Root and /Info.
  const packed = [...objs].sort((a, b) => a[0] - b[0]);
  let body = '';
  const header: string[] = [];
  for (const [n, text] of packed) {
    header.push(`${n} ${body.length}`);
    body += `${text}\n`;
  }
  const head = `${header.join(' ')}\n`;
  const data = zlibSync(latin1Bytes(head + body));
  push(`7 0 obj\n<< /Type /ObjStm /N ${packed.length} /First ${head.length} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`);
  push(data);
  push('\nendstream\nendobj\n');
  if (xmpBytes) {
    push(`4 0 obj\n<< /Type /Metadata /Subtype /XML /Length ${xmpBytes.length} >>\nstream\n`);
    push(xmpBytes);
    push('\nendstream\nendobj\n');
  }
  const xref = offset;
  const xdata = zlibSync(new Uint8Array([1, 0, 0, 0]));
  push(`8 0 obj\n<< /Type /XRef /Size 100 /W [1 2 1] /Root 1 0 R /Info 3 0 R /Filter /FlateDecode /Length ${xdata.length} >>\nstream\n`);
  push(xdata);
  push(`\nendstream\nendobj\nstartxref\n${xref}\n%%EOF\n`);
  return concat(parts);
}

export interface MobiSpec {
  /** Full name in the MOBI header. */
  fullName: string;
  /** Palm database name (31 bytes at most). */
  dbName?: string;
  exth?: { type: number; value: string }[];
  /** 65001 (UTF-8) or 1252. */
  encoding?: 65001 | 1252;
  locale?: number;
  encrypted?: boolean;
}

function be32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function be16(n: number): number[] {
  return [(n >>> 8) & 0xff, n & 0xff];
}

export function makeMobi(s: MobiSpec): Uint8Array {
  const encode = (v: string) => (s.encoding === 1252 ? latin1Bytes(v) : enc.encode(v));
  const exthRecords = (s.exth ?? []).map((r) => {
    const data = encode(r.value);
    return [...be32(r.type), ...be32(data.length + 8), ...data];
  });
  const exthBody = exthRecords.flat();
  const exthLen = 12 + exthBody.length;
  const exthPad = (4 - (exthLen % 4)) % 4;
  const exth = [...latin1Bytes('EXTH'), ...be32(exthLen + exthPad), ...be32(exthRecords.length), ...exthBody, ...new Array(exthPad).fill(0)];
  const mobiHeaderLength = 232;
  const name = encode(s.fullName);
  const nameOffset = 16 + mobiHeaderLength + exth.length;

  const rec0 = new Array(nameOffset + name.length + 2).fill(0);
  // PalmDOC header: compression 1, encryption at offset 12.
  rec0.splice(0, 2, ...be16(1));
  rec0.splice(12, 2, ...be16(s.encrypted ? 2 : 0));
  const mobi = 16;
  rec0.splice(mobi, 4, ...latin1Bytes('MOBI'));
  rec0.splice(mobi + 4, 4, ...be32(mobiHeaderLength));
  rec0.splice(mobi + 8, 4, ...be32(2));
  rec0.splice(mobi + 12, 4, ...be32(s.encoding ?? 65001));
  rec0.splice(84, 4, ...be32(nameOffset));
  rec0.splice(88, 4, ...be32(name.length));
  rec0.splice(92, 4, ...be32(s.locale ?? 0));
  rec0.splice(128, 4, ...be32(exthRecords.length > 0 ? 0x50 : 0));
  rec0.splice(16 + mobiHeaderLength, exth.length, ...exth);
  rec0.splice(nameOffset, name.length, ...name);

  const pdb = new Array(78 + 8 + 2).fill(0);
  const db = latin1Bytes((s.dbName ?? s.fullName.replace(/\s/g, '_')).slice(0, 31));
  pdb.splice(0, db.length, ...db);
  pdb.splice(60, 8, ...latin1Bytes('BOOKMOBI'));
  pdb.splice(76, 2, ...be16(1));
  pdb.splice(78, 4, ...be32(pdb.length));
  return new Uint8Array([...pdb, ...rec0]);
}

/** Bytes that start like a KFX container: no MOBI header to read. */
export function makeKfx(): Uint8Array {
  return new Uint8Array([...latin1Bytes('CONT'), 2, 0, 0, 0, ...new Array(64).fill(0)]);
}
