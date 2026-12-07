import { effectiveLength } from './book.js';
import { diffDays, isLeapYear, yearOf } from './dates.js';
import type { Goal, State } from './types.js';

/** Progress toward one target of a goal (SPEC 14.2). */
export interface GoalTarget {
  target: number;
  /** Finished readings, or their effective pages, in the year so far. */
  done: number;
  /** Where a steady pace would be on the reference date: `target * elapsed / days in the year`, rounded. */
  expected: number;
  /** `done - expected`: positive when ahead of the pace, negative when behind. */
  delta: number;
  /** `done / target`, from 0 (may exceed 1). */
  ratio: number;
  /** Needed per remaining week to reach the target, rounded up (to 0.1 book, to 1 page); 0 when reached or when the year is over. */
  perWeek: number;
}

export interface GoalProgress {
  year: number;
  /** Days of the year elapsed on the reference date: 0 for a future year, all of them for a past year. */
  elapsedDays: number;
  daysInYear: number;
  books?: GoalTarget;
  pages?: GoalTarget;
}

/** Finished readings of a year and their effective pages; caught-up readings do not count (SPEC 10.3). */
export function finishedInYear(state: State, year: number): { readings: number; pages: number } {
  let readings = 0;
  let pages = 0;
  for (const b of state.books) {
    for (const r of b.readings) {
      if (r.outcome !== 'finished' || r.end === null || yearOf(r.end) !== year) continue;
      readings++;
      pages += effectiveLength(b) ?? 0;
    }
  }
  return { readings, pages };
}

function target(value: number, done: number, elapsed: number, days: number, scale: number): GoalTarget {
  const expected = Math.round((value * elapsed) / days);
  const weeksLeft = (days - elapsed) / 7;
  const missing = Math.max(0, value - done);
  return {
    target: value,
    done,
    expected,
    delta: done - expected,
    ratio: done / value,
    perWeek: missing === 0 || weeksLeft <= 0 ? 0 : Math.ceil((missing / weeksLeft) * scale) / scale,
  };
}

/**
 * Progress of the goals of `year` on the state's reference date (SPEC 14.2).
 * Undefined when the year has no goal.
 */
export function goalProgress(state: State, year: number): GoalProgress | undefined {
  const goal: Goal | undefined = state.goals.find((g) => g.year === year);
  if (!goal) return undefined;
  const days = isLeapYear(year) ? 366 : 365;
  const asOfYear = yearOf(state.asOf);
  const elapsed = year < asOfYear ? days : year > asOfYear ? 0 : diffDays(`${year}-01-01`, state.asOf) + 1;
  const done = finishedInYear(state, year);
  const out: GoalProgress = { year, elapsedDays: elapsed, daysInYear: days };
  if (goal.books !== undefined) out.books = target(goal.books, done.readings, elapsed, days, 10);
  if (goal.pages !== undefined) out.pages = target(goal.pages, done.pages, elapsed, days, 1);
  return out;
}

/** "3 ahead of pace", "2 behind pace", "on pace", "reached". */
export function describePace(t: GoalTarget, unit: string): string {
  if (t.done >= t.target) return 'reached';
  if (t.delta === 0) return 'on pace';
  return `${Math.abs(t.delta)} ${unit} ${t.delta > 0 ? 'ahead of' : 'behind'} pace`;
}
