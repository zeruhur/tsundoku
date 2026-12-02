import { normalizeIsbn } from '@zeruhur/tsundoku-core';
import { ProviderError, type FetchLike, type ProviderName } from './types.js';

/** GET a JSON document. Returns null on 404. Throws ProviderError otherwise. */
export async function getJson(fetch: FetchLike, provider: ProviderName, url: string): Promise<unknown | null> {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new ProviderError(provider, `request failed (${e instanceof Error ? e.message : String(e)})`, true);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ProviderError(provider, `HTTP ${res.status}`, false);
  try {
    return await res.json();
  } catch {
    throw new ProviderError(provider, 'invalid JSON', false);
  }
}

/** Lowercase, accents and punctuation removed, series in parentheses removed, whitespace collapsed. */
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Text safe to send as a search term: parenthesized parts removed (Goodreads
 * series such as `(Darkover)` or `(Italian Edition)`), and characters with a
 * meaning in search syntax (Open Library uses Solr; Google Books `intitle:`)
 * replaced by spaces. Accents and letters are kept.
 */
export function searchText(s: string): string {
  return s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[+\-&|!(){}[\]^"~*?:\\/#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Last word of a name, folded: `Ursula K. Le Guin` gives `guin`. */
export function surname(name: string): string {
  const words = normalizeTitle(name).split(' ').filter(Boolean);
  return words[words.length - 1] ?? '';
}

/** Converts an ISBN-10 to ISBN-13. */
export function isbn10to13(isbn10: string): string {
  const core = `978${isbn10.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  return core + String((10 - (sum % 10)) % 10);
}

/** Normalized ISBN-13 for any ISBN; undefined when invalid. */
export function toIsbn13(raw: string | undefined): string | undefined {
  const n = raw ? normalizeIsbn(raw) : null;
  if (!n) return undefined;
  return n.length === 13 ? n : isbn10to13(n);
}

export function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

export function asPositiveInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;
}

export function yearFrom(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  const m = typeof v === 'string' ? /\b(\d{4})\b/.exec(v) : null;
  return m ? Number(m[1]) : undefined;
}
