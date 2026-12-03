import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CSV_FIELDS,
  FORMATS,
  importCsv,
  importGoodreads,
  SHELF_ACTIONS,
  type CsvField,
  type Diagnostic,
  type Format,
  type ImportResult,
  type ImportStatus,
  type ShelfAction,
  type State,
} from '@zeruhur/tsundoku-core';
import { CliError, type Ctx } from './cli.js';

export interface ImportHooks {
  out: (s: string) => void;
  err: (s: string) => void;
  loadState: () => { text: string; state: State };
  append: (lines: string[]) => { warnings: Diagnostic[] };
}

/** Reads a JSON object from an inline value or from a file. */
function readJsonObject(ctx: Ctx, value: string, what: string): Record<string, unknown> {
  const trimmed = value.trim();
  let text = trimmed;
  if (!trimmed.startsWith('{')) {
    const path = resolve(ctx.io.cwd, trimmed);
    if (!existsSync(path)) throw new CliError(`${what} file not found: ${path}`);
    text = readFileSync(path, 'utf8');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CliError(`${what} is not valid JSON`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new CliError(`${what} must be a JSON object`);
  return data as Record<string, unknown>;
}

/** Reads a JSON object mapping shelf names to actions, for example `{"on-hold": "to-read"}`. */
function readShelves(ctx: Ctx, path: string): Record<string, ShelfAction> {
  const data = readJsonObject(ctx, path, 'shelves');
  const out: Record<string, ShelfAction> = {};
  for (const [shelf, action] of Object.entries(data)) {
    if (!SHELF_ACTIONS.includes(action as ShelfAction)) throw new CliError(`unknown action "${String(action)}" for shelf "${shelf}" (${SHELF_ACTIONS.join(', ')})`);
    out[shelf] = action as ShelfAction;
  }
  return out;
}

/** `--status owned|wanted|?` for the importers (SPEC 12.2, 12.3). */
export function statusOption(ctx: Ctx): ImportStatus | undefined {
  const v = ctx.values.status as string | undefined;
  if (v === undefined) return undefined;
  if (v === 'owned' || v === 'wanted') return v;
  if (v === '?' || v === 'unknown') return 'unknown';
  throw new CliError(`invalid --status "${v}" (owned, wanted, ?)`, 2);
}

function formatOption(ctx: Ctx): Format | undefined {
  const v = ctx.values.format as string | undefined;
  if (v === undefined) return undefined;
  if (!(FORMATS as readonly string[]).includes(v)) throw new CliError(`invalid --format "${v}" (${FORMATS.join(', ')})`, 2);
  return v as Format;
}

function mapOption(ctx: Ctx): Record<string, CsvField> | undefined {
  const v = ctx.values.map as string | undefined;
  if (v === undefined) return undefined;
  const data = readJsonObject(ctx, v, '--map');
  const out: Record<string, CsvField> = {};
  for (const [header, field] of Object.entries(data)) {
    if (!CSV_FIELDS.includes(field as CsvField)) throw new CliError(`unknown field "${String(field)}" for column "${header}" (${CSV_FIELDS.join(', ')})`, 2);
    out[header] = field as CsvField;
  }
  return out;
}

export async function runImport(ctx: Ctx, file: string, hooks: ImportHooks): Promise<number> {
  if (!existsSync(file)) throw new CliError(`file not found: ${file}`);
  const csv = readFileSync(file, 'utf8');
  const { state } = hooks.loadState();
  const shelvesPath = ctx.values.shelves as string | undefined;
  const shelves = shelvesPath ? readShelves(ctx, shelvesPath) : undefined;
  const result = importGoodreads(csv, state, { importDate: ctx.date, ...(shelves ? { shelves } : {}), seriesFromVolume: Boolean(ctx.values['series-from-volume']) });
  return presentImport(ctx, result, hooks);
}

/** `tsdku import csv FILE` (SPEC 12.3). */
export async function runCsvImport(ctx: Ctx, file: string, hooks: ImportHooks): Promise<number> {
  if (!existsSync(file)) throw new CliError(`file not found: ${file}`);
  const map = mapOption(ctx);
  const format = formatOption(ctx);
  const status = statusOption(ctx);
  const csv = readFileSync(file, 'utf8');
  const { state } = hooks.loadState();
  const result = importCsv(csv, state, { importDate: ctx.date, ...(map ? { map } : {}), ...(format ? { format } : {}), ...(status ? { status } : {}) });
  return presentImport(ctx, result, hooks);
}

/** Preview, summary and confirmation, shared by the Goodreads and CSV imports. */
async function presentImport(ctx: Ctx, result: ImportResult, hooks: ImportHooks): Promise<number> {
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
