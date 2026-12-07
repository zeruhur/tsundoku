import { createSeriesIdAssigner, existingSeries, detectParenSeries, detectVolumeSeries, formatLine, isValidId, seriesNameEvents, type Book, type State } from '@zeruhur/tsundoku-core';
import { appendLines, CliError, describeLastReading, loadState, out, type Ctx } from './cli.js';

interface SeriesRow {
  id: string;
  /** Display name (SPEC 14.1), when the series has one. */
  name?: string;
  volumes: number;
  read: number;
  /** Lowest volume that is not read or removed: the one the series gate lets through (SPEC 10.4). */
  next: { id: string; number: number; title: string; state: Book['state']; status: Book['status'] } | null;
}

function volumesOf(state: State, id: string): Book[] {
  return state.books
    .filter((b) => b.series?.id === id)
    .sort((a, b) => a.series!.number - b.series!.number || (a.id < b.id ? -1 : 1));
}

function seriesRows(state: State): SeriesRow[] {
  const ids = [...new Set(state.books.map((b) => b.series?.id).filter((x): x is string => x !== undefined))].sort();
  return ids.map((id) => {
    const vols = volumesOf(state, id);
    const next = vols.find((b) => b.state !== 'read' && b.state !== 'removed');
    const name = state.seriesNames[id];
    return {
      id,
      ...(name !== undefined ? { name } : {}),
      volumes: vols.length,
      read: vols.filter((b) => b.state === 'read').length,
      next: next ? { id: next.id, number: next.series!.number, title: next.title, state: next.state, status: next.status } : null,
    };
  });
}

interface Proposal {
  id: string;
  title: string;
  series: string;
  number: number;
  source: 'parenthesized' | 'volume';
  line: string;
  /** `/` line naming a new series (SPEC 14.1), written before the first volume. */
  nameLine?: string;
  /** Volumes already in the file when the book joins an existing series. */
  joins?: number;
}

/** `@` lines with `series:` tokens for books without a series, from their titles (SPEC 10.6). */
function detect(state: State, ctx: Ctx, fromVolume: boolean): Proposal[] {
  const assign = createSeriesIdAssigner(existingSeries(state));
  const before = new Map<string, number>();
  for (const b of state.books) if (b.series) before.set(b.series.id, (before.get(b.series.id) ?? 0) + 1);
  const out: Proposal[] = [];
  for (const b of state.books) {
    if (b.series) continue;
    const found = detectParenSeries(b.title) ?? (fromVolume ? detectVolumeSeries(b.title) : undefined);
    if (!found) continue;
    const series = assign(found.name, b.author);
    const line = formatLine({ op: '@', line: 0, date: ctx.date, id: b.id, tokens: [{ kind: 'series', id: series, number: found.number }] });
    const [named] = seriesNameEvents(state, [series], assign.names, ctx.date);
    const joins = before.get(series);
    out.push({ id: b.id, title: b.title, series, number: found.number, source: found.source, line, ...(named ? { nameLine: formatLine(named) } : {}), ...(joins !== undefined ? { joins } : {}) });
  }
  return out;
}

/** `tsdku series`, `series show ID`, `series detect [--dry-run] [--yes] [--from-volume]` (SPEC 10.6). */
export async function cmdSeries(ctx: Ctx, rest: string[]): Promise<number> {
  const [sub, id, ...extra] = rest;
  if (sub === undefined) {
    const { state } = loadState(ctx);
    const rows = seriesRows(state);
    if (ctx.json) {
      out(ctx, JSON.stringify(rows, null, 2));
      return 0;
    }
    if (rows.length === 0) out(ctx, 'no series');
    for (const r of rows) {
      const next = r.next ? `next: ${r.next.id} (volume ${r.next.number}, ${r.next.state}, ${r.next.status})` : 'all read';
      out(ctx, `${r.id}${r.name !== undefined ? ` (${r.name})` : ''}  ${r.volumes} volume${r.volumes === 1 ? '' : 's'}, ${r.read} read, ${next}`);
    }
    return 0;
  }

  if (sub === 'show') {
    if (id === undefined || extra.length > 0) throw new CliError('usage: tsdku series show ID', 2);
    const { state } = loadState(ctx);
    const vols = volumesOf(state, id);
    if (vols.length === 0) throw new CliError(`unknown series "${id}"`);
    const name = state.seriesNames[id];
    if (ctx.json) {
      out(ctx, JSON.stringify({ id, ...(name !== undefined ? { name } : {}), books: vols.map((b) => ({ id: b.id, number: b.series!.number, title: b.title, author: b.author, state: b.state, status: b.status, wip: b.wip, lastReading: b.readings[b.readings.length - 1] ?? null })) }, null, 2));
      return 0;
    }
    if (name !== undefined) out(ctx, name);
    const width = Math.max(...vols.map((b) => String(b.series!.number).length));
    for (const b of vols) {
      out(ctx, `${String(b.series!.number).padStart(width)}. ${b.id}  ${b.author.join(' & ')} | ${b.title}  ${b.state}, ${b.status}${b.wip ? ', wip' : ''}  ${describeLastReading(b)}`);
    }
    return 0;
  }

  if (sub === 'detect') {
    if (id !== undefined) throw new CliError(`unexpected arguments: ${[id, ...extra].join(' ')}`, 2);
    const dryRun = Boolean(ctx.values['dry-run']);
    const yes = Boolean(ctx.values.yes);
    if (!dryRun && !yes && !ctx.io.prompt) throw new CliError('series detect needs a terminal to confirm, or --yes (parenthesized form only), or --dry-run', 2);
    const { state } = loadState(ctx);
    const proposals = detect(state, ctx, Boolean(ctx.values['from-volume']));
    const written: string[] = [];
    const namesWritten = new Set<string>();
    let skipAll = false;
    for (const p of proposals) {
      if (!ctx.json) {
        const name = state.seriesNames[p.series];
        const joins = p.joins !== undefined ? `, joins existing series ${p.series}${name !== undefined ? ` (${name})` : ''}, ${p.joins} volume${p.joins === 1 ? '' : 's'}` : '';
        out(ctx, `${p.id} (${p.title}): series ${p.series} volume ${p.number}${p.source === 'volume' ? ' (Vol. N form)' : ''}${joins}`);
        if (p.nameLine !== undefined && !namesWritten.has(p.series)) out(ctx, `  ${p.nameLine}`);
        out(ctx, `  ${p.line}`);
      }
      if (dryRun || skipAll) continue;
      let accept = yes && p.source === 'parenthesized';
      if (!yes) {
        const a = (await ctx.io.prompt!('Write this line? [y]es / [n]o / [s]kip all: ')).trim().toLowerCase();
        if (a === 's' || a === 'skip') {
          skipAll = true;
          continue;
        }
        accept = a === 'y' || a === 'yes';
      }
      if (!accept) continue;
      // One by one, so that an interrupted run can be started again.
      const withName = p.nameLine !== undefined && !namesWritten.has(p.series);
      appendLines(ctx, withName ? [p.nameLine!, p.line] : [p.line]);
      namesWritten.add(p.series);
      written.push(p.id);
    }
    if (ctx.json) out(ctx, JSON.stringify({ dryRun, proposals, written }, null, 2));
    else out(ctx, `${dryRun ? 'dry run: ' : ''}proposed ${proposals.length}, written ${written.length}`);
    return 0;
  }

  if (sub === 'name') {
    // SPEC 14.1: `tsdku series name ID "Name"` appends `/ DATE ID Name`.
    const name = extra.join(' ').trim();
    if (id === undefined || name === '') throw new CliError('usage: tsdku series name ID "Name"', 2);
    if (!isValidId(id)) throw new CliError(`invalid series id "${id}"`, 2);
    if (name.includes(' | ')) throw new CliError('a series name cannot contain " | "', 2);
    const { state } = loadState(ctx);
    if (!state.books.some((b) => b.series?.id === id)) throw new CliError(`no book belongs to series "${id}"`);
    const line = formatLine({ op: '/', line: 0, date: ctx.date, series: id, name, ...(typeof ctx.values.note === 'string' ? { note: ctx.values.note } : {}) });
    appendLines(ctx, [line]);
    out(ctx, ctx.json ? JSON.stringify({ line }, null, 2) : line);
    return 0;
  }

  throw new CliError(`unknown series command "${sub}" (show, detect, name)`, 2);
}
