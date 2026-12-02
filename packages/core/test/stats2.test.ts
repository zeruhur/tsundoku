import { describe, expect, it } from 'vitest';
import { load, ratingBucket, stats, yearInReview } from '../src/index.js';
import { readFixture } from './helpers.js';

const ASOF = '2026-12-31';
const state = () => load(readFixture('stats.txt'), ASOF);
const v2 = () => stats(state()).v2;

describe('statistics v2 (SPEC 5.1)', () => {
  it('fixture has no diagnostics', () => {
    expect(state().diagnostics).toEqual([]);
  });

  it('monthly breakdown', () => {
    expect(v2().monthly).toEqual([
      { period: '2025-01', finished: 1, pages: 300, abandoned: 0 },
      { period: '2025-07', finished: 1, pages: 100, abandoned: 0 },
      { period: '2026-01', finished: 1, pages: 300, abandoned: 0 },
      { period: '2026-03', finished: 1, pages: 200, abandoned: 0 },
      { period: '2026-04', finished: 0, pages: 0, abandoned: 1 },
      { period: '2026-05', finished: 1, pages: 400, abandoned: 0 },
    ]);
  });

  it('rating distribution in 0.5 buckets, at or below', () => {
    expect(ratingBucket(3.25)).toBe('3');
    expect(ratingBucket(4.75)).toBe('4.5');
    expect(ratingBucket(5)).toBe('5');
    expect(v2().ratingDistribution).toEqual([
      { key: '1', value: 0 },
      { key: '1.5', value: 0 },
      { key: '2', value: 0 },
      { key: '2.5', value: 0 },
      { key: '3', value: 1 },
      { key: '3.5', value: 0 },
      { key: '4', value: 1 },
      { key: '4.5', value: 2 },
      { key: '5', value: 1 },
    ]);
  });

  it('days to finish: readings with start and end only, end - start + 1', () => {
    // 10, 5, 2, 31; beta has no start date.
    expect(v2().daysToFinish).toEqual({ count: 4, median: 7.5, mean: 12 });
  });

  it('pages per day', () => {
    // 30, 20, 150, 400/31
    expect(v2().pagesPerDay).toEqual({ count: 4, median: 25, mean: 53.23 });
  });

  it('abandon rate per year', () => {
    expect(v2().abandonRate).toEqual([
      { key: '2025', value: 0 },
      { key: '2026', value: 0.25 },
    ]);
  });

  it('rereads per year', () => {
    expect(v2().rereads).toEqual([
      { key: '2025', value: 0 },
      { key: '2026', value: 1 },
    ]);
  });

  it('top authors: every author counts, ties broken by pages', () => {
    expect(v2().topAuthors).toEqual([
      { key: 'Ann Smith', value: 3, pages: 800 },
      { key: 'Dee Lane', value: 1, pages: 400 },
      { key: 'Bob Jones', value: 1, pages: 200 },
      { key: 'Carl Ray', value: 1, pages: 100 },
    ]);
  });

  it('pile age buckets and the oldest books', () => {
    const s = v2();
    expect(s.pileAge).toEqual([
      { key: 'under 6 months', value: 1 },
      { key: '6 to 12 months', value: 1 },
      { key: '1 to 2 years', value: 1 },
      { key: '2 to 5 years', value: 1 },
      { key: 'over 5 years', value: 1 },
    ]);
    expect(s.oldestInPile.map((b) => b.id)).toEqual(['eta', 'epsil', 'kappa', 'iota', 'theta']);
    expect(s.oldestInPile[0]).toEqual({ id: 'eta', title: 'Eta', addedOn: '2018-01-01', days: 3286 });
  });

  it('list progress for open lists', () => {
    expect(v2().lists).toEqual([
      { list: 'duo', title: 'Duo list', total: 2, done: 2, reading: 0, toRead: 0 },
      { list: 'open-two', title: 'Still open', total: 3, done: 1, reading: 1, toRead: 1 },
    ]);
  });

  it('--month limits reading-based metrics', () => {
    const s = stats(state(), { month: '2026-05' });
    expect(s.v2.monthly).toEqual([{ period: '2026-05', finished: 1, pages: 400, abandoned: 0 }]);
    expect(s.totals.readingsFinished).toBe(1);
    expect(s.years.map((y) => y.year)).toEqual([2026]);
    expect(s.v2.daysToFinish).toEqual({ count: 1, median: 31, mean: 31 });
    // Pile age is a snapshot, not limited to the period.
    expect(s.v2.pileAge.reduce((a, b) => a + b.value, 0)).toBe(5);
  });

  it('--year limits reading-based metrics', () => {
    const s = stats(state(), { year: 2025 });
    expect(s.v2.monthly.map((m) => m.period)).toEqual(['2025-01', '2025-07']);
    expect(s.v2.rereads).toEqual([{ key: '2025', value: 0 }]);
  });
});

describe('year in review', () => {
  it('2026', () => {
    const r = yearInReview(state(), 2026);
    expect(r).toMatchObject({ year: 2026, booksFinished: 3, readingsFinished: 3, pages: 900, avgRating: 4.75, newAuthors: 2 });
    expect(r.highestRated.map((b) => [b.id, b.rating])).toEqual([
      ['beta', 5],
      ['delta', 4.75],
      ['alpha', 4.5],
    ]);
    expect(r.longest?.id).toBe('delta');
    expect(r.shortest?.id).toBe('beta');
    expect(r.first).toMatchObject({ id: 'alpha', date: '2026-01-02' });
    expect(r.last).toMatchObject({ id: 'delta', date: '2026-05-31' });
    expect(r.languages).toEqual([
      { key: 'en', value: 1 },
      { key: 'fr', value: 1 },
      { key: 'it', value: 1 },
    ]);
    expect(r.listsCompleted).toEqual([]);
  });

  it('2025: a list completed in the year', () => {
    const r = yearInReview(state(), 2025);
    expect(r).toMatchObject({ booksFinished: 2, readingsFinished: 2, pages: 400, avgRating: 3.63, newAuthors: 2 });
    expect(r.highestRated).toEqual([]);
    expect(r.listsCompleted).toEqual([{ list: 'duo', title: 'Duo list', completedOn: '2025-07-05' }]);
  });

  it('a year with nothing', () => {
    const r = yearInReview(state(), 2019);
    expect(r).toMatchObject({ booksFinished: 0, pages: 0, avgRating: null, longest: null, first: null, newAuthors: 0, languages: [] });
  });
});
