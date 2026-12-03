import type { Duration } from './dates.js';

export type WeightName =
  | 'loan-due'
  | 'age'
  | 'recent-author'
  | 'recent-abandon'
  | 'reread'
  | 'status';

export interface WeightDefault {
  /** Default factor. For `age` it is the cap; `reread` and `status` do not use it. */
  factor: number;
  duration?: Duration;
}

/**
 * Every tunable number lives here (SPEC 4.3, 4.5, 4.6). The weight defaults
 * are provisional and will be adjusted after real use.
 */
export const CONFIG = {
  weights: {
    'loan-due': { factor: 3, duration: { n: 1, unit: 'm' } },
    age: { factor: 2 },
    'recent-author': { factor: 0.5, duration: { n: 6, unit: 'm' } },
    'recent-abandon': { factor: 0.3, duration: { n: 6, unit: 'm' } },
    reread: { factor: 1, duration: { n: 2, unit: 'y' } },
    status: { factor: 1 },
  } as Record<WeightName, WeightDefault>,
  /** Per-year increment of the `age` weight. */
  ageIncrementPerYear: 0.1,
  /** Divisor of the rating in the `reread` weight. */
  rereadRatingDivisor: 3,
  statusFactors: { owned: 1, loan: 1.5, wanted: 0.5, unknown: 1 },
  mood: { match: 2, opposite: 0.5 },
  /** Factor of `prefer:` lines and its inverse for `avoid:` lines (SPEC 11.5). */
  prefer: { match: 2, opposite: 0.5 },
  /** Opposite pairs used when there is no `moods.txt` (SPEC 11.2). */
  defaultMoodPairs: [
    ['light', 'dense'],
    ['escape', 'reflective'],
  ] as [string, string][],
  /** Books with fewer pages are short, books with this many or more are long. */
  shortLongThreshold: 250,
  /** Words per page, used for effective length when a book has only a word count (SPEC 10.2). */
  wordsPerPage: 300,
  /** Pages per month when there is no reading history. */
  defaultPace: 500,
  /** Window for computing the pace. */
  defaultPaceWindow: { n: 6, unit: 'm' } as Duration,
  /** Page count used when the pool has no page counts at all to take a median from. */
  fallbackPages: 250,
  /** Number of candidates for `next`. */
  nextCount: 3,
  /** Stopwords skipped when deriving an id from a title (SPEC 2.2). */
  stopwords: ['il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'uno', 'una', 'di', 'del', 'della', 'the', 'a', 'an', 'of'],
} as const;
