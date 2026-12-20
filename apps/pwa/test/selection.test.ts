import { describe, expect, it } from 'vitest';
import { findRecipe, generate, load, parseRecipes } from '@zeruhur/tsundoku-core';
import { Selection, explain, similar, forgetPreferences } from '../src/selection';

const asOf = '2026-12-20';
const text = [
  '+ [xaa] One | A | 500p #forest ~light',
  '+ [xbb] Two | B | 100p #city',
  '+ [xcc] Three | C | 200p #city',
  '+ [xdd] Four | D | 300p #forest',
  '+ [xee] Five | E | 150p ~light',
].join('\n');
const state = load(text, asOf);
const recipe = findRecipe(undefined)!;
const options = { kind: 'next' } as const;

function setup() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
  let n = 0;
  const ui = new Selection('demo', storage, () => String(++n));
  const run = () => ui.run(state, recipe, options).queue.map((q) => q.id);
  return { ui, run, storage, data };
}

describe('Next selection session', () => {
  it('pins B, replaces A, exhausts the other slots and resets without persisting events', () => {
    const { ui, run, data } = setup();
    expect(run()).toEqual(['xaa', 'xbb', 'xcc']);
    ui.pins.add('xbb');
    ui.dismiss('xaa');
    expect(run()).toEqual(['xdd', 'xbb', 'xcc']);
    ui.dismiss();
    expect(run()).toEqual(['xee', 'xbb']);
    ui.dismiss();
    expect(run()).toEqual(['xbb']);
    ui.reset();
    expect(run()).toEqual(['xaa', 'xbb', 'xcc']);
    expect(data.size).toBe(0);
  });

  it('revalidates pins after Start and leaves season generation alone', () => {
    const { ui, run } = setup();
    run();
    ui.pins.add('xaa');
    ui.dismiss('xbb');
    expect(ui.run(state, recipe, { kind: 'season' })).toEqual(generate(state, recipe, { kind: 'season' }));
    ui.run(load(text + '\n> 2026-12-20 xaa', asOf), recipe, options);
    expect(ui.picks).not.toContain('xaa');
    expect(ui.pins.size).toBe(0);
    expect(ui.notice).toContain('xaa');
  });

  it('reuses draws, honours an explicit seed and restores the recipe after a surprise', () => {
    const { ui } = setup();
    const drawn = parseRecipes('[draw]\nmode: drawn').recipes[0]!;
    const first = ui.run(state, drawn, options);
    expect(ui.run(state, drawn, options)).toEqual(first);
    ui.draw();
    expect(ui.run(state, drawn, options).seed).not.toBe(first.seed);
    ui.round();
    expect(ui.run(state, drawn, options)).toEqual(first);
    ui.reset();
    expect(ui.run(state, { ...drawn, seed: 'fixed' }, options).seed).toBe('fixed');
  });

  it('uses tags, effective moods, page thresholds and one-round avoidance', () => {
    const { ui, run } = setup();
    const traits = similar(state.books[0]!);
    expect(traits.map((t) => t.kind)).toEqual(['tag', 'mood']);
    ui.refine(traits[0]!);
    expect(run().slice(0, 2)).toEqual(['xaa', 'xdd']);
    ui.refine(traits[0]!);
    ui.refine({ kind: 'pages', op: '<', value: 160, negate: false });
    expect(run().slice(0, 2)).toEqual(['xbb', 'xee']);
    ui.reset();
    ui.vary(state.books.slice(0, 3));
    expect(run()[0]).toBe('xee');
    ui.round();
    expect(run()[0]).toBe('xaa');
  });

  it('persists only source-specific preferences and forgets them on request', () => {
    const { ui, run, storage } = setup();
    run();
    ui.dismiss('xaa');
    ui.mood = 'light';
    ui.recipe = 'winter';
    ui.season = '6m';
    ui.remember();
    expect(new Selection('demo', storage)).toMatchObject({ recipe: 'winter', season: '6m', mood: '', dismissed: new Set() });
    expect(new Selection('other', storage).recipe).toBe('default');
    forgetPreferences(storage);
    expect(new Selection('demo', storage).recipe).toBe('default');
  });

  it('avoids invented dates and distinguishes ordered and random results', () => {
    const item = generate(state, recipe, options).queue[0]!;
    const book = state.books[0]!;
    expect(explain(item, book, 'weighted')).toBe('Matches your recipe.');
    expect(explain(item, book, 'ordered')).toBe('In recipe order.');
    expect(explain(item, book, 'drawn')).toContain('Weighted draw');
  });
});
