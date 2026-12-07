import { isbnTo13, normalizeAsin, workKey } from './import/common.js';
import { levenshtein } from './ids.js';
import { normalizeIsbn } from './tokens.js';
import type { Book, State } from './types.js';

/**
 * Probable duplicates (SPEC 13.5): books that look like the same work,
 * so that the user can merge them (`<`) or mark them as different works
 * (`distinct:`).
 */

export type DuplicateReason = 'isbn' | 'asin' | 'work' | 'similar';

export interface DuplicatePair {
  a: string;
  b: string;
  reason: DuplicateReason;
  confidence: 'exact' | 'likely';
}

export interface DuplicateGroup {
  /** Book ids, in the order of their `+` lines. */
  ids: string[];
  /** The lowest confidence of the pairs in the group. */
  confidence: 'exact' | 'likely';
  pairs: DuplicatePair[];
}

const EXACT: ReadonlySet<DuplicateReason> = new Set(['isbn', 'asin', 'work']);

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The title without its subtitle (after `:` or ` - `) and without groups in brackets. */
function mainTitle(title: string): string {
  return norm(title.split(/:| - | — /)[0] ?? title);
}

function surname(b: Book): string {
  const words = norm(b.author[0] ?? '').split(' ');
  return words[words.length - 1] ?? '';
}

function digits(s: string): string {
  return (s.match(/\d+/g) ?? []).join(' ');
}

/** 1 for equal strings, 0 for completely different ones. */
export function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

function isbnKey(b: Book): string | null {
  const isbn = b.isbn ? normalizeIsbn(b.isbn) : null;
  return isbn && !/^(\d)\1+$/.test(isbn) ? isbnTo13(isbn) : null;
}

/** Two books that look alike by title, with the same author surname (SPEC 13.5). */
function similarTitles(x: Book, y: Book): boolean {
  const a = norm(x.title);
  const b = norm(y.title);
  // Different volume numbers are different books.
  if (digits(a) !== digits(b)) return false;
  if (x.series && y.series && x.series.id === y.series.id && x.series.number !== y.series.number) return false;
  if (mainTitle(x.title) === mainTitle(y.title) && mainTitle(x.title) !== '') return true;
  return Math.min(a.length, b.length) >= 6 && similarity(a, b) >= 0.85;
}

/** Groups of books that are probably the same work (SPEC 13.5). */
export function findDuplicates(state: State): DuplicateGroup[] {
  const books = state.books;
  const index = new Map(books.map((b, i) => [b.id, i]));
  const pairs: DuplicatePair[] = [];
  const found = new Set<string>();
  const distinct = (x: Book, y: Book) => x.distinct.includes(y.id) || y.distinct.includes(x.id);
  const add = (x: Book, y: Book, reason: DuplicateReason) => {
    const [a, b] = index.get(x.id)! < index.get(y.id)! ? [x, y] : [y, x];
    const key = `${a.id}|${b.id}`;
    if (found.has(key) || distinct(a, b)) return;
    found.add(key);
    pairs.push({ a: a.id, b: b.id, reason, confidence: EXACT.has(reason) ? 'exact' : 'likely' });
  };
  const byKey = (reason: DuplicateReason, key: (b: Book) => string | null | undefined) => {
    const groups = new Map<string, Book[]>();
    for (const b of books) {
      const k = key(b);
      if (!k) continue;
      const g = groups.get(k);
      if (g) g.push(b);
      else groups.set(k, [b]);
    }
    for (const g of groups.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) add(g[i]!, g[j]!, reason);
  };
  byKey('isbn', isbnKey);
  byKey('asin', (b) => normalizeAsin(b.asin));
  byKey('work', (b) => (b.author[0] ? workKey(b.author[0], b.title) : null));

  // Similar titles, compared only among books with the same author surname.
  const bySurname = new Map<string, Book[]>();
  for (const b of books) {
    const s = surname(b);
    if (s === '') continue;
    const g = bySurname.get(s);
    if (g) g.push(b);
    else bySurname.set(s, [b]);
  }
  for (const g of bySurname.values()) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (similarTitles(g[i]!, g[j]!)) add(g[i]!, g[j]!, 'similar');
  }

  // Pairs joined into groups (union-find).
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (const p of pairs) {
    const ra = find(p.a);
    const rb = find(p.b);
    if (ra !== rb) parent.set(index.get(ra)! < index.get(rb)! ? rb : ra, index.get(ra)! < index.get(rb)! ? ra : rb);
  }
  const groups = new Map<string, DuplicateGroup>();
  for (const p of pairs) {
    const r = find(p.a);
    let g = groups.get(r);
    if (!g) {
      g = { ids: [], confidence: 'exact', pairs: [] };
      groups.set(r, g);
    }
    g.pairs.push(p);
    for (const id of [p.a, p.b]) if (!g.ids.includes(id)) g.ids.push(id);
    if (p.confidence === 'likely') g.confidence = 'likely';
  }
  const out = [...groups.values()];
  for (const g of out) g.ids.sort((x, y) => index.get(x)! - index.get(y)!);
  out.sort((x, y) => (x.confidence === y.confidence ? 0 : x.confidence === 'exact' ? -1 : 1) || x.ids[0]!.localeCompare(y.ids[0]!));
  return out;
}

/** The duplicate groups that contain a book. */
export function duplicatesOf(state: State, id: string): DuplicateGroup | undefined {
  return findDuplicates(state).find((g) => g.ids.includes(id));
}
