import { addMonths, diffDays } from './dates.js';
import { hashString } from './prng.js';
import type { Book, State } from './types.js';

export interface Discovery {
  forgotten?: Book;
  unfinished?: Book;
}

// Walk a fixed permutation once per week. Even a same-day import rotates
// without depending on file order, the platform's locale or its time zone.
function weekly(pool: Book[], week: number, group: string, excluded: Set<string>): Book | undefined {
  if (!pool.length) return;
  const rank = pool.map(book => ({ book, key: hashString(group + '/' + book.id) }));
  rank.sort((a,b) => a.key - b.key || (a.book.id < b.book.id ? -1 : a.book.id === b.book.id ? 0 : 1));
  // Skip excluded books after rotation so changing an unrelated Next pick
  // does not change this week's suggestion.
  const start = ((week % rank.length) + rank.length) % rank.length;
  for (let i = 0; i < rank.length; i++) {
    const { book } = rank[(start + i) % rank.length]!;
    if (!excluded.has(book.id)) return book;
  }
}

/** One extra suggestion per enabled group, independent of recipe weights. */
export function rediscover(state: State, options: {
  exclude?: Iterable<string>;
  forgotten?: boolean;
  unfinished?: boolean;
} = {}): Discovery {
  const result: Discovery = {};
  if (options.forgotten === false && options.unfinished === false) return result;
  const excluded = new Set(options.exclude);
  const week = Math.floor(diffDays('1970-01-05', state.asOf) / 7);
  const first = new Map<string, number>();
  const finished = new Map<string, number>();
  // As in the Next series gate, a paused or unavailable earlier volume
  // still blocks later ones even if that earlier book is excluded here.
  for (const book of state.books) {
    if (!book.series) continue;
    const { id, number } = book.series;
    if (book.state !== 'removed' && book.state !== 'read')
      first.set(id, Math.min(first.get(id) ?? Infinity, number));
    if (book.readings.some(r => r.outcome === 'finished'))
      finished.set(id, Math.min(finished.get(id) ?? Infinity, number));
  }
  const forgotten: Book[] = [];
  const unfinished: Book[] = [];
  for (const book of state.books) {
    if (book.state !== 'available' || book.readings.length) continue;
    if (book.series) {
      const { id, number } = book.series;
      if (first.get(id) !== number) continue;
      if (options.unfinished !== false && (finished.get(id) ?? Infinity) < number) {
        unfinished.push(book);
        continue;
      }
    }
    if (options.forgotten !== false && book.status === 'owned' && book.addedOn && addMonths(book.addedOn, 36) <= state.asOf)
      forgotten.push(book);
  }
  const old = weekly(forgotten, week, 'forgotten', excluded);
  const next = weekly(unfinished, week, 'unfinished', excluded);
  if (old) result.forgotten = old;
  if (next) result.unfinished = next;
  return result;
}
