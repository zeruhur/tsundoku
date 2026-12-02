import { formatLine, passesFilterLine, type Book, type Condition, type State, type Token, type UpdateEvent } from '@zeruhur/tsundoku-core';
import { isStrongMatch, lookupIsbn, searchBooks, type MetadataOptions } from './lookup.js';
import type { Candidate, ProviderName } from './types.js';

export type EnrichField = 'isbn' | 'pages' | 'year' | 'lang';
export const ENRICH_FIELDS: readonly EnrichField[] = ['isbn', 'pages', 'year', 'lang'];

export interface EnrichOptions extends MetadataOptions {
  /** Date of the `@` lines. */
  date: string;
  /** Fields to fill (default all four). */
  fields?: readonly EnrichField[];
  /** Books in scope: one `filter:` line (default all books, in any state). */
  filter?: Condition[];
}

export interface ProposedValue {
  field: EnrichField;
  value: string | number;
  provider: ProviderName;
  /** For `year`: an edition date, not the work year. */
  uncertain?: boolean;
}

export type EnrichItem =
  /** `match: 'chosen'` when the user picked a candidate of a doubtful book. */
  | { kind: 'proposal'; id: string; title: string; match: 'isbn' | 'strong' | 'chosen'; values: ProposedValue[]; event: UpdateEvent; line: string; sourceUrls: string[] }
  | { kind: 'doubtful'; id: string; title: string; author: string[]; missing: EnrichField[]; candidates: Candidate[] }
  | { kind: 'not-found'; id: string; title: string; reason: string }
  /** Found, but the records have no value for any missing field. */
  | { kind: 'no-data'; id: string; title: string; missing: EnrichField[]; reason: string | undefined };

export interface EnrichSummary {
  proposals: Extract<EnrichItem, { kind: 'proposal' }>[];
  doubtful: Extract<EnrichItem, { kind: 'doubtful' }>[];
  notFound: Extract<EnrichItem, { kind: 'not-found' }>[];
  noData: Extract<EnrichItem, { kind: 'no-data' }>[];
  /** Books in scope with nothing missing. */
  complete: number;
  warnings: string[];
}

function missingFields(b: Book, fields: readonly EnrichField[]): EnrichField[] {
  return fields.filter((f) => (f === 'isbn' ? b.isbn === undefined : f === 'pages' ? b.pages === undefined : f === 'year' ? b.year === undefined : b.language === undefined));
}

interface Source {
  isbn13?: string;
  pages?: number;
  year?: number;
  yearUncertain?: boolean;
  language?: string;
  providers: Partial<Record<EnrichField, ProviderName>>;
}

/**
 * Values from every strong match, in rank order. Edition fields (ISBN,
 * language, pages) come together from the first strong match that is a real
 * edition (it has an ISBN), so they never mix editions. Missing pages can come
 * from any strong match; language only from an edition. The year prefers a
 * work year over an edition date.
 */
function fromStrongMatches(strongs: Candidate[]): { source: Source; urls: string[] } {
  const source: Source = { providers: {} };
  const used = new Set<Candidate>();
  const from = (c: Candidate, f: keyof NonNullable<Candidate['sources']>) => c.sources?.[f] ?? c.provider;
  const edition = strongs.find((c) => c.isbn13);
  if (edition) {
    source.isbn13 = edition.isbn13!;
    source.providers.isbn = from(edition, 'isbn13');
    used.add(edition);
    if (edition.language) {
      source.language = edition.language;
      source.providers.lang = from(edition, 'language');
    }
    if (edition.pages !== undefined) {
      source.pages = edition.pages;
      source.providers.pages = from(edition, 'pages');
    }
  }
  // Language is a property of the edition: it is never taken from a work-level
  // search result (a work listed with one language says nothing about the
  // edition on the shelf, for example an Italian "In Patagonia").
  if (source.pages === undefined) {
    const c = strongs.find((x) => x.pages !== undefined);
    if (c) {
      source.pages = c.pages!;
      source.providers.pages = from(c, 'pages');
      used.add(c);
    }
  }
  const year = strongs.find((x) => x.year !== undefined && !x.yearUncertain) ?? strongs.find((x) => x.year !== undefined);
  if (year) {
    source.year = year.year!;
    source.providers.year = from(year, 'year');
    if (year.yearUncertain) source.yearUncertain = true;
    used.add(year);
  }
  if (used.size === 0) used.add(strongs[0]!);
  return { source, urls: strongs.filter((c) => used.has(c)).map((c) => c.sourceUrl) };
}

/** Values for the missing fields only: existing values are never overwritten (SPEC 9.4). */
function propose(missing: EnrichField[], s: Source): { values: ProposedValue[]; tokens: Token[] } {
  const values: ProposedValue[] = [];
  const tokens: Token[] = [];
  for (const f of missing) {
    const provider = s.providers[f];
    if (!provider) continue;
    if (f === 'isbn' && s.isbn13) {
      values.push({ field: f, value: s.isbn13, provider });
      tokens.push({ kind: 'isbn', value: s.isbn13 });
    } else if (f === 'pages' && s.pages !== undefined) {
      values.push({ field: f, value: s.pages, provider });
      tokens.push({ kind: 'pages', value: s.pages });
    } else if (f === 'year' && s.year !== undefined) {
      values.push({ field: f, value: s.year, provider, ...(s.yearUncertain ? { uncertain: true } : {}) });
      tokens.push({ kind: 'year', value: s.year });
    } else if (f === 'lang' && s.language) {
      values.push({ field: f, value: s.language, provider });
      tokens.push({ kind: 'language', value: s.language });
    }
  }
  return { values, tokens };
}

/**
 * Proposes one `@` line per book that adds only missing fields (SPEC 9.4).
 * Yields one item per book in scope with something missing, one request at a
 * time, so a caller can confirm and append as it goes. Throws NetworkError when
 * no provider can be reached.
 */
export async function* enrich(state: State, opts: EnrichOptions, warnings: string[] = []): AsyncGenerator<EnrichItem> {
  const fields = opts.fields ?? ENRICH_FIELDS;
  for (const b of state.books) {
    if (opts.filter && !passesFilterLine(opts.filter, b)) continue;
    const missing = missingFields(b, fields);
    if (missing.length === 0) continue;

    let source: Source | undefined;
    let match: 'isbn' | 'strong' = 'isbn';
    let urls: string[] = [];
    // Providers that failed for this book, so "not found" never hides an error.
    const failed: string[] = [];
    let isbnMissed = false;
    if (b.isbn) {
      const { result, warnings: w } = await lookupIsbn(b.isbn, opts);
      warnings.push(...w);
      failed.push(...w);
      if (result) {
        source = {
          providers: {
            ...(result.isbn13 && result.sources.isbn13 ? { isbn: result.sources.isbn13 } : {}),
            ...(result.sources.pages ? { pages: result.sources.pages } : {}),
            ...(result.sources.year ? { year: result.sources.year } : {}),
            ...(result.sources.language ? { lang: result.sources.language } : {}),
          },
        };
        if (result.isbn13) source.isbn13 = result.isbn13;
        if (result.pages !== undefined) source.pages = result.pages;
        if (result.year !== undefined) source.year = result.year;
        if (result.yearUncertain) source.yearUncertain = true;
        if (result.language) source.language = result.language;
        urls = result.sourceUrls.map((u) => u.url);
      } else {
        // No provider knows the ISBN: fall back to a title search, which
        // still needs a strong match.
        isbnMissed = true;
      }
    }
    if (!source) {
      const q = { title: b.title, ...(b.author[0] ? { author: b.author[0] } : {}) };
      const { result: cands, warnings: w } = await searchBooks(q, opts);
      warnings.push(...w);
      failed.push(...w.filter((x) => !failed.includes(x)));
      const strongs = cands.filter((c) => isStrongMatch(b, c));
      if (strongs.length === 0) {
        if (cands.length === 0) {
          const what = isbnMissed ? 'ISBN not found and no search results' : 'no search results';
          yield { kind: 'not-found', id: b.id, title: b.title, reason: failed.length ? `${what} (failed: ${failed.join('; ')})` : what };
        } else yield { kind: 'doubtful', id: b.id, title: b.title, author: b.author, missing, candidates: cands.slice(0, 3) };
        continue;
      }
      match = 'strong';
      ({ source, urls } = fromStrongMatches(strongs));
    }

    const { values, tokens } = propose(missing, source);
    if (tokens.length === 0) {
      yield { kind: 'no-data', id: b.id, title: b.title, missing, reason: failed.length ? `failed: ${failed.join('; ')}` : undefined };
      continue;
    }
    const event: UpdateEvent = { op: '@', line: 0, date: opts.date, id: b.id, tokens };
    yield { kind: 'proposal', id: b.id, title: b.title, match, values, event, line: formatLine(event), sourceUrls: urls };
  }
}

/**
 * The proposal for a candidate the user picked for a doubtful book, with the
 * same rules as strong matches: only missing fields, and the language only
 * from an edition. Null when the candidate has nothing for the missing fields.
 */
export function proposalFromChoice(item: Extract<EnrichItem, { kind: 'doubtful' }>, choice: Candidate, date: string): Extract<EnrichItem, { kind: 'proposal' }> | null {
  const { source, urls } = fromStrongMatches([choice]);
  const { values, tokens } = propose(item.missing, source);
  if (tokens.length === 0) return null;
  const event: UpdateEvent = { op: '@', line: 0, date, id: item.id, tokens };
  return { kind: 'proposal', id: item.id, title: item.title, match: 'chosen', values, event, line: formatLine(event), sourceUrls: urls };
}

/** Runs `enrich` to the end and groups the items (used for `--dry-run` and tests). */
export async function planEnrich(state: State, opts: EnrichOptions): Promise<EnrichSummary> {
  const summary: EnrichSummary = { proposals: [], doubtful: [], notFound: [], noData: [], complete: 0, warnings: [] };
  const fields = opts.fields ?? ENRICH_FIELDS;
  summary.complete = state.books.filter((b) => (!opts.filter || passesFilterLine(opts.filter, b)) && missingFields(b, fields).length === 0).length;
  for await (const item of enrich(state, opts, summary.warnings)) {
    if (item.kind === 'proposal') summary.proposals.push(item);
    else if (item.kind === 'doubtful') summary.doubtful.push(item);
    else if (item.kind === 'no-data') summary.noData.push(item);
    else summary.notFound.push(item);
  }
  return summary;
}
