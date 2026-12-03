import { CONFIG } from './config.js';
import { addDays, diffDays, yearOf, type Duration } from './dates.js';
import { computePace } from './engine.js';
import { effectiveLength } from './state.js';
import { statsV2, type StatsV2 } from './stats2.js';
import type { Book, State } from './types.js';

export interface YearStats {
  year: number;
  /** Works with at least one finished reading in the year. */
  booksFinished: number;
  /** Every `=` in the year. */
  readingsFinished: number;
  /** Sum of effective pages of every finished reading (SPEC 10.2; readings of books without a known length are not counted). */
  pages: number;
  readingsWithoutPages: number;
  /** Sum of words of readings of books with a word count (SPEC 10.2). */
  words: number;
  /** Works abandoned at least once in the year. */
  booksAbandoned: number;
  /** Every `x` in the year. */
  readingsAbandoned: number;
  /** Mean of the last rating of each work finished in the year. */
  avgRatingBooks: number | null;
  /** Mean of every rating given in the year. */
  avgRatingReadings: number | null;
}

export interface Stats {
  asOf: string;
  years: YearStats[];
  totals: Omit<YearStats, 'year'>;
  /** Pages per month over the window, null without history. */
  pace: number | null;
  paceWindow: Duration;
  distribution: {
    language: Record<string, number>;
    tag: Record<string, number>;
    status: Record<string, number>;
    state: Record<string, number>;
  };
  /** Statistics v2 (SPEC 5.1). */
  v2: StatsV2;
  pool: {
    available: number;
    /** Mean days in the pool of available books with a known `addedOn`. */
    meanDaysInPool: number | null;
    loansDueSoon: { id: string; title: string; due: string }[];
    pausesEndingSoon: { id: string; title: string; until: string }[];
  };
}

export interface StatsOptions {
  /** Only this year in `years` and `totals`. */
  year?: number;
  /** Only this month (YYYY-MM): reading-based metrics are limited to it. Wins over `year`. */
  month?: string;
  window?: Duration;
  /** Horizon in days for loans due and pauses ending (default 30). */
  soonDays?: number;
}

function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  return Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100;
}

function count<T extends string>(acc: Record<string, number>, key: T | undefined): void {
  const k = key ?? 'unknown';
  acc[k] = (acc[k] ?? 0) + 1;
}

function summarize(books: Book[], inRange: (date: string) => boolean): Omit<YearStats, 'year'> {
  let readingsFinished = 0;
  let readingsAbandoned = 0;
  let pages = 0;
  let readingsWithoutPages = 0;
  let words = 0;
  let booksFinished = 0;
  let booksAbandoned = 0;
  const allRatings: number[] = [];
  const lastRatings: number[] = [];
  for (const b of books) {
    const finished = b.readings.filter((r) => r.outcome === 'finished' && r.end !== null && inRange(r.end));
    const abandoned = b.readings.filter((r) => r.outcome === 'abandoned' && r.end !== null && inRange(r.end));
    readingsFinished += finished.length;
    readingsAbandoned += abandoned.length;
    if (finished.length > 0) booksFinished++;
    if (abandoned.length > 0) booksAbandoned++;
    for (const r of finished) {
      const len = effectiveLength(b);
      if (len !== undefined) pages += len;
      else readingsWithoutPages++;
      if (b.words !== undefined) words += b.words;
      if (r.rating !== undefined) allRatings.push(r.rating);
    }
    const rated = finished.filter((r) => r.rating !== undefined);
    if (rated.length > 0) lastRatings.push(rated[rated.length - 1]!.rating!);
  }
  return {
    booksFinished,
    readingsFinished,
    pages,
    readingsWithoutPages,
    words,
    booksAbandoned,
    readingsAbandoned,
    avgRatingBooks: mean(lastRatings),
    avgRatingReadings: mean(allRatings),
  };
}

/** Statistics (SPEC 5). Books (distinct works) and readings (events) are always counted apart. */
export function stats(state: State, opts: StatsOptions = {}): Stats {
  const asOf = state.asOf;
  const window = opts.window ?? CONFIG.defaultPaceWindow;
  const soon = addDays(asOf, opts.soonDays ?? 30);

  // The period: a month (YYYY-MM) wins over a year; without either, all time.
  const inRange: (d: string) => boolean =
    opts.month !== undefined ? (d) => d.startsWith(`${opts.month}-`) : opts.year !== undefined ? (d) => yearOf(d) === opts.year : () => true;

  const yearSet = new Set<number>();
  for (const b of state.books) for (const r of b.readings) if (r.end !== null && r.outcome !== 'open' && inRange(r.end)) yearSet.add(yearOf(r.end));
  if (opts.year !== undefined && opts.month === undefined) yearSet.add(opts.year);
  if (opts.month !== undefined) yearSet.add(Number(opts.month.slice(0, 4)));
  const years = [...yearSet]
    .sort((a, b) => a - b)
    .map((year) => ({ year, ...summarize(state.books, (d) => yearOf(d) === year && inRange(d)) }));
  const totals = summarize(state.books, inRange);
  const v2 = statsV2(state, inRange);

  const distribution = { language: {}, tag: {}, status: {}, state: {} } as Stats['distribution'];
  for (const b of state.books) {
    count(distribution.language, b.language);
    count(distribution.status, b.status);
    count(distribution.state, b.state);
    for (const t of b.tags) count(distribution.tag, t);
  }

  const available = state.books.filter((b) => b.state === 'available');
  const days = available.filter((b) => b.addedOn !== null && b.addedOn <= asOf).map((b) => diffDays(b.addedOn!, asOf));

  return {
    asOf,
    v2,
    years,
    totals,
    pace: (() => {
      const p = computePace(state, window, asOf);
      return p === null ? null : Math.round(p * 10) / 10;
    })(),
    paceWindow: window,
    distribution,
    pool: {
      available: available.length,
      meanDaysInPool: days.length === 0 ? null : Math.round(days.reduce((a, b) => a + b, 0) / days.length),
      loansDueSoon: state.books
        .filter((b) => b.status === 'loan' && b.due !== undefined && b.due <= soon && b.state !== 'read')
        .sort((a, b) => (a.due! < b.due! ? -1 : 1))
        .map((b) => ({ id: b.id, title: b.title, due: b.due! })),
      pausesEndingSoon: state.books
        .filter((b) => b.state === 'paused' && b.pausedUntil !== undefined && b.pausedUntil <= soon)
        .map((b) => ({ id: b.id, title: b.title, until: b.pausedUntil! })),
    },
  };
}
