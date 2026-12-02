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
  | { kind: 'proposal'; id: string; title: string; match: 'isbn' | 'strong'; values: ProposedValue[]; event: UpdateEvent; line: string; sourceUrls: string[] }
  | { kind: 'doubtful'; id: string; title: string; candidates: Candidate[] }
  | { kind: 'not-found'; id: string; title: string; reason: string };

export interface EnrichSummary {
  proposals: Extract<EnrichItem, { kind: 'proposal' }>[];
  doubtful: Extract<EnrichItem, { kind: 'doubtful' }>[];
  notFound: Extract<EnrichItem, { kind: 'not-found' }>[];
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
    if (b.isbn) {
      const { result, warnings: w } = await lookupIsbn(b.isbn, opts);
      warnings.push(...w);
      if (!result) {
        yield { kind: 'not-found', id: b.id, title: b.title, reason: 'ISBN not found' };
        continue;
      }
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
      const q = { title: b.title, ...(b.author[0] ? { author: b.author[0] } : {}) };
      const { result: cands, warnings: w } = await searchBooks(q, opts);
      warnings.push(...w);
      const strong = cands.find((c) => isStrongMatch(b, c));
      if (!strong) {
        if (cands.length === 0) yield { kind: 'not-found', id: b.id, title: b.title, reason: 'no search results' };
        else yield { kind: 'doubtful', id: b.id, title: b.title, candidates: cands.slice(0, 3) };
        continue;
      }
      match = 'strong';
      const from = (f: keyof NonNullable<Candidate['sources']>) => strong.sources?.[f] ?? strong.provider;
      source = { providers: {} };
      if (strong.isbn13) {
        source.isbn13 = strong.isbn13;
        source.providers.isbn = from('isbn13');
      }
      if (strong.pages !== undefined) {
        source.pages = strong.pages;
        source.providers.pages = from('pages');
      }
      if (strong.year !== undefined) {
        source.year = strong.year;
        source.providers.year = from('year');
        if (strong.yearUncertain) source.yearUncertain = true;
      }
      if (strong.language) {
        source.language = strong.language;
        source.providers.lang = from('language');
      }
      urls = [strong.sourceUrl];
    }

    const { values, tokens } = propose(missing, source);
    if (tokens.length === 0) {
      yield { kind: 'not-found', id: b.id, title: b.title, reason: `no value for ${missing.join(', ')}` };
      continue;
    }
    const event: UpdateEvent = { op: '@', line: 0, date: opts.date, id: b.id, tokens };
    yield { kind: 'proposal', id: b.id, title: b.title, match, values, event, line: formatLine(event), sourceUrls: urls };
  }
}

/** Runs `enrich` to the end and groups the items (used for `--dry-run` and tests). */
export async function planEnrich(state: State, opts: EnrichOptions): Promise<EnrichSummary> {
  const summary: EnrichSummary = { proposals: [], doubtful: [], notFound: [], complete: 0, warnings: [] };
  const fields = opts.fields ?? ENRICH_FIELDS;
  summary.complete = state.books.filter((b) => (!opts.filter || passesFilterLine(opts.filter, b)) && missingFields(b, fields).length === 0).length;
  for await (const item of enrich(state, opts, summary.warnings)) {
    if (item.kind === 'proposal') summary.proposals.push(item);
    else if (item.kind === 'doubtful') summary.doubtful.push(item);
    else summary.notFound.push(item);
  }
  return summary;
}
