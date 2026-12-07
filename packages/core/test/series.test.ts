import { describe, expect, it } from 'vitest';
import {
  createSeriesIdAssigner,
  deriveSeriesId,
  detectParenSeries,
  detectVolumeSeries,
  effectiveLength,
  finishedCount,
  findBook,
  formatLine,
  generate,
  importGoodreads,
  load,
  parseLine,
  parseRecipes,
  progress,
  stats,
  statsV2,
  type Book,
  type Recipe,
  type State,
} from '../src/index.js';

const ASOF = '2026-12-02';
const codes = (s: State) => s.diagnostics.map((d) => d.code);
const book = (s: State, id: string): Book => findBook(s, id)!;
function recipe(text: string): Recipe {
  const set = parseRecipes(`[rec]\n${text}`);
  expect(set.diagnostics).toEqual([]);
  return set.recipes[0]!;
}
const ids = (s: State, r: Recipe, opts: Parameters<typeof generate>[2]) => generate(s, r, opts).queue.map((q) => q.id);

describe('new tokens (SPEC 10.1)', () => {
  it('series:ID/N on + and @, decimals for side volumes, a new one replaces the old one', () => {
    const s = load(['+ 2026-01-01 [vol] A | T | series:sao/7', '+ 2026-01-01 [side] A | S | series:sao/7.5', '@ 2026-02-01 vol series:sao-x/8'].join('\n'), ASOF);
    expect(codes(s)).toEqual([]);
    expect(book(s, 'vol').series).toEqual({ id: 'sao-x', number: 8 });
    expect(book(s, 'side').series).toEqual({ id: 'sao', number: 7.5 });
  });
  it('a malformed series: token is an unknown token kept as raw', () => {
    for (const raw of ['series:sao', 'series:ab/1', 'series:SAO/1', 'series:sao/1.234', 'series:sao/x']) {
      const s = load(`+ [abc] A | T | ${raw}`, ASOF);
      expect(codes(s), raw).toEqual(['W_UNKNOWN_TOKEN']);
      expect(book(s, 'abc').unknownTokens).toEqual([raw]);
      expect(book(s, 'abc').series).toBeUndefined();
    }
  });
  it('-series removes the series, only on @', () => {
    const s = load(['+ [abc] A | T | series:sao/1', '@ 2026-01-01 abc -series'].join('\n'), ASOF);
    expect(book(s, 'abc').series).toBeUndefined();
    expect(codes(load('+ [abc] A | T | -series', ASOF))).toEqual(['W_UNKNOWN_TOKEN']);
  });
  it('words: Nw', () => {
    expect(book(load('+ [abc] A | T | 120000w', ASOF), 'abc').words).toBe(120000);
  });
  it('url: http or https; -url only on @', () => {
    expect(book(load('+ [abc] A | T | url:https://archiveofourown.org/works/123', ASOF), 'abc').url).toBe('https://archiveofourown.org/works/123');
    expect(book(load('+ [abc] A | T | url:http://example.org/x', ASOF), 'abc').url).toBe('http://example.org/x');
    expect(codes(load('+ [abc] A | T | url:ftp://example.org', ASOF))).toEqual(['W_UNKNOWN_TOKEN']);
    const s = load(['+ [abc] A | T | url:https://example.org', '@ 2026-01-01 abc -url'].join('\n'), ASOF);
    expect(book(s, 'abc').url).toBeUndefined();
    expect(codes(load('+ [abc] A | T | -url', ASOF))).toEqual(['W_UNKNOWN_TOKEN']);
  });
  it('wip, and -wip only on @', () => {
    expect(book(load('+ [abc] A | T', ASOF), 'abc').wip).toBe(false);
    expect(book(load('+ [abc] A | T | wip', ASOF), 'abc').wip).toBe(true);
    expect(book(load(['+ [abc] A | T | wip', '@ 2026-01-01 abc -wip'].join('\n'), ASOF), 'abc').wip).toBe(false);
    expect(codes(load('+ [abc] A | T | -wip', ASOF))).toEqual(['W_UNKNOWN_TOKEN']);
  });
  it('W_SERIES_DUPLICATE on the second + or @ with the same series and number; both are kept', () => {
    const s = load(['+ [one] A | One | series:sao/1', '+ [two] A | Two | series:sao/1'].join('\n'), ASOF);
    expect(s.diagnostics).toMatchObject([{ code: 'W_SERIES_DUPLICATE', line: 2, level: 'warning' }]);
    expect(book(s, 'one').series).toEqual(book(s, 'two').series);
    const viaUpdate = load(['+ [one] A | One | series:sao/1', '+ [two] A | Two | series:sao/2', '@ 2026-01-01 two series:sao/1'].join('\n'), ASOF);
    expect(viaUpdate.diagnostics).toMatchObject([{ code: 'W_SERIES_DUPLICATE', line: 3 }]);
    expect(codes(load(['+ [one] A | One | series:sao/1', '+ [two] A | Two | series:sao/2'].join('\n'), ASOF))).toEqual([]);
  });
  it('canonical order and round trip (SPEC 7.2)', () => {
    const r = parseLine('+ 2026-12-02 [wolfsong] Some Author | Some Story | #fanfic url:https://a.org/w/1 owned wip series:wolf/2 en 180000w 400p', 1);
    expect(formatLine(r.event!)).toBe('+ 2026-12-02 [wolfsong] Some Author | Some Story | 400p 180000w en series:wolf/2 wip owned url:https://a.org/w/1 #fanfic');
    expect(parseLine(formatLine(r.event!), 1).event).toEqual(r.event);
    const u = parseLine('@ 2026-12-02 wolfsong -wip -url -series', 1);
    expect(formatLine(u.event!)).toBe('@ 2026-12-02 wolfsong -series -wip -url');
  });
});

describe('effective length (SPEC 10.2)', () => {
  it('pages, else ceil(words / 300), else unknown', () => {
    const s = load(['+ [both] A | T | 200p 90000w', '+ [words] A | U | 1000w', '+ [none] A | V'].join('\n'), ASOF);
    expect(effectiveLength(book(s, 'both'))).toBe(200);
    expect(effectiveLength(book(s, 'words'))).toBe(4);
    expect(effectiveLength(book(s, 'none'))).toBeUndefined();
  });
  it('drives mood short/long, pages filters and order: pages', () => {
    const s = load(['+ 2026-01-01 [long] A | Long | 150000w', '+ 2026-01-02 [short] B | Short | 30000w'].join('\n'), ASOF);
    expect(ids(s, recipe('mode: weighted'), { kind: 'path', mood: ['short'] })).toEqual(['short', 'long']);
    expect(ids(s, recipe('mode: weighted\nfilter: pages>250'), { kind: 'path' })).toEqual(['long']);
    expect(ids(s, recipe('mode: ordered\norder: pages'), { kind: 'path' })).toEqual(['short', 'long']);
    expect(generate(s, recipe('mode: weighted'), { kind: 'next' }).queue.map((q) => q.pages)).toEqual([500, 100]);
  });
  it('drives pace and statistics; stats report the sum of words', () => {
    const s = load(['+ [aaa] A | T | 60000w', '> 2026-10-01 aaa', '= 2026-10-10 aaa', '+ [bbb] B | U | 100p', '= 2026-11-01 bbb'].join('\n'), ASOF);
    const st = stats(s);
    expect(st.totals.pages).toBe(300);
    expect(st.totals.words).toBe(60000);
    expect(st.pace).toBe(50);
    expect(statsV2(s).monthly).toEqual([
      { period: '2026-10', finished: 1, pages: 200, abandoned: 0 },
      { period: '2026-11', finished: 1, pages: 100, abandoned: 0 },
    ]);
    expect(statsV2(s).pagesPerDay.mean).toBe(20);
  });
});

describe('caught up (SPEC 10.3)', () => {
  const WIP = '+ 2026-01-01 [wolfsong] Some Author | Some Story | 180000w en wip #fanfic';
  const run = (lines: string[]) => load([WIP, ...lines].join('\n'), ASOF);

  it('= caught-up from reading closes the reading as caught-up, keeps the rating; state waiting', () => {
    const s = run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up *4 | chapter 34']);
    expect(codes(s)).toEqual([]);
    expect(book(s, 'wolfsong').state).toBe('waiting');
    expect(book(s, 'wolfsong').readings).toEqual([{ start: '2026-02-01', end: '2026-02-20', outcome: 'caught-up', rating: 4, note: 'chapter 34' }]);
  });
  it('= caught-up from any other state is E_INVALID_TRANSITION, line ignored', () => {
    for (const pre of [[], ['> 2026-02-01 wolfsong', '= 2026-02-05 wolfsong'], ['- 2026-02-01 wolfsong'], ['> 2026-02-01 wolfsong', '= 2026-02-05 wolfsong caught-up']]) {
      const s = run([...pre, '= 2026-03-01 wolfsong caught-up']);
      expect(codes(s)).toEqual(['E_INVALID_TRANSITION']);
    }
  });
  it('> from waiting opens a continuation, not a reread', () => {
    const s = run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up', '> 2026-04-10 wolfsong']);
    expect(book(s, 'wolfsong').state).toBe('reading');
    expect(book(s, 'wolfsong').readings).toHaveLength(2);
  });
  it('x from waiting warns W_NO_OPEN_READING and is ignored', () => {
    const s = run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up', 'x 2026-03-01 wolfsong']);
    expect(codes(s)).toEqual(['W_NO_OPEN_READING']);
    expect(book(s, 'wolfsong').state).toBe('waiting');
  });
  it('- (pause or removal) from waiting is allowed', () => {
    expect(book(run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up', '- 2026-03-01 wolfsong']), 'wolfsong').state).toBe('removed');
    expect(book(run(['> 2026-02-01 wolfsong', '= 2026-11-20 wolfsong caught-up', '- 2026-11-25 wolfsong pause:1m']), 'wolfsong').state).toBe('paused');
  });
  it('@ -wip on a waiting book makes it available', () => {
    const s = run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up', '@ 2026-06-01 wolfsong -wip']);
    expect(book(s, 'wolfsong')).toMatchObject({ state: 'available', wip: false });
    expect(ids(s, recipe('mode: weighted'), { kind: 'next' })).toEqual(['wolfsong']);
  });
  it('a waiting book is not in the pool', () => {
    const s = run(['> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up']);
    expect(ids(s, recipe('mode: weighted'), { kind: 'next' })).toEqual([]);
  });
  it('W_CAUGHT_UP_NOT_WIP on a book without wip, applied anyway', () => {
    const s = load(['+ [abc] A | T', '> 2026-02-01 abc', '= 2026-02-20 abc caught-up'].join('\n'), ASOF);
    expect(codes(s)).toEqual(['W_CAUGHT_UP_NOT_WIP']);
    expect(book(s, 'abc').state).toBe('waiting');
  });
  it('a finish after two caught-up readings is the first finished reading, not a reread', () => {
    const s = run([
      '> 2026-02-01 wolfsong',
      '= 2026-02-20 wolfsong caught-up | chapter 34',
      '> 2026-04-10 wolfsong',
      '= 2026-04-15 wolfsong caught-up | chapter 41',
      '@ 2026-06-01 wolfsong -wip',
      '> 2026-06-03 wolfsong',
      '= 2026-06-10 wolfsong *4.5',
    ]);
    expect(codes(s)).toEqual([]);
    expect(finishedCount(book(s, 'wolfsong'))).toBe(1);
    const st = stats(s);
    expect(st.totals).toMatchObject({ booksFinished: 1, readingsFinished: 1 });
    expect(statsV2(s).rereads).toEqual([{ key: '2026', value: 0 }]);
    expect(statsV2(s).daysToFinish).toEqual({ count: 1, median: 8, mean: 8 });
  });
  it('the list view shows a waiting member as reading', () => {
    const s = run(['& 2026-01-01 [fics] Fics', '& 2026-01-01 fics + wolfsong', '> 2026-02-01 wolfsong', '= 2026-02-20 wolfsong caught-up']);
    expect(progress(s.lists[0]!, s)).toMatchObject({ done: [], reading: ['wolfsong'], label: '0 / 1' });
  });
  it('round trip of caught-up lines', () => {
    const r = parseLine('= 2026-02-20 wolfsong *4 caught-up | chapter 34', 1);
    expect(formatLine(r.event!)).toBe('= 2026-02-20 wolfsong caught-up *4 | chapter 34');
    expect(parseLine('= 2026-02-20 wolfsong caught-up caught-up', 1).diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
  });
});

describe('series in the engine (SPEC 10.4)', () => {
  const SERIES = [
    '+ 2026-01-01 [vol1] A | Vol One | 200p owned series:saga/1',
    '+ 2026-01-02 [vol2] A | Vol Two | 200p owned series:saga/2',
    '+ 2026-01-03 [vol3] A | Vol Three | 200p owned series:saga/3',
    '+ 2026-01-04 [vol4] A | Vol Four | 200p owned series:saga/4',
    '+ 2026-01-05 [solo] B | Solo | 200p owned',
    '= 2026-02-01 vol1',
  ];
  const s = () => load(SERIES.join('\n'), ASOF);

  it('next proposes only the lowest unread volume', () => {
    expect(ids(s(), recipe('mode: weighted'), { kind: 'next' })).toEqual(['vol2', 'solo']);
  });
  it('season can queue volumes 2 and 3 in order: a queued book counts as read', () => {
    expect(ids(s(), recipe('mode: ordered\norder: series'), { kind: 'season', months: 1, pace: 500 })).toEqual(['vol2', 'vol3', 'vol4']);
    // Equal scores, ties by addedOn: vol3 becomes a candidate as soon as vol2 is queued.
    expect(ids(s(), recipe('mode: weighted'), { kind: 'path' })).toEqual(['vol2', 'vol3', 'vol4', 'solo']);
  });
  it('a lower volume that is reading, paused or wanted still blocks; removed does not', () => {
    expect(ids(load([...SERIES, '> 2026-03-01 vol2'].join('\n'), ASOF), recipe('mode: weighted'), { kind: 'next' })).toEqual(['solo']);
    expect(ids(load([...SERIES, '- 2026-03-01 vol2'].join('\n'), ASOF), recipe('mode: weighted'), { kind: 'next' })).toEqual(['vol3', 'solo']);
  });
  it('a wanted next volume is still proposed', () => {
    const w = load([...SERIES, '@ 2026-03-01 vol2 wanted'].join('\n'), ASOF);
    expect(ids(w, recipe('mode: weighted'), { kind: 'next' })).toEqual(['vol2', 'solo']);
    expect(ids(w, recipe('mode: weighted\nweight: status'), { kind: 'next' })).toEqual(['solo', 'vol2']);
  });
  it('series: free removes the gate', () => {
    expect(ids(s(), recipe('mode: ordered\norder: series\nseries: free'), { kind: 'next' })).toEqual(['vol2', 'vol3', 'vol4']);
  });
  it('filters series:ID and series; membership is never missing data', () => {
    expect(ids(s(), recipe('mode: weighted\nseries: free\nfilter: series:saga'), { kind: 'path' }).sort()).toEqual(['vol2', 'vol3', 'vol4']);
    expect(ids(s(), recipe('mode: weighted\nfilter: !series'), { kind: 'path' })).toEqual(['solo']);
    expect(ids(s(), recipe('mode: weighted\nfilter: series:other'), { kind: 'path' })).toEqual([]);
  });
  it('order: series sorts by series id, then number; books without a series last', () => {
    const t = load(['+ [bb2] A | B2 | series:bbb/2', '+ [aa1] A | A1 | series:aaa/1', '+ [bb1] A | B1 | series:bbb/1.5', '+ [zzz] A | Z'].join('\n'), ASOF);
    expect(ids(t, recipe('mode: ordered\norder: series\nseries: free'), { kind: 'path' })).toEqual(['aa1', 'bb1', 'bb2', 'zzz']);
  });
  it('sequence: no-consecutive series:ID keeps volumes apart', () => {
    const r = recipe('mode: ordered\norder: series\nsequence: no-consecutive series:saga');
    expect(ids(s(), r, { kind: 'path' })).toEqual(['vol2', 'solo', 'vol3', 'vol4']);
  });
  it('series: with a bad value is E_RECIPE_SERIES', () => {
    expect(parseRecipes('[rec]\nmode: weighted\nseries: maybe').diagnostics.map((d) => d.code)).toEqual(['E_RECIPE_SERIES']);
  });
});

describe('series ids and titles (SPEC 10.5)', () => {
  it('derives a series id from a name', () => {
    expect(deriveSeriesId('The Expanse')).toBe('expanse');
    expect(deriveSeriesId('Le Cronache del Mondo Emerso')).toBe('cronache-mondo');
    expect(deriveSeriesId('Sword Art Online')).toBe('sword-art-online');
    // Cut at a word boundary within 16 characters.
    expect(deriveSeriesId('A Song of Ice and Fire')).toBe('song-ice-and');
    expect(deriveSeriesId('Ab')).toBeNull();
  });
  it('assigns the same id to the same name and -2 to a different name with the same id', () => {
    const assign = createSeriesIdAssigner([{ id: 'expanse', name: 'The Expanse', authors: ['James S. A. Corey'] }, 'expanse-2']);
    // An existing series with the same name is joined: new volumes go there.
    expect(assign('The Expanse')).toBe('expanse');
    expect(assign('the expanse ')).toBe('expanse');
    // Case, punctuation, apostrophe style and a leading article do not make another series.
    expect(assign('Expanse')).toBe('expanse');
    expect(assign('The Expanse!')).toBe('expanse');
    // A different name with the same derived id skips ids already in the file.
    expect(assign('Expanse of')).toBe('expanse-3');
  });
  it('joins an existing series only when the name or, for an unnamed series, an author matches (issue #14)', () => {
    const existing = [
      { id: 'cronache', authors: ['Brandon Sanderson'] },
      { id: 'sao', name: 'Sword Art Online', authors: ['Reki Kawahara'] },
      { id: 'dune', name: 'Dune Chronicles', authors: ['Frank Herbert'] },
    ];
    // Another author's series that derives the same id gets a new one.
    const a = createSeriesIdAssigner(existing);
    expect(a('Le Cronache del Ghiaccio e del Fuoco', ['George R. R. Martin'])).toBe('cronache-2');
    expect(a('Le Cronache del Ghiaccio e del Fuoco', ['George R.R. Martin'])).toBe('cronache-2');
    // The same author joins the unnamed series; author spelling is compared loosely.
    const b = createSeriesIdAssigner(existing);
    expect(b("Le Cronache Stormlight", ['brandon  sanderson'])).toBe('cronache');
    // Without authors, an unnamed series is never joined.
    expect(createSeriesIdAssigner(existing)("Le Cronache Stormlight")).toBe('cronache-2');
    // A named series is joined by its name, whatever its id ...
    expect(createSeriesIdAssigner(existing)('Sword Art Online', ['Someone Else'])).toBe('sao');
    // ... and not by a different name that derives its id, even by the same author.
    expect(createSeriesIdAssigner(existing)('Dune', ['Frank Herbert'])).toBe('dune-2');
    // Bare ids are reserved, never joined.
    expect(createSeriesIdAssigner(['dune'])('Dune', ['Frank Herbert'])).toBe('dune-2');
  });
  it('detects (Name, #N) and (Name #N), with decimals; Vol. N only without parentheses', () => {
    expect(detectParenSeries('Leviathan Wakes (The Expanse, #1)')).toEqual({ base: 'Leviathan Wakes', name: 'The Expanse', number: 1, source: 'parenthesized' });
    expect(detectParenSeries('Gods of Risk (The Expanse #2.5)')).toMatchObject({ name: 'The Expanse', number: 2.5 });
    expect(detectParenSeries('A Book (Italian Edition)')).toBeUndefined();
    expect(detectVolumeSeries('Overlord, Vol. 3')).toEqual({ base: 'Overlord', name: 'Overlord', number: 3, source: 'volume' });
    expect(detectVolumeSeries('Spice and Wolf Volume 12')).toMatchObject({ base: 'Spice and Wolf', number: 12 });
    expect(detectVolumeSeries('Overlord Vol 4')).toMatchObject({ number: 4 });
    expect(detectVolumeSeries('Overlord Vol. 3 (Overlord, #3)')).toBeUndefined();
  });
});

describe('Goodreads import of series (SPEC 10.5)', () => {
  const header = 'Book Id,Title,Author,Exclusive Shelf,Date Added';
  const csv = [
    header,
    '1,"Leviathan Wakes (The Expanse, #1)",James Corey,to-read,2024/01/01',
    '2,Caliban\'s War (The Expanse #2),James Corey,to-read,2024/01/02',
    '3,"Gods of Risk (The Expanse, #2.5)",James Corey,to-read,2024/01/03',
    '4,"Other (Expanse of, #1)",Someone Else,to-read,2024/01/04',
    '5,"Overlord, Vol. 3",Kugane Maruyama,to-read,2024/01/05',
  ].join('\n');
  const run = (seriesFromVolume?: boolean) => importGoodreads(csv, load('', ASOF), { importDate: ASOF, ...(seriesFromVolume !== undefined ? { seriesFromVolume } : {}) });

  it('the parenthesized suffix becomes a series: token and leaves the title', () => {
    expect(run().lines.slice(1, 7)).toEqual([
      '/ 2026-12-02 expanse The Expanse',
      '/ 2026-12-02 expanse-2 Expanse of',
      '+ 2024-01-01 [corey-leviathan] James Corey | Leviathan Wakes | series:expanse/1 ?',
      "+ 2024-01-02 [corey-caliban] James Corey | Caliban's War | series:expanse/2 ?",
      '+ 2024-01-03 [corey-gods] James Corey | Gods of Risk | series:expanse/2.5 ?',
      '+ 2024-01-04 [else-other] Someone Else | Other | series:expanse-2/1 ?',
    ]);
  });
  it('Vol. N titles are doubtful with the proposed series, unless seriesFromVolume', () => {
    const r = run();
    expect(r.lines[7]).toBe('+ 2024-01-05 [maruyama-overlor] Kugane Maruyama | Overlord, Vol. 3 | ?');
    expect(r.summary.doubtful).toEqual([{ row: 6, title: 'Overlord, Vol. 3', reason: expect.stringContaining('series "overlord" volume 3') }]);
    const applied = run(true);
    expect(applied.lines).toContain('/ 2026-12-02 overlord Overlord');
    expect(applied.lines[applied.lines.length - 1]).toBe('+ 2024-01-05 [maruyama-overlor] Kugane Maruyama | Overlord | series:overlord/3 ?');
    expect(applied.summary.doubtful).toEqual([]);
  });
  it('existing series ids are taken into account, and re-importing adds nothing', () => {
    const first = run();
    const merged = load(first.lines.join('\n'), ASOF);
    expect(merged.diagnostics).toEqual([]);
    expect(importGoodreads(csv, merged, { importDate: ASOF }).lines).toEqual([]);
  });
});
