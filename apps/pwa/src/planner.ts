import {
  addMonths,
  addDays,
  findList,
  findRecipe,
  generate,
  listRecipe,
  withListFilter,
  parseFilterLine,
  reviewPlan,
  seasonBudget,
  type GenerateOptions,
  type Recipe,
  type RecipeSet,
  type State,
} from '@zeruhur/tsundoku-core';
import { move } from './actions';

export type PlanKind = 'path' | 'season';
export type PlanOrder = 'recipe' | 'year' | 'pages' | 'manual';
export function settings(kind: PlanKind = 'path', list = '') {
  return {
    kind,
    list,
    recipe: '',
    filter: '',
    order: 'recipe' as PlanOrder,
    months: 3,
    pace: '',
    reserve: '',
    limit: '',
    seed: '',
    soft: {} as Pick<GenerateOptions, 'mood' | 'prefer' | 'avoid'>,
  };
}
export type PlanSettings = ReturnType<typeof settings>;
export function scopedRecipe(state: State, recipes: RecipeSet | undefined, config: PlanSettings): Recipe {
  const { list, recipe, order, filter } = config;
  if (list && !findList(state, list)) throw Error('This list no longer exists.');
  const base = !recipe && list ? listRecipe(list) : findRecipe(recipes, recipe || 'default');
  if (!base) throw Error('This recipe no longer exists.');
  const r = list ? withListFilter(base, list) : { ...base };
  if (filter.trim()) {
    const conditions = parseFilterLine(filter);
    if (!conditions) throw Error('Check the filter. Try #fiction or pages<300.');
    r.filters = [...r.filters, conditions];
  }
  if (order !== 'recipe') {
    r.mode = 'ordered';
    r.order =
      order === 'manual' ? (list ? { kind: 'list', list } : { kind: 'key', key: 'added' }) : { kind: 'key', key: order };
  }
  return r;
}
export function budgetOptions(config: PlanSettings) {
  const { months, pace, reserve } = config;
  if (!Number.isInteger(months) || months < 1 || months > 12) throw Error('Choose a duration of 1 to 12 months.');
  return { months, reservePages: Number(reserve), ...(pace.trim() ? { paceOverride: Number(pace) } : {}) };
}
export function listNext(state: State, id: string) {
  return generate(state, scopedRecipe(state, undefined, settings('path', id)), { kind: 'next' });
}

export class Draft {
  pins = new Set<string>();
  title = '';
  note = '';
  summary = false;
  busy = false;
  error = '';
  constructor(
    readonly config: PlanSettings,
    public ids: string[],
    readonly warnings: string[],
    readonly start: string,
  ) {}
  toggle(id: string) {
    if (this.pins.has(id)) this.pins.delete(id);
    else this.pins.add(id);
  }
  reorder(from: number, to: number) {
    if (from < 0 || to < 0 || from >= this.ids.length || to >= this.ids.length) return;
    this.ids = move(this.ids, from, to);
  }
  replace(index: number, id: string) {
    const old = this.ids[index];
    if (!old || this.pins.has(old) || this.ids.includes(id)) return;
    this.ids[index] = id;
  }
  remove(index: number) {
    const old = this.ids[index];
    if (old && !this.pins.has(old)) this.ids.splice(index, 1);
  }
  append(id: string) {
    if (!this.ids.includes(id)) this.ids.push(id);
  }
  review(state: State, recipes?: RecipeSet) {
    const r = scopedRecipe(state, recipes, this.config);
    const review = reviewPlan(state, r, this.ids);
    const budget = this.config.kind === 'season' ? seasonBudget(state, budgetOptions(this.config)) : null;
    return {
      ...review,
      budget,
      remaining: budget ? budget.target - review.pages : null,
      end: addDays(addMonths(this.start, this.config.months), -1),
    };
  }
}

export function preview(state: State, recipes: RecipeSet | undefined, input: PlanSettings) {
  const config = { ...input };
  const recipe = scopedRecipe(state, recipes, config);
  const result = generate(state, recipe, {
    kind: config.kind,
    ...config.soft,
    ...(config.kind === 'season' ? budgetOptions(config) : {}),
    ...(config.seed ? { seed: config.seed } : {}),
  });
  const limit = config.kind === 'path' && config.limit ? Number(config.limit) : Infinity;
  if (config.kind === 'path' && config.limit && (!Number.isSafeInteger(limit) || limit < 1))
    throw Error('Enter a positive number of books.');
  const ids = [...new Set(result.queue.map((q) => q.id))].slice(0, limit);
  return new Draft(
    config,
    ids,
    [
      ...result.warnings,
      ...result.droppedRules
        .filter((d) => d.position <= ids.length)
        .map((d) => 'Initial preview relaxed a rule at position ' + d.position + ': ' + d.rule),
    ],
    state.asOf,
  );
}

export class Planner {
  form = settings();
  draft: Draft | null = null;
  reset() {
    this.form = settings();
    this.draft = null;
  }
}
