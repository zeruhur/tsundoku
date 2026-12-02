import { describe, expect, it } from 'vitest';
import {
  findList,
  formatLine,
  generate,
  listRecipe,
  load,
  parse,
  parseFilterLine,
  parseLine,
  parseRecipes,
  progress,
  starterFromConditions,
  starterFromRecipe,
  withListFilter,
  type State,
} from '../src/index.js';
import { readExample } from './helpers.js';

const ASOF = '2026-12-02';
const BOOKS = [
  '+ 2020-01-01 [aaa] A | One | 100p owned',
  '+ 2020-01-02 [bbb] B | Two | 200p wanted',
  '+ 2020-01-03 [ccc] C | Three | 300p loan:lib',
  '+ 2020-01-04 [ddd] D | Four',
  '& 2026-01-01 [wolves] Wolves and men | history, ethology, myth',
];
function run(lines: string[]): State {
  return load([...BOOKS, ...lines].join('\n'), ASOF);
}
const codes = (s: State) => s.diagnostics.map((d) => d.code);
const members = (s: State, id = 'wolves') => findList(s, id)!.members;

describe('syntax (SPEC 8.1)', () => {
  const ev = (l: string) => parseLine(l, 1);
  it('parses every form', () => {
    expect(ev('& 2026-12-02 [wolves] Wolves and men | history, ethology, myth').event).toEqual({
      op: '&', sub: 'new', line: 1, date: '2026-12-02', list: 'wolves', title: 'Wolves and men', note: 'history, ethology, myth',
    });
    expect(ev('& 2026-12-02 wolves + aaa bbb ccc').event).toEqual({ op: '&', sub: '+', line: 1, date: '2026-12-02', list: 'wolves', ids: ['aaa', 'bbb', 'ccc'] });
    expect(ev('& 2026-12-03 wolves - aaa | not about wolves').event).toEqual({ op: '&', sub: '-', line: 1, date: '2026-12-03', list: 'wolves', ids: ['aaa'], note: 'not about wolves' });
    expect(ev('& 2026-12-04 wolves = bbb aaa').event).toEqual({ op: '&', sub: '=', line: 1, date: '2026-12-04', list: 'wolves', ids: ['bbb', 'aaa'] });
    expect(ev('& 2026-12-05 wolves @ Wolves | new note').event).toEqual({ op: '&', sub: '@', line: 1, date: '2026-12-05', list: 'wolves', title: 'Wolves', note: 'new note' });
    expect(ev('& 2026-12-20 wolves x | enough wolves for now').event).toEqual({ op: '&', sub: 'x', line: 1, date: '2026-12-20', list: 'wolves', note: 'enough wolves for now' });
    expect(ev('& 2026-12-21 wolves ^').event).toEqual({ op: '&', sub: '^', line: 1, date: '2026-12-21', list: 'wolves' });
  });

  it('reports E_SYNTAX and E_DATE', () => {
    for (const l of [
      '&',
      '& 2026-12-02',
      '& 2026-12-02 [Wolves] Title',
      '& 2026-12-02 [wolves]',
      '& 2026-12-02 wolves',
      '& 2026-12-02 wolves +',
      '& 2026-12-02 wolves + Bad',
      '& 2026-12-02 wolves ~ aaa',
      '& 2026-12-02 wolves @',
      '& 2026-12-02 wolves x extra',
      '& 2026-12-02 wo + aaa',
    ]) {
      expect(ev(l).diagnostics.map((d) => d.code), l).toEqual(['E_SYNTAX']);
    }
    expect(ev('& 2026-02-30 wolves + aaa').diagnostics.map((d) => d.code)).toEqual(['E_DATE']);
  });

  it('writes canonical lines and round-trips (SPEC 8.5)', () => {
    for (const l of [
      '& 2026-12-02 [wolves] Wolves and men | history, ethology, myth',
      '& 2026-12-02 [wolves] Wolves and men',
      '& 2026-12-02 wolves + aaa bbb ccc',
      '& 2026-12-02 wolves - aaa | note',
      '& 2026-12-02 wolves = bbb aaa',
      '& 2026-12-02 wolves @ New title | n',
      '& 2026-12-02 wolves x | enough',
      '& 2026-12-02 wolves ^',
    ]) {
      const e = parse(l).events[0]!;
      expect(formatLine(e)).toBe(l);
      expect(parse(formatLine(e)).events[0]).toEqual(e);
    }
  });

  it('list ids live in their own namespace', () => {
    const s = load(['+ [wolves] A | Book about wolves', '& 2026-01-01 [wolves] Wolves', '& 2026-01-02 wolves + wolves'].join('\n'), ASOF);
    expect(s.diagnostics).toEqual([]);
    expect(members(s)).toEqual(['wolves']);
  });
});

describe('semantics (SPEC 8.2)', () => {
  it('creates a list', () => {
    const l = findList(run([]), 'wolves')!;
    expect(l).toEqual({ id: 'wolves', title: 'Wolves and men', note: 'history, ethology, myth', createdOn: '2026-01-01', status: 'open', members: [], line: 5 });
  });
  it('+ appends in order; a duplicate is skipped with W_LIST_DUPLICATE', () => {
    const s = run(['& 2026-01-02 wolves + aaa bbb', '& 2026-01-03 wolves + ccc aaa']);
    expect(members(s)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(s.diagnostics).toMatchObject([{ code: 'W_LIST_DUPLICATE', line: 7 }]);
  });
  it('- removes; a non-member is skipped with W_LIST_NOT_MEMBER', () => {
    const s = run(['& 2026-01-02 wolves + aaa bbb ccc', '& 2026-01-03 wolves - bbb ddd']);
    expect(members(s)).toEqual(['aaa', 'ccc']);
    expect(codes(s)).toEqual(['W_LIST_NOT_MEMBER']);
  });
  it('a partial = moves the listed ids to the front and keeps every member', () => {
    const s = run(['& 2026-01-02 wolves + aaa bbb ccc ddd', '& 2026-01-03 wolves = ccc aaa']);
    expect(members(s)).toEqual(['ccc', 'aaa', 'bbb', 'ddd']);
    expect(codes(s)).toEqual([]);
  });
  it('= with a non-member warns and does not add it', () => {
    const s = run(['& 2026-01-02 wolves + aaa bbb', '& 2026-01-03 wolves = ddd bbb']);
    expect(members(s)).toEqual(['bbb', 'aaa']);
    expect(codes(s)).toEqual(['W_LIST_NOT_MEMBER']);
  });
  it('@ replaces the title, and the note only when given', () => {
    const kept = findList(run(['& 2026-01-02 wolves @ Wolves']), 'wolves')!;
    expect(kept).toMatchObject({ title: 'Wolves', note: 'history, ethology, myth' });
    const replaced = findList(run(['& 2026-01-02 wolves @ Wolves | myth only']), 'wolves')!;
    expect(replaced).toMatchObject({ title: 'Wolves', note: 'myth only' });
  });
  it('x archives and ^ reopens; the wrong one is W_NOOP', () => {
    expect(findList(run(['& 2026-01-02 wolves x']), 'wolves')).toMatchObject({ status: 'archived', archivedOn: '2026-01-02' });
    const reopened = findList(run(['& 2026-01-02 wolves x', '& 2026-01-03 wolves ^']), 'wolves')!;
    expect(reopened.status).toBe('open');
    expect(reopened.archivedOn).toBeUndefined();
    expect(codes(run(['& 2026-01-02 wolves ^']))).toEqual(['W_NOOP']);
    expect(codes(run(['& 2026-01-02 wolves x', '& 2026-01-03 wolves x']))).toEqual(['W_NOOP']);
  });
  it('member ops on an archived list apply with W_LIST_ARCHIVED', () => {
    const s = run(['& 2026-01-02 wolves x', '& 2026-01-03 wolves + aaa']);
    expect(members(s)).toEqual(['aaa']);
    expect(codes(s)).toEqual(['W_LIST_ARCHIVED']);
  });
  it('a book removed from the pool stays in its lists', () => {
    const s = run(['& 2026-01-02 wolves + aaa', '- 2026-01-03 aaa']);
    expect(members(s)).toEqual(['aaa']);
    expect(s.books[0]).toMatchObject({ state: 'removed', lists: ['wolves'] });
  });
  it('replays by date, not file position', () => {
    const s = run(['& 2026-01-05 wolves = bbb', '& 2026-01-02 wolves + aaa bbb']);
    expect(members(s)).toEqual(['bbb', 'aaa']);
  });

  it('E_UNKNOWN_LIST, E_DUPLICATE_LIST and E_UNKNOWN_ID ignore the line', () => {
    const s = run(['& 2026-01-02 wolfs + aaa', '& 2026-01-02 [wolves] Again', '& 2026-01-03 wolves + aaa zzz']);
    expect(s.diagnostics.map((d) => [d.line, d.code])).toEqual([
      [6, 'E_UNKNOWN_LIST'],
      [7, 'E_DUPLICATE_LIST'],
      [8, 'E_UNKNOWN_ID'],
    ]);
    expect(s.diagnostics[0]!.suggestion).toBe('wolves');
    expect(members(s)).toEqual([]);
    expect(findList(s, 'wolves')!.title).toBe('Wolves and men');
  });
});

describe('progress (SPEC 8.3)', () => {
  it('le-guin in examples/tsundoku.txt', () => {
    const s = load(readExample('tsundoku.txt'), ASOF);
    const l = findList(s, 'le-guin')!;
    expect(l).toMatchObject({ title: 'Le Guin reading path', note: 'Earthsea first, then Hainish', status: 'open', members: ['earthsea', 'lefthand'] });
    expect(progress(l, s)).toEqual({
      list: 'le-guin',
      total: 2,
      done: ['earthsea'],
      reading: [],
      toRead: { owned: [], loan: ['lefthand'], wanted: [], unknown: [] },
      label: '1 / 2',
    });
  });
  it('splits done, reading and to read by status; done counts readings before the list', () => {
    const s = run(['> 2019-06-01 ddd', '= 2019-07-01 ddd', '> 2026-02-01 aaa', '& 2026-01-02 wolves + aaa bbb ccc ddd']);
    expect(progress(findList(s, 'wolves')!, s)).toMatchObject({
      done: ['ddd'],
      reading: ['aaa'],
      toRead: { owned: [], loan: ['ccc'], wanted: ['bbb'], unknown: [] },
      label: '1 / 4',
    });
  });
});

describe('engine integration (SPEC 8.4)', () => {
  const s = () => run(['& 2026-01-02 wolves + ccc aaa', '> 2026-02-01 bbb', '= 2026-02-02 bbb', '& 2026-01-03 wolves + bbb']);
  it('list:ID never treats membership as missing data', () => {
    const c = parseFilterLine('list:wolves')!;
    expect(starterFromConditions(s(), c)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(starterFromConditions(s(), parseFilterLine('!list:wolves')!)).toEqual(['ddd']);
    expect(parseFilterLine('list:Bad')).toBeNull();
  });
  it('order: list ID puts members in list order and non-members last by id', () => {
    const r = parseRecipes('[rec]\nmode: ordered\nrereads: allow\norder: list wolves').recipes[0]!;
    expect(r.order).toEqual({ kind: 'list', list: 'wolves' });
    expect(generate(s(), r, { kind: 'path' }).queue.map((q) => q.id)).toEqual(['ccc', 'aaa', 'ddd']);
    const unknown = generate(s(), { ...r, order: { kind: 'list', list: 'nope' } }, { kind: 'path' });
    expect(unknown.warnings).toHaveLength(1);
  });
  it('the built-in list recipe proposes available, unread members in list order', () => {
    const r = withListFilter(listRecipe('wolves'), 'wolves');
    expect(generate(s(), r, { kind: 'next' }).queue.map((q) => q.id)).toEqual(['ccc', 'aaa']);
  });
  it('--list adds list:ID to another recipe', () => {
    const r = withListFilter(parseRecipes('[rec]\nmode: weighted\nweight: status').recipes[0]!, 'wolves');
    expect(generate(s(), r, { kind: 'path' }).queue.map((q) => q.id)).toEqual(['ccc', 'aaa']);
  });
});

describe('starters (SPEC 8.6)', () => {
  const ex = () => load(readExample('tsundoku.txt'), ASOF);
  it('--from "#scifi" on the example file orders by year', () => {
    expect(starterFromConditions(ex(), parseFilterLine('#scifi')!)).toEqual(['dune', 'lefthand']);
  });
  it('--from matches every state except removed, missing data neutral', () => {
    const s = run(['- 2026-01-02 bbb', '> 2026-01-03 aaa']);
    expect(starterFromConditions(s, parseFilterLine('pages>150')!)).toEqual(['ccc', 'ddd']);
    expect(starterFromConditions(s, parseFilterLine('owned, wanted')!)).toEqual(['aaa', 'ddd']);
  });
  it('--from-recipe uses the recipe order or the weighted score', () => {
    const set = parseRecipes(readExample('recipes.txt'));
    expect(starterFromRecipe(ex(), set.recipes.find((r) => r.name === 'le-guin-path')!)).toEqual(['earthsea', 'lefthand']);
    const weighted = parseRecipes('[rec]\nmode: weighted\nfilter: #scifi, #fantasy\nweight: status').recipes[0]!;
    expect(starterFromRecipe(ex(), weighted)).toEqual(['dune', 'lefthand', 'earthsea', 'pratchett-good']);
  });
});
