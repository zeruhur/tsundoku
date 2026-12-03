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
import type { State } from './types.js';

/** Parses and derives in one step. */
export function load(text: string, asOf: string): State {
  return deriveState(parseText(text), asOf);
}
export * from './prng.js';
export * from './recipes.js';
export * from './engine.js';
export * from './stats.js';
export * from './csv.js';
export * from './import/goodreads.js';
export * from './stats2.js';
export * from './series.js';
