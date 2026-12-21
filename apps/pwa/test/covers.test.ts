import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/db';
import { CoverLoader, coverKey, createQueue, knownCover, MISS_TTL_MS, SHORT_MISS_TTL_MS, placeholderUrl, RateLimiter, resolveCover, type CoverDeps, type CoverResponse } from '../src/covers';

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
    h.clock.t += MISS_TTL_MS - 1;
    await resolveCover(book, h.deps);
    expect(h.fetched.filter((u) => u === OL(book.isbn))).toHaveLength(1);

    // After 30 days it is: both the miss and the remembered source have expired.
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
    expect(await h.deps.misses.get('misses', 'https://example.org/c.jpg')).toEqual({ at: h.clock.t, ttl: SHORT_MISS_TTL_MS });
  });

  it('tries an image refused in an <img> again after a day, not after 30', async () => {
    const url = 'https://example.org/c.jpg';
    const h = harness({ answers: { [url]: 'cors' } });
    const c = await resolveCover({ ...book, cover: url }, h.deps);
    c!.onError!();
    await new Promise((r) => setTimeout(r, 0));
    expect(await resolveCover({ ...book, cover: url }, h.deps)).toBeNull();
    h.clock.t += SHORT_MISS_TTL_MS;
    expect(await resolveCover({ ...book, cover: url }, h.deps)).toMatchObject({ src: url });
  });

  it('tries again once the misses written up to 1.0.1, which may have been a rate limit', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    await h.deps.misses.set('misses', OL(book.isbn), h.clock.t);
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
    expect(h.fetched).toEqual([OL(book.isbn)]);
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

describe('remembered cover sources', () => {
  it('shows a cached cover again with no request, and without the queue', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    await resolveCover(book, h.deps);
    expect(h.fetched).toEqual([OL(book.isbn)]);
    expect(await knownCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
    expect(h.fetched).toHaveLength(1);
  });

  it('shows a cover that cannot be read with CORS from its URL, with no new lookup on Google Books', async () => {
    const thumb = 'https://books.google.com/books/content?id=X&img=1&zoom=1';
    const h = harness({ answers: { [thumb]: 'cors' }, google: { [book.isbn]: thumb } });
    const first = await resolveCover(book, h.deps);
    expect(first).toMatchObject({ src: thumb, credit: 'Google Books' });
    expect(h.googleCalls).toEqual([book.isbn]);

    const again = await resolveCover(book, h.deps);
    expect(again).toMatchObject({ src: thumb, credit: 'Google Books' });
    expect(h.googleCalls).toEqual([book.isbn]);
    expect(h.fetched.filter((u) => u === OL(book.isbn))).toHaveLength(1);

    // The image fails to load: the remembered source is forgotten and the URL becomes a miss.
    again!.onError!();
    await new Promise((r) => setTimeout(r, 0));
    expect(await knownCover(book, h.deps)).toBeUndefined();
  });

  it('searches again when the cached image is gone, when the ISBN changes, and after 30 days', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200, [OL('9780441478125')]: 200 } });
    await resolveCover(book, h.deps);
    h.cache.clear();
    expect(await knownCover(book, h.deps)).toBeUndefined();
    await resolveCover(book, h.deps);
    expect(h.fetched).toHaveLength(2);

    expect(coverKey({ ...book, isbn: '9780441478125' })).not.toBe(coverKey(book));
    expect(await knownCover({ ...book, isbn: '9780441478125' }, h.deps)).toBeUndefined();

    h.clock.t += MISS_TTL_MS;
    expect(await knownCover(book, h.deps)).toBeUndefined();
  });

  it('tries again a direct source remembered before 1.0.1, and caches it once CORS works', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    // Remembered by 1.0.0, when the CSP blocked the archive.org redirect.
    await h.deps.misses.set('covers', coverKey(book), { url: OL(book.isbn), credit: 'Open Library', direct: true, at: h.clock.t });
    expect(await knownCover(book, h.deps)).toBeUndefined();
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
    expect(h.cache.has(OL(book.isbn))).toBe(true);
    expect(await knownCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
  });

  it('does not keep a placeholder for the page: the next render tries again', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 } });
    let online = false;
    h.deps.online = () => online;
    const loader = new CoverLoader(h.deps);
    expect(await loader.resolve(book)).toBeNull();
    online = true;
    expect(await loader.resolve(book)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
  });

  it('does not use the limiter for remembered covers', async () => {
    const h = harness({ answers: { [OL(book.isbn)]: 200 }, max: 1 });
    await resolveCover(book, h.deps);
    // The window is now full, but the remembered cover still shows.
    expect(await resolveCover(book, h.deps)).toEqual({ src: 'blob:cover', credit: 'Open Library' });
  });
});

it('keeps illustrated covers stable and escapes potentially active title text', () => {
  const b = { id: 'one', title: '<svg/onload=bad>', author: ['One & Two'] };
  const art = decodeURIComponent(placeholderUrl(b));
  expect(art).toBe(decodeURIComponent(placeholderUrl({ ...b, id: 'two' })));
  expect(art).toContain('&lt;svg/onload=bad&gt;');
  expect(art).toContain('One &amp; Two');
  expect(art).not.toContain('<svg/onload');
  expect(art).toContain('viewBox="0 0 200 300"');
});
