import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  describePace,
  exportCsv,
  exportGoodreads,
  exportJson,
  EXPORT_FORMATS,
  formatLine,
  goalProgress,
  yearOf,
  type ExportFormat,
  type GoalProgress,
  type GoalTarget,
  type State,
} from '@zeruhur/tsundoku-core';
import { appendLines, CliError, loadState, out, type Ctx } from './cli.js';
import { INIT_FILES } from './templates.js';

// ---------------------------------------------------------------------------
// Goals (SPEC 14.2)
// ---------------------------------------------------------------------------

function targetLine(t: GoalTarget, unit: 'books' | 'pages', current: boolean): string {
  const pct = Math.round(t.ratio * 100);
  const parts = [`${t.done} / ${t.target} ${unit} (${pct}%)`];
  if (current) {
    parts.push(describePace(t, unit));
    if (t.perWeek > 0) parts.push(`${t.perWeek} ${unit} a week to reach it`);
  } else if (t.done < t.target) {
    parts.push('not reached');
  } else {
    parts.push('reached');
  }
  return parts.join(', ');
}

/** Text lines for the goals of a year, empty when it has none. */
export function goalText(p: GoalProgress | undefined, asOf: string): string[] {
  if (!p) return [];
  const current = p.year === yearOf(asOf);
  const future = p.year > yearOf(asOf);
  const lines: string[] = [];
  for (const unit of ['books', 'pages'] as const) {
    const t = p[unit];
    if (!t) continue;
    lines.push(future ? `goal ${p.year}: ${t.target} ${unit}` : `goal ${p.year}: ${targetLine(t, unit, current)}`);
  }
  return lines;
}

/**
 * `tsdku goal`: goals with progress. `tsdku goal YYYY N` or `YYYY Np`:
 * set the books or pages goal of a year (`!` line); 0 removes it.
 */
export function cmdGoal(ctx: Ctx, rest: string[]): number {
  const [year, target, ...extra] = rest;
  if (extra.length > 0) throw new CliError(`unexpected arguments: ${extra.join(' ')}`, 2);
  if (year === undefined) {
    const { state } = loadState(ctx);
    const all = state.goals.map((g) => goalProgress(state, g.year)!).filter(Boolean);
    if (ctx.json) {
      out(ctx, JSON.stringify(all, null, 2));
      return 0;
    }
    if (all.length === 0) out(ctx, 'no goals; set one with "tsdku goal YYYY N" (books) or "tsdku goal YYYY Np" (pages)');
    for (const p of all) for (const l of goalText(p, ctx.asOf)) out(ctx, l);
    return 0;
  }
  if (!/^\d{4}$/.test(year)) throw new CliError(`invalid year "${year}"`, 2);
  if (target === undefined) {
    const { state } = loadState(ctx);
    const p = goalProgress(state, Number(year));
    if (ctx.json) out(ctx, JSON.stringify(p ?? null, null, 2));
    else for (const l of p ? goalText(p, ctx.asOf) : [`no goal for ${year}`]) out(ctx, l);
    return 0;
  }
  const m = /^(\d+)(p?)$/.exec(target);
  if (!m) throw new CliError(`invalid target "${target}": a number of books (52) or of pages (15000p)`, 2);
  const note = typeof ctx.values.note === 'string' ? ctx.values.note : undefined;
  const line = formatLine({ op: '!', line: 0, date: ctx.date, year: Number(year), unit: m[2] === 'p' ? 'pages' : 'books', target: Number(m[1]), ...(note !== undefined ? { note } : {}) });
  appendLines(ctx, [line]);
  out(ctx, ctx.json ? JSON.stringify({ line }, null, 2) : line);
  return 0;
}

// ---------------------------------------------------------------------------
// Export (SPEC 14.3)
// ---------------------------------------------------------------------------

export function exportText(state: State, format: ExportFormat): { text: string; left: string[] } {
  if (format === 'json') return { text: exportJson(state), left: [] };
  if (format === 'csv') return { text: exportCsv(state), left: [] };
  const g = exportGoodreads(state);
  return { text: g.csv, left: g.left };
}

/** `tsdku export [--format json|csv|goodreads] [--out FILE]`: to standard output by default. */
export function cmdExport(ctx: Ctx, rest: string[]): number {
  if (rest.length > 0) throw new CliError(`unexpected arguments: ${rest.join(' ')}`, 2);
  const format = (ctx.values.format ?? 'json') as string;
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) throw new CliError(`invalid --format "${format}" (expected ${EXPORT_FORMATS.join(', ')})`, 2);
  const { state } = loadState(ctx);
  const { text, left } = exportText(state, format as ExportFormat);
  const target = ctx.values.out;
  if (typeof target !== 'string') {
    ctx.io.stdout(text);
  } else {
    const path = resolve(ctx.io.cwd, target);
    writeFileSync(path, text, 'utf8');
    ctx.io.stderr(`wrote ${state.books.length - left.length} books to ${path}\n`);
  }
  if (left.length > 0) ctx.io.stderr(`left out (removed, never finished): ${left.join(', ')}\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// Init (SPEC 14.4)
// ---------------------------------------------------------------------------

/**
 * `tsdku init [DIR]`: creates the data folder files that are missing. Never
 * overwrites a file; adds the `merge=union` line to an existing
 * `.gitattributes` that lacks it. Never runs git.
 */
export function cmdInit(ctx: Ctx, rest: string[]): number {
  const [dirArg, ...extra] = rest;
  if (extra.length > 0) throw new CliError(`unexpected arguments: ${extra.join(' ')}`, 2);
  const dir = resolve(ctx.io.cwd, dirArg ?? '.');
  mkdirSync(dir, { recursive: true });
  const report: { file: string; action: 'created' | 'kept' | 'updated' }[] = [];
  for (const [name, content] of Object.entries(INIT_FILES)) {
    const path = join(dir, name);
    if (!existsSync(path)) {
      writeFileSync(path, content.replace('{DATE}', ctx.date), 'utf8');
      report.push({ file: name, action: 'created' });
      continue;
    }
    if (name === '.gitattributes') {
      const text = readFileSync(path, 'utf8');
      if (!/^tsundoku\.txt\s+merge=union\s*$/m.test(text)) {
        writeFileSync(path, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}tsundoku.txt merge=union\n`, 'utf8');
        report.push({ file: name, action: 'updated' });
        continue;
      }
    }
    report.push({ file: name, action: 'kept' });
  }
  if (ctx.json) {
    out(ctx, JSON.stringify({ dir, files: report }, null, 2));
    return 0;
  }
  for (const r of report) out(ctx, `${r.action.padEnd(7)}  ${r.file}${r.action === 'kept' ? ' (already there)' : ''}`);
  out(ctx, '');
  out(ctx, `Data folder: ${dir}`);
  out(ctx, 'Next steps:');
  out(ctx, '  - add a book: tsdku add "Author | Title" owned 320p');
  out(ctx, '  - or import: tsdku import goodreads goodreads_library_export.csv');
  out(ctx, '  - keep the folder in a private git repository; the web app reads tsundoku.txt from GitHub');
  return 0;
}
