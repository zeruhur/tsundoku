import { coverCreditLine, coverSources, googleBooks, placeholderCover, type CoverCredit } from '@zeruhur/tsundoku-metadata';
import type { KvStore } from './db';
import type { KeyValueStorage } from './settings';

/**
 * Covers as in SPEC 9.5: manual `cover:` URL, Open Library by ISBN, the
 * Google Books thumbnail, then a generated placeholder. Images are loaded
 * only when visible, at most 2 at a time, kept in the Cache API, and misses
 * are remembered for 30 days. The source found for each book is remembered
 * too (IndexedDB store `covers`) for 30 days, so a later visit shows it at
 * once, with no new request to Open Library or Google Books: from the Cache
 * API when the image could be read, else from its URL in an `<img>`.
 */

export interface CoverBook {
  id: string;
  title: string;
  author: string[];
  isbn?: string;
  cover?: string;
}

export interface ResolvedCover {
  /** An object URL for a cached image, or the image URL itself when it cannot be read with CORS. */
  src: string;
  credit: CoverCredit;
  /** Called when a direct URL fails to load in an `<img>`: records the miss. */
  onError?: () => void;
}

export interface CoverResponse {
  ok: boolean;
  status: number;
  blob(): Promise<Blob>;
  clone(): CoverResponse;
}

export interface CoverCache {
  match(url: string): Promise<CoverResponse | undefined>;
  put(url: string, res: CoverResponse): Promise<void>;
}

export interface CoverDeps {
  fetch: (url: string) => Promise<CoverResponse>;
  cache: CoverCache | null;
  misses: KvStore;
  limiter: RateLimiter;
  /** Thumbnail URL from a Google Books lookup by ISBN; undefined when there is none. Throws on a temporary failure. */
  googleThumbnail: (isbn: string) => Promise<string | undefined>;
  objectUrl: (blob: Blob) => string;
  now: () => number;
  online: () => boolean;
}

export const MISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * An image that failed in an `<img>` may only have been refused for a while
 * (Open Library answers 403 over its rate limit): try it again after a day.
 */
export const SHORT_MISS_TTL_MS = 24 * 60 * 60 * 1000;
/** After a 429 from Google Books (shared quota without a key), leave it alone for this long. */
export const GOOGLE_PAUSE_MS = 10 * 60 * 1000;

/**
 * A remembered miss. Up to 1.0.1 a miss was a bare timestamp, and an image
 * refused for a while counted as missing for 30 days: those are tried again once.
 */
export interface Miss {
  at: number;
  ttl: number;
}

/**
 * Open Library allows 100 cover requests by ISBN per IP every 5 minutes
 * (covers API documentation, checked 2026-12-03). Stay below it.
 */
export const OPEN_LIBRARY_LIMIT = { max: 90, windowMs: 5 * 60 * 1000 };

/** A sliding-window limiter, persisted so that reloads do not reset it. */
export class RateLimiter {
  private stamps: number[];
  private blockedUntil = 0;

  constructor(
    private max: number,
    private windowMs: number,
    private storage: KeyValueStorage | null,
    private key: string,
    private now: () => number,
  ) {
    let saved: unknown = [];
    try {
      saved = JSON.parse(storage?.getItem(key) ?? '[]');
    } catch {
      saved = [];
    }
    this.stamps = Array.isArray(saved) ? saved.filter((x): x is number => typeof x === 'number') : [];
  }

  /** Takes one slot; false when the window is full or after a 403. */
  take(): boolean {
    const t = this.now();
    if (t < this.blockedUntil) return false;
    this.stamps = this.stamps.filter((s) => t - s < this.windowMs);
    if (this.stamps.length >= this.max) return false;
    this.stamps.push(t);
    this.storage?.setItem(this.key, JSON.stringify(this.stamps));
    return true;
  }

  /** The server said no: wait a whole window. */
  block(): void {
    this.blockedUntil = this.now() + this.windowMs;
  }
}

/** Runs tasks with at most `limit` at a time, in the order they were queued. */
export function createQueue(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    if (running >= limit) return;
    const start = waiting.shift();
    if (start) start();
  };
  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        running++;
        task()
          .then(resolve, reject)
          .finally(() => {
            running--;
            next();
          });
      });
      next();
    });
  };
}

/** The source that worked for a book. `direct`: shown from its URL, since it cannot be read with CORS. */
export interface FoundCover {
  url: string;
  credit: CoverCredit;
  direct: boolean;
  /** When it was found; after MISS_TTL_MS the sources are tried again, since a better one may have the cover by then. */
  at: number;
  /** DIRECT_VERSION when `direct` was decided under the current CSP. */
  v?: number;
}

/**
 * Raised when a change lets more covers be read with CORS (1.0.1: `archive.org`
 * in `connect-src`): a source remembered as direct under an older policy is
 * tried again, so its image can reach the Cache API.
 */
export const DIRECT_VERSION = 2;

/** A book's key for the remembered source: a new `cover:` or ISBN means a new search. */
export function coverKey(book: CoverBook): string {
  return `${book.id}|${book.cover ?? ''}|${book.isbn ?? ''}`;
}

/**
 * The cover from the remembered source, without any request to a cover
 * service; undefined when there is none, or when its cached image is gone.
 */
export async function knownCover(book: CoverBook, deps: CoverDeps): Promise<ResolvedCover | undefined> {
  const key = coverKey(book);
  const found = await deps.misses.get<FoundCover>('covers', key);
  if (!found || typeof found.at !== 'number' || deps.now() - found.at >= MISS_TTL_MS) return undefined;
  if (found.direct && found.v !== DIRECT_VERSION) return undefined;
  if (found.direct) {
    return {
      src: found.url,
      credit: found.credit,
      onError: () => {
        void deps.misses.delete('covers', key);
        void remember(deps, found.url, SHORT_MISS_TTL_MS);
      },
    };
  }
  const cached = deps.cache ? await deps.cache.match(found.url) : undefined;
  if (cached?.ok) return { src: deps.objectUrl(await cached.blob()), credit: found.credit };
  return undefined;
}

async function isMiss(deps: CoverDeps, key: string): Promise<boolean> {
  const m = await deps.misses.get<Miss | number>('misses', key);
  if (m === undefined || typeof m !== 'object' || typeof m.at !== 'number' || typeof m.ttl !== 'number') return false;
  return deps.now() - m.at < m.ttl;
}

function remember(deps: CoverDeps, key: string, ttl = MISS_TTL_MS): Promise<void> {
  return deps.misses.set<Miss>('misses', key, { at: deps.now(), ttl });
}

type Attempt = { kind: 'found'; cover: ResolvedCover } | { kind: 'next' } | { kind: 'stop' };

async function trySource(deps: CoverDeps, url: string, credit: CoverCredit, limited: boolean, key: string): Promise<Attempt> {
  const found = await trySourceOnce(deps, url, credit, limited);
  if (found.kind === 'found') {
    const direct = found.cover.onError !== undefined;
    await deps.misses.set<FoundCover>('covers', key, { url, credit, direct, at: deps.now(), v: DIRECT_VERSION }).catch(() => undefined);
    if (direct) {
      const onError = found.cover.onError!;
      found.cover.onError = () => {
        void deps.misses.delete('covers', key);
        onError();
      };
    }
  }
  return found;
}

async function trySourceOnce(deps: CoverDeps, url: string, credit: CoverCredit, limited: boolean): Promise<Attempt> {
  if (await isMiss(deps, url)) return { kind: 'next' };
  const cached = deps.cache ? await deps.cache.match(url) : undefined;
  if (cached?.ok) return { kind: 'found', cover: { src: deps.objectUrl(await cached.blob()), credit } };
  if (!deps.online()) return { kind: 'stop' };
  if (limited && !deps.limiter.take()) return { kind: 'stop' };
  let res: CoverResponse;
  try {
    res = await deps.fetch(url);
  } catch {
    // No CORS (or a network error): let an <img> try the URL itself.
    return { kind: 'found', cover: { src: url, credit, onError: () => void remember(deps, url, SHORT_MISS_TTL_MS) } };
  }
  if (res.ok) {
    if (deps.cache) await deps.cache.put(url, res.clone()).catch(() => undefined);
    return { kind: 'found', cover: { src: deps.objectUrl(await res.blob()), credit } };
  }
  if (limited && res.status === 403) {
    deps.limiter.block();
    return { kind: 'stop' };
  }
  if (res.status === 404 || res.status === 410) await remember(deps, url);
  return { kind: 'next' };
}

/** Resolves the cover of a book; null means: show the placeholder. */
export async function resolveCover(book: CoverBook, deps: CoverDeps): Promise<ResolvedCover | null> {
  const known = await knownCover(book, deps);
  if (known) return known;
  const key = coverKey(book);
  for (const s of coverSources(book)) {
    const r = await trySource(deps, s.url, s.credit, s.credit === 'Open Library', key);
    if (r.kind === 'found') return r.cover;
    if (r.kind === 'stop') return null;
  }
  if (!book.isbn || !deps.online()) return null;
  const gKey = `googlebooks:${book.isbn}`;
  if (await isMiss(deps, gKey)) return null;
  let thumb: string | undefined;
  try {
    thumb = await deps.googleThumbnail(book.isbn);
  } catch {
    return null;
  }
  if (!thumb) {
    await remember(deps, gKey);
    return null;
  }
  const g = coverSources({}, { googleThumbnail: thumb })[0]!;
  const r = await trySource(deps, g.url, g.credit, false, key);
  return r.kind === 'found' ? r.cover : null;
}

export function placeholderUrl(book: CoverBook): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(placeholderCover(book.title, book.author.join(' & ')))}`;
}

export { coverCreditLine };

/** Browser dependencies: fetch with CORS, the Cache API, IndexedDB misses, Google Books without a key. */
export function browserCoverDeps(misses: KvStore, storage: KeyValueStorage | null): CoverDeps {
  const gb = googleBooks();
  const now = () => Date.now();
  let googlePausedUntil = 0;
  let cachePromise: Promise<Cache | null> | undefined;
  const openCache = () => (cachePromise ??= typeof caches === 'undefined' ? Promise.resolve(null) : caches.open('tsundoku-covers').catch(() => null));
  return {
    fetch: (url) => fetch(url, { mode: 'cors' }),
    cache: {
      match: async (url) => (await (await openCache())?.match(url)) ?? undefined,
      put: async (url, res) => {
        await (await openCache())?.put(url, res as unknown as Response);
      },
    },
    misses,
    limiter: new RateLimiter(OPEN_LIBRARY_LIMIT.max, OPEN_LIBRARY_LIMIT.windowMs, storage, 'tsundoku.olCoverRequests', now),
    googleThumbnail: async (isbn) => {
      // One 429 means the quota is gone for now: do not send one request per visible book.
      if (now() < googlePausedUntil) throw new Error('Google Books paused');
      const found = await gb.byIsbn(isbn, async (url) => {
        const res = await fetch(url);
        if (res.status === 429) googlePausedUntil = now() + GOOGLE_PAUSE_MS;
        if (res.status === 429 || res.status >= 500) throw new Error(`Google Books ${res.status}`);
        return res;
      });
      return found[0]?.coverUrl;
    },
    objectUrl: (blob) => URL.createObjectURL(blob),
    now,
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  };
}

/**
 * Lazy loading: covers are resolved only when their element is visible, at
 * most 2 at a time (SPEC 9.5).
 */
export class CoverLoader {
  private run = createQueue(2);
  private memo = new Map<string, Promise<ResolvedCover | null>>();
  private observer: IntersectionObserver | null;
  private pending = new Map<Element, () => void>();

  constructor(private deps: CoverDeps) {
    this.observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const e of entries) {
                if (!e.isIntersecting) continue;
                this.observer!.unobserve(e.target);
                const start = this.pending.get(e.target);
                this.pending.delete(e.target);
                start?.();
              }
            },
            { rootMargin: '200px' },
          );
  }

  /**
   * The cover of a book, resolved once per page load when found. A placeholder
   * (rate limit, offline, a source paused) is not kept: the next time the book
   * is shown, it is tried again.
   */
  resolve(book: CoverBook): Promise<ResolvedCover | null> {
    const key = `${book.id}|${book.cover ?? ''}|${book.isbn ?? ''}`;
    let p = this.memo.get(key);
    if (!p) {
      // A remembered cover needs no request: it skips the queue of 2.
      p = knownCover(book, this.deps)
        .catch(() => undefined)
        .then((known) => known ?? this.run(() => resolveCover(book, this.deps)))
        .catch(() => null)
        .then((c) => {
          if (!c) this.memo.delete(key);
          return c;
        });
      this.memo.set(key, p);
    }
    return p;
  }

  /** Shows the placeholder now and swaps in the cover once the image is visible and loaded. */
  attach(img: HTMLImageElement, book: CoverBook, onCredit?: (credit: string | undefined) => void): void {
    img.src = placeholderUrl(book);
    img.alt = `Cover of ${book.title}`;
    const start = () => {
      void this.resolve(book).then((c) => {
        if (!c) return;
        if (c.onError) {
          const fallback = placeholderUrl(book);
          img.addEventListener('error', () => {
            c.onError?.();
            img.src = fallback;
            onCredit?.(undefined);
          }, { once: true });
        }
        img.src = c.src;
        onCredit?.(coverCreditLine(c.credit));
      });
    };
    if (!this.observer) return start();
    this.pending.set(img, start);
    this.observer.observe(img);
  }
}
