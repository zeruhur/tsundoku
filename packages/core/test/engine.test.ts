import { describe, expect, it } from 'vitest';
import { computePace, findRecipe, generate, hashString, load, mulberry32, parseRecipes, type Recipe, type State } from '../src/index.js';
import { readExample } from './helpers.js';

const ASOF = '2026-12-02';
const example = () => load(readExample('tsundoku.txt'), ASOF);
const recipes = () => parseRecipes(readExample('recipes.txt'));
function recipe(text: string): Recipe {
  const set = parseRecipes(`[rec]\n${text}`);
  expect(set.diagnostics).toEqual([]);
  return set.recipes[0]!;
}
const ids = (s: State, r: Recipe, opts: Parameters<typeof generate>[2]) => generate(s, r, opts).queue.map((q) => q.id);

describe('prng', () => {
  it('is deterministic', () => {
    expect(hashString('abc')).toBe(440920331);
    const a = mulberry32(42);
    const seq = [a(), a(), a()];
    const b = mulberry32(42);
    expect([b(), b(), b()]).toEqual(seq);
    for (const x of seq) expect(x >= 0 && x < 1).toBe(true);
  });
});

describe('snapshots on the example files', () => {
  it('weighted (default recipe)', () => {
    const s = example();
    for (const kind of ['next', 'season', 'path'] as const) {
      expect(generate(s, findRecipe(recipes())!, { kind, months: 3 })).toMatchSnapshot(kind);
    }
  });
  it('weighted with mood', () => {
    expect(generate(example(), findRecipe(recipes())!, { kind: 'path', mood: ['short', 'escape'] })).toMatchSnapshot();
  });
  it('weighted (slow-winter)', () => {
    expect(generate(example(), findRecipe(recipes(), 'slow-winter')!, { kind: 'path' })).toMatchSnapshot();
  });
  it('ordered (le-guin-path)', () => {
    expect(generate(example(), findRecipe(recipes(), 'le-guin-path')!, { kind: 'path' })).toMatchSnapshot();
  });
  it('drawn with a fixed seed is stable', () => {
    const s = example();
    const r = findRecipe(recipes(), 'clear-the-pile')!;
    const first = generate(s, r, { kind: 'path', seed: 'winter-2026' });
    for (let i = 0; i < 5; i++) expect(generate(example(), r, { kind: 'path', seed: 'winter-2026' })).toEqual(first);
    expect(first.seed).toBe('winter-2026');
    expect(first).toMatchSnapshot();
  });
  it('drawn uses the recipe seed when no seed is given', () => {
    const r = recipe('mode: drawn\nseed: fixed');
    expect(generate(example(), r, { kind: 'path' }).seed).toBe('fixed');
    expect(generate(example(), r, { kind: 'path', seed: 'other' }).seed).toBe('other');
  });
});

// A small pool for unit tests of each step.
const POOL = [
  '+ 2020-01-01 [old] Alpha | Old Book | 100p it owned #essay ~light',
  '+ 2026-01-01 [new] Beta | New Book | 400p en wanted #novel ~dense',
  '+ 2025-06-01 [lent] Gamma | Lent Book | 300p en loan:lib due:2026-12-20',
  '+ 2025-06-01 [nodata] Delta | No Data',
  '+ 2024-01-01 [mine] Alpha | Other Book | 200p it owned #essay',
  '> 2026-10-01 mine',
  '= 2026-11-01 mine *4.5',
  '+ 2024-01-01 [quit] Epsilon | Quit Book | 150p en owned',
  '> 2026-10-01 quit',
  'x 2026-10-15 quit',
].join('\n');
const pool = () => load(POOL, ASOF);

describe('weights', () => {
  const factors = (w: string, id: string, extra = '') => generate(pool(), recipe(`mode: weighted\nrereads: allow\nweight: ${w}${extra}`), { kind: 'path' }).queue.find((q) => q.id === id)!.factors;
  it('loan-due', () => {
    expect(factors('loan-due', 'lent')).toEqual({ 'loan-due': 3 });
    expect(factors('loan-due x2 1w', 'lent')).toEqual({});
    expect(factors('loan-due', 'nodata')).toEqual({});
  });
  it('age caps at the factor and ignores unknown dates', () => {
    expect(factors('age', 'old')['age']).toBeCloseTo(1.6917, 3);
    expect(factors('age x1.2', 'old')['age']).toBe(1.2);
    const s = load('+ [undated] A | B', ASOF);
    expect(generate(s, recipe('mode: weighted\nweight: age'), { kind: 'path' }).queue[0]!.factors).toEqual({});
  });
  it('recent-author', () => {
    expect(factors('recent-author', 'old')).toEqual({ 'recent-author': 0.5 });
    expect(factors('recent-author x0.5 2w', 'old')).toEqual({});
    expect(factors('recent-author', 'new')).toEqual({});
  });
  it('recent-abandon', () => {
    expect(factors('recent-abandon', 'quit')).toEqual({ 'recent-abandon': 0.3 });
    expect(factors('recent-abandon x0.3 1m', 'quit')).toEqual({});
  });
  it('reread uses the last rating only after the duration', () => {
    const text = ['+ 2020-01-01 [rrr] A | B | 100p', '> 2021-01-01 rrr', '= 2021-02-01 rrr *4.5', '^ 2021-03-01 rrr'].join('\n');
    const r = recipe('mode: weighted\nrereads: allow\nweight: reread');
    expect(generate(load(text, ASOF), r, { kind: 'path' }).queue[0]!.factors).toEqual({ reread: 1.5 });
    expect(generate(load(text, '2022-01-01'), r, { kind: 'path' }).queue[0]!.factors).toEqual({});
    const unrated = text.replace(' *4.5', '');
    expect(generate(load(unrated, ASOF), r, { kind: 'path' }).queue[0]!.factors).toEqual({});
  });
  it('status', () => {
    expect(factors('status', 'lent')).toEqual({ status: 1.5 });
    expect(factors('status', 'new')).toEqual({ status: 0.5 });
    expect(factors('status', 'old')).toEqual({});
    expect(factors('status', 'nodata')).toEqual({});
  });
});

describe('mood', () => {
  const f = (mood: Parameters<typeof generate>[2]['mood'], id: string) =>
    generate(pool(), recipe('mode: weighted'), { kind: 'path', mood }).queue.find((q) => q.id === id)!;
  it('multiplies matches by 2, opposites by 0.5, neutral by 1', () => {
    expect(f(['light'], 'old').score).toBe(2);
    expect(f(['light'], 'new').score).toBe(0.5);
    expect(f(['light'], 'nodata').score).toBe(1);
    expect(f(['short'], 'old').score).toBe(2);
    expect(f(['short'], 'new').score).toBe(0.5);
    expect(f(['long'], 'new').score).toBe(2);
    expect(f(['escape'], 'old').score).toBe(1);
    expect(f(['familiar'], 'old').score).toBe(2); // Alpha finished "mine"
    expect(f(['familiar'], 'new').score).toBe(0.5);
    expect(f(['new'], 'new').score).toBe(2);
    expect(f(['light', 'short'], 'old').score).toBe(4);
    expect(f(['light', 'short'], 'old').factors).toEqual({ 'mood:light': 2, 'mood:short': 2 });
  });
});

describe('selection modes', () => {
  it('weighted breaks ties by addedOn then id', () => {
    expect(ids(pool(), recipe('mode: weighted'), { kind: 'path' })).toEqual(['old', 'quit', 'lent', 'nodata', 'new']);
  });
  it('ordered by key puts missing values last', () => {
    expect(ids(pool(), recipe('mode: ordered\norder: pages'), { kind: 'path' })).toEqual(['old', 'quit', 'lent', 'new', 'nodata']);
    expect(ids(pool(), recipe('mode: ordered\norder: added'), { kind: 'path' })).toEqual(['old', 'quit', 'lent', 'nodata', 'new']);
    expect(ids(pool(), recipe('mode: ordered\norder: year'), { kind: 'path' })).toEqual(['lent', 'new', 'nodata', 'old', 'quit']);
  });
  it('ordered manual keeps only the listed ids and warns about missing ones', () => {
    const r = generate(pool(), recipe('mode: ordered\norder: manual new mine old'), { kind: 'path' });
    expect(r.queue.map((q) => q.id)).toEqual(['new', 'old']);
    expect(r.warnings).toHaveLength(1);
  });
  it('drawn favors high scores over many draws', () => {
    const s = pool();
    const r = recipe('mode: drawn\nweight: loan-due x20');
    let lentFirst = 0;
    for (let i = 0; i < 200; i++) if (generate(s, r, { kind: 'next', seed: `s${i}` }).queue[0]!.id === 'lent') lentFirst++;
    expect(lentFirst).toBeGreaterThan(120);
  });
});

describe('rereads', () => {
  const text = [
    '+ 2020-01-01 [xr1] A | One | 100p',
    '+ 2020-01-02 [xr2] B | Two | 100p',
    '+ 2020-01-03 [xn1] C | Three | 100p',
    '+ 2020-01-04 [xn2] D | Four | 100p',
    '+ 2020-01-05 [xn3] E | Five | 100p',
    '= 2021-01-01 xr1',
    '^ 2021-02-01 xr1',
    '= 2021-01-01 xr2',
    '^ 2021-02-01 xr2',
  ].join('\n');
  it('exclude, allow and quota', () => {
    const s = load(text, ASOF);
    expect(ids(s, recipe('mode: weighted'), { kind: 'path' })).toEqual(['xn1', 'xn2', 'xn3']);
    expect(ids(s, recipe('mode: weighted\nrereads: allow'), { kind: 'path' })).toEqual(['xr1', 'xr2', 'xn1', 'xn2', 'xn3']);
    expect(ids(s, recipe('mode: weighted\nrereads: quota 1/3'), { kind: 'path' })).toEqual(['xr1', 'xn1', 'xn2', 'xr2', 'xn3']);
  });
  it('quota is relaxed and reported when only rereads remain', () => {
    const s = load(text, ASOF);
    const r = generate(s, recipe('mode: ordered\norder: manual xr1 xr2\nrereads: quota 1/5'), { kind: 'path' });
    expect(r.queue.map((q) => q.id)).toEqual(['xr1', 'xr2']);
    expect(r.droppedRules).toEqual([{ rule: 'rereads: quota 1/5', position: 2 }]);
  });
});

describe('sequence rules', () => {
  const text = [
    '+ 2020-01-01 [xa1] A | One | 100p it #essay',
    '+ 2020-01-02 [xa2] B | Two | 100p it #essay',
    '+ 2020-01-03 [xb1] C | Three | 100p en',
    '+ 2020-01-04 [xb2] D | Four | 100p en',
    '+ 2020-01-05 [xc1] E | Five | 100p',
  ].join('\n');
  const s = () => load(text, ASOF);
  it('no-consecutive', () => {
    expect(ids(s(), recipe('mode: ordered\nsequence: no-consecutive #essay'), { kind: 'path' })).toEqual(['xa1', 'xb1', 'xa2', 'xb2', 'xc1']);
  });
  it('alternate language treats missing language as neutral', () => {
    expect(ids(s(), recipe('mode: ordered\nsequence: alternate language'), { kind: 'path' })).toEqual(['xa1', 'xb1', 'xa2', 'xb2', 'xc1']);
  });
  it('alternate status', () => {
    const t = load(['+ 2020-01-01 [xo1] A | B | owned', '+ 2020-01-02 [xo2] A | C | owned', '+ 2020-01-03 [xw1] A | D | wanted'].join('\n'), ASOF);
    expect(ids(t, recipe('mode: ordered\nsequence: alternate status'), { kind: 'path' })).toEqual(['xo1', 'xw1', 'xo2']);
  });
  it('every N', () => {
    expect(ids(s(), recipe('mode: ordered\norder: manual xb1 xb2 xc1 xa1 xa2\nsequence: every 2 #essay'), { kind: 'path' })).toEqual(['xb1', 'xa1', 'xb2', 'xa2', 'xc1']);
  });
  it('drops the last declared active rule first and reports it', () => {
    const r = generate(s(), recipe('mode: ordered\norder: manual xa1 xa2 xb1\nsequence: no-consecutive lang:en\nsequence: no-consecutive #essay'), { kind: 'path' });
    expect(r.queue.map((q) => q.id)).toEqual(['xa1', 'xb1', 'xa2']);
    expect(r.droppedRules).toEqual([]);
    const xr2 = generate(s(), recipe('mode: ordered\norder: manual xa1 xa2\nsequence: no-consecutive lang:en\nsequence: no-consecutive #essay'), { kind: 'path' });
    expect(xr2.queue.map((q) => q.id)).toEqual(['xa1', 'xa2']);
    expect(xr2.droppedRules).toEqual([{ rule: 'sequence: no-consecutive #essay', position: 2 }]);
  });
});

describe('capacity', () => {
  it('computes the pace from the window', () => {
    const s = pool();
    // "mine" (200p) finished on 2026-11-01, inside 6 months.
    expect(computePace(s)).toBeCloseTo(200 / 6);
    expect(computePace(s, { n: 2, unit: 'm' })).toBe(100);
    expect(computePace(s, { n: 1, unit: 'w' })).toBeNull();
  });
  it('uses the pool median for readings without pages, but needs one with pages for history', () => {
    const s = load(['+ [aaa] A | B', '= 2026-11-01 aaa', '+ [bbb] C | D | 300p'].join('\n'), ASOF);
    expect(computePace(s)).toBeNull();
    const t = load(['+ [aaa] A | B', '= 2026-11-01 aaa', '+ [bbb] C | D | 300p', '+ [ccc] E | F | 60p', '= 2026-11-02 ccc'].join('\n'), ASOF);
    expect(computePace(t)).toBeCloseTo((300 + 60) / 6);
  });
  it('season fills pace times months, including the book that crosses the threshold', () => {
    const r = generate(pool(), recipe('mode: ordered\norder: pages'), { kind: 'season', months: 2, window: { n: 2, unit: 'm' } });
    expect(r.pace).toEqual({ pagesPerMonth: 100, source: 'history' });
    expect(r.queue.map((q) => q.id)).toEqual(['old', 'quit']);
    expect(r.targetPages).toBe(200);
    expect(r.totalPages).toBe(250);
  });
  it('season without history uses the given pace or 500', () => {
    const s = load(['+ [aaa] A | B | 300p', '+ [bbb] C | D | 300p', '+ [ccc] E | F | 300p'].join('\n'), ASOF);
    const r = recipe('mode: ordered');
    expect(generate(s, r, { kind: 'season', months: 1 }).pace).toEqual({ pagesPerMonth: 500, source: 'default' });
    expect(generate(s, r, { kind: 'season', months: 1 }).queue).toHaveLength(2);
    const given = generate(s, r, { kind: 'season', months: 1, pace: 100 });
    expect(given.pace).toEqual({ pagesPerMonth: 100, source: 'given' });
    expect(given.queue).toHaveLength(1);
  });
  it('next returns 3 candidates', () => {
    expect(generate(pool(), recipe('mode: weighted'), { kind: 'next' }).queue).toHaveLength(3);
  });
});

describe('Next session constraints', () => {
  it('never unlocks the next volume by dismissing the first, even with a stale pin', () => {
    const state = load('+ [xaa] A | First | series:saga/1\n+ [xbb] A | Second | series:saga/2', ASOF);
    const session = { dismissed: ['xaa'], slots: ['xbb'] };
    expect(ids(state, recipe('mode: weighted'), { kind: 'next', session })).toEqual([]);
    expect(ids(state, recipe('mode: weighted\nseries: free'), { kind: 'next', session })).toEqual(['xbb']);
  });

  it('checks a pinned neighbour before relaxing sequence rules', () => {
    const state = load('+ [xaa] A | First | it\n+ [xbb] A | Second | it\n+ [xcc] A | Third | en', ASOF);
    const result = generate(state, recipe('mode: weighted\nsequence: alternate language'), {
      kind: 'next', session: { dismissed: [], slots: [null, 'xbb'] },
    });
    expect(result.queue.map((q) => q.id)).toEqual(['xcc', 'xbb', 'xaa']);
    expect(result.droppedRules).toEqual([{ position: 3, rule: 'sequence: alternate language' }]);
  });

  it('counts pinned rereads toward the quota and ignores duplicate or stale IDs', () => {
    const state = load(['+ [xaa] A | First', '+ [xbb] B | Second', '+ [xcc] C | Third', '+ [xdd] D | Fourth',
      '= 2025-01-01 xaa', '^ 2025-02-01 xaa', '= 2025-01-01 xbb', '^ 2025-02-01 xbb'].join('\n'), ASOF);
    const result = generate(state, recipe('mode: weighted\nrereads: quota 1/3'), {
      kind: 'next', session: { dismissed: [], slots: ['gone', 'xbb', 'xbb'] },
    });
    expect(result.queue.map((q) => q.id)).toEqual(['xcc', 'xbb', 'xdd']);
    expect(result.droppedRules).toEqual([]);
  });
});

it('reserves quota across an open slot and preserves CLI draw order with a series gate', () => {
  const state = load(['+ [one] A | One | series:abc/1', '+ [two] A | Two | series:abc/2',
    '+ [red] A | Red', '+ [sky] B | Sky', '+ [sea] C | Sea',
    '= 2025-01-01 sky', '^ 2025-02-01 sky', '= 2025-01-01 one', '^ 2025-02-01 one'].join('\n'), ASOF);
  const rec = recipe('mode: drawn\nseed: stable\nrereads: allow');
  const first = generate(state, rec, { kind: 'next', session: { dismissed: [], slots: [] } });
  expect(first.queue).toEqual(generate(state, rec, { kind: 'next' }).queue);
  expect(first.selection).toEqual({ eligible: 4, remaining: 4, blockedBySeries: 1 });
  const result = generate(state, recipe('mode: weighted\nrereads: quota 1/3'), {
    kind: 'next', session: { dismissed: [], slots: [null, null, 'sky'] },
  });
  expect(result.queue.map((q) => q.id)).toEqual(['red', 'sea', 'sky']);
  expect(result.droppedRules).toEqual([]);
});
