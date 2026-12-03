import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/db';
import { createQueue, MISS_TTL_MS, placeholderUrl, RateLimiter, resolveCover, type CoverDeps, type CoverResponse } from '../src/covers';

const OL = (isbn13: string) => `https://covers.openlibrary.org/b/isbn/${isbn13}-M.jpg?default=false`;

function response(status: number, body = 'img'): CoverResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    blob: async () => new Blob([body]),
    clone: () => response(status, body),
  };
}

interface Harness {
  deps: CoverDeps;
  fetched: string[];
  cache: Map<string, CoverResponse>;
  googleCalls: string[];
  clock: { t: number };
}

function harness(opts: {
  answers?: Record<string, number | 'cors'>;
  google?: Record<string, string | undefined | 'error'>;
  online?: boolean;
  max?: number;
} = {}): Harness {
  const fetched: string[] = [];
  const googleCalls: string[] = [];
  const cache = new Map<string, CoverResponse>();
  const clock = { t: 1_000_000 };
  const deps: CoverDeps = {
    fetch: async (url) => {
      fetched.push(url);
      const a = opts.answers?.[url] ?? 404;
      if (a === 'cors') throw new TypeError('Failed to fetch');
      return response(a);
    },
    cache: {
      match: async (url) => cache.get(url),
      put: async (url, res) => void cache.set(url, res),
    },
    misses: memoryStore(),
    limiter: new RateLimiter(opts.max ?? 90, 5 * 60 * 1000, null, 'k', () => clock.t),
    googleThumbnail: async (isbn) => {
      googleCalls.push(isbn);
      const g = opts.google?.[isbn];
      if (g === 'error') throw new Error('429');
      return g;
    },
    objectUrl: () => 'blob:cover',
    now: () => clock.t,
    online: () => opts.online ?? true,
  };
  return { deps, fetched, cache, googleCalls, clock };
}

const book = { id: 'citinv', title: 'Le città invisibili', author: ['Calvino'], isbn: '9788804668237' };

describe('resolveCover', () => {
  it('prefers the manual cover, with no credit line', async () => {
    const h = harness({ answers: { 'https://example.org/c.jpg': 200 } });
    const c = await resolveCover({ ...book, cover: 'https://example.org/c.jpg' }, h.deps);
    expect(c).toEqual({ src: 'blob:cover', credit: 'manual' });
    expect(h.fetched).toEqual(['https://example.org/c.jpg']);
  });

  it('uses Open Library by ISBN and caches the image', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
    expect(h.cache.has(OL(book.isbn))).toBe(true);
    // A second resolve is served by the cache.
    await resolveCover(book, h.deps);
    expect(h.fetched).toHaveLength(1);
  });

  it('serves cached covers offline and does nothing else offline', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    await resolveCover(book, h.deps);
    const offline = { ...h.deps, online: () => false };
    expect(await resolveCover(book, offline)).not.toBeNull();
    expect(await resolveCover({ ...book, id: 'x', isbn: '9780000000002' }, offline)).toBeNull();
    expect(h.fetched).toHaveLength(1);
    expect(h.googleCalls).toEqual([]);
  });

  it('falls back to Google Books after a 404, and remembers the miss for 30 days', async () => {
    const thumb = 'http://books.google.com/books/content?id=X&img=1&zoom=1';
    const h = harness({ answers: { [thumb.replace('http:', 'https:')]: 200 }, google: { [book.isbn]: thumb } });
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Google Books' });
    expect(h.fetched).toEqual([OL(book.isbn), thumb.replace('http:', 'https:')]);

    // Within 30 days, Open Library is not asked again.
    h.cache.clear();
    h.clock.t += MISS_TTL_MS - 1;
    await resolveCover(book, h.deps);
    expect(h.fetched.filter((u) => u === OL(book.isbn))).toHaveLength(1);

    // After 30 days it is.
    h.clock.t += 2;
    await resolveCover(book, h.deps);
    expect(h.fetched.filter((u) => u === OL(book.isbn))).toHaveLength(2);
  });

  it('remembers that Google Books has no thumbnail', async () => {
    const h = harness({ google: { [book.isbn]: undefined } });
    expect(await resolveCover(book, h.deps)).toBeNull();
    expect(await resolveCover(book, h.deps)).toBeNull();
    expect(h.googleCalls).toHaveLength(1);
    expect(h.fetched).toHaveLength(1);
  });

  it('does not remember a temporary Google Books failure', async () => {
    const h = harness({ google: { [book.isbn]: 'error' } });
    expect(await resolveCover(book, h.deps)).toBeNull();
    await resolveCover(book, h.deps);
    expect(h.googleCalls).toHaveLength(2);
  });

  it('stops on a 403 from Open Library and blocks further requests for a window', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 403 } });
    expect(await resolveCover(book, h.deps)).toBeNull();
    expect(h.googleCalls).toEqual([]);
    await resolveCover({ ...book, isbn: '9780000000002' }, h.deps);
    expect(h.fetched).toHaveLength(1);
    // A 403 is not a miss: after the window the cover is asked again.
    h.clock.t += 5 * 60 * 1000;
    await resolveCover(book, h.deps);
    expect(h.fetched).toHaveLength(2);
  });

  it('respects the Open Library rate limit', async () => {
    const h = harness({ max: 2 });
    for (const isbn of ['9780000000002', '9780000000019', '9780000000026']) await resolveCover({ ...book, isbn }, h.deps);
    expect(h.fetched.filter((u) => u.includes('openlibrary'))).toHaveLength(2);
  });

  it('lets an <img> try a URL that cannot be read with CORS, and records a miss on error', async () => {
    const h = harness({ answers: { 'https://example.org/c.jpg': 'cors' } });
    const c = await resolveCover({ ...book, cover: 'https://example.org/c.jpg' }, h.deps);
    expect(c?.src).toBe('https://example.org/c.jpg');
    c!.onError!();
    await new Promise((r) => setTimeout(r, 0));
    expect(await h.deps.misses.get('misses', 'https://example.org/c.jpg')).toBe(h.clock.t);
  });

  it('returns null for a book without ISBN or cover', async () => {
    const h = harness();
    expect(await resolveCover({ id: 'k', title: 'Kokoro', author: ['Natsume Soseki'] }, h.deps)).toBeNull();
    expect(h.fetched).toEqual([]);
  });
});

describe('RateLimiter', () => {
  it('uses a sliding window that survives a reload', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
    const clock = { t: 0 };
    const a = new RateLimiter(2, 1000, storage, 'k', () => clock.t);
    expect(a.take()).toBe(true);
    clock.t = 500;
    expect(a.take()).toBe(true);
    expect(a.take()).toBe(false);
    const b = new RateLimiter(2, 1000, storage, 'k', () => clock.t);
    expect(b.take()).toBe(false);
    clock.t = 1000;
    expect(b.take()).toBe(true);
  });
});

describe('createQueue', () => {
  it('runs at most N tasks at a time, in order', async () => {
    const run = createQueue(2);
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    const task = (i: number) => async () => {
      active++;
      peak = Math.max(peak, active);
      order.push(i);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return i;
    };
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => run(task(i))));
    expect(results).toEqual([1, 2, 3, 4, 5]);
    expect(order).toEqual([1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
  });

  it('keeps going after a failed task', async () => {
    const run = createQueue(1);
    const failed = run(() => Promise.reject(new Error('no')));
    await expect(failed).rejects.toThrow('no');
    expect(await run(async () => 'ok')).toBe('ok');
  });
});

describe('placeholderUrl', () => {
  it('is an SVG data URL with the escaped title', () => {
    const u = placeholderUrl({ id: 'x', title: 'Tom & Jerry <3', author: ['A', 'B'] });
    expect(u.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const svg = decodeURIComponent(u.slice(u.indexOf(',') + 1));
    expect(svg).toContain('Tom &amp; Jerry &lt;3');
    expect(svg).toContain('A &amp; B');
  });
});
