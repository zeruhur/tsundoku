import { CONFIG } from './config.js';
import type { Book, MoodConfig } from './types.js';

/** The opposite of a mood in the declared pairs, if it has one (SPEC 11.2). */
export function oppositeMood(pairs: MoodConfig['pairs'], mood: string): string | undefined {
  for (const [a, b] of pairs) {
    if (a === mood) return b;
    if (b === mood) return a;
  }
  return undefined;
}

// Computed helpers (SPEC 3.4).

export function finishedReadings(b: Book) {
  return b.readings.filter((r) => r.outcome === 'finished');
}

export function finishedCount(b: Book): number {
  return finishedReadings(b).length;
}

export function abandonedCount(b: Book): number {
  return b.readings.filter((r) => r.outcome === 'abandoned').length;
}

export function lastFinished(b: Book): string | undefined {
  let last: string | undefined;
  for (const r of finishedReadings(b)) if (r.end !== null && (last === undefined || r.end > last)) last = r.end;
  return last;
}

export function lastRating(b: Book): number | undefined {
  const rated = finishedReadings(b).filter((r) => r.rating !== undefined);
  return rated[rated.length - 1]?.rating;
}

export function isReread(b: Book): boolean {
  return b.state === 'available' && finishedCount(b) >= 1;
}

/**
 * Effective length in pages (SPEC 10.2): the page count when known, else
 * words converted at `wordsPerPage`, else unknown.
 */
export function effectiveLength(b: Book): number | undefined {
  if (b.pages !== undefined) return b.pages;
  if (b.words !== undefined) return Math.ceil(b.words / CONFIG.wordsPerPage);
  return undefined;
}
