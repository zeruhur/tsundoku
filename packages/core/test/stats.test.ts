import { describe, expect, it } from 'vitest';
import { load, stats } from '../src/index.js';
import { readExample } from './helpers.js';

describe('stats', () => {
  it('separates books from readings', () => {
    const s = stats(load(readExample('tsundoku.txt'), '2026-12-02'));
    expect(s.totals).toEqual({
      booksFinished: 2,
      readingsFinished: 3,
      pages: 164 + 183 + 164,
      readingsWithoutPages: 0,
      words: 0,
      booksAbandoned: 1,
      readingsAbandoned: 1,
      avgRatingBooks: 4.5,
      avgRatingReadings: 4.33,
    });
    expect(s.years.map((y) => y.year)).toEqual([2024, 2025, 2026]);
    expect(s.pool.available).toBe(4);
    expect(s.distribution.state).toEqual({ read: 2, paused: 1, available: 4, reading: 1 });
    expect(s.pace).toBe(27.3);
  });

  it('lists loans due and pauses ending within 30 days', () => {
    const text = [
      '+ 2026-01-01 [lent] A | B | loan:lib due:2026-12-20',
      '+ 2026-01-01 [far] A | C | loan:lib due:2027-03-01',
      '+ 2026-01-01 [rest] A | D',
      '- 2026-11-20 rest pause:1m',
    ].join('\n');
    const s = stats(load(text, '2026-12-02'));
    expect(s.pool.loansDueSoon.map((l) => l.id)).toEqual(['lent']);
    expect(s.pool.pausesEndingSoon).toEqual([{ id: 'rest', title: 'D', until: '2026-12-20' }]);
    expect(s.pace).toBeNull();
  });

  it('filters by year', () => {
    const s = stats(load(readExample('tsundoku.txt'), '2026-12-02'), { year: 2025 });
    expect(s.years).toHaveLength(1);
    expect(s.totals.readingsFinished).toBe(1);
  });
});
