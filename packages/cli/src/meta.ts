import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { classifyToken, parseFilterLine, type Token } from '@zeruhur/tsundoku-core';
import {
  defaultProviders,
  enrich,
  proposalFromChoice,
  ENRICH_FIELDS,
  lookupIsbn,
  searchBooks,
  throttle,
  toIsbn13,
  withCache,
  withHeaders,
  withRetry,
  type CachedResponse,
  type Candidate,
  type EnrichField,
  type EnrichItem,
  type FetchLike,
  type MergedRecord,
  type MetadataOptions,
  type ResponseStore,
} from '@zeruhur/tsundoku-metadata';
import { addBook, appendLines, CliError, err, loadState, out, type Ctx, type Io } from './cli.js';
import { readConfig } from './config.js';

/** A descriptive User-Agent, as Open Library asks; no personal details. */
const USER_AGENT = 'tsundoku-cli/0.1 (reading list tool)';

/** The user cache folder: %LOCALAPPDATA%, ~/Library/Caches or $XDG_CACHE_HOME. */
export function defaultCacheDir(env: Record<string, string | undefined> = process.env): string {
  if (process.platform === 'win32') return join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'tsundoku', 'cache');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Caches', 'tsundoku');
  return join(env['XDG_CACHE_HOME'] ?? join(homedir(), '.cache'), 'tsundoku');
}

/** One JSON file per URL, named by its hash (so an API key in a URL never becomes a file name). */
function diskStore(dir: string): ResponseStore {
  const path = (key: string) => join(dir, `${createHash('sha256').update(key).digest('hex')}.json`);
  return {
    async get(key) {
      const p = path(key);
      if (!existsSync(p)) return undefined;
      try {
        return JSON.parse(readFileSync(p, 'utf8')) as CachedResponse;
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path(key), JSON.stringify(value));
    },
  };
}

/** Network access with User-Agent, one request at a time with a pause, and a 30-day disk cache. */
function metadataOptions(ctx: Ctx): MetadataOptions {
  const base = ctx.io.fetch;
  if (!base) throw new CliError('no network access available in this environment', 3);
  const delayArg = ctx.values.delay as string | undefined;
  const delay = delayArg === undefined ? 1 : Number(delayArg);
  if (!(delay >= 0)) throw new CliError(`invalid --delay "${delayArg}" (seconds)`, 2);
  // Connections to Open Library can take more than Node's 10-second connect
  // timeout: retry network errors and server errors, inside the throttle so a
  // retry keeps its turn.
  const retrying = withRetry(withHeaders(base, { 'User-Agent': USER_AGENT }), {
    ...(ctx.io.sleep ? { sleep: ctx.io.sleep } : {}),
    onRetry: (url, attempt, reason) => {
      if (!ctx.json) err(ctx, `retry ${attempt}/3 for ${new URL(url).hostname} (${reason})`);
    },
  });
  let f: FetchLike = throttle(retrying, delay * 1000, ctx.io.sleep);
  if (!ctx.values['no-cache']) f = withCache(f, diskStore(ctx.io.cacheDir ?? defaultCacheDir(ctx.io.env)));
  return { fetch: f, providers: defaultProviders(googleBooksKey(ctx.io)) };
}

/** The Google Books key: the environment variable wins over the config file. */
export function googleBooksKey(io: Io): string | undefined {
  const fromEnv = io.env?.['GOOGLE_BOOKS_API_KEY']?.trim();
  if (fromEnv) return fromEnv;
  return io.configPath ? readConfig(io.configPath).googleBooksApiKey : undefined;
}

/** Explains a Google Books 429 when no key is set: keyless requests often have no quota at all. */
export function explainProviderMessage(message: string, hasKey: boolean): string {
  if (message === 'googlebooks: HTTP 429' && !hasKey) {
    return `${message} (quota exceeded; no API key: run "tsdku config set google-books-key" or set GOOGLE_BOOKS_API_KEY)`;
  }
  return message;
}

function warnAll(ctx: Ctx, warnings: string[]): void {
  const hasKey = googleBooksKey(ctx.io) !== undefined;
  for (const w of new Set(warnings)) err(ctx, `warning: ${explainProviderMessage(w, hasKey)}`);
}

function looksLikeIsbn(s: string): boolean {
  return /^[\d\s-]+[\dXx]$/.test(s.trim()) && toIsbn13(s) !== undefined;
}

function describeCandidate(c: Candidate): string {
  const bits = [c.year !== undefined ? `${c.year}${c.yearUncertain ? '?' : ''}` : '', c.pages !== undefined ? `${c.pages}p` : '', c.language ?? '', c.isbn13 ? `isbn:${c.isbn13}` : ''].filter(Boolean);
  return `${c.authors.join(' & ') || '(no author)'} | ${c.title}${bits.length ? ` (${bits.join(', ')})` : ''} [${c.provider}]`;
}

function printRecord(ctx: Ctx, r: MergedRecord): void {
  const row = (label: string, value: string | number | undefined, field: keyof MergedRecord['sources'], note = '') => {
    if (value === undefined || value === '') return;
    out(ctx, `${label.padEnd(8)} ${value}  (${r.sources[field]}${note})`);
  };
  row('title', r.title, 'title');
  row('authors', r.authors?.join(' & '), 'authors');
  row('year', r.year, 'year', r.yearUncertain ? ', edition date, uncertain' : '');
  row('pages', r.pages, 'pages');
  row('language', r.language, 'language');
  row('isbn13', r.isbn13, 'isbn13');
  row('isbn10', r.isbn10, 'isbn10');
  row('cover', r.coverUrl, 'coverUrl');
  for (const s of r.sourceUrls) out(ctx, `source   ${s.url}  (${s.provider})`);
}

/** `tsdku lookup ISBN` or `tsdku lookup "TEXT" [--title T] [--author A]` (SPEC 9.3). */
export async function cmdLookup(ctx: Ctx, rest: string[]): Promise<number> {
  const text = rest.join(' ').trim();
  const title = ctx.values.title as string | undefined;
  const author = ctx.values.author as string | undefined;
  if (text === '' && !title && !author) throw new CliError('usage: tsdku lookup ISBN | "TEXT" [--title T] [--author A]', 2);
  const opts = metadataOptions(ctx);

  if (text !== '' && !title && !author && looksLikeIsbn(text)) {
    const { result, warnings } = await lookupIsbn(text, opts);
    warnAll(ctx, warnings);
    if (!result) throw new CliError(`no record found for ISBN ${text}`);
    if (ctx.json) out(ctx, JSON.stringify(result, null, 2));
    else printRecord(ctx, result);
    return 0;
  }

  const { result, warnings } = await searchBooks({ ...(text ? { text } : {}), ...(title ? { title } : {}), ...(author ? { author } : {}) }, opts);
  warnAll(ctx, warnings);
  if (ctx.json) {
    out(ctx, JSON.stringify(result, null, 2));
    return 0;
  }
  if (result.length === 0) out(ctx, 'no candidates');
  result.forEach((c, i) => out(ctx, `${String(i + 1).padStart(2)}. ${describeCandidate(c)}\n    ${c.sourceUrl}`));
  return 0;
}

/** Tokens from a record; tokens the user gave win over looked-up ones of the same kind. */
function tokensFor(values: { pages?: number; language?: string; year?: number; isbn13?: string }, userTokens: string[]): string[] {
  const userKinds = new Set(
    userTokens
      .map((t) => classifyToken(t, '+'))
      .filter((r): r is { ok: true; token: Token } => r.ok)
      .map((r) => r.token.kind),
  );
  const looked: [Token['kind'], string | undefined][] = [
    ['pages', values.pages !== undefined ? `${values.pages}p` : undefined],
    ['language', values.language],
    ['year', values.year !== undefined ? `year:${values.year}` : undefined],
    ['isbn', values.isbn13 ? `isbn:${values.isbn13}` : undefined],
  ];
  return [...looked.filter(([k, v]) => v !== undefined && !userKinds.has(k)).map(([, v]) => v!), ...userTokens];
}

/** Notation-safe author and title: ` | ` would split the line. */
function clean(s: string): string {
  return s.replace(/ \| /g, ' / ').replace(/\s+/g, ' ').trim();
}

/** `tsdku add --isbn ISBN [tokens]` and `tsdku add --search "TEXT" [tokens]` (SPEC 9.3). */
export async function cmdAddFromMetadata(ctx: Ctx, tokens: string[]): Promise<number> {
  const isbn = ctx.values.isbn as string | undefined;
  const search = ctx.values.search as string | undefined;
  if (isbn !== undefined && search !== undefined) throw new CliError('use --isbn or --search, not both', 2);
  const opts = metadataOptions(ctx);

  let title: string | undefined;
  let authors: string[] = [];
  let values: { pages?: number; language?: string; year?: number; isbn13?: string } = {};
  let provenance: string[] = [];

  if (isbn !== undefined) {
    if (!toIsbn13(isbn)) throw new CliError(`invalid ISBN "${isbn}"`, 2);
    const { result, warnings } = await lookupIsbn(isbn, opts);
    warnAll(ctx, warnings);
    if (!result) throw new CliError(`no record found for ISBN ${isbn}; add the book by hand with tsdku add "Author | Title" isbn:${isbn}`);
    title = result.title;
    authors = result.authors ?? [];
    values = { ...(result.pages !== undefined ? { pages: result.pages } : {}), ...(result.language ? { language: result.language } : {}), ...(result.year !== undefined ? { year: result.year } : {}), isbn13: result.isbn13 ?? toIsbn13(isbn)! };
    provenance = Object.entries(result.sources).map(([f, p]) => `${f}: ${p}${f === 'year' && result.yearUncertain ? ' (edition date, uncertain)' : ''}`);
  } else {
    if (!search || search.trim() === '') throw new CliError('usage: tsdku add --search "TEXT" [tokens...]', 2);
    const { result, warnings } = await searchBooks({ text: search }, opts);
    warnAll(ctx, warnings);
    if (result.length === 0) throw new CliError(`no candidates for "${search}"`);
    if (!ctx.io.prompt) throw new CliError('add --search needs a terminal to pick a candidate; use tsdku lookup, then tsdku add --isbn', 2);
    result.forEach((c, i) => err(ctx, `${String(i + 1).padStart(2)}. ${describeCandidate(c)}`));
    const answer = (await ctx.io.prompt(`Pick 1-${result.length} (empty to cancel): `)).trim();
    if (answer === '') {
      out(ctx, 'not written');
      return 0;
    }
    const c = result[Number(answer) - 1];
    if (!c || !/^\d+$/.test(answer)) throw new CliError(`invalid choice "${answer}"`, 2);
    title = c.title;
    authors = c.authors;
    values = { ...(c.pages !== undefined ? { pages: c.pages } : {}), ...(c.language ? { language: c.language } : {}), ...(c.year !== undefined ? { year: c.year } : {}), ...(c.isbn13 ? { isbn13: c.isbn13 } : {}) };
    provenance = [`all fields: ${c.provider}${c.yearUncertain ? ' (year is an edition date, uncertain)' : ''}`];
  }

  if (!title || authors.length === 0) throw new CliError('the record has no title or no author; add the book by hand');
  if (!ctx.json) for (const p of provenance) err(ctx, `source ${p}`);
  return addBook(ctx, clean(authors.join(' & ')), clean(title), tokensFor(values, tokens), { sources: provenance });
}

/** `tsdku enrich [--filter] [--only] [--dry-run] [--yes]` (SPEC 9.4). */
export async function cmdEnrich(ctx: Ctx, rest: string[]): Promise<number> {
  if (rest.length > 0) throw new CliError(`unexpected arguments: ${rest.join(' ')}`, 2);
  const dryRun = Boolean(ctx.values['dry-run']);
  const yes = Boolean(ctx.values.yes);
  if (!dryRun && !yes && !ctx.io.prompt) throw new CliError('enrich needs a terminal to confirm, or --yes (strong matches only), or --dry-run', 2);

  const filterArg = ctx.values.filter as string | undefined;
  const filter = filterArg !== undefined ? parseFilterLine(filterArg) : undefined;
  if (filter === null) throw new CliError(`malformed conditions "${filterArg}"`, 2);
  const onlyArg = ctx.values.only as string | undefined;
  const fields = onlyArg !== undefined ? onlyArg.split(',').map((s) => s.trim()) : [...ENRICH_FIELDS];
  const bad = fields.find((f) => !ENRICH_FIELDS.includes(f as EnrichField));
  if (bad !== undefined || fields.length === 0) throw new CliError(`invalid --only "${onlyArg}" (isbn, pages, year, lang)`, 2);

  const { state } = loadState(ctx);
  const opts = metadataOptions(ctx);
  const warnings: string[] = [];
  const filled: string[] = [];
  const declined: string[] = [];
  const doubtful: Extract<EnrichItem, { kind: 'doubtful' }>[] = [];
  const notFound: Extract<EnrichItem, { kind: 'not-found' }>[] = [];
  const noData: Extract<EnrichItem, { kind: 'no-data' }>[] = [];
  const proposed: Extract<EnrichItem, { kind: 'proposal' }>[] = [];
  let skipAll = false;
  let skipDoubtful = false;
  const chosen: string[] = [];
  // Doubtful books are offered for a choice only on a terminal, in a writing run
  // without --yes (which accepts strong matches only).
  const canChoose = !dryRun && !yes && ctx.io.prompt !== undefined && !ctx.json;

  for await (const item of enrich(state, { ...opts, date: ctx.date, fields: fields as EnrichField[], ...(filter ? { filter } : {}) }, warnings)) {
    if (item.kind === 'doubtful') {
      doubtful.push(item);
      if (ctx.json) continue;
      out(ctx, `doubtful: ${item.id} (${item.author.join(' & ')} | ${item.title}), no strong match. Missing: ${item.missing.join(', ')}. Top candidates:`);
      item.candidates.forEach((c, i) => {
        out(ctx, `  ${i + 1}. ${describeCandidate(c)}`);
        out(ctx, `     ${c.sourceUrl}`);
      });
      if (!canChoose || skipDoubtful) continue;
      const n = item.candidates.length;
      for (;;) {
        const a = (await ctx.io.prompt!(`Pick 1-${n} to use that record, [n]one, or [s]kip all doubtful: `)).trim().toLowerCase();
        if (a === 's' || a === 'skip') {
          skipDoubtful = true;
          break;
        }
        if (a === '' || a === 'n' || a === 'no' || a === 'none') break;
        const c = /^\d+$/.test(a) ? item.candidates[Number(a) - 1] : undefined;
        if (!c) {
          out(ctx, `  answer with a number from 1 to ${n}, n or s`);
          continue;
        }
        const p = proposalFromChoice(item, c, ctx.date);
        if (!p) {
          out(ctx, `  that record has no value for ${item.missing.join(', ')} (the language is taken only from an edition with an ISBN); nothing written`);
          break;
        }
        const vals = p.values.map((v) => `${v.field} ${v.value} (${v.provider}${v.uncertain ? ', edition date, uncertain' : ''})`).join(', ');
        out(ctx, `  chosen: ${vals}`);
        out(ctx, `  ${p.line}`);
        appendLines(ctx, [p.line]);
        chosen.push(item.id);
        break;
      }
      continue;
    }
    if (item.kind === 'not-found') {
      notFound.push(item);
      if (!ctx.json) out(ctx, `not found: ${item.id} (${item.title}): ${item.reason}`);
      continue;
    }
    if (item.kind === 'no-data') {
      noData.push(item);
      if (!ctx.json) out(ctx, `nothing new: ${item.id} (${item.title}): found, but no value for ${item.missing.join(', ')}${item.reason ? ` (${item.reason})` : ''}`);
      continue;
    }
    proposed.push(item);
    if (!ctx.json) {
      const vals = item.values.map((v) => `${v.field} ${v.value} (${v.provider}${v.uncertain ? ', edition date, uncertain' : ''})`).join(', ');
      out(ctx, `${item.id} (${item.title}), ${item.match === 'isbn' ? 'by ISBN' : 'strong match'}: ${vals}`);
      out(ctx, `  ${item.line}`);
    }
    if (dryRun || skipAll) continue;
    let accept = yes;
    if (!yes) {
      const a = (await ctx.io.prompt!('Write this line? [y]es / [n]o / [s]kip all: ')).trim().toLowerCase();
      if (a === 's' || a === 'skip') {
        skipAll = true;
        continue;
      }
      accept = a === 'y' || a === 'yes';
    }
    if (!accept) {
      declined.push(item.id);
      continue;
    }
    // Appended one by one: an interrupted run can simply be started again.
    appendLines(ctx, [item.line]);
    filled.push(item.id);
  }
  warnAll(ctx, warnings);

  const summary = {
    filled: filled.length,
    proposed: proposed.length,
    declined: declined.length,
    doubtful: doubtful.length,
    notFound: notFound.length,
    nothingNew: noData.length,
    chosen: chosen.length,
  };
  if (ctx.json) {
    out(ctx, JSON.stringify({ dryRun, summary, proposals: proposed.map((p) => ({ id: p.id, line: p.line, match: p.match, values: p.values })), written: filled, doubtful, notFound, nothingNew: noData }, null, 2));
  } else {
    const picked = summary.chosen > 0 ? ` (${summary.chosen} filled by choice)` : '';
    out(ctx, `${dryRun ? 'dry run: ' : ''}proposed ${summary.proposed}, filled ${summary.filled}, doubtful ${summary.doubtful}${picked}, not found ${summary.notFound}, nothing new ${summary.nothingNew}`);
  }
  return 0;
}
