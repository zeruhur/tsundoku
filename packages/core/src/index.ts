export * from './types.js';
export * from './config.js';
export * from './dates.js';
export * from './ids.js';
export * from './tokens.js';
export * from './parser.js';
export * from './writer.js';
export * from './state.js';

import { parse as parseText } from './parser.js';
import { derive as deriveState } from './state.js';
import type { MoodConfig, State } from './types.js';

/** Parses and derives in one step. `moods` is the parsed `moods.txt`, if any (SPEC 11). */
export function load(text: string, asOf: string, moods?: MoodConfig): State {
  return deriveState(parseText(text), asOf, moods);
}
export * from './prng.js';
export * from './recipes.js';
export * from './engine.js';
export * from './stats.js';
export * from './csv.js';
export * from './import/common.js';
export * from './import/goodreads.js';
export * from './import/csvgeneric.js';
export * from './import/local.js';
export * from './import/kindle.js';
export * from './languages.js';
export * from './stats2.js';
export * from './series.js';
export * from './book.js';
export * from './moods.js';
export * from './append.js';
export * from './dupes.js';
export * from './goals.js';
export * from './export.js';
export * from './rediscover.js';
export * from './backup.js';
