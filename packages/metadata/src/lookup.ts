import { googleBooks } from './googlebooks.js';
import { openLibrary } from './openlibrary.js';
import { NetworkError, ProviderError, type Candidate, type FetchLike, type MergedRecord, type Provider, type RecordField, type SearchQuery } from './types.js';
import { normalizeTitle, surname, toIsbn13 } from './util.js';

export interface MetadataOptions {
  fetch: FetchLike;
  /** Providers in priority order. Default: Open Library, then Google Books. */
  providers?: Provider[];
}

export interface Outcome<T> {
  result: T;
  /** Providers that failed while others answered. */
  warnings: string[];
}

export function defaultProviders(googleApiKey?: string): Provider[] {
  return [openLibrary, googleBooks(googleApiKey ? { apiKey: googleApiKey } : {})];
}

/** Calls every provider in order, one at a time. Throws NetworkError when all of them fail and the network is the cause. */
async function each<T>(providers: Provider[], call: (p: Provider) => Promise<T[]>): Promise<{ results: { provider: Provider; items: T[] }[]; warnings: string[] }> {
  const results: { provider: Provider; items: T[] }[] = [];
  const errors: ProviderError[] = [];
  for (const p of providers) {
    try {
      results.push({ provider: p, items: await call(p) });
    } catch (e) {
      if (e instanceof ProviderError) errors.push(e);
      else errors.push(new ProviderError(p.name, e instanceof Error ? e.message : String(e), false));
    }
  }
  if (results.length === 0 && errors.some((e) => e.network)) throw new NetworkError(errors);
  if (results.length === 0 && errors.length > 0) throw errors[0];
  return { results, warnings: errors.map((e) => e.message) };
}

const FIELDS: RecordField[] = ['title', 'authors', 'year', 'pages', 'language', 'isbn13', 'isbn10', 'coverUrl'];

/** Merges candidates field by field: for each field, the first candidate with a value wins (SPEC 9.2). */
export function mergeCandidates(cands: Candidate[]): MergedRecord {
  const rec: MergedRecord = { sources: {}, sourceUrls: [] };
  const target = rec as unknown as Record<string, unknown>;
  for (const c of cands) {
    rec.sourceUrls.push({ provider: c.provider, url: c.sourceUrl });
    for (const f of FIELDS) {
      const v = c[f];
      if (v === undefined || (Array.isArray(v) && v.length === 0) || target[f] !== undefined) continue;
      target[f] = v;
      rec.sources[f] = c.provider;
      if (f === 'year' && c.yearUncertain) rec.yearUncertain = true;
    }
  }
  return rec;
}

/** Lookup by ISBN across providers, merged with provenance. `result` is null when nobody knows the ISBN. */
export async function lookupIsbn(isbn: string, opts: MetadataOptions): Promise<Outcome<MergedRecord | null>> {
  const i13 = toIsbn13(isbn);
  if (!i13) throw new Error(`invalid ISBN "${isbn}"`);
  const { results, warnings } = await each(opts.providers ?? defaultProviders(), (p) => p.byIsbn(i13, opts.fetch));
  const cands = results.flatMap((r) => r.items);
  return { result: cands.length === 0 ? null : mergeCandidates(cands), warnings };
}

/** True when the title matches after normalization and an author surname matches (SPEC 9.4). */
export function isStrongMatch(book: { title: string; author: string[] }, c: Candidate): boolean {
  const s = surname(book.author[0] ?? '');
  return s !== '' && normalizeTitle(book.title) === normalizeTitle(c.title) && c.authors.some((a) => surname(a) === s);
}

/**
 * Search across providers. Candidates with the same ISBN-13 are merged; the
 * ranking is exact normalized title first, then author surname, then provider order.
 */
export async function searchBooks(q: SearchQuery, opts: MetadataOptions, limit = 10): Promise<Outcome<Candidate[]>> {
  const providers = opts.providers ?? defaultProviders();
  const { results, warnings } = await each(providers, (p) => p.search(q, opts.fetch));

  const merged: { c: Candidate; providerIndex: number; index: number }[] = [];
  const byIsbn = new Map<string, Candidate>();
  let index = 0;
  for (const r of results) {
    const providerIndex = providers.indexOf(r.provider);
    for (const c of r.items) {
      const existing = c.isbn13 ? byIsbn.get(c.isbn13) : undefined;
      if (existing) {
        const target = existing as unknown as Record<string, unknown>;
        for (const f of FIELDS) {
          const v = c[f];
          if (target[f] === undefined && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
            target[f] = v;
            existing.sources = { ...existing.sources, [f]: c.provider };
            if (f === 'year' && c.yearUncertain) existing.yearUncertain = true;
          }
        }
        continue;
      }
      const copy = { ...c };
      if (copy.isbn13) byIsbn.set(copy.isbn13, copy);
      merged.push({ c: copy, providerIndex, index: index++ });
    }
  }

  const wantTitle = normalizeTitle(q.title ?? q.text ?? '');
  const wantSurname = q.author ? surname(q.author) : '';
  const rank = (c: Candidate) => [
    wantTitle !== '' && normalizeTitle(c.title) === wantTitle ? 0 : 1,
    wantSurname !== '' && c.authors.some((a) => surname(a) === wantSurname) ? 0 : 1,
  ];
  merged.sort((x, y) => {
    const [a1, a2] = rank(x.c);
    const [b1, b2] = rank(y.c);
    return a1! - b1! || a2! - b2! || x.providerIndex - y.providerIndex || x.index - y.index;
  });
  return { result: merged.slice(0, limit).map((m) => m.c), warnings };
}
