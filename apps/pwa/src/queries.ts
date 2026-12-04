import { effectiveLength, finishedCount, lastFinished, lastRating, matchesLine, passesFilterLine, type Book, type Condition, type State } from '@zeruhur/tsundoku-core';

export type PileSort = 'added-desc' | 'added-asc' | 'title' | 'author' | 'pages' | 'finished-desc' | 'rating-desc';

/** Which books the Library shows: every book, those finished at least once, or one state. */
export type Shelf = 'all' | 'finished' | Book['state'];

export interface PileQuery {
  /** Part of the title or of an author, any case. */
  text?: string;
  /** One filter line, as in a recipe (`#essay, lang:it`). */
  filter?: Condition[] | null;
  sort?: PileSort;
}

function cmp(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

/** Books in the pile (state `available`), filtered and sorted. */
export function pileBooks(state: State, q: PileQuery = {}): Book[] {
  return findBooks(state, 'available', q);
}

function onShelf(b: Book, shelf: Shelf): boolean {
  if (shelf === 'all') return true;
  if (shelf === 'finished') return finishedCount(b) > 0;
  return b.state === shelf;
}

/** Books of a shelf (Library), filtered and sorted like the pile. */
export function findBooks(state: State, shelf: Shelf, q: PileQuery = {}): Book[] {
  const text = q.text?.trim().toLowerCase() ?? '';
  const books = state.books.filter((b) => {
    if (!onShelf(b, shelf)) return false;
    if (text && !b.title.toLowerCase().includes(text) && !b.author.some((a) => a.toLowerCase().includes(text))) return false;
    // A filter keeps books that have no data for it, as recipe filters do.
    if (q.filter && !passesFilterLine(q.filter, b, state.moods)) return false;
    return true;
  });
  const sort = q.sort ?? 'added-desc';
  const finished = new Map(sort === 'finished-desc' ? books.map((b) => [b.id, lastFinished(b) ?? '']) : []);
  const rating = new Map(sort === 'rating-desc' ? books.map((b) => [b.id, lastRating(b) ?? -1]) : []);
  return books.sort((x, y) => {
    switch (sort) {
      case 'added-desc':
      case 'added-asc': {
        const ax = x.addedOn ?? '';
        const ay = y.addedOn ?? '';
        const r = ax === ay ? cmp(x.title, y.title) : ax < ay ? -1 : 1;
        return sort === 'added-asc' ? r : -r;
      }
      case 'title':
        return cmp(x.title, y.title);
      case 'author':
        return cmp(x.author[0] ?? '', y.author[0] ?? '') || cmp(x.title, y.title);
      case 'pages':
        return (effectiveLength(x) ?? Infinity) - (effectiveLength(y) ?? Infinity) || cmp(x.title, y.title);
      case 'finished-desc': {
        const fx = finished.get(x.id)!;
        const fy = finished.get(y.id)!;
        return fx === fy ? cmp(x.title, y.title) : fx < fy ? 1 : -1;
      }
      case 'rating-desc':
        return rating.get(y.id)! - rating.get(x.id)! || cmp(x.title, y.title);
    }
  });
}

/** Books that match a line strictly (for counts shown next to a filter). */
export function strictMatches(state: State, line: Condition[]): Book[] {
  return state.books.filter((b) => matchesLine(line, b, state.moods));
}

/** True for a book paused while reading: its reading is still open (SPEC 3.3). */
export function pausedReading(book: Book): boolean {
  return book.state === 'paused' && book.readings.some((r) => r.outcome === 'open');
}

const READING_ORDER = { reading: 0, paused: 1, waiting: 2 } as Record<string, number>;

/** Books being read, paused while reading, or waiting for new chapters, with the start of the current reading. */
export function readingBooks(state: State): { book: Book; since: string | null }[] {
  return state.books
    .filter((b) => b.state === 'reading' || b.state === 'waiting' || pausedReading(b))
    .map((book) => {
      const last = book.readings[book.readings.length - 1];
      return { book, since: book.state === 'waiting' ? (last?.end ?? null) : (last?.start ?? null) };
    })
    .sort((a, b) => READING_ORDER[a.book.state]! - READING_ORDER[b.book.state]! || ((a.since ?? '') < (b.since ?? '') ? 1 : -1));
}
