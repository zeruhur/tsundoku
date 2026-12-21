import { describe, expect, it } from 'vitest';
import { load, parseRecipes, seasonBudget } from '@zeruhur/tsundoku-core';
import { Draft, listNext, preview, settings } from '../src/planner';

const date = '2026-12-02';
const text = `
+ 2026-01-01 [old] A | Finished | 200p owned
+ 2026-01-02 [zzz] B | Sleeping | 100p owned
+ 2026-01-03 [one] C | Snow | 240p owned year:2001 series:saga/1
+ 2026-01-04 [two] D | Ice | 300p owned year:2003 series:saga/2
+ 2026-01-05 [fog] E | Mist | owned
= 2026-11-01 old *4
- 2026-12-01 zzz pause:1m
& 2026-12-01 [wolves] Wolves and winter
& 2026-12-01 wolves + old zzz two fog one
`;
const state = load(text, date);
const path = () => preview(state, undefined, settings('path', 'wolves'));

describe('Journeys', () => {
  it('matches CLI list order after pauses, finishes and series gating', () => {
    expect(path().ids).toEqual(['fog', 'one', 'two']);
    expect(listNext(state, 'wolves').queue.map((q) => q.id)).toEqual(['fog', 'one']);
    const r = path().review(state);
    expect(r.known).toBe(540);
    expect(r.estimated).toBe(270);
    expect(r.rows[0]?.estimate).toBe(true);
  });
  it('checks edits again on a fresh snapshot', () => {
    const d = path();
    d.reorder(2, 1);
    expect(d.review(state).errors.join()).toContain('earlier volume');
    d.reorder(1, 2);
    d.toggle('one');
    d.remove(1);
    d.replace(1, 'old');
    d.append('one');
    expect(d.ids).toEqual(['fog', 'one', 'two']);
    expect(d.review(state).errors).toEqual([]);
    expect(d.review(load(text + '= 2026-12-02 fog *4', date)).errors.join()).toContain('no longer eligible');
    expect(() => d.review(load('', date))).toThrow(/list/);
  });
  it('limits a path, keeps missing years and flags a skipped volume', () => {
    const c = { ...settings('path', 'wolves'), order: 'year' as const };
    expect(preview(state, undefined, c).ids).toContain('fog');
    const d = preview(state, undefined, { ...c, limit: '1' });
    expect(d.ids).toHaveLength(1);
    d.remove(0);
    expect(d.review(state).blocked.map((b) => b.id)).toContain('two');
    expect(() => preview(state, undefined, { ...c, limit: '-1' })).toThrow();
  });
  it('recomputes signed capacity without changing history or dropping books', () => {
    const library = load(
      '+ 2026-01-01 [big] X | Long | 1528p owned\n+ 2026-01-01 [aaa] Y | Short | 240p owned\n+ 2026-01-01 [bbb] Z | Other | 300p owned',
      date,
    );
    const c = { ...settings('season'), pace: '600' };
    const d = new Draft(c, ['big', 'aaa'], [], date);
    expect(d.review(library)).toMatchObject({ remaining: 32, end: '2027-03-01' });
    d.replace(1, 'bbb');
    expect(d.review(library).remaining).toBe(-28);
    c.reserve = '200';
    expect(d.review(library).remaining).toBe(-228);
    c.reserve = '1800';
    expect(preview(library, undefined, c).ids).toEqual([]);
    expect(seasonBudget(library, {}).pace.source).toBe('default');
  });
  it('keeps an oversized first book and checks invalid overrides', () => {
    const c = { ...settings('season', 'wolves'), pace: '10' };
    const d = preview(state, undefined, c);
    expect(d.ids).toEqual(['fog']);
    expect(d.review(state).remaining).toBe(-240);
    for (const pace of ['0', '-1', 'NaN', 'Infinity']) expect(() => preview(state, undefined, { ...c, pace })).toThrow();
    for (const reserve of ['-2', '0.5', 'NaN']) expect(() => preview(state, undefined, { ...c, reserve })).toThrow();
  });
});

it('reports relaxed sequence rules separately from blocking errors', () => {
  const library = load('+ 2026-01-01 [aaa] A | Snow | en owned\n+ 2026-01-01 [bbb] B | Ash | en owned', date);
  const recipes = parseRecipes('[winter]\nmode: ordered\norder: added\nsequence: alternate language');
  const draft = preview(library, recipes, { ...settings(), recipe: 'winter' });
  expect(draft.warnings.join()).toContain('alternate');
  expect(draft.review(library, recipes).errors).toEqual([]);
  expect(draft.review(library, recipes).warnings).toHaveLength(1);
  draft.remove(0);
  expect(draft.review(library, recipes).warnings).toEqual([]);
});
