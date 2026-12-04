import { isValidDate } from '../dates.js';
import { normalizeIsbn } from '../tokens.js';
import type { Format, State } from '../types.js';

/**
 * Pieces shared by the importers (Goodreads, generic CSV, ebook folders):
 * format from a binding name, dates, and duplicate detection (SPEC 6.5, 12).
 */

const PRINT_BINDINGS = [
  'paper',
  'paperback',
  'hardcover',
  'hardback',
  'mass market',
  'library binding',
  'board book',
  'spiral',
  'leather',
  'flexibound',
  'unbound',
  'brossura',
  'rilegato',
  'copertina flessibile',
  'copertina rigida',
  'cartonato',
  'tascabile',
  'broché',
  'broche',
  'relié',
  'relie',
  'poche',
  'taschenbuch',
  'gebunden',
  'tapa blanda',
  'tapa dura',
  'rústica',
  'rustica',
  'print',
];

/**
 * Format from a binding name (SPEC 12.1): Kindle, ebook and Nook names give
 * `ebook`, audio names give `audio`, print bindings give `paper`. Empty,
 * `Unknown Binding` and anything else give no format. The bare values
 * `paper`, `ebook` and `audio` are accepted too.
 */
export function formatFromBinding(raw: string | undefined): Format | undefined {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === '' || s.includes('unknown')) return undefined;
  if (/kindle|e-?book|nook|epub/.test(s)) return 'ebook';
  if (s.includes('audio')) return 'audio';
  if (PRINT_BINDINGS.some((p) => s.includes(p))) return 'paper';
  return undefined;
}

/**
 * A date from an import file: `YYYY-MM-DD`, `YYYY/MM/DD` (one-digit month and
 * day allowed) or an ISO date-time, whose date part is kept as written.
 * Undefined for empty or invalid values.
 */
export function importDate(raw: string | undefined): string | undefined {
  const s = raw?.trim() ?? '';
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m) return undefined;
  const d = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return isValidDate(d) ? d : undefined;
}

/** ISBN-10 to ISBN-13 (prefix 978 and a new check digit); ISBN-13 unchanged. */
export function isbnTo13(isbn: string): string {
  if (isbn.length === 13) return isbn;
  const body = `978${isbn.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** An ASIN, uppercased; undefined unless it has 10 letters and digits. */
export function normalizeAsin(raw: string | undefined): string | undefined {
  const s = (raw ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{10}$/.test(s) ? s : undefined;
}

/** Normalized author + title for duplicate detection (SPEC 6.5). */
export function workKey(author: string, title: string): string {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(author)}|${norm(title)}`;
}

export interface DuplicateKeys {
  isbn?: string | undefined;
  asin?: string | undefined;
  author: string;
  /** Titles to compare: the one written and, when different, the one in the source. */
  titles: string[];
}

/**
 * Finds books already known, in the file or earlier in the same import:
 * same ISBN (ISBN-10 and ISBN-13 compared as ISBN-13), then same ASIN, then
 * same normalized author and title (SPEC 6.5, 12.2).
 */
/** An ISBN usable as a duplicate key: placeholders such as 0000000000000 are not. */
function isbnKey(raw: string | undefined): string | null {
  const isbn = raw ? normalizeIsbn(raw) : null;
  return isbn && !/^(\d)\1+$/.test(isbn) ? isbn : null;
}

export class DuplicateIndex<T> {
  private byIsbn = new Map<string, T>();
  private byAsin = new Map<string, T>();
  private byWork = new Map<string, T>();

  find(k: DuplicateKeys): T | undefined {
    const isbn = isbnKey(k.isbn);
    if (isbn) {
      const hit = this.byIsbn.get(isbnTo13(isbn));
      if (hit !== undefined) return hit;
    }
    const asin = normalizeAsin(k.asin);
    if (asin) {
      const hit = this.byAsin.get(asin);
      if (hit !== undefined) return hit;
    }
    for (const t of k.titles) {
      const hit = this.byWork.get(workKey(k.author, t));
      if (hit !== undefined) return hit;
    }
    return undefined;
  }

  /** Records the keys of a book; keys already taken keep their first book. */
  add(k: DuplicateKeys, target: T): void {
    const isbn = isbnKey(k.isbn);
    if (isbn && !this.byIsbn.has(isbnTo13(isbn))) this.byIsbn.set(isbnTo13(isbn), target);
    const asin = normalizeAsin(k.asin);
    if (asin && !this.byAsin.has(asin)) this.byAsin.set(asin, target);
    for (const t of k.titles) {
      const key = workKey(k.author, t);
      if (!this.byWork.has(key)) this.byWork.set(key, target);
    }
  }

  /** An index of the books in a state, each mapped by `target`. */
  static of<T>(state: State, target: (b: State['books'][number]) => T): DuplicateIndex<T> {
    const idx = new DuplicateIndex<T>();
    for (const b of state.books) idx.add({ isbn: b.isbn, asin: b.asin, author: b.author[0] ?? '', titles: [b.title] }, target(b));
    return idx;
  }
}
