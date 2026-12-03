import { effectiveLength, matchesLine, passesFilterLine, type Book, type Condition, type State } from '@zeruhur/tsundoku-core';

export type PileSort = 'added-desc' | 'added-asc' | 'title' | 'author' | 'pages';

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
  const text = q.text?.trim().toLowerCase() ?? '';
  const books = state.books.filter((b) => {
    if (b.state !== 'available') return false;
    if (text && !b.title.toLowerCase().includes(text) && !b.author.some((a) => a.toLowerCase().includes(text))) return false;
    // A filter keeps books that have no data for it, as recipe filters do.
    if (q.filter && !passesFilterLine(q.filter, b, state.moods)) return false;
    return true;
  });
  const sort = q.sort ?? 'added-desc';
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
    }
  });
}

/** Books that match a line strictly (for counts shown next to a filter). */
export function strictMatches(state: State, line: Condition[]): Book[] {
  return state.books.filter((b) => matchesLine(line, b, state.moods));
}

/** Books being read or waiting for new chapters, with the start of the current reading. */
export function readingBooks(state: State): { book: Book; since: string | null }[] {
  return state.books
    .filter((b) => b.state === 'reading' || b.state === 'waiting')
    .map((book) => {
      const last = book.readings[book.readings.length - 1];
      return { book, since: book.state === 'reading' ? (last?.start ?? null) : (last?.end ?? null) };
    })
    .sort((a, b) => (a.book.state === b.book.state ? (a.since ?? '') < (b.since ?? '') ? 1 : -1 : a.book.state === 'reading' ? -1 : 1));
}
