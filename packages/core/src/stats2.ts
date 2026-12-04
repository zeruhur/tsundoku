import { diffDays, yearOf } from './dates.js';
import { effectiveLength, progress } from './state.js';
import type { Book, Reading, State } from './types.js';

/** Chart-ready pair. Arrays of these are sorted by key unless stated otherwise. */
export interface KeyValue<V = number> {
  key: string;
  value: V;
}

export interface MonthRow {
  period: string;
  finished: number;
  pages: number;
  abandoned: number;
}

export interface Summary {
  count: number;
  median: number | null;
  mean: number | null;
}

export interface AuthorRow {
  key: string;
  value: number;
  pages: number;
}

export interface PileBook {
  id: string;
  title: string;
  addedOn: string;
  days: number;
}

export interface ListRow {
  list: string;
  title: string;
  total: number;
  done: number;
  reading: number;
  toRead: number;
}

/** Statistics v2 (SPEC 5.1). */
export interface StatsV2 {
  monthly: MonthRow[];
  ratingDistribution: KeyValue[];
  daysToFinish: Summary;
  pagesPerDay: Summary;
  abandonRate: KeyValue[];
  rereads: KeyValue[];
  /** Ranked: finished readings descending, then pages, then name. */
  topAuthors: AuthorRow[];
  /** Fixed bucket order, from the youngest. */
  pileAge: KeyValue[];
  oldestInPile: PileBook[];
  lists: ListRow[];
}

/** A finished or abandoned reading with its book. */
interface Ev {
  book: Book;
  reading: Reading;
  end: string;
}

export const RATING_BUCKETS = ['1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5'];
export const PILE_AGE_BUCKETS = ['under 6 months', '6 to 12 months', '1 to 2 years', '2 to 5 years', 'over 5 years'];

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function summarizeNumbers(xs: number[]): Summary {
  if (xs.length === 0) return { count: 0, median: null, mean: null };
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  return { count: s.length, median: round(median), mean: round(s.reduce((a, b) => a + b, 0) / s.length) };
}

function readings(state: State, outcome: 'finished' | 'abandoned'): Ev[] {
  const out: Ev[] = [];
  for (const book of state.books) {
    for (const reading of book.readings) {
      if (reading.outcome === outcome && reading.end !== null) out.push({ book, reading, end: reading.end });
    }
  }
  return out.sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : a.book.id < b.book.id ? -1 : 1));
}

/** The rating bucket at or below the rating: 3.25 goes to 3, 4.5 to 4.5. */
export function ratingBucket(r: number): string {
  return String(Math.floor(r * 2) / 2);
}

/** `end - start + 1` days, less the days of pauses taken while reading; null without a start date. */
export function daysToFinish(r: Reading): number | null {
  if (r.start === null || r.end === null) return null;
  const paused = (r.pauses ?? []).reduce((n, p) => n + diffDays(p.from, p.until), 0);
  return Math.max(1, diffDays(r.start, r.end) + 1 - paused);
}

/** First finished reading of a book, by end date (the earliest line wins a tie, as readings keep replay order). */
function firstFinishedReading(book: Book): Reading | undefined {
  let first: Reading | undefined;
  for (const r of book.readings) if (r.outcome === 'finished' && r.end !== null && (first === undefined || r.end < first.end!)) first = r;
  return first;
}

function firstFinishedEnd(book: Book): string | undefined {
  return firstFinishedReading(book)?.end ?? undefined;
}

/**
 * Statistics v2. `inRange` restricts the reading-based metrics (monthly,
 * ratings, days, pages per day, abandon rate, rereads, top authors) to a period;
 * pile age and lists always describe the state at `asOf`.
 */
export function statsV2(state: State, inRange: (date: string) => boolean = () => true): StatsV2 {
  const finished = readings(state, 'finished').filter((e) => inRange(e.end));
  const abandoned = readings(state, 'abandoned').filter((e) => inRange(e.end));

  // Monthly breakdown.
  const months = new Map<string, MonthRow>();
  const month = (p: string) => {
    if (!months.has(p)) months.set(p, { period: p, finished: 0, pages: 0, abandoned: 0 });
    return months.get(p)!;
  };
  for (const e of finished) {
    const m = month(e.end.slice(0, 7));
    m.finished++;
    m.pages += effectiveLength(e.book) ?? 0;
  }
  for (const e of abandoned) month(e.end.slice(0, 7)).abandoned++;
  const monthly = [...months.values()].sort((a, b) => (a.period < b.period ? -1 : 1));

  // Ratings.
  const buckets = new Map(RATING_BUCKETS.map((k) => [k, 0]));
  for (const e of finished) if (e.reading.rating !== undefined) buckets.set(ratingBucket(e.reading.rating), buckets.get(ratingBucket(e.reading.rating))! + 1);
  const ratingDistribution = RATING_BUCKETS.map((key) => ({ key, value: buckets.get(key)! }));

  // Days to finish and pages per day.
  const days: number[] = [];
  const ppd: number[] = [];
  for (const e of finished) {
    const d = daysToFinish(e.reading);
    if (d === null) continue;
    days.push(d);
    const len = effectiveLength(e.book);
    if (len !== undefined) ppd.push(len / d);
  }

  // Abandon rate and rereads per year.
  const yearsF = new Map<string, number>();
  const yearsA = new Map<string, number>();
  const yearsR = new Map<string, number>();
  for (const e of finished) {
    const y = String(yearOf(e.end));
    yearsF.set(y, (yearsF.get(y) ?? 0) + 1);
    if (firstFinishedReading(e.book) !== e.reading) yearsR.set(y, (yearsR.get(y) ?? 0) + 1);
  }
  for (const e of abandoned) {
    const y = String(yearOf(e.end));
    yearsA.set(y, (yearsA.get(y) ?? 0) + 1);
  }
  const allYears = [...new Set([...yearsF.keys(), ...yearsA.keys()])].sort();
  const abandonRate = allYears.map((key) => {
    const a = yearsA.get(key) ?? 0;
    return { key, value: round(a / (a + (yearsF.get(key) ?? 0)), 4) };
  });
  const rereads = allYears.filter((y) => yearsF.has(y)).map((key) => ({ key, value: yearsR.get(key) ?? 0 }));

  // Top authors: every author of a book counts.
  const authors = new Map<string, AuthorRow>();
  for (const e of finished) {
    for (const a of e.book.author) {
      const row = authors.get(a) ?? { key: a, value: 0, pages: 0 };
      row.value++;
      row.pages += effectiveLength(e.book) ?? 0;
      authors.set(a, row);
    }
  }
  const topAuthors = [...authors.values()]
    .sort((x, y) => y.value - x.value || y.pages - x.pages || (x.key < y.key ? -1 : 1))
    .slice(0, 10);

  // Pile age.
  const pile = state.books
    .filter((b) => b.state === 'available' && b.addedOn !== null && b.addedOn <= state.asOf)
    .map((b) => ({ id: b.id, title: b.title, addedOn: b.addedOn!, days: diffDays(b.addedOn!, state.asOf) }));
  const ageCounts = PILE_AGE_BUCKETS.map((key) => ({ key, value: 0 }));
  for (const p of pile) ageCounts[pileAgeBucket(p.addedOn, state.asOf)]!.value++;
  const oldestInPile = [...pile].sort((a, b) => b.days - a.days || (a.id < b.id ? -1 : 1)).slice(0, 10);

  // List progress (open lists).
  const lists = state.lists
    .filter((l) => l.status === 'open')
    .map((l) => {
      const p = progress(l, state);
      const toRead = Object.values(p.toRead).reduce((s, ids) => s + ids.length, 0);
      return { list: l.id, title: l.title, total: p.total, done: p.done.length, reading: p.reading.length, toRead };
    });

  return {
    monthly,
    ratingDistribution,
    daysToFinish: summarizeNumbers(days),
    pagesPerDay: summarizeNumbers(ppd),
    abandonRate,
    rereads,
    topAuthors,
    pileAge: ageCounts,
    oldestInPile,
    lists,
  };
}

/** Index in PILE_AGE_BUCKETS, by calendar months and years since `addedOn`. */
function pileAgeBucket(addedOn: string, asOf: string): number {
  const [y1, m1, d1] = [Number(addedOn.slice(0, 4)), Number(addedOn.slice(5, 7)), Number(addedOn.slice(8, 10))];
  const [y2, m2, d2] = [Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)), Number(asOf.slice(8, 10))];
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months--;
  if (months < 6) return 0;
  if (months < 12) return 1;
  if (months < 24) return 2;
  if (months < 60) return 3;
  return 4;
}

export interface ReviewBook {
  id: string;
  title: string;
  author: string[];
  date: string;
  rating?: number;
  pages?: number;
}

/** Year in review (SPEC 5.1). */
export interface YearInReview {
  year: number;
  booksFinished: number;
  readingsFinished: number;
  pages: number;
  avgRating: number | null;
  /** Rating 4.5 or more, highest first, at most 10, one entry per book. */
  highestRated: ReviewBook[];
  longest: ReviewBook | null;
  shortest: ReviewBook | null;
  first: ReviewBook | null;
  last: ReviewBook | null;
  /** Authors whose first finished reading ever is in this year. */
  newAuthors: number;
  languages: KeyValue[];
  /** Lists whose last member reached its first finished reading in this year. */
  listsCompleted: { list: string; title: string; completedOn: string }[];
}

export function yearInReview(state: State, year: number): YearInReview {
  const inYear = (d: string) => yearOf(d) === year;
  const finished = readings(state, 'finished').filter((e) => inYear(e.end));
  const toReview = (e: Ev): ReviewBook => {
    const r: ReviewBook = { id: e.book.id, title: e.book.title, author: e.book.author, date: e.end };
    if (e.reading.rating !== undefined) r.rating = e.reading.rating;
    const len = effectiveLength(e.book);
    if (len !== undefined) r.pages = len;
    return r;
  };

  const books = new Set(finished.map((e) => e.book.id));
  const ratings = finished.map((e) => e.reading.rating).filter((r): r is number => r !== undefined);

  const best = new Map<string, Ev>();
  for (const e of finished) {
    if ((e.reading.rating ?? 0) < 4.5) continue;
    const prev = best.get(e.book.id);
    if (!prev || e.reading.rating! > prev.reading.rating!) best.set(e.book.id, e);
  }
  const highestRated = [...best.values()]
    .sort((a, b) => b.reading.rating! - a.reading.rating! || (a.end < b.end ? -1 : 1))
    .slice(0, 10)
    .map(toReview);

  const withPages = finished.filter((e) => effectiveLength(e.book) !== undefined);
  const byPages = [...withPages].sort((a, b) => effectiveLength(a.book)! - effectiveLength(b.book)! || (a.end < b.end ? -1 : 1));

  // Authors read for the first time: first finished reading ever, over every book.
  const firstByAuthor = new Map<string, string>();
  for (const e of readings(state, 'finished')) {
    for (const a of e.book.author) if (!firstByAuthor.has(a)) firstByAuthor.set(a, e.end);
  }
  const newAuthors = [...firstByAuthor.values()].filter(inYear).length;

  const langs = new Map<string, number>();
  for (const id of books) {
    const lang = state.books.find((b) => b.id === id)!.language ?? 'unknown';
    langs.set(lang, (langs.get(lang) ?? 0) + 1);
  }

  const listsCompleted: YearInReview['listsCompleted'] = [];
  for (const l of state.lists) {
    if (l.members.length === 0) continue;
    let completedOn: string | undefined = '';
    for (const id of l.members) {
      const b = state.books.find((x) => x.id === id);
      const first = b ? firstFinishedEnd(b) : undefined;
      if (first === undefined) {
        completedOn = undefined;
        break;
      }
      if (first > completedOn!) completedOn = first;
    }
    if (completedOn && inYear(completedOn)) listsCompleted.push({ list: l.id, title: l.title, completedOn });
  }

  return {
    year,
    booksFinished: books.size,
    readingsFinished: finished.length,
    pages: finished.reduce((s, e) => s + (effectiveLength(e.book) ?? 0), 0),
    avgRating: ratings.length === 0 ? null : round(ratings.reduce((a, b) => a + b, 0) / ratings.length),
    highestRated,
    longest: byPages.length ? toReview(byPages[byPages.length - 1]!) : null,
    shortest: byPages.length ? toReview(byPages[0]!) : null,
    first: finished.length ? toReview(finished[0]!) : null,
    last: finished.length ? toReview(finished[finished.length - 1]!) : null,
    newAuthors,
    languages: [...langs.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, value]) => ({ key, value })),
    listsCompleted,
  };
}
