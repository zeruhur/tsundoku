import {
  appendText,
  derive,
  parse,
  parseMoods,
  parseRecipes,
  checkMoods,
  type Diagnostic,
  type Event,
  type MoodsParseResult,
  type RecipeSet,
  type State,
} from '@zeruhur/tsundoku-core';
import type { Snapshot } from './data';

/** Everything the screens read, derived from one snapshot. */
export interface Model {
  snapshot: Snapshot;
  asOf: string;
  /** `tsundoku.txt` as the screens see it: the snapshot plus the lines still waiting to be sent. */
  text: string;
  /** Lines waiting in the outbox. */
  pending: string[];
  state: State;
  /** Every event of tsundoku.txt, for the Log. */
  events: Event[];
  recipes?: RecipeSet;
  moods?: MoodsParseResult;
  /** Diagnostics of all three files, with the file name. */
  problems: { file: string; diagnostic: Diagnostic }[];
}

export function buildModel(snapshot: Snapshot, asOf: string, pending: string[] = []): Model {
  const text = appendText(snapshot.tsundoku, pending);
  const parsed = parse(text);
  const moods = snapshot.moods !== null ? parseMoods(snapshot.moods) : undefined;
  const state = derive(parsed, asOf, moods?.config);
  const recipes = snapshot.recipes !== null ? parseRecipes(snapshot.recipes) : undefined;
  const problems: Model['problems'] = [
    ...state.diagnostics.map((d) => ({ file: 'tsundoku.txt', diagnostic: d })),
    ...(recipes?.diagnostics ?? []).map((d) => ({ file: 'recipes.txt', diagnostic: d })),
    ...(moods ? [...moods.diagnostics, ...checkMoods(state, moods.config)] : []).map((d) => ({ file: 'moods.txt', diagnostic: d })),
  ];
  const model: Model = { snapshot, asOf, text, pending, state, events: parsed.events, problems };
  if (recipes) model.recipes = recipes;
  if (moods) model.moods = moods;
  return model;
}

/** Today as YYYY-MM-DD in local time: the reference date of the screens. */
export function todayLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
