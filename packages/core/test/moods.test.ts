import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkMoods,
  defaultMoodConfig,
  explainMoods,
  findBook,
  formatLine,
  generate,
  load,
  moodUsage,
  parseLine,
  parseMoodRule,
  parseMoods,
  parseRecipes,
  resolveMoodTerm,
  tryMoodRule,
  type MoodConfig,
  type State,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const ASOF = '2026-12-02';

const moods = (text: string) => parseMoods(text);
const codes = (text: string) => moods(text).diagnostics.map((d) => [d.line, d.code]);
const st = (lines: string[], config?: MoodConfig) => load(lines.join('\n'), ASOF, config);
const book = (s: State, id: string) => findBook(s, id)!;
const eff = (s: State, id: string) => book(s, id).effectiveMoods.map((e) => e.mood);
const recipe = (text: string) => parseRecipes(`[rec]\nmode: weighted\n${text}`).recipes[0]!;
const ids = (s: State, r = recipe(''), opts: Partial<Parameters<typeof generate>[2]> = {}) => generate(s, r, { kind: 'path', ...opts }).queue.map((q) => q.id);

describe('mood tokens (SPEC 11.1)', () => {
  it('accepts any number of free mood words on + and @', () => {
    const s = st(['+ 2026-01-01 [aaa] A | T | ~cozy ~melancholic ~slow-burn ~light', '@ 2026-01-02 aaa ~2nd-person']);
    expect(book(s, 'aaa').moods).toEqual(['cozy', 'melancholic', 'slow-burn', 'light', '2nd-person']);
    expect(s.diagnostics).toEqual([]);
  });
  it('accepts non-Latin lowercase letters and rejects uppercase as unknown tokens', () => {
    expect(parseLine('@ 2026-01-01 aaa ~ruhig ~σκοτεινό', 1).event).toMatchObject({ tokens: [{ kind: 'mood', value: 'ruhig' }, { kind: 'mood', value: 'σκοτεινό' }] });
    const r = parseLine('@ 2026-01-01 aaa ~Cozy ~-x', 1);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['W_UNKNOWN_TOKEN', 'W_UNKNOWN_TOKEN']);
  });
  it('setting one side of a declared pair removes the other', () => {
    const config = moods('pair: cozy tense').config;
    const s = st(['+ 2026-01-01 [aaa] A | T | ~tense ~light', '@ 2026-01-02 aaa ~cozy'], config);
    expect(book(s, 'aaa').moods).toEqual(['light', 'cozy']);
    // Without the pair both stay.
    expect(book(st(['+ 2026-01-01 [aaa] A | T | ~tense', '@ 2026-01-02 aaa ~cozy']), 'aaa').moods).toEqual(['tense', 'cozy']);
  });
  it('keeps the built-in pairs without moods.txt', () => {
    expect(book(st(['+ 2026-01-01 [aaa] A | T | ~light ~escape', '@ 2026-01-02 aaa ~dense ~reflective']), 'aaa').moods).toEqual(['dense', 'reflective']);
  });
  it('-~word removes the manual mood and suppresses it; a later ~word lifts the suppression', () => {
    const s1 = st(['+ 2026-01-01 [aaa] A | T | ~cozy', '@ 2026-01-02 aaa -~cozy']);
    expect(book(s1, 'aaa')).toMatchObject({ moods: [], suppressedMoods: ['cozy'] });
    const s2 = st(['+ 2026-01-01 [aaa] A | T | ~cozy', '@ 2026-01-02 aaa -~cozy', '@ 2026-01-03 aaa ~cozy']);
    expect(book(s2, 'aaa')).toMatchObject({ moods: ['cozy'], suppressedMoods: [] });
  });
  it('-~word on a + line is an unknown token', () => {
    expect(parseLine('+ [aaa] A | T | -~cozy', 1).diagnostics.map((d) => d.code)).toEqual(['W_UNKNOWN_TOKEN']);
  });
  it('~short, ~long, ~familiar and ~new give W_RESERVED_MOOD and are ignored', () => {
    const s = st(['+ 2026-01-01 [aaa] A | T | ~short ~cozy', '@ 2026-01-02 aaa ~new -~long']);
    expect(s.diagnostics.map((d) => [d.line, d.code])).toEqual([
      [1, 'W_RESERVED_MOOD'],
      [2, 'W_RESERVED_MOOD'],
      [2, 'W_RESERVED_MOOD'],
    ]);
    expect(book(s, 'aaa')).toMatchObject({ moods: ['cozy'], suppressedMoods: [] });
  });
  it('round-trips moods and removals in canonical order', () => {
    for (const line of ['+ 2026-01-01 [aaa] A | T | 100p #x ~cozy ~light', '@ 2026-01-02 aaa #y ~slow -~cozy -~tense']) {
      const e = parseLine(line, 1).event!;
      expect(formatLine(e)).toBe(line);
    }
  });
});

describe('moods.txt (SPEC 11.2)', () => {
  it('parses pairs, implications, preset headers and preset lines', () => {
    const r = moods(['; comment', 'pair: cozy tense', 'pair: ~fast ~slow', '#poetry, #zen => ~reflective ~slow', '[cozy-evening]', 'prefer: ~light cozy short', 'avoid: ~dense ~tense', ''].join('\n'));
    expect(r.diagnostics).toEqual([]);
    expect(r.config.pairs).toEqual([
      ['cozy', 'tense'],
      ['fast', 'slow'],
    ]);
    expect(r.config.rules).toMatchObject([{ line: 4, moods: ['reflective', 'slow'], text: '#poetry, #zen' }]);
    expect(r.config.presets).toEqual([{ name: 'cozy-evening', line: 5, prefer: ['light', 'cozy', 'short'], avoid: ['dense', 'tense'] }]);
  });
  it('without moods.txt the defaults are the two built-in pairs', () => {
    expect(defaultMoodConfig()).toEqual({ pairs: [['light', 'dense'], ['escape', 'reflective']], rules: [], presets: [] });
    expect(st([]).moods.pairs).toEqual([['light', 'dense'], ['escape', 'reflective']]);
  });
  it('E_MOODS_SYNTAX: a line of no known form', () => {
    expect(codes('hello world')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('pair: a b c')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('pair: Cozy tense')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('#x => cozy')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('#x => ~short')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('#x =>')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('prefer: ~cozy')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('[Bad Name]')).toEqual([[1, 'E_MOODS_SYNTAX']]);
    expect(codes('[ok-name]\nprefer: ~Cozy')).toEqual([[2, 'E_MOODS_SYNTAX']]);
    expect(codes('[ok-name]\nprefer:')).toEqual([[2, 'E_MOODS_SYNTAX']]);
  });
  it('E_MOODS_PAIR: a mood in two pairs, a pair with itself, or a derived term', () => {
    expect(codes('pair: cozy tense\npair: cozy grim')).toEqual([[2, 'E_MOODS_PAIR']]);
    expect(codes('pair: cozy cozy')).toEqual([[1, 'E_MOODS_PAIR']]);
    expect(codes('pair: short slow')).toEqual([[1, 'E_MOODS_PAIR']]);
    expect(moods('pair: cozy tense\npair: cozy grim').config.pairs).toEqual([['cozy', 'tense']]);
  });
  it('E_MOODS_CONDITION: malformed condition, or a condition on moods', () => {
    expect(codes('pages=3 => ~cozy')).toEqual([[1, 'E_MOODS_CONDITION']]);
    expect(codes('~light => ~cozy')).toEqual([[1, 'E_MOODS_CONDITION']]);
    expect(codes(' => ~cozy')).toEqual([[1, 'E_MOODS_CONDITION']]);
  });
  it('E_DUPLICATE_PRESET: two presets with the same name; the second is skipped', () => {
    const r = moods('[calm]\nprefer: ~cozy\n[calm]\nprefer: ~tense');
    expect(r.diagnostics.map((d) => [d.line, d.code])).toEqual([[3, 'E_DUPLICATE_PRESET']]);
    expect(r.config.presets).toEqual([{ name: 'calm', line: 1, prefer: ['cozy'], avoid: [] }]);
  });
  it('W_IMPLIED_CONFLICT: two rules give a book both sides of a pair, once per pair of rules', () => {
    const config = moods('pair: light dense\n#a => ~light\n#b => ~dense\n#c => ~light ~dense').config;
    const s = st(['+ [aaa] A | T | #a #b', '+ [bbb] A | U | #a #b', '+ [ccc] A | V | #c'], config);
    expect(checkMoods(s, config).map((d) => [d.line, d.code])).toEqual([
      [3, 'W_IMPLIED_CONFLICT'],
      [4, 'W_IMPLIED_CONFLICT'],
    ]);
    // No book matches both rules: nothing to report.
    expect(checkMoods(st(['+ [aaa] A | T | #a'], config), config)).toEqual([]);
  });
  it('W_PRESET_SHADOWS_MOOD: a preset named like a mood word in use', () => {
    const config = moods('pair: cozy tense\n[cozy]\nprefer: ~light\n[calm]\nprefer: ~quiet').config;
    const s = st(['+ [aaa] A | T | ~calm'], config);
    expect(checkMoods(s, config).map((d) => [d.line, d.code])).toEqual([
      [2, 'W_PRESET_SHADOWS_MOOD'],
      [4, 'W_PRESET_SHADOWS_MOOD'],
    ]);
  });
  it('examples/moods.txt parses without errors and checks without warnings on the example file', () => {
    const r = parseMoods(readFileSync(resolve(here, '../../../examples/moods.txt'), 'utf8'));
    expect(r.diagnostics).toEqual([]);
    expect(r.config.pairs.length).toBe(11);
    const s = load(readFileSync(resolve(here, '../../../examples/tsundoku.txt'), 'utf8'), ASOF, r.config);
    expect(s.diagnostics).toEqual([]);
    expect(checkMoods(s, r.config)).toEqual([]);
  });
});

describe('effective moods (SPEC 11.3)', () => {
  const config = moods(['pair: light dense', 'pair: cozy tense', '#fantasy => ~cozy ~immersive', '#horror => ~tense', '#big => ~dense', 'lang:it => ~light'].join('\n')).config;
  it('1-2. manual moods first, then implied ones with the line of their rule', () => {
    const s = st(['+ [aaa] A | T | #fantasy ~quiet'], config);
    expect(book(s, 'aaa').effectiveMoods).toEqual([
      { mood: 'quiet', source: 'manual' },
      { mood: 'cozy', source: 3 },
      { mood: 'immersive', source: 3 },
    ]);
  });
  it('2. rules see attributes, never moods, and missing data does not match', () => {
    const s = st(['+ [aaa] A | T | #big', '+ [bbb] A | U | ~light'], config);
    expect(eff(s, 'aaa')).toEqual(['dense']);
    // lang:it on a book with no language: no match.
    expect(eff(s, 'bbb')).toEqual(['light']);
  });
  it('3. suppressed moods are dropped', () => {
    const s = st(['+ [aaa] A | T | #fantasy', '@ 2026-01-02 aaa -~cozy'], config);
    expect(eff(s, 'aaa')).toEqual(['immersive']);
    expect(explainMoods(book(s, 'aaa'), config).dropped).toEqual([{ mood: 'cozy', line: 3, reason: 'suppressed' }]);
  });
  it('4. a manual mood always wins over its implied opposite', () => {
    const s = st(['+ [aaa] A | T | #fantasy ~tense'], config);
    expect(eff(s, 'aaa')).toEqual(['tense', 'immersive']);
    expect(explainMoods(book(s, 'aaa'), config).dropped).toEqual([{ mood: 'cozy', line: 3, reason: 'manual-opposite' }]);
  });
  it('5. two implied moods of the same pair cancel out', () => {
    const s = st(['+ [aaa] A | T | #fantasy #horror'], config);
    expect(eff(s, 'aaa')).toEqual(['immersive']);
    expect(explainMoods(book(s, 'aaa'), config).dropped.map((d) => [d.mood, d.reason])).toEqual([
      ['cozy', 'conflict'],
      ['tense', 'conflict'],
    ]);
  });
  it('an implied mood that is also manual counts as manual', () => {
    expect(book(st(['+ [aaa] A | T | #fantasy ~cozy'], config), 'aaa').effectiveMoods[0]).toEqual({ mood: 'cozy', source: 'manual' });
  });
  it('the ~word filter uses effective moods; paired moods are neutral without data, unpaired ones are membership', () => {
    const s = st(['+ [aaa] A | T | 100p #fantasy', '+ [bbb] A | U | 100p #horror', '+ [ccc] A | V | 100p'], config);
    expect(ids(s, recipe('filter: ~cozy'))).toEqual(['aaa', 'ccc']);
    expect(ids(s, recipe('filter: ~immersive'))).toEqual(['aaa']);
    expect(ids(s, recipe('filter: !~immersive'))).toEqual(['bbb', 'ccc']);
  });
  it('moodUsage counts manual and implied books per mood', () => {
    const s = st(['+ [aaa] A | T | #fantasy', '+ [bbb] A | U | ~cozy'], config);
    expect(moodUsage(s).find((u) => u.mood === 'cozy')).toEqual({ mood: 'cozy', manual: 1, implied: 1 });
    expect(moodUsage(s).find((u) => u.mood === 'tense')).toEqual({ mood: 'tense', manual: 0, implied: 0 });
  });
  it('tryMoodRule reports matches and changes without touching the state', () => {
    const s = st(['+ [aaa] A | T | #fantasy', '+ [bbb] A | U | #horror', '+ [ccc] A | V | #essay'], config);
    const parsed = parseMoodRule('#fantasy, #horror => ~tense ~dark');
    if (!('rule' in parsed)) throw new Error('rule expected');
    const t = tryMoodRule(s, parsed.rule);
    expect(t.matched).toBe(2);
    expect(t.changes).toEqual([
      { id: 'aaa', added: ['dark'], removed: ['cozy'] },
      { id: 'bbb', added: ['dark'], removed: [] },
    ]);
    expect(eff(s, 'aaa')).toEqual(['cozy', 'immersive']);
  });
});

describe('mood at generation time (SPEC 11.4)', () => {
  const config = moods(['pair: light dense', 'pair: cozy tense', '[evening]', 'prefer: ~cozy short', 'avoid: ~dense', '[short]', 'prefer: ~light'].join('\n')).config;
  const s = st(
    [
      '+ 2026-01-01 [cozy] A | Cozy | 100p ~cozy',
      '+ 2026-01-02 [tense] B | Tense | 100p ~tense ~dense',
      '+ 2026-01-03 [plain] C | Plain | 500p',
      '+ 2026-01-04 [quiet] D | Quiet | 500p ~quiet',
    ],
    config,
  );
  const scores = (mood: string[]) => Object.fromEntries(generate(s, recipe(''), { kind: 'path', mood }).queue.map((q) => [q.id, q.score]));
  it('a paired mood word raises matches and lowers opposites; no data stays at 1', () => {
    expect(scores(['cozy'])).toEqual({ cozy: 2, tense: 0.5, plain: 1, quiet: 1 });
  });
  it('a mood without a pair raises matches and lowers nothing', () => {
    expect(scores(['quiet'])).toEqual({ cozy: 1, tense: 1, plain: 1, quiet: 2 });
  });
  it('a preset applies prefer and avoid terms without opposites', () => {
    const r = generate(s, recipe(''), { kind: 'path', mood: ['evening'] }).queue;
    expect(Object.fromEntries(r.map((q) => [q.id, q.score]))).toEqual({ cozy: 4, tense: 1, plain: 1, quiet: 1 });
    expect(r.find((q) => q.id === 'tense')!.factors).toEqual({ 'mood:evening:short': 2, 'mood:evening:-dense': 0.5 });
  });
  it('resolves a preset before a derived term, and ~word always as a mood word', () => {
    expect(resolveMoodTerm('short', config)).toMatchObject({ kind: 'preset' });
    expect(resolveMoodTerm('long', config)).toEqual({ kind: 'derived', term: 'long' });
    expect(resolveMoodTerm('cozy', config)).toEqual({ kind: 'mood', mood: 'cozy' });
    expect(resolveMoodTerm('~evening', config)).toEqual({ kind: 'mood', mood: 'evening' });
    expect(resolveMoodTerm('#scifi', config)).toBeNull();
    expect(resolveMoodTerm('~short', config)).toBeNull();
  });
  it('several terms combine by multiplication', () => {
    expect(scores(['cozy', 'long'])).toEqual({ cozy: 1, tense: 0.25, plain: 2, quiet: 2 });
  });
  it('with the default pairs, mood output is the same as before moods.txt', () => {
    const d = st(['+ 2026-01-01 [lll] A | L | 100p ~light ~escape', '+ 2026-01-02 [ddd] B | D | 400p ~dense']);
    const q = generate(d, recipe(''), { kind: 'path', mood: ['light', 'short', 'escape'] }).queue;
    expect(q.map((x) => [x.id, x.score, x.factors])).toEqual([
      ['lll', 8, { 'mood:light': 2, 'mood:short': 2, 'mood:escape': 2 }],
      ['ddd', 0.25, { 'mood:light': 0.5, 'mood:short': 0.5 }],
    ]);
  });
});

describe('prefer and avoid (SPEC 11.5)', () => {
  const s = st(['+ 2026-01-01 [jpn] A | J | 100p ja #japanese', '+ 2026-01-02 [ita] B | I | 100p it ~dense', '+ 2026-01-03 [unk] C | U | 100p']);
  it('recipe directives raise and lower matching books, once per line, and never exclude', () => {
    const r = recipe('prefer: #japanese\navoid: lang:it, ~dense');
    const q = generate(s, r, { kind: 'path' }).queue;
    expect(q.map((x) => [x.id, x.score])).toEqual([
      ['jpn', 2],
      ['unk', 1],
      ['ita', 0.5],
    ]);
    expect(q[0]!.factors).toEqual({ 'prefer:#japanese': 2 });
    expect(q[2]!.factors).toEqual({ 'avoid:lang:it, ~dense': 0.5 });
  });
  it('missing data does not match: a book without language is not avoided by lang:it', () => {
    expect(generate(s, recipe('avoid: lang:it'), { kind: 'path' }).queue.find((q) => q.id === 'unk')!.score).toBe(1);
  });
  it('options add lines to the recipe ones', () => {
    const r = recipe('prefer: #japanese');
    const q = generate(s, r, { kind: 'path', prefer: [[{ negate: false, kind: 'tag', value: 'japanese' }]], avoid: [[{ negate: false, kind: 'lang', value: 'it' }]] }).queue;
    expect(q.map((x) => [x.id, x.score])).toEqual([
      ['jpn', 4],
      ['unk', 1],
      ['ita', 0.5],
    ]);
  });
  it('malformed prefer or avoid lines are E_RECIPE_CONDITION', () => {
    const r = parseRecipes('[rec]\nmode: weighted\nprefer: pages=3\navoid: ~short');
    expect(r.diagnostics.map((d) => [d.line, d.code])).toEqual([
      [3, 'E_RECIPE_CONDITION'],
      [4, 'E_RECIPE_CONDITION'],
    ]);
  });
});
