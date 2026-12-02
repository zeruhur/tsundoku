import type { FetchLike } from './types.js';

/**
 * Runs requests one at a time with a pause between them (SPEC 9.4).
 * `sleep` is injected so tests need no timers.
 */
export function throttle(fetch: FetchLike, delayMs: number, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): FetchLike {
  let chain: Promise<unknown> = Promise.resolve();
  let first = true;
  return (input, init) => {
    const run = async () => {
      if (!first && delayMs > 0) await sleep(delayMs);
      first = false;
      return fetch(input, init);
    };
    const p = chain.then(run, run);
    chain = p.catch(() => undefined);
    return p;
  };
}

export interface RetryOptions {
  /** Waits before each new attempt; its length is the number of retries. Default 2 s, 5 s, 10 s. */
  delaysMs?: number[];
  /** HTTP statuses worth retrying. Default 500, 502, 503, 504 (not 429: a quota does not reset in seconds). */
  retryStatuses?: number[];
  sleep?: (ms: number) => Promise<void>;
  /** Called before each retry, for a progress message. */
  onRetry?: (input: string, attempt: number, reason: string) => void;
}

/**
 * Retries a request after a network error (a thrown fetch, for example a
 * connect timeout) or a server error, waiting longer each time.
 */
export function withRetry(fetch: FetchLike, opts: RetryOptions = {}): FetchLike {
  const delays = opts.delaysMs ?? [2000, 5000, 10000];
  const statuses = new Set(opts.retryStatuses ?? [500, 502, 503, 504]);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      let reason: string;
      try {
        const res = await fetch(input, init);
        if (!statuses.has(res.status) || attempt >= delays.length) return res;
        reason = `HTTP ${res.status}`;
      } catch (e) {
        if (attempt >= delays.length) throw e;
        const cause = (e as { cause?: { code?: string } }).cause?.code;
        reason = cause ?? (e instanceof Error ? e.message : String(e));
      }
      opts.onRetry?.(input, attempt + 1, reason);
      await sleep(delays[attempt]!);
    }
  };
}

export interface CachedResponse {
  status: number;
  body: string;
  /** Milliseconds since the epoch. */
  savedAt: number;
}

/** Where cached responses live: files in the CLI, anything in tests. */
export interface ResponseStore {
  get(key: string): Promise<CachedResponse | undefined>;
  set(key: string, value: CachedResponse): Promise<void>;
}

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Caches 200 and 404 answers for `ttlMs` (default 30 days), so a second run
 * does not query again. Only the URL is the key.
 */
export function withCache(fetch: FetchLike, store: ResponseStore, opts: { ttlMs?: number; now?: () => number } = {}): FetchLike {
  const ttl = opts.ttlMs ?? THIRTY_DAYS_MS;
  const now = opts.now ?? (() => Date.now());
  return async (input, init) => {
    const hit = await store.get(input);
    if (hit && now() - hit.savedAt < ttl) return fromCache(hit);
    const res = await fetch(input, init);
    if (res.status === 200 || res.status === 404) {
      const body = await res.text();
      const entry = { status: res.status, body, savedAt: now() };
      await store.set(input, entry);
      return fromCache(entry);
    }
    return res;
  };
}

function fromCache(c: CachedResponse) {
  return {
    ok: c.status >= 200 && c.status < 300,
    status: c.status,
    json: async () => JSON.parse(c.body) as unknown,
    text: async () => c.body,
  };
}

/** Adds headers to every request (the CLI sends a descriptive User-Agent to Open Library). */
export function withHeaders(fetch: FetchLike, headers: Record<string, string>): FetchLike {
  return (input, init) => fetch(input, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
}
