/** The `fetch` this package uses. Injected everywhere, so it runs in Node and in the browser. */
export type FetchLike = (input: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export type ProviderName = 'openlibrary' | 'googlebooks';

/** One record from one provider (SPEC 9.2). */
export interface Candidate {
  provider: ProviderName;
  title: string;
  authors: string[];
  /** Year of first publication of the work. */
  year?: number;
  /** True when `year` is an edition date (Google Books `publishedDate`), not the work year. */
  yearUncertain?: boolean;
  /** Pages of this edition (or the median of editions, for Open Library search). */
  pages?: number;
  /** ISO 639-1. */
  language?: string;
  isbn13?: string;
  isbn10?: string;
  coverUrl?: string;
  /** Page of the record, for the user to check. */
  sourceUrl: string;
  /** Set on search results merged from several providers: the provider of each field filled by another one. */
  sources?: Partial<Record<'year' | 'pages' | 'language' | 'isbn13' | 'isbn10' | 'coverUrl' | 'title' | 'authors', ProviderName>>;
}

export interface SearchQuery {
  title?: string;
  author?: string;
  text?: string;
}

export interface Provider {
  name: ProviderName;
  byIsbn(isbn: string, fetch: FetchLike): Promise<Candidate[]>;
  search(q: SearchQuery, fetch: FetchLike): Promise<Candidate[]>;
}

/** Fields of a merged record. */
export type RecordField = 'title' | 'authors' | 'year' | 'pages' | 'language' | 'isbn13' | 'isbn10' | 'coverUrl';

export interface MergedRecord {
  title?: string;
  authors?: string[];
  year?: number;
  pages?: number;
  language?: string;
  isbn13?: string;
  isbn10?: string;
  coverUrl?: string;
  /** Provider of each field that has a value. */
  sources: Partial<Record<RecordField, ProviderName>>;
  /** True when the year comes from an edition date. */
  yearUncertain?: boolean;
  /** Record pages, one per provider that answered. */
  sourceUrls: { provider: ProviderName; url: string }[];
}

/** A provider failed (network down, HTTP error, unexpected body). */
export class ProviderError extends Error {
  constructor(
    public provider: ProviderName,
    message: string,
    /** True when the request never got an HTTP answer. */
    public network: boolean,
  ) {
    super(`${provider}: ${message}`);
  }
}

/** Every provider failed because of the network: the CLI exits with code 3. */
export class NetworkError extends Error {
  constructor(public errors: ProviderError[]) {
    super(`no network: ${errors.map((e) => e.message).join('; ')}`);
  }
}
