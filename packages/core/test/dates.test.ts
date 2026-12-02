import { describe, expect, it } from 'vitest';
import { addDuration, compareDates, diffDays, fromDayNumber, isValidDate, parseDuration, toDayNumber } from '../src/index.js';

describe('dates', () => {
  it('validates calendar dates', () => {
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2023-02-29')).toBe(false);
    expect(isValidDate('1900-02-29')).toBe(false);
    expect(isValidDate('2000-02-29')).toBe(true);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-4-01')).toBe(false);
    expect(isValidDate('2026-04-31')).toBe(false);
  });

  it('round-trips day numbers', () => {
    for (const d of ['1999-12-31', '2000-01-01', '2000-02-29', '2024-03-01', '2026-12-02', '0001-01-01']) {
      expect(fromDayNumber(toDayNumber(d))).toBe(d);
    }
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(diffDays('2024-01-01', '2025-01-01')).toBe(366);
  });

  it('adds durations with calendar months', () => {
    expect(addDuration('2026-11-26', { n: 3, unit: 'm' })).toBe('2027-02-26');
    expect(addDuration('2026-01-31', { n: 1, unit: 'm' })).toBe('2026-02-28');
    expect(addDuration('2024-02-29', { n: 1, unit: 'y' })).toBe('2025-02-28');
    expect(addDuration('2026-12-30', { n: 2, unit: 'd' })).toBe('2027-01-01');
    expect(addDuration('2026-12-02', { n: 2, unit: 'w' })).toBe('2026-12-16');
    expect(addDuration('2026-03-31', { n: 1, unit: 'm' }, -1)).toBe('2026-02-28');
  });

  it('parses durations', () => {
    expect(parseDuration('3m')).toEqual({ n: 3, unit: 'm' });
    expect(parseDuration('10d')).toEqual({ n: 10, unit: 'd' });
    expect(parseDuration('3')).toBeNull();
    expect(parseDuration('3h')).toBeNull();
  });

  it('sorts unknown dates first', () => {
    expect(compareDates(null, '0001-01-01')).toBeLessThan(0);
    expect(compareDates('2026-01-01', null)).toBeGreaterThan(0);
    expect(compareDates(null, null)).toBe(0);
  });
});
