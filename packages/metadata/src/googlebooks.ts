import type { Candidate, FetchLike, Provider, SearchQuery } from './types.js';
import { asArray, asPositiveInt, asRecord, asString, getJson, searchText, toIsbn13, yearFrom } from './util.js';

export const GOOGLE_BOOKS = 'https://www.googleapis.com/books/v1/volumes';

export interface GoogleBooksOptions {
  /** Optional API key; light use works without one. */
  apiKey?: string;
}

function volumesUrl(q: string, opts: GoogleBooksOptions): string {
  const key = opts.apiKey ? `&key=${encodeURIComponent(opts.apiKey)}` : '';
  return `${GOOGLE_BOOKS}?q=${encodeURIComponent(q)}&maxResults=10${key}`;
}

/** Google Books image links are often `http://`: use https. */
function httpsUrl(u: string | undefined): string | undefined {
  return u?.replace(/^http:\/\//, 'https://');
}

/** One `items[]` entry to a candidate. `publishedDate` is the edition date, so the year is uncertain. */
export function volumeToCandidate(item: unknown): Candidate | undefined {
  const it = asRecord(item);
  const v = asRecord(it['volumeInfo']);
  const title = asString(v['title']);
  if (!title) return undefined;
  const c: Candidate = {
    provider: 'googlebooks',
    title,
    authors: asArray(v['authors']).filter((a): a is string => typeof a === 'string'),
    sourceUrl: asString(v['canonicalVolumeLink']) ?? asString(v['infoLink']) ?? `https://books.google.com/books?id=${asString(it['id']) ?? ''}`,
  };
  const year = yearFrom(v['publishedDate']);
  if (year !== undefined) {
    c.year = year;
    c.yearUncertain = true;
  }
  const pages = asPositiveInt(v['pageCount']);
  if (pages !== undefined) c.pages = pages;
  const lang = asString(v['language']);
  if (lang && /^[a-z]{2}$/.test(lang)) c.language = lang;
  for (const id of asArray(v['industryIdentifiers'])) {
    const r = asRecord(id);
    const value = asString(r['identifier']);
    if (r['type'] === 'ISBN_13' && toIsbn13(value)) c.isbn13 = toIsbn13(value)!;
    if (r['type'] === 'ISBN_10' && value) c.isbn10 = value;
  }
  if (!c.isbn13 && c.isbn10) {
    const i13 = toIsbn13(c.isbn10);
    if (i13) c.isbn13 = i13;
  }
  const links = asRecord(v['imageLinks']);
  const cover = httpsUrl(asString(links['thumbnail']) ?? asString(links['smallThumbnail']));
  if (cover) c.coverUrl = cover;
  return c;
}

async function volumes(fetch: FetchLike, q: string, opts: GoogleBooksOptions): Promise<Candidate[]> {
  const body = asRecord(await getJson(fetch, 'googlebooks', volumesUrl(q, opts)));
  return asArray(body['items'])
    .map(volumeToCandidate)
    .filter((c): c is Candidate => c !== undefined);
}

export function googleBooks(opts: GoogleBooksOptions = {}): Provider {
  return {
    name: 'googlebooks',
    async byIsbn(isbn: string, fetch: FetchLike) {
      const all = await volumes(fetch, `isbn:${isbn}`, opts);
      const i13 = toIsbn13(isbn);
      // Keep only volumes that really carry this ISBN.
      const exact = all.filter((c) => c.isbn13 === i13 || c.isbn10 === isbn);
      return exact.length > 0 ? exact.slice(0, 1) : [];
    },
    async search(q: SearchQuery, fetch: FetchLike) {
      const parts: string[] = [];
      if (q.text && searchText(q.text)) parts.push(searchText(q.text));
      if (q.title && searchText(q.title)) parts.push(`intitle:${searchText(q.title)}`);
      if (q.author && searchText(q.author)) parts.push(`inauthor:${searchText(q.author)}`);
      if (parts.length === 0) return [];
      return volumes(fetch, parts.join(' '), opts);
    },
  };
}
