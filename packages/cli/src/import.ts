import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importGoodreads, SHELF_ACTIONS, type Diagnostic, type ShelfAction, type State } from '@zeruhur/tsundoku-core';
import { CliError, type Ctx } from './cli.js';

export interface ImportHooks {
  out: (s: string) => void;
  err: (s: string) => void;
  loadState: () => { text: string; state: State };
  append: (lines: string[]) => { warnings: Diagnostic[] };
}

/** Reads a JSON object mapping shelf names to actions, for example `{"on-hold": "to-read"}`. */
function readShelves(path: string): Record<string, ShelfAction> {
  if (!existsSync(path)) throw new CliError(`shelves file not found: ${path}`);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new CliError(`shelves file is not valid JSON: ${path}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new CliError('shelves file must be a JSON object of "shelf": "action"');
  const out: Record<string, ShelfAction> = {};
  for (const [shelf, action] of Object.entries(data)) {
    if (!SHELF_ACTIONS.includes(action as ShelfAction)) throw new CliError(`unknown action "${String(action)}" for shelf "${shelf}" (${SHELF_ACTIONS.join(', ')})`);
    out[shelf] = action as ShelfAction;
  }
  return out;
}

export async function runImport(ctx: Ctx, file: string, hooks: ImportHooks): Promise<number> {
  if (!existsSync(file)) throw new CliError(`file not found: ${file}`);
  const csv = readFileSync(file, 'utf8');
  const { state } = hooks.loadState();
  const shelvesPath = ctx.values.shelves as string | undefined;
  const shelves = shelvesPath ? readShelves(resolve(ctx.io.cwd, shelvesPath)) : undefined;
  const result = importGoodreads(csv, state, { importDate: ctx.date, ...(shelves ? { shelves } : {}), seriesFromVolume: Boolean(ctx.values['series-from-volume']) });
  const s = result.summary;
  const dryRun = Boolean(ctx.values['dry-run']);

  if (ctx.json) {
    let written = false;
    if (!dryRun && result.lines.length > 0) {
      if (!ctx.values.yes) throw new CliError('use --yes to write with --json, or --dry-run to preview');
      hooks.append(['', ...result.lines]);
      written = true;
    }
    hooks.out(JSON.stringify({ lines: result.lines, summary: s, written }, null, 2));
    return 0;
  }

  if (result.lines.length > 0) {
    hooks.out('Preview:');
    for (const l of result.lines) hooks.out(`  ${l}`);
    hooks.out('');
  }
  hooks.out(`rows: ${s.rows}, added: ${s.added}, merged: ${s.merged}, skipped: ${s.skipped}, doubtful: ${s.doubtful.length}, lines: ${s.lines}`);
  const byShelf = Object.entries(s.skippedByShelf);
  if (byShelf.length > 0) hooks.out(`skipped shelves: ${byShelf.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const d of s.doubtful) hooks.out(`doubtful, record ${d.row} (${d.title}): ${d.reason}`);
  for (const w of s.warnings) hooks.err(`warning: ${w}`);

  if (dryRun || result.lines.length === 0) {
    if (result.lines.length === 0) hooks.out('nothing to add');
    return 0;
  }
  if (!ctx.values.yes) {
    if (!ctx.io.prompt) throw new CliError('not written: use --yes to write without a prompt, or --dry-run to preview');
    const answer = (await ctx.io.prompt(`Append ${result.lines.length} lines to ${ctx.file}? [y/N] `)).trim().toLowerCase();
    if (answer !== 'y' && answer !== 'yes') {
      hooks.out('not written');
      return 0;
    }
  }
  const { warnings } = hooks.append(['', ...result.lines]);
  for (const w of warnings) hooks.err(`warning ${w.code}: line ${w.line}: ${w.message}`);
  hooks.out(`appended ${result.lines.length} lines to ${ctx.file}`);
  return 0;
}
