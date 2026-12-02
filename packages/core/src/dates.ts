/**
 * Calendar arithmetic on `YYYY-MM-DD` strings. No `Date` parsing, no time zones.
 */

export type DurationUnit = 'd' | 'w' | 'm' | 'y';
export interface Duration {
  n: number;
  unit: DurationUnit;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DURATION_RE = /^(\d+)([dwmy])$/;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  const days = [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[m - 1]!;
}

export function looksLikeDate(s: string): boolean {
  return /^\d{4}-\d{1,2}-\d{1,2}$/.test(s);
}

export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo);
}

function parts(s: string): [number, number, number] {
  return [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
}

function fmt(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Compares two dates; `null` (unknown) sorts before every known date. */
export function compareDates(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

/** Days since 0000-03-01, a proleptic Gregorian day number. */
export function toDayNumber(s: string): number {
  let [y, m, d] = parts(s);
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + Math.floor((153 * (m - 3) + 2) / 5) + d - 1;
}

export function fromDayNumber(n: number): string {
  // Estimate the year, then adjust year and month by direct comparison.
  let y = Math.floor(n / 365.2425);
  while (toDayNumber(fmt(y + 1, 1, 1)) <= n) y += 1;
  while (toDayNumber(fmt(y, 1, 1)) > n) y -= 1;
  let m = 1;
  while (m < 12 && toDayNumber(fmt(y, m + 1, 1)) <= n) m += 1;
  const d = n - toDayNumber(fmt(y, m, 1)) + 1;
  return fmt(y, m, d);
}

export function addDays(s: string, days: number): string {
  return fromDayNumber(toDayNumber(s) + days);
}

/** Adds calendar months, clamping the day to the end of the target month. */
export function addMonths(s: string, months: number): string {
  const [y, m, d] = parts(s);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return fmt(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function addDuration(s: string, dur: Duration, sign: 1 | -1 = 1): string {
  switch (dur.unit) {
    case 'd':
      return addDays(s, sign * dur.n);
    case 'w':
      return addDays(s, sign * dur.n * 7);
    case 'm':
      return addMonths(s, sign * dur.n);
    case 'y':
      return addMonths(s, sign * dur.n * 12);
  }
}

export function subtractDuration(s: string, dur: Duration): string {
  return addDuration(s, dur, -1);
}

/** Number of days from `a` to `b` (positive when `b` is later). */
export function diffDays(a: string, b: string): number {
  return toDayNumber(b) - toDayNumber(a);
}

export function parseDuration(s: string): Duration | null {
  const m = DURATION_RE.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isSafeInteger(n)) return null;
  return { n, unit: m[2] as DurationUnit };
}

export function formatDuration(d: Duration): string {
  return `${d.n}${d.unit}`;
}

/** Approximate length of a duration in months, for pace and capacity. */
export function durationInMonths(d: Duration): number {
  switch (d.unit) {
    case 'd':
      return d.n / (365.2425 / 12);
    case 'w':
      return (d.n * 7) / (365.2425 / 12);
    case 'm':
      return d.n;
    case 'y':
      return d.n * 12;
  }
}

export function yearOf(s: string): number {
  return Number(s.slice(0, 4));
}
