import { deriveSeriesId, uniqueId } from './ids.js';
import type { Event, SeriesNameEvent, State } from './types.js';

export interface SeriesFromTitle {
  /** Title with the series suffix removed. */
  base: string;
  /** Series name, as found in the title. */
  name: string;
  number: number;
  source: 'parenthesized' | 'volume';
}

/** `Title (Series Name, #N)` or `Title (Series Name #N)` (SPEC 10.5). */
const PAREN_RE = /\s*\(([^()]+?),?\s*#(\d+(?:\.\d+)?)\)\s*$/;

/** `Title Vol. N`, `Title Vol N` or `Title Volume N`, no parentheses (SPEC 10.5). */
const VOLUME_RE = /\s*,?\s*Vol(?:ume)?\.?\s*(\d+(?:\.\d+)?)\s*$/i;

/** The parenthesized series suffix of a title, if any. */
export function detectParenSeries(title: string): SeriesFromTitle | undefined {
  const m = PAREN_RE.exec(title);
  if (!m) return undefined;
  const name = m[1]!.trim();
  if (name === '') return undefined;
  return { base: title.slice(0, m.index).trim(), name, number: Number(m[2]), source: 'parenthesized' };
}

/** The `Vol. N` series suffix of a title, if any, when there is no parenthesized form. */
export function detectVolumeSeries(title: string): SeriesFromTitle | undefined {
  if (detectParenSeries(title)) return undefined;
  const m = VOLUME_RE.exec(title);
  if (!m) return undefined;
  const base = title.slice(0, m.index).trim();
  if (base === '') return undefined;
  return { base, name: base, number: Number(m[1]), source: 'volume' };
}

/**
 * A series name compared loosely: without case, accents, punctuation,
 * apostrophe style and a leading article, so that `The Sun Eater` and
 * `Sun Eater`, or `Old Man's War` and `Old Man’s War`, are one series.
 */
export function seriesNameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(?:the|a|an|il|lo|la|i|gli|le|l|un|una|der|die|das|el|los|las|les) /, '');
}

/** An author compared loosely: letters and digits only, so `George R.R. Martin` and `George R. R. Martin` match. */
export function authorKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** A series already in the file: its id, its `/` name if any, and the authors of its books. */
export interface ExistingSeries {
  id: string;
  name?: string;
  authors: string[];
}

/** The series of a state, for `createSeriesIdAssigner`. */
export function existingSeries(state: State): ExistingSeries[] {
  const byId = new Map<string, ExistingSeries>();
  for (const b of state.books) {
    if (!b.series) continue;
    let s = byId.get(b.series.id);
    if (!s) {
      const name = state.seriesNames[b.series.id];
      s = { id: b.series.id, ...(name !== undefined ? { name } : {}), authors: [] };
      byId.set(s.id, s);
    }
    s.authors.push(...b.author);
  }
  // A name for a series without books still reserves its id.
  for (const [id, name] of Object.entries(state.seriesNames)) if (!byId.has(id)) byId.set(id, { id, name, authors: [] });
  return [...byId.values()];
}

/**
 * Assigns a series id to a series name (SPEC 10.5). The same name (compared
 * with `seriesNameKey`) always gets the same id within one assigner. A new
 * volume joins a series already in the file only when it is safe:
 *
 * 1. a series whose `/` name matches the name joins, whatever its id;
 * 2. a series with the derived id and a `/` name joins only if that name matches;
 * 3. a series with the derived id and no name joins only if it shares an author
 *    with the book (`authors`, compared with `authorKey`);
 * 4. otherwise the name gets a new id: `-2`, `-3` after the derived one.
 *
 * Two different names that derive the same id in one run also get `-2`, `-3`.
 * Bare ids (strings) are treated as series with no name and no known author:
 * they are never joined.
 */
export interface SeriesIdAssigner {
  (name: string, authors?: readonly string[]): string;
  /** Each id given by this assigner, with the first name it was given for. */
  readonly names: ReadonlyMap<string, string>;
}

export function createSeriesIdAssigner(existingSeriesList: Iterable<string | ExistingSeries>): SeriesIdAssigner {
  const existing = new Map<string, ExistingSeries>();
  const byName = new Map<string, string>();
  for (const e of existingSeriesList) {
    const s = typeof e === 'string' ? { id: e, authors: [] } : e;
    existing.set(s.id, s);
    if (s.name !== undefined && !byName.has(seriesNameKey(s.name))) byName.set(seriesNameKey(s.name), s.id);
  }
  const names = new Map<string, string>();
  /** Ids given in this run, with the name they were given to. */
  const given = new Map<string, string>();
  const cache = new Map<string, string>();
  const assign = (name: string, authors: readonly string[] = []) => {
    const key = seriesNameKey(name);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const base = deriveSeriesId(name) ?? 'series';
    const there = existing.get(base);
    const sameAuthor = (s: ExistingSeries) => {
      const keys = new Set(s.authors.map(authorKey));
      return authors.some((a) => keys.has(authorKey(a)));
    };
    let id = byName.get(key);
    if (id === undefined && there && !given.has(base)) {
      if (there.name !== undefined ? seriesNameKey(there.name) === key : sameAuthor(there)) id = base;
    }
    id ??= uniqueId(base, (x) => given.has(x) || existing.has(x));
    given.set(id, key);
    cache.set(key, id);
    if (!names.has(id)) names.set(id, name.trim());
    return id;
  };
  return Object.assign(assign, { names });
}

/** The display name of a series (SPEC 14.1): its `/` name, else its id. */
export function seriesName(state: State, id: string): string {
  return state.seriesNames[id] ?? id;
}

/**
 * `/` lines for the series of the given ids that have no name yet (SPEC 14.1),
 * with the names an importer found. Ids without a known name are skipped.
 */
export function seriesNameEvents(state: State, ids: Iterable<string>, names: ReadonlyMap<string, string>, date: string): SeriesNameEvent[] {
  const out: SeriesNameEvent[] = [];
  const done = new Set<string>();
  for (const id of ids) {
    if (done.has(id) || state.seriesNames[id] !== undefined) continue;
    done.add(id);
    const name = names.get(id);
    if (name === undefined || name === '') continue;
    out.push({ op: '/', line: 0, date, series: id, name: name.replace(/ \| /g, ' / ') });
  }
  return out;
}

/** Series ids used by `+` and `@` events, in order. */
export function seriesIdsOf(events: readonly Event[]): string[] {
  const ids: string[] = [];
  for (const e of events) {
    if (e.op !== '+' && e.op !== '@') continue;
    for (const t of e.tokens) if (t.kind === 'series') ids.push(t.id);
  }
  return ids;
}
