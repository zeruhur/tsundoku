import { invertName, splitAuthorField, tidy, validAsin, validIsbn } from './bytes.js';

/**
 * Title and author from a file name (SPEC 12.2): `Author - Title.ext`, or
 * `Title - Author.ext` when the first part looks like a title and the last
 * one like a name. Kindle for PC folders and files named like
 * `B0XXXXXXXX_EBOK` give the ASIN.
 */

/** `B0XXXXXXXX_EBOK` (also `_EBSP`, samples) to the ASIN. */
export function asinFromKindleName(name: string): string | undefined {
  const m = /^(B[0-9A-Z]{9})_(EBOK|EBSP)\b/i.exec(name.trim());
  return m ? validAsin(m[1]) : undefined;
}

const ARTICLES = new Set(['the', 'a', 'an', 'il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'uno', 'una', 'der', 'die', 'das', 'ein', 'eine', 'el', 'los', 'las', 'les', 'une', 'des', 'du', 'de', 'o', 'os', 'as']);
const PARTICLES = new Set(['de', 'di', 'da', 'del', 'della', 'van', 'von', 'der', 'den', 'du', 'le', 'la', 'y', 'bin', 'al', 'ibn', 'dos', 'das', 'do']);

/** 1 to 4 words, each capitalized, an initial, or a name particle. */
export function looksLikeName(s: string): boolean {
  const words = s.trim().split(/\s+/);
  if (words.length === 0 || words.length > 4) return false;
  if (/\d|[:?!]/.test(s)) return false;
  const first = words[0]!.toLowerCase().replace(/['’]$/, '');
  if (ARTICLES.has(first) && !PARTICLES.has(first)) return false;
  return words.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w) || /^(\p{Lu}\.)+$/u.test(w) || PARTICLES.has(w.toLowerCase()));
}

function looksLikeTitle(s: string): boolean {
  const words = s.trim().split(/\s+/);
  const first = (words[0] ?? '').toLowerCase().replace(/['’].*$/, '');
  return ARTICLES.has(first) || words.length > 4 || /\d|[:?!]/.test(s) || words.some((w) => /^\p{Ll}/u.test(w) && !PARTICLES.has(w.toLowerCase()));
}

export interface NameMetadata {
  title?: string;
  authors: string[];
  asin?: string;
  isbn?: string;
  series?: { name: string; number: number };
}

/** The last path segment without its extension. */
export function baseName(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** The folder names of a path, innermost first. */
function folders(path: string): string[] {
  return path.split(/[\\/]/).slice(0, -1).reverse();
}

/** Author placeholders that mean "no author". */
const UNKNOWN_AUTHORS = new Set(['unknown', 'unknown author', 'sconosciuto', 'autore sconosciuto', 'inconnu', 'desconocido', 'unbekannt', 'неизв', 'неизвестен', 'неизвестный']);

function knownAuthors(names: string[]): string[] {
  return names.filter((a) => !UNKNOWN_AUTHORS.has(a.toLowerCase().replace(/\.$/, '')));
}

/** Download-site tags and trailing groups that are not part of the title. */
function stripTags(s: string): { text: string; zlib: boolean } {
  let text = s;
  const zlib = /\(z-?lib(?:\.org)?\)/i.test(text);
  text = text.replace(/\s*\(z-?lib(?:\.org)?\)/gi, '');
  for (;;) {
    const next = text
      .replace(/\s*\[[^\][]*\]$/, '') // [LDB], [ita - ...]
      .replace(/\s*\((?:[^()]*\D)?(?:1[5-9]|20)\d\d\)$/, '') // (2008), (feltrinelli - 2008)
      .trim();
    if (next === text || next === '') break;
    text = next;
  }
  return { text, zlib };
}

/** A leading `(Series N)` group, as written by Calibre-style naming. */
function leadingGroup(s: string): { text: string; series?: { name: string; number: number } } {
  // `[ebook - ita] Author - Title`: a leading tag in square brackets is dropped.
  s = s.replace(/^\[[^\][]*\]\s*(?=\S)/, '');
  const m = /^\(([^()]+)\)\s*(.+)$/.exec(s);
  if (!m) return { text: s };
  const sm = /^(.+?)\s+#?(\d+(?:[.,]\d+)?)$/.exec(m[1]!.trim());
  const number = sm ? Number(sm[2]!.replace(',', '.')) : NaN;
  return { text: m[2]!.trim(), ...(sm && Number.isFinite(number) ? { series: { name: sm[1]!.trim(), number } } : {}) };
}

export function metadataFromFileName(path: string): NameMetadata {
  const base = baseName(path);
  const asin = asinFromKindleName(base) ?? folders(path).map(asinFromKindleName).find((a) => a !== undefined);
  const out: NameMetadata = { authors: [], ...(asin ? { asin } : {}) };
  if (asinFromKindleName(base)) return out;

  // Without spaces, underscores are spaces; with spaces, they stand for
  // characters a file name cannot hold: `Z_ A tale` for `Z: A tale`, `N_K_` for `N.K.`.
  let name = base.includes(' ')
    ? base.replace(/\b(?:\p{Lu}_){2,}/gu, (m) => m.replace(/_/g, '.')).replace(/_(?=\s)/g, ':')
    : base.replace(/_/g, ' ');
  name = tidy(name) ?? '';
  if (name === '') return out;

  // Anna's Archive: `Title -- Author -- Year -- Publisher -- isbn13 N -- hash -- Anna's Archive`.
  if (name.includes(' -- ')) {
    const parts = name.split(/\s+--\s+/).map((p) => p.trim());
    const isbn = parts.map((p) => /^isbn1[03]\s+([\dX]+)/i.exec(p)?.[1]).find((x) => x !== undefined);
    const valid = isbn ? validIsbn(isbn) : undefined;
    if (valid) out.isbn = valid;
    const lead = leadingGroup(stripTags(parts[0]!).text);
    if (lead.text) out.title = lead.text;
    if (lead.series) out.series = lead.series;
    if (parts[1]) out.authors = knownAuthors(splitAuthorField(parts[1]).map(invertName));
    return out;
  }

  const tagged = stripTags(name);
  const lead = leadingGroup(tagged.text);
  name = lead.text;
  if (lead.series) out.series = lead.series;
  // z-library: `Title (Author) (z-lib.org)`.
  if (tagged.zlib) {
    const m = /^(.+?)\s*\(([^()]+)\)$/.exec(name);
    if (m && splitAuthorField(m[2]!).every((a) => looksLikeName(invertName(a)) || UNKNOWN_AUTHORS.has(a.toLowerCase()))) {
      out.title = m[1]!.trim();
      out.authors = knownAuthors(splitAuthorField(m[2]!).map(invertName));
      return out;
    }
  }
  // Hyphen, en dash or em dash between spaces separate author and title.
  const parts = name.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter((p) => p !== '');
  if (parts.length < 2) {
    out.title = name;
    return out;
  }
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  const authorsOf = (s: string) => splitAuthorField(s).map(invertName);
  const nameLike = (s: string) => splitAuthorField(s).every((a) => looksLikeName(invertName(a)));
  if (!nameLike(first) && looksLikeTitle(first) && nameLike(last)) {
    out.title = parts.slice(0, -1).join(' - ');
    out.authors = knownAuthors(authorsOf(last));
  } else {
    out.title = parts.slice(1).join(' - ');
    out.authors = knownAuthors(authorsOf(first));
  }
  return out;
}
