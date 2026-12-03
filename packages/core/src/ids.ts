import { CONFIG } from './config.js';

export const ID_RE = /^[a-z0-9][a-z0-9-]{2,15}$/;
export const ID_MAX = 16;

export function isValidId(s: string): boolean {
  return ID_RE.test(s);
}

/** Folds to ASCII lowercase and strips every character outside `[a-z0-9]`. */
export function foldAscii(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/gi, 'ae')
    .replace(/ø/gi, 'o')
    .replace(/œ/gi, 'oe')
    .replace(/ł/gi, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Splits author text on ` & `. */
export function splitAuthors(s: string): string[] {
  return s
    .split(' & ')
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
}

/**
 * Derives an id from author and title (SPEC 2.2). Returns null when the result
 * is not a valid id (for example, too short).
 */
export function deriveId(authors: string[], title: string): string | null {
  const first = authors[0] ?? '';
  const authorWords = first.split(/\s+/).map(foldAscii).filter((w) => w.length > 0);
  const last = authorWords[authorWords.length - 1] ?? '';
  const stop = CONFIG.stopwords as readonly string[];
  const titleWord =
    title
      .split(/[\s'’]+/)
      .map((w) => ({ raw: w.toLowerCase(), folded: foldAscii(w) }))
      .find((w) => w.folded.length > 0 && !stop.includes(w.folded) && !stop.includes(w.raw))?.folded ?? '';
  const parts = [last, titleWord].filter((p) => p.length > 0);
  const id = parts.join('-').slice(0, ID_MAX).replace(/-+$/, '');
  return isValidId(id) ? id : null;
}

/**
 * Derives a series id from a series name (SPEC 10.5): ASCII lowercase, words
 * joined with `-`, stopwords removed, cut at a word boundary within 16
 * characters. Returns null when nothing usable is left.
 */
export function deriveSeriesId(name: string): string | null {
  const stop = CONFIG.stopwords as readonly string[];
  const words = name
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => ({ raw: w.toLowerCase(), folded: foldAscii(w) }))
    .filter((w) => w.folded.length > 0 && !stop.includes(w.folded) && !stop.includes(w.raw))
    .map((w) => w.folded);
  if (words.length === 0) return null;
  let id = '';
  for (const w of words) {
    const candidate = id === '' ? w : `${id}-${w}`;
    if (candidate.length > ID_MAX) break;
    id = candidate;
  }
  if (id === '') id = words[0]!.slice(0, ID_MAX);
  return isValidId(id) ? id : null;
}

/** Appends `-2`, `-3`, ... until the id is free, truncating the base to stay within 16 characters (SPEC 6.6). */
export function uniqueId(base: string, taken: (id: string) => boolean): string {
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = base.slice(0, ID_MAX - suffix.length).replace(/-+$/, '') + suffix;
    if (!taken(candidate)) return candidate;
  }
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Closest id by Levenshtein distance, when the distance is 2 or less. Ties go to the alphabetically first id. */
export function suggestId(id: string, known: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDist = 3;
  for (const k of known) {
    const d = levenshtein(id, k);
    if (d < bestDist || (d === bestDist && best !== undefined && k < best)) {
      best = k;
      bestDist = d;
    }
  }
  return best;
}
