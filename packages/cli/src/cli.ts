import { cmdBackup } from './backup.js';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { cmdExport, cmdGoal, cmdInit, goalText } from './extra.js';
import {
  CONFIG,
  checkAppend,
  computePace,
  derive,
  durationInMonths,
  findBook,
  findList,
  findRecipe,
  formatDiagnostic,
  formatLine,
  resolveId,
  generate,
  isValidDate,
  listRecipe,
  parse,
  parseDuration,
  parseFilterLine,
  parseLine,
  parseMoods,
  parseRecipes,
  resolveMoodTerm,
  checkMoods,
  type Condition,
  type MoodsParseResult,
  progress,
  RATING_RE,
  starterFromConditions,
  starterFromRecipe,
  stats,
  yearInReview,
  type YearInReview,
  type ListExportFormat,
  exportList,
  LIST_EXPORT_FORMATS,
  type GoalProgress,
  goalProgress,
  yearOf,
  withListFilter,
  type Book,
  type Diagnostic,
  type Event,
  type GenerateResult,
  type MoodConfig,
  type RecipeSet,
  type State,
} from '@zeruhur/tsundoku-core';
import { NetworkError, type FetchLike } from '@zeruhur/tsundoku-metadata';
import { runCsvImport, runImport, runKindleImport } from './import.js';
import { runFolderImport } from './folder.js';
import { CONFIG_KEYS, defaultConfigPath, describeSecret, readConfig, writeConfig } from './config.js';
import { cmdAddFromMetadata, cmdEnrich, cmdLookup, explainProviderMessage, googleBooksKey } from './meta.js';
import { cmdSeries } from './series.js';
import { cmdMoods } from './moods.js';
import { cmdDistinct, cmdDupes, cmdMerge, cmdRename, cmdUndo } from './maintenance.js';

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  cwd: string;
  /** Today's date as YYYY-MM-DD. */
  today: string;
  /** Version of the CLI, for --version. */
  version?: string;
  /** Asks a question on an interactive terminal; undefined when not interactive. */
  prompt?: (question: string) => Promise<string>;
  /** Network access for metadata commands; injected by tests. */
  fetch?: FetchLike;
  /** Pause between metadata requests; injected by tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Folder for the metadata disk cache (default: the user cache folder). */
  cacheDir?: string;
  /** User config file (default: the user config folder). */
  configPath?: string;
  /** Environment, for the Google Books key. */
  env?: Record<string, string | undefined>;
  /** One status line rewritten in place on a terminal (empty text clears it); undefined when stderr is not a terminal. */
  progress?: (text: string) => void;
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
  check                                  validate tsundoku.txt, recipes.txt and moods.txt
  next [--recipe NAME] [--list ID] [--mood TERM...]   3 candidates
  season DURATION [--recipe NAME] [--list ID] [--mood TERM...] [--window DURATION] [--pace N] [--pace-override N] [--reserve N]
  path --recipe NAME | --list ID         ordered list
  next, season and path also take --prefer "CONDITIONS" and --avoid "CONDITIONS" (repeatable)
  add "Author | Title" [tokens...] [--id ID] [--note TEXT]
  start ID [--note TEXT]
  finish ID [--rating N] [--note TEXT] [--caught-up]
  abandon ID [--note TEXT]
  pause ID DURATION [--note TEXT]
  remove ID [--note TEXT]
  back ID [--note TEXT]
  set ID tokens... [--note TEXT]
  stats [--year YYYY] [--month YYYY-MM] [--review YYYY]
  goal [YYYY [N | Np]]                   reading goals; N books or N pages, 0 removes
  backup --out FILE
  restore BACKUP [--dry-run] [--out NEW_DIR]
  export [--format json|csv|goodreads] [--out FILE]
  init [DIR]                             create the data files that are missing
  import goodreads FILE [--dry-run] [--yes] [--shelves FILE] [--series-from-volume]
  import csv FILE [--map JSON] [--format ebook] [--status owned] [--dry-run] [--yes]
  import folder PATH [--recursive] [--dry-run] [--yes] [--include-doubtful] [--count-words]
                     [--status owned] [--date-from-mtime] [--forget-skipped]
  import kindle [FILE] [--dry-run] [--yes] [--status owned]

Series:
  series                                 all series, with the next volume to read
  series show ID                         the volumes in order
  series detect [--dry-run] [--yes] [--from-volume]   series: tokens from titles
  series name ID "Name"                  display name of a series

Moods:
  moods                                  moods in use, pairs and presets
  moods book ID                          effective moods of a book, with their sources
  moods try "CONDITIONS => ~mood..."     dry run of a new implication rule

Metadata (Open Library, Google Books):
  lookup ISBN                            merged record and its sources
  lookup "TEXT" [--title T] [--author A] up to 10 ranked candidates
  add --isbn ISBN [tokens...]            look up, then add
  add --search "TEXT" [tokens...]        search, pick a candidate, then add
  enrich [--filter "CONDITIONS"] [--only isbn,pages,year,lang] [--dry-run] [--yes]
  options: --delay SECONDS (default 1), --no-cache

Settings (stored in the user config folder, outside the repository):
  config                                 show the settings and the file path
  config set google-books-key [KEY]      asks for the key when omitted
  config unset google-books-key
  The GOOGLE_BOOKS_API_KEY environment variable, when set, wins over the file.

Thematic lists:
  list [--all]                           open lists with progress
  list show ID                           members in order
  list export ID [--format markdown|csv] [--out FILE]   one list, to share or for a spreadsheet
  list new ID "Title" [--note TEXT] [--from "CONDITIONS" | --from-recipe NAME]
  list add ID BOOK...
  list remove ID BOOK...
  list order ID BOOK...
  list rename ID "Title" [--note TEXT]
  list archive ID [--note TEXT]
  list reopen ID [--note TEXT]

Data maintenance:
  rename ID [--author TEXT] [--title TEXT]   correct author and title (writes "%")
  dupes [--likely]                       groups of probable duplicates
  merge KEEP DROP [--yes]                one book from two records (writes "<")
  distinct A B                           two similar records are different works
  undo [N] [--yes] [--force]             remove the last N lines (default 1)

Global options:
  --file PATH      default ./tsundoku.txt
  --recipes PATH   default ./recipes.txt
  --moods PATH     default ./moods.txt
  --as-of DATE     reference date (default today); also the date of written lines
  --date DATE      date of a written line (default --as-of, then today)
  --seed TEXT      seed for drawn recipes
  --json           machine-readable output
  --version        print the version
`;

export function todayLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const REMOVAL_TOKEN_RE = /^-(#|~|distinct:|(cover|format|series|url|wip)$)/;


interface Ctx {
  io: Io;
  json: boolean;
  file: string;
  recipesPath: string;
  recipesExplicit: boolean;
  moodsPath: string;
  moodsExplicit: boolean;
  asOf: string;
  date: string;
  values: Record<string, string | boolean | string[] | undefined>;
}

export function out(ctx: Ctx, text: string): void {
  ctx.io.stdout(text.endsWith('\n') ? text : text + '\n');
}

export function err(ctx: Ctx, text: string): void {
  ctx.io.stderr(text.endsWith('\n') ? text : text + '\n');
}

function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Parsed `moods.txt`, or undefined when there is none (SPEC 11.2). */
export function loadMoods(ctx: Ctx): MoodsParseResult | undefined {
  if (!existsSync(ctx.moodsPath)) {
    if (ctx.moodsExplicit) throw new CliError(`moods file not found: ${ctx.moodsPath}`);
    return undefined;
  }
  return parseMoods(readText(ctx.moodsPath));
}

/** The mood configuration for derive: `moods.txt` when present, else the built-in pairs. */
export function moodConfig(ctx: Ctx): MoodConfig | undefined {
  return loadMoods(ctx)?.config;
}

export function loadState(ctx: Ctx, required = true): { text: string; state: State } {
  const moods = moodConfig(ctx);
  if (!existsSync(ctx.file)) {
    if (required) throw new CliError(`file not found: ${ctx.file}`);
    return { text: '', state: derive(parse(''), ctx.asOf, moods) };
  }
  const text = readText(ctx.file);
  return { text, state: derive(parse(text), ctx.asOf, moods) };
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
  const raw = argv[0] === '--' ? argv.slice(1) : argv;
  // Removal tokens (`-#tag`, `-~dense`, `-cover`, `-format`, `-series`, `-url`, `-wip`) look
  // like short options to parseArgs: pass them as positionals after `--`.
  // Their order does not matter, since `@` tokens are written in canonical order.
  const removals = raw.filter((a) => REMOVAL_TOKEN_RE.test(a));
  const others = raw.filter((a) => !REMOVAL_TOKEN_RE.test(a));
  const args = removals.length === 0 ? raw : others.includes('--') ? [...others, ...removals] : [...others, '--', ...removals];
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
        prefer: { type: 'string', multiple: true },
        avoid: { type: 'string', multiple: true },
        moods: { type: 'string' },
        window: { type: 'string' },
        pace: { type: 'string' },
        'pace-override': { type: 'string' },
        reserve: { type: 'string' },
        seed: { type: 'string' },
        rating: { type: 'string' },
        note: { type: 'string' },
        id: { type: 'string' },
        year: { type: 'string' },
        month: { type: 'string' },
        review: { type: 'string' },
        'dry-run': { type: 'boolean' },
        yes: { type: 'boolean' },
        shelves: { type: 'string' },
        list: { type: 'string' },
        all: { type: 'boolean' },
        from: { type: 'string' },
        'from-recipe': { type: 'string' },
        isbn: { type: 'string' },
        search: { type: 'string' },
        title: { type: 'string' },
        author: { type: 'string' },
        filter: { type: 'string' },
        only: { type: 'string' },
        delay: { type: 'string' },
        'no-cache': { type: 'boolean' },
        'caught-up': { type: 'boolean' },
        'from-volume': { type: 'boolean' },
        'series-from-volume': { type: 'boolean' },
        map: { type: 'string' },
        format: { type: 'string' },
        status: { type: 'string' },
        recursive: { type: 'boolean' },
        'include-doubtful': { type: 'boolean' },
        'count-words': { type: 'boolean' },
        'date-from-mtime': { type: 'boolean' },
        'forget-skipped': { type: 'boolean' },
        likely: { type: 'boolean' },
        force: { type: 'boolean' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'V' },
      },
    });
  } catch (e) {
    io.stderr(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.version) {
    io.stdout(`tsdku ${io.version ?? 'unknown version'}\n`);
    return 0;
  }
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
    moodsPath: resolve(io.cwd, values.moods ?? 'moods.txt'),
    moodsExplicit: values.moods !== undefined,
    asOf,
    date,
    values,
  };

  try {
    switch (command) {
      case 'backup':
      case 'restore':
        return cmdBackup(ctx, command, rest);
      case 'check':
        return cmdCheck(ctx);
      case 'next':
      case 'path':
        return await cmdGenerate(ctx, command, rest);
      case 'season':
        return await cmdGenerate(ctx, 'season', rest);
      case 'add':
        if (values.isbn !== undefined || values.search !== undefined) return await cmdAddFromMetadata(ctx, rest);
        return cmdAdd(ctx, rest);
      case 'config':
        return await cmdConfig(ctx, rest);
      case 'lookup':
        return await cmdLookup(ctx, rest);
      case 'enrich':
        return await cmdEnrich(ctx, rest);
      case 'start':
      case 'finish':
      case 'abandon':
      case 'pause':
      case 'remove':
      case 'back':
      case 'set':
        return cmdEvent(ctx, command, rest);
      case 'list':
        return cmdList(ctx, rest);
      case 'series':
        return await cmdSeries(ctx, rest);
      case 'moods':
        return cmdMoods(ctx, rest);
      case 'stats':
        return cmdStats(ctx);
      case 'goal':
        return cmdGoal(ctx, rest);
      case 'export':
        return cmdExport(ctx, rest);
      case 'init':
        return cmdInit(ctx, rest);
      case 'rename':
        return cmdRename(ctx, rest);
      case 'dupes':
        return cmdDupes(ctx, rest);
      case 'merge':
        return await cmdMerge(ctx, rest);
      case 'distinct':
        return cmdDistinct(ctx, rest);
      case 'undo':
        return await cmdUndo(ctx, rest);
      case 'import': {
        const hooks = { out: (s: string) => out(ctx, s), err: (s: string) => err(ctx, s), loadState: () => loadState(ctx, false), append: (lines: string[]) => appendLines(ctx, lines) };
        const [source, target] = rest;
        if (source === 'kindle') return await runKindleImport(ctx, target === undefined ? undefined : resolve(io.cwd, target), hooks);
        if (target === undefined || (source !== 'goodreads' && source !== 'csv' && source !== 'folder')) {
          throw new CliError('usage: tsdku import goodreads FILE | import csv FILE | import folder PATH | import kindle [FILE] [--dry-run]', 2);
        }
        if (source === 'goodreads') return await runImport(ctx, resolve(io.cwd, target), hooks);
        if (source === 'csv') return await runCsvImport(ctx, resolve(io.cwd, target), hooks);
        return await runFolderImport(ctx, target, hooks);
      }
      default:
        throw new CliError(`unknown command "${command}"\n\n${USAGE}`, 2);
    }
  } catch (e) {
    if (e instanceof CliError) {
      if (ctx.json) io.stdout(JSON.stringify({ error: e.message }) + '\n');
      else io.stderr(`error: ${e.message}\n`);
      return e.code;
    }
    if (e instanceof NetworkError) {
      // SPEC 9.3: without network, a clear message and exit code 3.
      const msg = `cannot reach the metadata providers (${e.errors.map((x) => explainProviderMessage(x.message, googleBooksKey(io) !== undefined)).join('; ')})`;
      if (ctx.json) io.stdout(JSON.stringify({ error: msg }) + '\n');
      else io.stderr(`error: ${msg}\n`);
      return 3;
    }
    throw e;
  }
}

function cmdCheck(ctx: Ctx): number {
  const { state } = loadState(ctx);
  const recipes = loadRecipes(ctx);
  const recipeDiags = recipes?.diagnostics ?? [];
  const moods = loadMoods(ctx);
  const moodDiags = moods ? [...moods.diagnostics, ...checkMoods(state, moods.config)].sort((a, b) => a.line - b.line) : [];
  const all = [...state.diagnostics, ...recipeDiags, ...moodDiags];
  const errors = all.filter((d) => d.level === 'error').length;
  const warnings = all.length - errors;
  if (ctx.json) {
    out(
      ctx,
      JSON.stringify(
        {
          file: ctx.file,
          diagnostics: state.diagnostics,
          recipes: recipes ? { file: ctx.recipesPath, diagnostics: recipeDiags } : null,
          moods: moods ? { file: ctx.moodsPath, diagnostics: moodDiags } : null,
          errors,
          warnings,
        },
        null,
        2,
      ),
    );
  } else {
    for (const d of state.diagnostics) out(ctx, formatDiagnostic(d));
    for (const d of recipeDiags) out(ctx, `${basename(ctx.recipesPath)}: ${formatDiagnostic(d)}`);
    for (const d of moodDiags) out(ctx, `${basename(ctx.moodsPath)}: ${formatDiagnostic(d)}`);
    const books = state.books.length;
    const lists = state.lists.length;
    out(ctx, `${books} book${books === 1 ? '' : 's'}, ${lists} list${lists === 1 ? '' : 's'}, ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`);
  }
  return errors > 0 ? 1 : 0;
}

async function cmdGenerate(ctx: Ctx, kind: 'next' | 'season' | 'path', rest: string[]): Promise<number> {
  const { state } = loadState(ctx);
  warnIfErrors(ctx, state.diagnostics, basename(ctx.file));
  const recipes = loadRecipes(ctx);
  if (recipes) warnIfErrors(ctx, recipes.diagnostics, basename(ctx.recipesPath));
  const moodsFile = loadMoods(ctx);
  if (moodsFile) warnIfErrors(ctx, moodsFile.diagnostics, basename(ctx.moodsPath));
  const name = ctx.values.recipe as string | undefined;
  const listId = ctx.values.list as string | undefined;
  if (kind === 'path' && name === undefined && listId === undefined) throw new CliError('path needs --recipe NAME or --list ID', 2);
  if (listId !== undefined && !findList(state, listId)) throw new CliError(`unknown list "${listId}"`);
  // `--list ID` adds `list:ID` to the recipe; without `--recipe` it uses the built-in `list` recipe (SPEC 8.4).
  const base = name === undefined && listId !== undefined ? listRecipe(listId) : findRecipe(recipes, name ?? 'default');
  if (!base) throw new CliError(`unknown recipe "${name}"`);
  const recipe = listId !== undefined ? withListFilter(base, listId) : base;

  // Mood terms (SPEC 11.4): presets, derived terms, mood words. Tags are not moods.
  const mood: string[] = [];
  for (const m of (ctx.values.mood as string[] | undefined) ?? []) {
    for (const term of m.split(/[\s,]+/).filter(Boolean)) {
      if (resolveMoodTerm(term, state.moods) === null) {
        const hint = term.startsWith('#') ? `; for tags use --prefer "${term}"` : '';
        throw new CliError(`invalid mood "${term}" (a preset, short, long, familiar, new, or a mood word such as cozy${hint})`, 2);
      }
      mood.push(term);
    }
  }
  // Prefer and avoid (SPEC 11.5): soft filters with the syntax of a filter line.
  const soft = (key: 'prefer' | 'avoid'): Condition[][] =>
    ((ctx.values[key] as string[] | undefined) ?? []).map((v) => {
      const line = parseFilterLine(v);
      if (!line) throw new CliError(`malformed condition in --${key} "${v}"`, 2);
      return line;
    });
  const prefer = soft('prefer');
  const avoid = soft('avoid');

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

  const forced = ctx.values['pace-override'];
  const reserve = ctx.values.reserve;
  if (kind !== 'season' && (forced !== undefined || reserve !== undefined)) throw new CliError('--pace-override and --reserve require season', 2);
  if (forced !== undefined && (!(Number(forced) > 0) || !Number.isFinite(Number(forced) * (months ?? 1)))) throw new CliError('invalid --pace-override', 2);
  if (reserve !== undefined && (!/^\d+$/.test(String(reserve)) || !Number.isSafeInteger(Number(reserve)))) throw new CliError('invalid --reserve', 2);
  let pace: number | undefined;
  if (ctx.values.pace !== undefined) {
    pace = Number(ctx.values.pace);
    if (!(pace > 0) || !Number.isFinite(pace * (months ?? 1))) throw new CliError(`invalid --pace "${ctx.values.pace}"`, 2);
  } else if (forced === undefined && kind === 'season' && !ctx.json && ctx.io.prompt && computePace(state, window, ctx.asOf) === null) {
    const answer = (await ctx.io.prompt(`No finished readings with pages in the window. Pages per month? [${CONFIG.defaultPace}] `)).trim();
    if (answer !== '') {
      pace = Number(answer);
      if (!(pace > 0) || !Number.isFinite(pace * (months ?? 1))) throw new CliError(`invalid pace "${answer}"`, 2);
    }
  }

  let seed = ctx.values.seed as string | undefined;
  if (recipe.mode === 'drawn' && seed === undefined && recipe.seed === undefined) seed = randomBytes(4).toString('hex');

  const opts: Parameters<typeof generate>[2] = { kind, mood, prefer, avoid, window, asOf: ctx.asOf };
  if (months !== undefined) opts.months = months;
  if (pace !== undefined) opts.pace = pace;
  if (forced !== undefined) opts.paceOverride = Number(forced);
  if (reserve !== undefined) opts.reservePages = Number(reserve);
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
    const src = r.pace.source === 'override' ? 'override' : r.pace.source === 'history' ? 'from history' : r.pace.source === 'given' ? 'given' : 'default, no history';
    if (ctx.values.reserve !== undefined) out(ctx, `reserved: ${ctx.values.reserve} pages`);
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
export function appendLines(ctx: Ctx, lines: string[]): { warnings: Diagnostic[] } {
  const existing = existsSync(ctx.file) ? readText(ctx.file) : '';
  const check = checkAppend(existing, lines, ctx.asOf, moodConfig(ctx));
  if (check.problems.length > 0) {
    const msg = check.problems.map((d) => `${d.code}: ${d.message}`).join('; ');
    throw new CliError(`not written: ${msg}`);
  }
  // Errors elsewhere in the file are not ours to fix, but say so.
  if (check.hadErrors && !ctx.json) err(ctx, `warning: ${basename(ctx.file)} already has errors; run "tsdku check"`);
  writeFileSync(ctx.file, check.text, 'utf8');
  return { warnings: check.warnings };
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
  const [author, title, ...more] = spec.split(' | ');
  if (more.length > 0) throw new CliError('give tokens as separate arguments, not inside "Author | Title"', 2);
  return addBook(ctx, author!, title!, tokens);
}

/** Validates and appends one `+` line. Shared by `add`, `add --isbn` and `add --search`. */
export function addBook(ctx: Ctx, author: string, title: string, tokens: string[], extra: Record<string, unknown> = {}): number {
  const id = ctx.values.id as string | undefined;
  const note = ctx.values.note as string | undefined;
  if (note?.includes('\n')) throw new CliError('a note cannot contain line breaks', 2);
  const text = `+ ${ctx.date}${id ? ` [${id}]` : ''} ${author.trim()} | ${title.trim()} | ${tokens.join(' ')}${note ? ` | ${note}` : ''}`;
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) throw new CliError(error?.message ?? 'invalid book');
  const ev = r.event;
  if (ev.op !== '+') throw new CliError('invalid book');
  try {
    return writeEvent(ctx, ev, { id: ev.id, ...extra });
  } catch (e) {
    if (e instanceof CliError && e.message.includes('E_DUPLICATE_ID')) throw new CliError(`${e.message}; choose an id with --id`);
    throw e;
  }
}

function cmdEvent(ctx: Ctx, command: string, rest: string[]): number {
  const [given, ...args] = rest;
  if (given === undefined) throw new CliError(`usage: tsdku ${command} ID`, 2);
  if (!existsSync(ctx.file)) throw new CliError(`file not found: ${ctx.file}`);
  // A merged id is written as the book it was merged into (SPEC 13.2).
  const id = resolveId(loadState(ctx, false).state, given);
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
      const caughtUp = Boolean(ctx.values['caught-up']);
      text = formatLine({ op: '=', ...base, ...(caughtUp ? { caughtUp } : {}), ...(rating !== undefined ? { rating: Number(rating) } : {}) });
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
  const monthArg = ctx.values.month as string | undefined;
  if (monthArg !== undefined && !(/^\d{4}-\d{2}$/.test(monthArg) && isValidDate(`${monthArg}-01`))) throw new CliError(`invalid --month "${monthArg}" (expected YYYY-MM)`, 2);
  const reviewArg = ctx.values.review as string | undefined;
  if (reviewArg !== undefined) {
    if (!/^\d{4}$/.test(reviewArg)) throw new CliError(`invalid --review "${reviewArg}"`, 2);
    const goal = goalProgress(state, Number(reviewArg));
    return printReview(ctx, yearInReview(state, Number(reviewArg)), goal);
  }
  const s = stats(state, { ...(yearArg ? { year: Number(yearArg) } : {}), ...(monthArg ? { month: monthArg } : {}), window });
  // SPEC 14.2: the goal of the year asked for, else of the current year.
  const goal = goalProgress(state, yearArg ? Number(yearArg) : yearOf(ctx.asOf));
  if (ctx.json) {
    out(ctx, JSON.stringify({ ...s, goal: goal ?? null }, null, 2));
    return 0;
  }
  for (const l of goalText(goal, ctx.asOf)) out(ctx, l);
  if (goal) out(ctx, '');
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
  if (t.words > 0) out(ctx, `words read: ${t.words} (pages above are effective pages, ${CONFIG.wordsPerPage} words each when a book has no page count)`);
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

  const v = s.v2;
  const num = (n: number | null) => (n === null ? '-' : String(n));
  out(ctx, '');
  out(ctx, 'month    finished  pages  abandoned');
  for (const m of v.monthly) out(ctx, `${m.period}  ${String(m.finished).padStart(8)}  ${String(m.pages).padStart(5)}  ${String(m.abandoned).padStart(9)}`);
  out(ctx, `ratings: ${v.ratingDistribution.filter((r) => r.value > 0).map((r) => `${r.key}: ${r.value}`).join(', ') || '-'}`);
  out(ctx, `days to finish: median ${num(v.daysToFinish.median)}, mean ${num(v.daysToFinish.mean)} (${v.daysToFinish.count} readings)`);
  out(ctx, `pages per day: median ${num(v.pagesPerDay.median)}, mean ${num(v.pagesPerDay.mean)} (${v.pagesPerDay.count} readings)`);
  out(ctx, `abandon rate: ${v.abandonRate.map((r) => `${r.key} ${Math.round(r.value * 100)}%`).join(', ') || '-'}`);
  out(ctx, `rereads: ${v.rereads.map((r) => `${r.key} ${r.value}`).join(', ') || '-'}`);
  out(ctx, `top authors: ${v.topAuthors.map((a) => `${a.key} (${a.value})`).join(', ') || '-'}`);
  out(ctx, `pile age: ${v.pileAge.map((b) => `${b.key} ${b.value}`).join(', ')}`);
  for (const b of v.oldestInPile) out(ctx, `  ${b.addedOn}  ${b.id} (${b.title})`);
  for (const l of v.lists) out(ctx, `list ${l.list}: ${l.done} / ${l.total} done, ${l.reading} reading, ${l.toRead} to read`);
  return 0;
}

function printReview(ctx: Ctx, r: YearInReview, goal?: GoalProgress): number {
  if (ctx.json) {
    out(ctx, JSON.stringify({ ...r, goal: goal ?? null }, null, 2));
    return 0;
  }
  const book = (b: { id: string; title: string; author: string[]; date: string; rating?: number; pages?: number } | null) =>
    b === null ? '-' : `${b.author.join(' & ')} | ${b.title} (${b.date}${b.pages !== undefined ? `, ${b.pages}p` : ''}${b.rating !== undefined ? `, *${b.rating}` : ''})`;
  out(ctx, `Year in review ${r.year}`);
  for (const l of goalText(goal, ctx.asOf)) out(ctx, l);
  out(ctx, `books finished: ${r.booksFinished}, readings: ${r.readingsFinished}, pages: ${r.pages}, average rating: ${r.avgRating ?? '-'}`);
  out(ctx, `first: ${book(r.first)}`);
  out(ctx, `last: ${book(r.last)}`);
  out(ctx, `longest: ${book(r.longest)}`);
  out(ctx, `shortest: ${book(r.shortest)}`);
  out(ctx, `authors read for the first time: ${r.newAuthors}`);
  out(ctx, `languages: ${r.languages.map((l) => `${l.key} ${l.value}`).join(', ') || '-'}`);
  if (r.highestRated.length > 0) {
    out(ctx, 'highest rated:');
    for (const b of r.highestRated) out(ctx, `  ${book(b)}`);
  }
  for (const l of r.listsCompleted) out(ctx, `list completed ${l.completedOn}: ${l.list} (${l.title})`);
  return 0;
}

/** `tsdku config [set|unset KEY [VALUE]]`. Secrets are never printed. */
async function cmdConfig(ctx: Ctx, rest: string[]): Promise<number> {
  const path = ctx.io.configPath ?? defaultConfigPath(ctx.io.env);
  const [sub, name, value, ...extra] = rest;
  if (sub === undefined || sub === 'show') {
    const config = readConfig(path);
    const envKey = ctx.io.env?.['GOOGLE_BOOKS_API_KEY']?.trim();
    if (ctx.json) {
      out(ctx, JSON.stringify({ path, googleBooksKey: { file: Boolean(config.googleBooksApiKey), environment: Boolean(envKey) } }, null, 2));
      return 0;
    }
    out(ctx, `config file: ${path}${existsSync(path) ? '' : ' (not created yet)'}`);
    out(ctx, `google-books-key: ${describeSecret(config.googleBooksApiKey)}`);
    if (envKey) out(ctx, `GOOGLE_BOOKS_API_KEY is set in the environment and wins over the file: ${describeSecret(envKey)}`);
    return 0;
  }
  if (sub === 'path') {
    out(ctx, path);
    return 0;
  }
  if (sub !== 'set' && sub !== 'unset') throw new CliError(`unknown config command "${sub}" (show, path, set, unset)`, 2);
  const field = name === undefined ? undefined : CONFIG_KEYS[name];
  if (!field) throw new CliError(`usage: tsdku config ${sub} ${Object.keys(CONFIG_KEYS).join('|')}${sub === 'set' ? ' [VALUE]' : ''}`, 2);
  if (extra.length > 0 || (sub === 'unset' && value !== undefined)) throw new CliError('unexpected arguments', 2);

  const config = readConfig(path);
  if (sub === 'unset') {
    delete config[field];
    writeConfig(path, config);
    out(ctx, `${name} removed from ${path}`);
    return 0;
  }
  let v = value;
  if (v === undefined) {
    // Asking keeps the key out of the shell history.
    if (!ctx.io.prompt) throw new CliError(`give the value, or run on a terminal: tsdku config set ${name}`, 2);
    v = await ctx.io.prompt(`${name}: `);
  }
  v = v.trim();
  if (v === '' || /\s/.test(v)) throw new CliError('the value cannot be empty or contain spaces', 2);
  config[field] = v;
  writeConfig(path, config);
  out(ctx, `${name} saved in ${path}: ${describeSecret(v)}`);
  return 0;
}

export function describeLastReading(b: Book): string {
  const r = b.readings[b.readings.length - 1];
  if (!r) return '-';
  if (r.outcome === 'open') return `reading since ${r.start}${b.state === 'paused' && b.pausedUntil ? `, paused until ${b.pausedUntil}` : ''}`;
  if (r.outcome === 'abandoned') return `abandoned ${r.end}`;
  if (r.outcome === 'caught-up') return `caught up ${r.end}`;
  return `finished ${r.end ?? '?'}${r.rating !== undefined ? ` *${r.rating}` : ''}`;
}

/** Parses a generated `&` line exactly like a hand-written one, then appends it. */
function writeListLine(ctx: Ctx, text: string): number {
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) throw new CliError(error?.message ?? `invalid line "${text}"`);
  return writeEvent(ctx, r.event);
}

function cmdList(ctx: Ctx, rest: string[]): number {
  const [sub, id, ...args] = rest;
  const note = ctx.values.note as string | undefined;
  if (note?.includes('\n') || note?.includes(' | ')) throw new CliError('a note cannot contain line breaks or " | "', 2);
  const noteSuffix = note ? ` | ${note}` : '';
  const needId = () => {
    if (id === undefined) throw new CliError(`usage: tsdku list ${sub} ID ...`, 2);
    return id;
  };
  const isWrite = sub !== undefined && sub !== 'show' && sub !== 'export';
  if (isWrite && !existsSync(ctx.file)) throw new CliError(`file not found: ${ctx.file}`);

  switch (sub) {
    case undefined: {
      const { state } = loadState(ctx);
      const lists = state.lists.filter((l) => ctx.values.all || l.status === 'open');
      if (ctx.json) {
        out(ctx, JSON.stringify(lists.map((l) => ({ ...l, progress: progress(l, state) })), null, 2));
        return 0;
      }
      if (lists.length === 0) out(ctx, ctx.values.all ? 'no lists' : 'no open lists');
      for (const l of lists) {
        out(ctx, `${l.id}  ${l.title}  ${progress(l, state).label}${l.status === 'archived' ? ' (archived)' : ''}`);
      }
      return 0;
    }
    case 'show': {
      const { state } = loadState(ctx);
      const l = findList(state, needId());
      if (!l) throw new CliError(`unknown list "${id}"`);
      const p = progress(l, state);
      const books = l.members.map((m) => findBook(state, m)!).filter(Boolean);
      if (ctx.json) {
        out(ctx, JSON.stringify({ ...l, progress: p, books: books.map((b) => ({ id: b.id, title: b.title, author: b.author, state: b.state, status: b.status, lastReading: b.readings[b.readings.length - 1] ?? null })) }, null, 2));
        return 0;
      }
      out(ctx, `${l.id}: ${l.title} (${l.status}), ${p.label} done`);
      if (l.note) out(ctx, l.note);
      const width = String(books.length).length;
      books.forEach((b, i) => {
        out(ctx, `${String(i + 1).padStart(width)}. ${b.id}  ${b.author.join(' & ')} | ${b.title}  ${b.state}, ${b.status}  ${describeLastReading(b)}`);
      });
      const toGet = [...p.toRead.wanted, ...p.toRead.unknown];
      if (toGet.length > 0) out(ctx, `to obtain: ${toGet.join(', ')}`);
      return 0;
    }
    case 'export': {
      // SPEC 14.3: one list as Markdown (default) or CSV, to standard output or --out.
      const listId = needId();
      if (args.length > 0) throw new CliError(`unexpected arguments: ${args.join(' ')}`, 2);
      const format = (ctx.values.format ?? 'markdown') as string;
      const fmt = format === 'md' ? 'markdown' : format;
      if (!(LIST_EXPORT_FORMATS as readonly string[]).includes(fmt)) throw new CliError(`invalid --format "${format}" (expected ${LIST_EXPORT_FORMATS.join(', ')})`, 2);
      const { state } = loadState(ctx);
      const r = exportList(state, listId, fmt as ListExportFormat);
      if (!r) throw new CliError(`unknown list "${listId}"`);
      const target = ctx.values.out;
      if (typeof target !== 'string') {
        ctx.io.stdout(r.text);
      } else {
        const path = resolve(ctx.io.cwd, target);
        writeFileSync(path, r.text, 'utf8');
        ctx.io.stderr(`wrote list ${listId} to ${path}\n`);
      }
      return 0;
    }
    case 'new': {
      const listId = needId();
      const [title, ...extra] = args;
      if (title === undefined || title.trim() === '' || extra.length > 0) throw new CliError('usage: tsdku list new ID "Title" [--note TEXT] [--from "CONDITIONS" | --from-recipe NAME]', 2);
      if (title.includes(' | ')) throw new CliError('a title cannot contain " | "', 2);
      const from = ctx.values.from as string | undefined;
      const fromRecipe = ctx.values['from-recipe'] as string | undefined;
      if (from !== undefined && fromRecipe !== undefined) throw new CliError('use --from or --from-recipe, not both', 2);
      const create = parseLine(`& ${ctx.date} [${listId}] ${title.trim()}${noteSuffix}`, 1);
      const createError = create.diagnostics.find((d) => d.level === 'error');
      if (!create.event || createError) throw new CliError(createError?.message ?? 'invalid list');

      let ids: string[] | undefined;
      if (from !== undefined || fromRecipe !== undefined) {
        const { state } = loadState(ctx);
        if (from !== undefined) {
          const conds = parseFilterLine(from);
          if (!conds) throw new CliError(`malformed conditions "${from}"`, 2);
          ids = starterFromConditions(state, conds);
        } else {
          const recipe = findRecipe(loadRecipes(ctx), fromRecipe);
          if (!recipe) throw new CliError(`unknown recipe "${fromRecipe}"`);
          ids = starterFromRecipe(state, recipe, ctx.asOf);
        }
      }
      const lines = [formatLine(create.event)];
      if (ids && ids.length > 0) lines.push(formatLine({ op: '&', sub: '+', line: 0, date: ctx.date, list: listId, ids }));
      const { warnings } = appendLines(ctx, lines);
      const noMatch = ids !== undefined && ids.length === 0;
      if (ctx.json) out(ctx, JSON.stringify({ lines, members: ids ?? [], warnings }, null, 2));
      else {
        for (const l of lines) out(ctx, l);
        if (noMatch) err(ctx, 'warning: no book matches; the list was created empty');
      }
      return 0;
    }
    case 'add':
    case 'remove':
    case 'order': {
      const listId = needId();
      if (args.length === 0) throw new CliError(`usage: tsdku list ${sub} ID BOOK...`, 2);
      const op = sub === 'add' ? '+' : sub === 'remove' ? '-' : '=';
      const { state } = loadState(ctx, false);
      const ids = [...new Set(args.map((a) => resolveId(state, a)))];
      return writeListLine(ctx, `& ${ctx.date} ${listId} ${op} ${ids.join(' ')}${noteSuffix}`);
    }
    case 'rename': {
      const listId = needId();
      const [title, ...extra] = args;
      if (title === undefined || title.trim() === '' || extra.length > 0) throw new CliError('usage: tsdku list rename ID "Title" [--note TEXT]', 2);
      if (title.includes(' | ')) throw new CliError('a title cannot contain " | "', 2);
      return writeListLine(ctx, `& ${ctx.date} ${listId} @ ${title.trim()}${noteSuffix}`);
    }
    case 'archive':
    case 'reopen': {
      const listId = needId();
      if (args.length > 0) throw new CliError(`unexpected arguments: ${args.join(' ')}`, 2);
      return writeListLine(ctx, `& ${ctx.date} ${listId} ${sub === 'archive' ? 'x' : '^'}${noteSuffix}`);
    }
    default:
      throw new CliError(`unknown list command "${sub}" (show, new, add, remove, order, rename, archive, reopen)`, 2);
  }
}

export type { Ctx };
