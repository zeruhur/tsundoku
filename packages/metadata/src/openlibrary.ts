import { marcToIso } from './marc.js';
import type { Candidate, FetchLike, Provider, SearchQuery } from './types.js';
import { asArray, asPositiveInt, asRecord, asString, getJson, searchText, toIsbn13, yearFrom } from './util.js';

export const OPEN_LIBRARY = 'https://openlibrary.org';
const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,language,cover_i';

export function openLibraryCoverById(id: number): string {
  return `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
}

/** Cover by ISBN, asking for a 404 instead of a blank image (SPEC 9.5). */
export function openLibraryCoverByIsbn(isbn: string): string {
  return `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
}

function searchUrl(params: Record<string, string>): string {
  const qs = Object.entries({ ...params, limit: '10', fields: SEARCH_FIELDS })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `${OPEN_LIBRARY}/search.json?${qs}`;
}

async function authorNames(fetch: FetchLike, refs: unknown[]): Promise<string[]> {
  const names: string[] = [];
  for (const ref of refs) {
    // Edition: { key }. Work: { author: { key } }.
    const r = asRecord(ref);
    const key = asString(r['key']) ?? asString(asRecord(r['author'])['key']);
    if (!key) continue;
    const author = asRecord(await getJson(fetch, 'openlibrary', `${OPEN_LIBRARY}${key}.json`));
    const name = asString(author['name']) ?? asString(author['personal_name']);
    if (name) names.push(name);
  }
  return names;
}

/**
 * Lookup by ISBN: the edition record, its author records, then the work year
 * from `search.json?isbn=` (`first_publish_year`), falling back to the work record.
 */
async function byIsbn(isbn: string, fetch: FetchLike): Promise<Candidate[]> {
  const edition = asRecord(await getJson(fetch, 'openlibrary', `${OPEN_LIBRARY}/isbn/${isbn}.json`));
  const title = asString(edition['title']);
  if (!title) return [];

  const workKey = asString(asRecord(asArray(edition['works'])[0])['key']);
  let work: Record<string, unknown> | undefined;
  const getWork = async () => {
    if (work === undefined && workKey) work = asRecord(await getJson(fetch, 'openlibrary', `${OPEN_LIBRARY}${workKey}.json`));
    return work ?? {};
  };

  let authors = await authorNames(fetch, asArray(edition['authors']));
  if (authors.length === 0 && workKey) authors = await authorNames(fetch, asArray((await getWork())['authors']));

  const search = asRecord(await getJson(fetch, 'openlibrary', searchUrl({ isbn })));
  let year = yearFrom(asRecord(asArray(search['docs'])[0])['first_publish_year']);
  if (year === undefined && workKey) year = yearFrom((await getWork())['first_publish_date']);

  const c: Candidate = { provider: 'openlibrary', title, authors, sourceUrl: `${OPEN_LIBRARY}${asString(edition['key']) ?? `/isbn/${isbn}`}` };
  if (year !== undefined) c.year = year;
  const pages = asPositiveInt(edition['number_of_pages']);
  if (pages !== undefined) c.pages = pages;
  const language = marcToIso(asString(asRecord(asArray(edition['languages'])[0])['key']));
  if (language) c.language = language;
  const i13 = asString(asArray(edition['isbn_13'])[0]);
  const i10 = asString(asArray(edition['isbn_10'])[0]);
  const isbn13 = toIsbn13(i13) ?? (i10 ? toIsbn13(i10) : undefined);
  if (isbn13) c.isbn13 = isbn13;
  if (i10) c.isbn10 = i10;
  const cover = asArray(edition['covers']).find((x): x is number => typeof x === 'number' && x > 0);
  if (cover !== undefined) c.coverUrl = openLibraryCoverById(cover);
  return [c];
}

/**
 * Search. A work has many editions, so no ISBN is taken from search results,
 * and a language only when the work has exactly one.
 */
async function search(q: SearchQuery, fetch: FetchLike): Promise<Candidate[]> {
  const params: Record<string, string> = {};
  if (q.title && searchText(q.title)) params['title'] = searchText(q.title);
  if (q.author && searchText(q.author)) params['author'] = searchText(q.author);
  if (q.text && searchText(q.text)) params['q'] = searchText(q.text);
  if (Object.keys(params).length === 0) return [];
  const body = asRecord(await getJson(fetch, 'openlibrary', searchUrl(params)));
  const out: Candidate[] = [];
  for (const d of asArray(body['docs'])) {
    const doc = asRecord(d);
    const title = asString(doc['title']);
    if (!title) continue;
    const c: Candidate = {
      provider: 'openlibrary',
      title,
      authors: asArray(doc['author_name']).filter((a): a is string => typeof a === 'string'),
      sourceUrl: `${OPEN_LIBRARY}${asString(doc['key']) ?? ''}`,
    };
    const year = yearFrom(doc['first_publish_year']);
    if (year !== undefined) c.year = year;
    const pages = asPositiveInt(doc['number_of_pages_median']);
    if (pages !== undefined) c.pages = pages;
    const langs = asArray(doc['language']);
    if (langs.length === 1) {
      const l = marcToIso(asString(langs[0]));
      if (l) c.language = l;
    }
    const cover = doc['cover_i'];
    if (typeof cover === 'number' && cover > 0) c.coverUrl = openLibraryCoverById(cover);
    out.push(c);
  }
  return out;
}

export const openLibrary: Provider = { name: 'openlibrary', byIsbn, search };
