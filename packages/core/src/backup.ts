import { parse } from './parser.js';
import { derive } from './state.js';
import { parseRecipes } from './recipes.js';
import { checkMoods, parseMoods } from './moods.js';

export interface LibraryFiles {
  tsundoku: string;
  recipes: string | null;
  moods: string | null;
}

// Whitelist fields even when the caller passes a snapshot with connection metadata.
export function encodeBackup({ tsundoku, recipes, moods }: LibraryFiles): string {
  if (!validText(tsundoku) || (recipes !== null && !validText(recipes)) || (moods !== null && !validText(moods)))
    throw Error('The library contains invalid text.');
  return JSON.stringify({ format: 'tsundoku-backup', version: 1, tsundoku, recipes, moods }, null, 2) + '\n';
}

function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\u0000\uD800-\uDFFF]/u.test(value);
}

export function decodeBackup(text: string): LibraryFiles {
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('Invalid or incomplete backup JSON.');
  }
  if (data?.format !== 'tsundoku-backup') throw Error('Choose a Tsundoku backup, not a JSON export.');
  if (data.version !== 1) throw Error('Unsupported backup version.');
  if (Object.keys(data).length !== 5 || !validText(data.tsundoku) ||
      !(data.recipes === null || validText(data.recipes)) || !(data.moods === null || validText(data.moods)))
    throw Error('Invalid backup fields. Check the original file.');
  return { tsundoku: data.tsundoku, recipes: data.recipes, moods: data.moods };
}

/** Replay from source text for both the browser and the CLI restore preview. */
export function replayLibrary(files: LibraryFiles, asOf: string) {
  const parsed = parse(files.tsundoku);
  const moods = files.moods !== null ? parseMoods(files.moods) : undefined;
  const state = derive(parsed, asOf, moods?.config);
  const recipes = files.recipes !== null ? parseRecipes(files.recipes) : undefined;
  const problems = [
    ...state.diagnostics.map(diagnostic => ({ file: 'tsundoku.txt', diagnostic })),
    ...(recipes?.diagnostics ?? []).map(diagnostic => ({ file: 'recipes.txt', diagnostic })),
    ...(moods ? [...moods.diagnostics, ...checkMoods(state, moods.config)] : []).map(diagnostic => ({ file: 'moods.txt', diagnostic })),
  ];
  return { state, events: parsed.events, recipes, moods, problems };
}
