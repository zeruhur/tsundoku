import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CONFIG,
  computePace,
  derive,
  durationInMonths,
  findRecipe,
  formatDiagnostic,
  formatLine,
  generate,
  hasErrors,
  isMoodTerm,
  isValidDate,
  parse,
  parseDuration,
  parseLine,
  parseRecipes,
  RATING_RE,
  stats,
  type Diagnostic,
  type Event,
  type GenerateResult,
  type MoodTerm,
  type RecipeSet,
  type State,
} from '@zeruhur/tsundoku-core';
import { runImport } from './import.js';

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  cwd: string;
  /** Today's date as YYYY-MM-DD. */
  today: string;
  /** Asks a question on an interactive terminal; undefined when not interactive. */
  prompt?: (question: string) => Promise<string>;
}

export class CliError extends Error {
  constructor(
    message: string,
    public code = 1,
  ) {
    super(message);
  }
}

const USAGE = `Usage: tsdku <command> [options]

Commands:
  check                                  validate tsundoku.txt and recipes.txt
  next [--recipe NAME] [--mood TERM...]  3 candidates
  season DURATION [--recipe NAME] [--mood TERM...] [--window DURATION] [--pace N]
  path --recipe NAME                     ordered list
  add "Author | Title" [tokens...] [--id ID] [--note TEXT]
  start ID [--note TEXT]
  finish ID [--rating N] [--note TEXT]
  abandon ID [--note TEXT]
  pause ID DURATION [--note TEXT]
  remove ID [--note TEXT]
  back ID [--note TEXT]
  set ID tokens... [--note TEXT]
  stats [--year YYYY]
  import goodreads FILE [--dry-run] [--yes] [--shelves FILE]

Global options:
  --file PATH      default ./tsundoku.txt
  --recipes PATH   default ./recipes.txt
  --as-of DATE     reference date (default today); also the date of written lines
  --date DATE      date of a written line (default --as-of, then today)
  --seed TEXT      seed for drawn recipes
  --json           machine-readable output
`;

export function todayLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Lines that would be ignored with these warnings are refused instead of appended. */
const REFUSED_WARNINGS = new Set(['W_ALREADY_READING', 'W_NO_OPEN_READING', 'W_NOOP']);

interface Ctx {
  io: Io;
  json: boolean;
  file: string;
  recipesPath: string;
  recipesExplicit: boolean;
  asOf: string;
  date: string;
  values: Record<string, string | boolean | string[] | undefined>;
}

function out(ctx: Ctx, text: string): void {
  ctx.io.stdout(text.endsWith('\n') ? text : text + '\n');
}

function err(ctx: Ctx, text: string): void {
  ctx.io.stderr(text.endsWith('\n') ? text : text + '\n');
}

function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

function loadState(ctx: Ctx, required = true): { text: string; state: State } {
  if (!existsSync(ctx.file)) {
    if (required) throw new CliError(`file not found: ${ctx.file}`);
    return { text: '', state: derive(parse(''), ctx.asOf) };
  }
  const text = readText(ctx.file);
  return { text, state: derive(parse(text), ctx.asOf) };
}

function loadRecipes(ctx: Ctx): RecipeSet | undefined {
  if (!existsSync(ctx.recipesPath)) {
    if (ctx.recipesExplicit) throw new CliError(`recipes file not found: ${ctx.recipesPath}`);
    return undefined;
  }
  return parseRecipes(readText(ctx.recipesPath));
}

function warnIfErrors(ctx: Ctx, diagnostics: Diagnostic[], what: string): void {
  const n = diagnostics.filter((d) => d.level === 'error').length;
  if (n > 0 && !ctx.json) err(ctx, `warning: ${what} has ${n} error${n === 1 ? '' : 's'}; run "tsdku check"`);
}

export async function main(argv: string[], io: Io): Promise<number> {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        file: { type: 'string' },
        recipes: { type: 'string' },
        'as-of': { type: 'string' },
        date: { type: 'string' },
        json: { type: 'boolean' },
        recipe: { type: 'string' },
        mood: { type: 'string', multiple: true },
        window: { type: 'string' },
        pace: { type: 'string' },
        seed: { type: 'string' },
        rating: { type: 'string' },
        note: { type: 'string' },
        id: { type: 'string' },
        year: { type: 'string' },
        'dry-run': { type: 'boolean' },
        yes: { type: 'boolean' },
        shelves: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    io.stderr(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || command === undefined || command === 'help') {
    io.stdout(USAGE);
    return command === undefined && !values.help ? 2 : 0;
  }

  const asOf = values['as-of'] ?? io.today;
  const date = values.date ?? asOf;
  for (const [name, d] of [['--as-of', asOf], ['--date', date]] as const) {
    if (!isValidDate(d)) {
      io.stderr(`invalid ${name} date "${d}" (expected YYYY-MM-DD)\n`);
      return 2;
    }
  }
  const ctx: Ctx = {
    io,
    json: Boolean(values.json),
    file: resolve(io.cwd, values.file ?? 'tsundoku.txt'),
    recipesPath: resolve(io.cwd, values.recipes ?? 'recipes.txt'),
    recipesExplicit: values.recipes !== undefined,
    asOf,
    date,
    values,
  };

  try {
    switch (command) {
      case 'check':
        return cmdCheck(ctx);
      case 'next':
      case 'path':
        return await cmdGenerate(ctx, command, rest);
      case 'season':
        return await cmdGenerate(ctx, 'season', rest);
      case 'add':
        return cmdAdd(ctx, rest);
      case 'start':
      case 'finish':
      case 'abandon':
      case 'pause':
      case 'remove':
      case 'back':
      case 'set':
        return cmdEvent(ctx, command, rest);
      case 'stats':
        return cmdStats(ctx);
      case 'import':
        if (rest[0] !== 'goodreads' || rest[1] === undefined) throw new CliError('usage: tsdku import goodreads FILE [--dry-run]', 2);
        return await runImport(ctx, resolve(io.cwd, rest[1]), { out: (s) => out(ctx, s), err: (s) => err(ctx, s), loadState: () => loadState(ctx, false), append: (lines) => appendLines(ctx, lines) });
      default:
        throw new CliError(`unknown command "${command}"\n\n${USAGE}`, 2);
    }
  } catch (e) {
    if (e instanceof CliError) {
      if (ctx.json) io.stdout(JSON.stringify({ error: e.message }) + '\n');
      else io.stderr(`error: ${e.message}\n`);
      return e.code;
    }
    throw e;
  }
}

function cmdCheck(ctx: Ctx): number {
  const { state } = loadState(ctx);
  const recipes = loadRecipes(ctx);
  const recipeDiags = recipes?.diagnostics ?? [];
  const all = [...state.diagnostics, ...recipeDiags];
  const errors = all.filter((d) => d.level === 'error').length;
  const warnings = all.length - errors;
  if (ctx.json) {
    out(ctx, JSON.stringify({ file: ctx.file, diagnostics: state.diagnostics, recipes: recipes ? { file: ctx.recipesPath, diagnostics: recipeDiags } : null, errors, warnings }, null, 2));
  } else {
    for (const d of state.diagnostics) out(ctx, formatDiagnostic(d));
    for (const d of recipeDiags) out(ctx, `${basename(ctx.recipesPath)}: ${formatDiagnostic(d)}`);
    const books = state.books.length;
    out(ctx, `${books} book${books === 1 ? '' : 's'}, ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`);
  }
  return errors > 0 ? 1 : 0;
}

async function cmdGenerate(ctx: Ctx, kind: 'next' | 'season' | 'path', rest: string[]): Promise<number> {
  const { state } = loadState(ctx);
  warnIfErrors(ctx, state.diagnostics, basename(ctx.file));
  const recipes = loadRecipes(ctx);
  if (recipes) warnIfErrors(ctx, recipes.diagnostics, basename(ctx.recipesPath));
  const name = ctx.values.recipe as string | undefined;
  if (kind === 'path' && name === undefined) throw new CliError('path needs --recipe NAME', 2);
  const recipe = findRecipe(recipes, name ?? 'default');
  if (!recipe) throw new CliError(`unknown recipe "${name}"`);

  const mood: MoodTerm[] = [];
  for (const m of (ctx.values.mood as string[] | undefined) ?? []) {
    for (const term of m.split(/[\s,]+/).filter(Boolean)) {
      if (!isMoodTerm(term)) throw new CliError(`unknown mood "${term}" (light, dense, escape, reflective, short, long, familiar, new)`, 2);
      mood.push(term);
    }
  }

  let months: number | undefined;
  if (kind === 'season') {
    const d = rest[0] === undefined ? null : parseDuration(rest[0]);
    if (!d) throw new CliError('usage: tsdku season DURATION (for example 3m)', 2);
    months = durationInMonths(d);
  }
  let window = CONFIG.defaultPaceWindow;
  if (ctx.values.window !== undefined) {
    const w = parseDuration(ctx.values.window as string);
    if (!w || w.n === 0) throw new CliError(`invalid --window "${ctx.values.window}"`, 2);
    window = w;
  }

  let pace: number | undefined;
  if (ctx.values.pace !== undefined) {
    pace = Number(ctx.values.pace);
    if (!(pace > 0)) throw new CliError(`invalid --pace "${ctx.values.pace}"`, 2);
  } else if (kind === 'season' && !ctx.json && ctx.io.prompt && computePace(state, window, ctx.asOf) === null) {
    const answer = (await ctx.io.prompt(`No finished readings with pages in the window. Pages per month? [${CONFIG.defaultPace}] `)).trim();
    if (answer !== '') {
      pace = Number(answer);
      if (!(pace > 0)) throw new CliError(`invalid pace "${answer}"`, 2);
    }
  }

  let seed = ctx.values.seed as string | undefined;
  if (recipe.mode === 'drawn' && seed === undefined && recipe.seed === undefined) seed = randomBytes(4).toString('hex');

  const opts: Parameters<typeof generate>[2] = { kind, mood, window, asOf: ctx.asOf };
  if (months !== undefined) opts.months = months;
  if (pace !== undefined) opts.pace = pace;
  if (seed !== undefined) opts.seed = seed;
  const result = generate(state, recipe, opts);

  if (ctx.json) out(ctx, JSON.stringify(result, null, 2));
  else printQueue(ctx, result, rest[0]);
  return 0;
}

function printQueue(ctx: Ctx, r: GenerateResult, seasonArg?: string): void {
  const head = [`recipe: ${r.recipe} (${r.mode})`];
  if (r.seed !== undefined) head.push(`seed: ${r.seed}`);
  out(ctx, head.join(', '));
  if (r.kind === 'season' && r.pace) {
    const src = r.pace.source === 'history' ? 'from history' : r.pace.source === 'given' ? 'given' : 'default, no history';
    out(ctx, `season ${seasonArg}: pace ${Math.round(r.pace.pagesPerMonth)} pages/month (${src}), target ${Math.round(r.targetPages!)} pages, queue ${r.totalPages} pages`);
  }
  if (r.queue.length === 0) out(ctx, 'no candidates');
  const width = String(r.queue.length).length;
  r.queue.forEach((q, i) => {
    const pages = q.pages !== undefined ? `, ${q.pages}p` : '';
    const factors = Object.entries(q.factors).map(([k, v]) => `${k} x${v}`).join(', ');
    const re = q.reread ? ' (reread)' : '';
    out(ctx, `${String(i + 1).padStart(width)}. ${q.id}  ${q.author.join(' & ')} | ${q.title}${pages}${re}  score ${q.score}${factors ? ` (${factors})` : ''}`);
  });
  for (const d of r.droppedRules) out(ctx, `dropped at position ${d.position}: ${d.rule}`);
  for (const w of r.warnings) err(ctx, `warning: ${w}`);
}

/** Validates new lines against the current file and appends them. Returns the events written. */
function appendLines(ctx: Ctx, lines: string[]): { warnings: Diagnostic[] } {
  const existing = existsSync(ctx.file) ? readText(ctx.file) : '';
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const prefix = existing === '' || existing.endsWith('\n') ? '' : eol;
  const firstNew = existing === '' ? 1 : existing.split(/\r?\n/).length + (prefix === '' ? 0 : 1);
  const candidate = existing + prefix + lines.join(eol) + eol;
  const before = derive(parse(existing), ctx.asOf).diagnostics;
  const after = derive(parse(candidate), ctx.asOf).diagnostics;
  const isNew = (d: Diagnostic) => d.line >= firstNew;
  const problems = after.filter((d) => isNew(d) && (d.level === 'error' || REFUSED_WARNINGS.has(d.code)));
  if (problems.length > 0) {
    const msg = problems.map((d) => `${d.code}: ${d.message}`).join('; ');
    throw new CliError(`not written: ${msg}`);
  }
  // Errors elsewhere in the file are not ours to fix, but say so.
  if (hasErrors(before) && !ctx.json) err(ctx, `warning: ${basename(ctx.file)} already has errors; run "tsdku check"`);
  writeFileSync(ctx.file, candidate, 'utf8');
  return { warnings: after.filter((d) => isNew(d) && d.level === 'warning') };
}

function writeEvent(ctx: Ctx, event: Event, extra: Record<string, unknown> = {}): number {
  const line = formatLine(event);
  const { warnings } = appendLines(ctx, [line]);
  if (ctx.json) out(ctx, JSON.stringify({ line, ...extra, warnings }, null, 2));
  else {
    for (const w of warnings) err(ctx, `warning ${w.code}: ${w.message}`);
    out(ctx, line);
  }
  return 0;
}

function cmdAdd(ctx: Ctx, rest: string[]): number {
  const [spec, ...tokens] = rest;
  if (spec === undefined || !spec.includes(' | ')) throw new CliError('usage: tsdku add "Author | Title" [tokens...]', 2);
  const id = ctx.values.id as string | undefined;
  const note = ctx.values.note as string | undefined;
  if (note?.includes('\n')) throw new CliError('a note cannot contain line breaks', 2);
  const [author, title, ...more] = spec.split(' | ');
  if (more.length > 0) throw new CliError('give tokens as separate arguments, not inside "Author | Title"', 2);
  const text = `+ ${ctx.date}${id ? ` [${id}]` : ''} ${author!.trim()} | ${title!.trim()} | ${tokens.join(' ')}${note ? ` | ${note}` : ''}`;
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) throw new CliError(error?.message ?? 'invalid book');
  const ev = r.event;
  if (ev.op !== '+') throw new CliError('invalid book');
  try {
    return writeEvent(ctx, ev, { id: ev.id });
  } catch (e) {
    if (e instanceof CliError && e.message.includes('E_DUPLICATE_ID')) throw new CliError(`${e.message}; choose an id with --id`);
    throw e;
  }
}

function cmdEvent(ctx: Ctx, command: string, rest: string[]): number {
  const [id, ...args] = rest;
  if (id === undefined) throw new CliError(`usage: tsdku ${command} ID`, 2);
  if (!existsSync(ctx.file)) throw new CliError(`file not found: ${ctx.file}`);
  const note = ctx.values.note as string | undefined;
  if (note?.includes('\n')) throw new CliError('a note cannot contain line breaks', 2);
  const base = { line: 0, date: ctx.date, id, ...(note ? { note } : {}) };
  const noArgs = () => {
    if (args.length > 0) throw new CliError(`unexpected arguments: ${args.join(' ')}`, 2);
  };
  let text: string;
  switch (command) {
    case 'start':
      noArgs();
      text = formatLine({ op: '>', ...base });
      break;
    case 'finish': {
      noArgs();
      const rating = ctx.values.rating as string | undefined;
      if (rating !== undefined && !RATING_RE.test(`*${rating}`)) throw new CliError(`invalid rating "${rating}" (1 to 5, up to two decimals)`, 2);
      text = formatLine({ op: '=', ...base, ...(rating !== undefined ? { rating: Number(rating) } : {}) });
      break;
    }
    case 'abandon':
      noArgs();
      text = formatLine({ op: 'x', ...base });
      break;
    case 'pause': {
      const d = args[0] === undefined ? null : parseDuration(args[0]);
      if (!d || args.length > 1) throw new CliError('usage: tsdku pause ID DURATION (for example 3m)', 2);
      text = formatLine({ op: '-', ...base, pause: d });
      break;
    }
    case 'remove':
      noArgs();
      text = formatLine({ op: '-', ...base });
      break;
    case 'back':
      noArgs();
      text = formatLine({ op: '^', ...base });
      break;
    case 'set':
      if (args.length === 0) throw new CliError('usage: tsdku set ID tokens...', 2);
      text = `@ ${ctx.date} ${id} ${args.join(' ')}${note ? ` | ${note}` : ''}`;
      break;
    default:
      throw new CliError(`unknown command "${command}"`, 2);
  }
  // Re-parse so that ids and tokens are validated exactly like hand-written lines.
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) throw new CliError(error?.message ?? `invalid line "${text}"`);
  return writeEvent(ctx, r.event);
}

function cmdStats(ctx: Ctx): number {
  const { state } = loadState(ctx);
  warnIfErrors(ctx, state.diagnostics, basename(ctx.file));
  const yearArg = ctx.values.year as string | undefined;
  if (yearArg !== undefined && !/^\d{4}$/.test(yearArg)) throw new CliError(`invalid --year "${yearArg}"`, 2);
  const window = ctx.values.window !== undefined ? parseDuration(ctx.values.window as string) : CONFIG.defaultPaceWindow;
  if (!window) throw new CliError(`invalid --window "${ctx.values.window}"`, 2);
  const s = stats(state, { ...(yearArg ? { year: Number(yearArg) } : {}), window });
  if (ctx.json) {
    out(ctx, JSON.stringify(s, null, 2));
    return 0;
  }
  const rating = (r: number | null) => (r === null ? '-' : String(r));
  out(ctx, 'year   books  readings  pages  abandoned (books/readings)  avg rating (books/readings)');
  for (const y of s.years) {
    out(
      ctx,
      `${y.year}  ${String(y.booksFinished).padStart(5)}  ${String(y.readingsFinished).padStart(8)}  ${String(y.pages).padStart(5)}  ${`${y.booksAbandoned}/${y.readingsAbandoned}`.padStart(26)}  ${`${rating(y.avgRatingBooks)}/${rating(y.avgRatingReadings)}`.padStart(27)}`,
    );
  }
  const t = s.totals;
  out(ctx, `total  ${String(t.booksFinished).padStart(5)}  ${String(t.readingsFinished).padStart(8)}  ${String(t.pages).padStart(5)}  ${`${t.booksAbandoned}/${t.readingsAbandoned}`.padStart(26)}  ${`${rating(t.avgRatingBooks)}/${rating(t.avgRatingReadings)}`.padStart(27)}`);
  out(ctx, '');
  out(ctx, `pace: ${s.pace === null ? 'no history' : `${s.pace} pages/month`} (window ${s.paceWindow.n}${s.paceWindow.unit})`);
  out(ctx, `pool: ${s.pool.available} available, mean time in pool ${s.pool.meanDaysInPool === null ? '-' : `${s.pool.meanDaysInPool} days`}`);
  for (const l of s.pool.loansDueSoon) out(ctx, `loan due ${l.due}: ${l.id} (${l.title})`);
  for (const p of s.pool.pausesEndingSoon) out(ctx, `pause ends ${p.until}: ${p.id} (${p.title})`);
  const fmt = (r: Record<string, number>) =>
    Object.entries(r)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || '-';
  out(ctx, `state: ${fmt(s.distribution.state)}`);
  out(ctx, `status: ${fmt(s.distribution.status)}`);
  out(ctx, `language: ${fmt(s.distribution.language)}`);
  out(ctx, `tags: ${fmt(s.distribution.tag)}`);
  return 0;
}

export type { Ctx };
