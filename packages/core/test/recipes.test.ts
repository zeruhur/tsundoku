import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, evalCondition, findRecipe, load, parseCondition, parseRecipes, passesFilters, type Book } from '../src/index.js';
import { readExample } from './helpers.js';

function codes(text: string) {
  return parseRecipes(text).diagnostics.map((d) => [d.line, d.code]);
}

describe('recipe parser', () => {
  it('parses examples/recipes.txt with no diagnostics', () => {
    const set = parseRecipes(readExample('recipes.txt'));
    expect(set.diagnostics).toEqual([]);
    expect(set.recipes.map((r) => r.name)).toEqual(['clear-the-pile', 'slow-winter', 'le-guin-path']);
    const cp = set.recipes[0]!;
    expect(cp.mode).toBe('drawn');
    expect(cp.weights).toEqual([
      { name: 'age', factor: 2 },
      { name: 'recent-author', factor: 0.5, duration: { n: 12, unit: 'm' } },
    ]);
    expect(cp.sequence.map((s) => s.text)).toEqual(['no-consecutive #history', 'alternate language']);
    const sw = set.recipes[1]!;
    expect(sw.filters).toHaveLength(2);
    expect(sw.filters[1]).toHaveLength(2);
    expect(sw.rereads).toEqual({ kind: 'quota', n: 1, m: 4 });
    expect(set.recipes[2]!.order).toEqual({ kind: 'key', key: 'year' });
  });

  it('builds the default recipe', () => {
    expect(DEFAULT_RECIPE).toMatchObject({ name: 'default', mode: 'weighted', rereads: { kind: 'exclude' } });
    expect(DEFAULT_RECIPE.weights.map((w) => w.name)).toEqual(['loan-due', 'recent-author', 'recent-abandon', 'status']);
    expect(findRecipe(undefined)).toBe(DEFAULT_RECIPE);
    expect(findRecipe(parseRecipes(''), 'nope')).toBeUndefined();
  });

  it('parses every directive form', () => {
    const set = parseRecipes(`[rec1] ; comment
mode: ordered
order: manual abc def
weight: loan-due x2.5 2w
weight: reread
sequence: every 3 #essay
sequence: alternate status
sequence: no-consecutive !lang:it
filter: author:"Le Guin, Ursula", pages<100, added>2024-01-01, added<2025-01-01, reread, ?, loan, wanted
rereads: allow

[rec2]
mode: drawn
seed: hello world`);
    expect(set.diagnostics).toEqual([]);
    const [r1, r2] = set.recipes;
    expect(r1!.order).toEqual({ kind: 'manual', ids: ['abc', 'def'] });
    expect(r1!.weights[0]).toEqual({ name: 'loan-due', factor: 2.5, duration: { n: 2, unit: 'w' } });
    expect(r1!.filters[0]!.map((c) => c.kind)).toEqual(['author', 'pages', 'added', 'added', 'reread', 'status', 'status', 'status']);
    expect(r1!.filters[0]![0]).toEqual({ negate: false, kind: 'author', value: 'Le Guin, Ursula' });
    expect(r1!.rereads).toEqual({ kind: 'allow' });
    expect(r2!.seed).toBe('hello world');
  });

  it('reports recipe errors with line numbers', () => {
    expect(codes('mode: weighted')).toEqual([[1, 'E_RECIPE_SYNTAX']]);
    expect(codes('[Bad Name]\nmode: weighted')).toEqual([[1, 'E_RECIPE_SYNTAX']]);
    expect(codes('[rec]\nmode: weighted\n[rec]\nmode: drawn')).toEqual([[3, 'E_DUPLICATE_RECIPE']]);
    expect(codes('[rec]\nfilter: owned')).toEqual([[1, 'E_RECIPE_MODE']]);
    expect(codes('[rec]\nmode: random')).toEqual([[1, 'E_RECIPE_MODE'], [2, 'E_RECIPE_MODE']]);
    expect(codes('[rec]\nmode: weighted\ncolor: blue')).toEqual([[3, 'E_RECIPE_DIRECTIVE']]);
    expect(codes('[rec]\nmode: weighted\nweight: speed')).toEqual([[3, 'E_RECIPE_WEIGHT']]);
    expect(codes('[rec]\nmode: weighted\nweight: age y2')).toEqual([[3, 'E_RECIPE_WEIGHT']]);
    expect(codes('[rec]\nmode: weighted\nfilter: pages=3')).toEqual([[3, 'E_RECIPE_CONDITION']]);
    expect(codes('[rec]\nmode: weighted\nfilter: ~heavy')).toEqual([[3, 'E_RECIPE_CONDITION']]);
    expect(codes('[rec]\nmode: weighted\nsequence: alternate mood')).toEqual([[3, 'E_RECIPE_SEQUENCE']]);
    expect(codes('[rec]\nmode: ordered\norder: color')).toEqual([[3, 'E_RECIPE_ORDER']]);
    expect(codes('[rec]\nmode: weighted\nrereads: quota 5/2')).toEqual([[3, 'E_RECIPE_REREADS']]);
    expect(codes('[rec]\nmode: weighted\norder: year\nseed: x')).toEqual([[3, 'W_RECIPE_IGNORED'], [4, 'W_RECIPE_IGNORED']]);
    expect(codes('just text')).toEqual([[1, 'E_RECIPE_SYNTAX']]);
  });
});

describe('filter conditions', () => {
  const s = load(
    [
      '+ 2024-01-01 [full] Ursula K. Le Guin | Full | 320p en owned #essay ~dense ~reflective',
      '+ [bare] Someone | Bare',
      '+ 2025-01-01 [loaned] X | Y | loan:lib',
      '> 2025-02-01 full',
      '= 2025-02-10 full',
      '^ 2025-03-01 full',
    ].join('\n'),
    '2026-12-02',
  );
  const full = s.books[0]!;
  const bare = s.books[1]!;
  const ev = (c: string, b: Book) => evalCondition(parseCondition(c)!, b);

  it('evaluates each condition, with null for missing data', () => {
    expect(ev('#essay', full)).toBe(true);
    expect(ev('#ESSAY', full)).toBe(true);
    expect(ev('#essay', bare)).toBe(false);
    expect(ev('~dense', full)).toBe(true);
    expect(ev('~light', full)).toBe(false);
    expect(ev('~light', bare)).toBeNull();
    expect(ev('owned', full)).toBe(true);
    expect(ev('loan', s.books[2]!)).toBe(true);
    expect(ev('owned', bare)).toBeNull();
    expect(ev('?', bare)).toBe(true);
    expect(ev('lang:en', full)).toBe(true);
    expect(ev('lang:it', bare)).toBeNull();
    expect(ev('author:"le guin"', full)).toBe(true);
    expect(ev('author:Guin', full)).toBe(true);
    expect(ev('author:Calvino', full)).toBe(false);
    expect(ev('pages>300', full)).toBe(true);
    expect(ev('pages<300', full)).toBe(false);
    expect(ev('pages<300', bare)).toBeNull();
    expect(ev('added<2024-06-01', full)).toBe(true);
    expect(ev('added>2024-06-01', full)).toBe(false);
    expect(ev('added>2024-06-01', bare)).toBeNull();
    expect(ev('reread', full)).toBe(true);
    expect(ev('reread', bare)).toBe(false);
    expect(ev('!reread', bare)).toBe(true);
    expect(ev('!pages<300', bare)).toBeNull();
  });

  it('combines lines with AND and conditions with OR; missing data never excludes', () => {
    const r = parseRecipes('[rec]\nmode: weighted\nfilter: #essay, #novel\nfilter: pages>100').recipes[0]!;
    expect(passesFilters(r, full)).toBe(true);
    expect(passesFilters(r, bare)).toBe(false);
    const r2 = parseRecipes('[rec]\nmode: weighted\nfilter: pages>1000').recipes[0]!;
    expect(passesFilters(r2, full)).toBe(false);
    expect(passesFilters(r2, bare)).toBe(true);
  });
});
