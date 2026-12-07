import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { checkUndo, findBook, findDuplicates, formatDiagnostic, parseLine, type Book, type State } from '@zeruhur/tsundoku-core';
import { appendLines, CliError, describeLastReading, err, loadState, moodConfig, out, type Ctx } from './cli.js';

/**
 * Data maintenance (SPEC 13): rename, dupes, merge, distinct, undo.
 */

function requireBook(state: State, id: string | undefined, usage: string): Book {
  if (id === undefined) throw new CliError(usage, 2);
  const b = findBook(state, id);
  if (!b) throw new CliError(`unknown id "${id}"`);
  return b;
}

function writeLine(ctx: Ctx, text: string, extra: Record<string, unknown> = {}): number {
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) throw new CliError(error?.message ?? `invalid line "${text}"`);
  const { warnings } = appendLines(ctx, [text]);
  if (ctx.json) out(ctx, JSON.stringify({ line: text, ...extra, warnings }, null, 2));
  else {
    for (const w of warnings) err(ctx, `warning ${w.code}: ${w.message}`);
    out(ctx, text);
  }
  return 0;
}

function noteSuffix(ctx: Ctx): string {
  const note = ctx.values.note as string | undefined;
  if (note?.includes('\n') || note?.includes(' | ')) throw new CliError('a note cannot contain line breaks or " | "', 2);
  return note ? ` | ${note}` : '';
}

function bookLine(b: Book): string {
  const parts = [`${b.id}  ${b.author.join(' & ')} | ${b.title}`];
  const facts = [
    b.pages !== undefined ? `${b.pages}p` : '',
    b.language ?? '',
    b.year !== undefined ? `year:${b.year}` : '',
    b.formats.length > 0 ? b.formats.join('+') : '',
    b.isbn ? `isbn:${b.isbn}` : '',
    b.asin ? `asin:${b.asin}` : '',
    b.state,
    describeLastReading(b),
  ].filter((x) => x !== '' && x !== '-');
  if (facts.length > 0) parts.push(`    ${facts.join('  ')}`);
  return parts.join('\n');
}

/** `tsdku rename ID [--author TEXT] [--title TEXT] [--note TEXT]` (SPEC 13.1, 13.7). */
export function cmdRename(ctx: Ctx, rest: string[]): number {
  const usage = 'usage: tsdku rename ID [--author TEXT] [--title TEXT] [--note TEXT]';
  if (rest.length !== 1) throw new CliError(usage, 2);
  const { state } = loadState(ctx);
  const b = requireBook(state, rest[0], usage);
  const author = (ctx.values.author as string | undefined)?.trim();
  const title = (ctx.values.title as string | undefined)?.trim();
  if (!author && !title) throw new CliError('give --author, --title or both', 2);
  for (const v of [author, title]) if (v?.includes(' | ') || v?.includes('\n')) throw new CliError('author and title cannot contain " | " or line breaks', 2);
  const head = `% ${ctx.date} ${b.id}${author ? ` ${author}` : ''}`;
  const note = noteSuffix(ctx);
  const text = title ? `${head} | ${title}${note}` : note ? `${head} |${note}` : head;
  return writeLine(ctx, text, { id: b.id });
}

/** `tsdku dupes [--likely] [--json]` (SPEC 13.5). */
export function cmdDupes(ctx: Ctx, rest: string[]): number {
  if (rest.length > 0) throw new CliError('usage: tsdku dupes [--likely] [--json]', 2);
  const { state } = loadState(ctx);
  let groups = findDuplicates(state);
  if (ctx.values.likely) groups = groups.filter((g) => g.confidence === 'likely');
  if (ctx.json) {
    out(ctx, JSON.stringify(groups, null, 2));
    return 0;
  }
  if (groups.length === 0) {
    out(ctx, 'no probable duplicates');
    return 0;
  }
  groups.forEach((g, i) => {
    if (i > 0) out(ctx, '');
    const reasons = [...new Set(g.pairs.map((p) => p.reason))].join(', ');
    out(ctx, `${g.confidence} (${reasons})`);
    for (const id of g.ids) out(ctx, `  ${bookLine(findBook(state, id)!).replace(/\n/g, '\n  ')}`);
    out(ctx, `  merge: tsdku merge ${g.ids[0]} ${g.ids[1]}    different works: tsdku distinct ${g.ids[0]} ${g.ids[1]}`);
  });
  out(ctx, `\n${groups.length} group${groups.length === 1 ? '' : 's'}`);
  return 0;
}

/** What the `+` line of `drop` adds to `keep` (SPEC 13.2), for the preview. */
function contribution(keep: Book, drop: Book): string[] {
  const out: string[] = [];
  const fill = (name: string, k: unknown, d: unknown, show = String(d)) => {
    if (k === undefined && d !== undefined) out.push(`${name} ${show}`);
  };
  fill('pages', keep.pages, drop.pages);
  fill('words', keep.words, drop.words);
  fill('language', keep.language, drop.language);
  fill('year', keep.year, drop.year);
  fill('series', keep.series, drop.series, drop.series ? `${drop.series.id}/${drop.series.number}` : '');
  fill('isbn', keep.isbn, drop.isbn);
  fill('asin', keep.asin, drop.asin);
  fill('cover', keep.cover, drop.cover);
  fill('url', keep.url, drop.url);
  if (keep.status === 'unknown' && drop.status !== 'unknown') out.push(`status ${drop.status}`);
  const formats = drop.formats.filter((f) => !keep.formats.includes(f));
  if (formats.length > 0) out.push(`formats ${formats.join(', ')}`);
  const tags = drop.tags.filter((t) => !keep.tags.includes(t));
  if (tags.length > 0) out.push(`tags ${tags.map((t) => `#${t}`).join(' ')}`);
  const moods = drop.moods.filter((m) => !keep.moods.includes(m));
  if (moods.length > 0) out.push(`moods ${moods.map((m) => `~${m}`).join(' ')}`);
  if (drop.readings.length > 0) out.push(`${drop.readings.length} reading${drop.readings.length === 1 ? '' : 's'}`);
  if (drop.lists.length > 0) out.push(`lists ${drop.lists.join(', ')}`);
  return out;
}

/** `tsdku merge KEEP DROP [--yes] [--note TEXT]` (SPEC 13.2, 13.7). */
export async function cmdMerge(ctx: Ctx, rest: string[]): Promise<number> {
  const usage = 'usage: tsdku merge KEEP DROP [--yes] [--note TEXT]';
  if (rest.length !== 2) throw new CliError(usage, 2);
  const { state } = loadState(ctx);
  const keep = requireBook(state, rest[0], usage);
  const drop = requireBook(state, rest[1], usage);
  if (keep.id === drop.id) throw new CliError(`"${rest[0]}" and "${rest[1]}" are already the same book`);
  const text = `< ${ctx.date} ${keep.id} ${drop.id}${noteSuffix(ctx)}`;
  if (!ctx.json) {
    out(ctx, `keep:  ${bookLine(keep).replace(/\n/g, '\n       ')}`);
    out(ctx, `drop:  ${bookLine(drop).replace(/\n/g, '\n       ')}`);
    const adds = contribution(keep, drop);
    out(ctx, `${drop.id} brings: ${adds.length > 0 ? adds.join('; ') : 'nothing new'}`);
  }
  if (!ctx.values.yes) {
    if (!ctx.io.prompt) throw new CliError('not written: use --yes to merge without a prompt', 2);
    const a = (await ctx.io.prompt(`Merge ${drop.id} into ${keep.id}? [y/N] `)).trim().toLowerCase();
    if (a !== 'y' && a !== 'yes') {
      out(ctx, 'nothing written');
      return 0;
    }
  }
  return writeLine(ctx, text, { keep: keep.id, drop: drop.id });
}

/** `tsdku distinct A B` (SPEC 13.4, 13.7). */
export function cmdDistinct(ctx: Ctx, rest: string[]): number {
  const usage = 'usage: tsdku distinct A B';
  if (rest.length !== 2) throw new CliError(usage, 2);
  const { state } = loadState(ctx);
  const a = requireBook(state, rest[0], usage);
  const b = requireBook(state, rest[1], usage);
  if (a.id === b.id) throw new CliError(`"${rest[0]}" and "${rest[1]}" are the same book`);
  if (a.distinct.includes(b.id) || b.distinct.includes(a.id)) {
    out(ctx, `${a.id} and ${b.id} are already marked as different works`);
    return 0;
  }
  return writeLine(ctx, `@ ${ctx.date} ${a.id} distinct:${b.id}${noteSuffix(ctx)}`);
}

/** `tsdku undo [N] [--yes] [--force]` (SPEC 13.6). */
export async function cmdUndo(ctx: Ctx, rest: string[]): Promise<number> {
  const usage = 'usage: tsdku undo [N] [--yes] [--force]';
  if (rest.length > 1) throw new CliError(usage, 2);
  const n = rest[0] === undefined ? 1 : Number(rest[0]);
  if (!Number.isInteger(n) || n < 1) throw new CliError(usage, 2);
  if (!existsSync(ctx.file)) throw new CliError(`file not found: ${ctx.file}`);
  const existing = readFileSync(ctx.file, 'utf8');
  const u = checkUndo(existing, n, ctx.asOf, moodConfig(ctx));
  if (u.removed.length === 0) {
    out(ctx, 'nothing to undo');
    return 0;
  }
  if (u.newErrors.length > 0 && !ctx.values.force) {
    throw new CliError(`not undone: the rest of the file would have errors:\n${u.newErrors.map(formatDiagnostic).join('\n')}\nuse --force to remove the lines anyway`);
  }
  if (!ctx.json) {
    out(ctx, `${u.removed.length === 1 ? 'line' : `${u.removed.length} lines`} to remove:`);
    for (const l of u.removed) out(ctx, `  ${l}`);
  }
  if (!ctx.values.yes) {
    if (!ctx.io.prompt) throw new CliError('not undone: use --yes to remove the lines without a prompt', 2);
    const a = (await ctx.io.prompt('Remove? [y/N] ')).trim().toLowerCase();
    if (a !== 'y' && a !== 'yes') {
      out(ctx, 'nothing removed');
      return 0;
    }
  }
  writeFileSync(ctx.file, u.text, 'utf8');
  if (ctx.json) out(ctx, JSON.stringify({ removed: u.removed, newErrors: u.newErrors }, null, 2));
  else out(ctx, `removed ${u.removed.length} line${u.removed.length === 1 ? '' : 's'}`);
  return 0;
}
