import { isValidDate } from './dates.js';
import { FORMATS, type Format, type Token } from './types.js';

const TAG_RE = /^#[\p{L}\p{N}_-]+$/u;

/** `https://host...` with no spaces. */
export const COVER_URL_RE = /^https:\/\/[^\s/?#]+\S*$/;

/** `http://` or `https://host...` with no spaces (SPEC 10.1, source `url:`). */
export const SOURCE_URL_RE = /^https?:\/\/[^\s/?#]+\S*$/;

/** `series:ID/N`, decimals allowed for side volumes (SPEC 10.1). */
export const SERIES_RE = /^([a-z0-9][a-z0-9-]{2,15})\/(\d+(?:\.\d{1,2})?)$/;

/** A book id, as in SPEC 2.2. */
const ID_RE = /^[a-z0-9][a-z0-9-]{2,15}$/;

/** Formats sort as paper, ebook, audio (SPEC 13.3). */
function formatRank(t: Token): number {
  return t.kind === 'format' ? FORMATS.indexOf(t.value) : 0;
}

export type TokenResult = { ok: true; token: Token } | { ok: false; code: 'E_DATE'; message: string };

/** Normalizes an ISBN-10 or ISBN-13: hyphens and spaces removed, `x` uppercased. Returns null if invalid. */
export function normalizeIsbn(raw: string): string | null {
  const s = raw.replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s) || /^\d{9}[\dX]$/.test(s)) return s;
  return null;
}

/** A mood word, without `~` (SPEC 11.1): lowercase letters, digits and hyphens. */
export const MOOD_WORD_RE = /^[\p{Ll}\p{N}][\p{Ll}\p{N}-]*$/u;

export function isMoodWord(s: string): boolean {
  return MOOD_WORD_RE.test(s);
}

/** Terms computed from a book's data, never written as `~word` (SPEC 4.5, 11.1). */
export const DERIVED_MOOD_TERMS = ['short', 'long', 'familiar', 'new'] as const;
export type DerivedMoodTerm = (typeof DERIVED_MOOD_TERMS)[number];

export function isDerivedMoodTerm(s: string): s is DerivedMoodTerm {
  return (DERIVED_MOOD_TERMS as readonly string[]).includes(s);
}

export function isTag(s: string): boolean {
  return TAG_RE.test(s);
}

/**
 * Recognizes one attribute token by its shape (SPEC 2.3).
 * `context` is the operator of the line: removals are only valid on `@`.
 */
export function classifyToken(raw: string, context: '+' | '@'): TokenResult {
  const ok = (token: Token): TokenResult => ({ ok: true, token });
  const unknown = ok({ kind: 'unknown', raw });

  if (/^\d+p$/.test(raw)) return ok({ kind: 'pages', value: Number(raw.slice(0, -1)) });
  if (/^\d+w$/.test(raw)) return ok({ kind: 'words', value: Number(raw.slice(0, -1)) });
  if (/^[a-z]{2}$/.test(raw)) return ok({ kind: 'language', value: raw });
  if (raw === 'owned' || raw === 'wanted') return ok({ kind: 'status', value: raw });
  if (raw === '?') return ok({ kind: 'status', value: 'unknown' });
  if (raw === 'wip') return ok({ kind: 'wip' });
  if (TAG_RE.test(raw)) return ok({ kind: 'tag', value: raw.slice(1) });
  if (raw.startsWith('~')) {
    const v = raw.slice(1);
    return isMoodWord(v) ? ok({ kind: 'mood', value: v }) : unknown;
  }
  if (raw.startsWith('-#')) {
    if (context !== '@' || !TAG_RE.test(raw.slice(1))) return unknown;
    return ok({ kind: 'untag', value: raw.slice(2) });
  }
  if (raw === '-format') return context === '@' ? ok({ kind: 'unformat' }) : unknown;
  if (raw.startsWith('-distinct:')) {
    const id = raw.slice('-distinct:'.length);
    return context === '@' && ID_RE.test(id) ? ok({ kind: 'undistinct', id }) : unknown;
  }
  if (raw === '-cover') return context === '@' ? ok({ kind: 'uncover' }) : unknown;
  if (raw === '-series') return context === '@' ? ok({ kind: 'unseries' }) : unknown;
  if (raw === '-url') return context === '@' ? ok({ kind: 'unurl' }) : unknown;
  if (raw === '-wip') return context === '@' ? ok({ kind: 'unwip' }) : unknown;
  if (raw.startsWith('-~')) {
    const v = raw.slice(2);
    if (context !== '@' || !isMoodWord(v)) return unknown;
    return ok({ kind: 'unmood', value: v });
  }

  const colon = raw.indexOf(':');
  if (colon > 0) {
    const key = raw.slice(0, colon);
    const value = raw.slice(colon + 1);
    switch (key) {
      case 'year':
        return /^-?\d{1,4}$/.test(value) ? ok({ kind: 'year', value: Number(value) }) : unknown;
      case 'via':
        return value ? ok({ kind: 'via', value }) : unknown;
      case 'loan':
        return value ? ok({ kind: 'loan', source: value }) : unknown;
      case 'due':
        if (!value) return unknown;
        if (!isValidDate(value)) return { ok: false, code: 'E_DATE', message: `invalid due date "${value}"` };
        return ok({ kind: 'due', value });
      case 'isbn': {
        const isbn = normalizeIsbn(value);
        return isbn ? ok({ kind: 'isbn', value: isbn }) : unknown;
      }
      case 'asin':
        return value ? ok({ kind: 'asin', value }) : unknown;
      case 'format':
        return (FORMATS as readonly string[]).includes(value) ? ok({ kind: 'format', value: value as Format }) : unknown;
      case 'cover':
        // Manual cover URL, https only (SPEC 9.5).
        return COVER_URL_RE.test(value) ? ok({ kind: 'cover', value }) : unknown;
      case 'series': {
        const m = SERIES_RE.exec(value);
        return m ? ok({ kind: 'series', id: m[1]!, number: Number(m[2]) }) : unknown;
      }
      case 'url':
        return SOURCE_URL_RE.test(value) ? ok({ kind: 'url', value }) : unknown;
      case 'distinct':
        return ID_RE.test(value) ? ok({ kind: 'distinct', id: value }) : unknown;
    }
  }
  return unknown;
}

// Canonical order (SPEC 7.2): pages, words, language, year, series, wip,
// status, via/loan, due, format, isbn, asin, url, cover, tags, moods.
const RANK: Record<Token['kind'], number> = {
  format: 5.5,
  unformat: 11.55,
  pages: 0,
  words: 0.5,
  language: 1,
  year: 2,
  series: 2.5,
  wip: 2.75,
  status: 3,
  loan: 3,
  via: 4,
  due: 5,
  isbn: 6,
  asin: 7,
  url: 7.25,
  cover: 7.5,
  tag: 8,
  mood: 9,
  untag: 10,
  unmood: 11,
  uncover: 11.5,
  unseries: 11.6,
  unwip: 11.7,
  unurl: 11.8,
  distinct: 7.75,
  undistinct: 11.9,
  unknown: 12,
};

/** Sorts tokens into the canonical order of SPEC 7.2. Stable within the same kind. */
export function sortTokens(tokens: Token[]): Token[] {
  return tokens
    .map((t, i) => ({ t, i }))
    .sort((a, b) => RANK[a.t.kind] - RANK[b.t.kind] || formatRank(a.t) - formatRank(b.t) || a.i - b.i)
    .map((x) => x.t);
}

export function formatToken(t: Token): string {
  switch (t.kind) {
    case 'pages':
      return `${t.value}p`;
    case 'language':
      return t.value;
    case 'year':
      return `year:${t.value}`;
    case 'status':
      return t.value === 'unknown' ? '?' : t.value;
    case 'loan':
      return `loan:${t.source}`;
    case 'via':
      return `via:${t.value}`;
    case 'due':
      return `due:${t.value}`;
    case 'isbn':
      return `isbn:${t.value}`;
    case 'asin':
      return `asin:${t.value}`;
    case 'cover':
      return `cover:${t.value}`;
    case 'uncover':
      return '-cover';
    case 'format':
      return `format:${t.value}`;
    case 'unformat':
      return '-format';
    case 'tag':
      return `#${t.value}`;
    case 'mood':
      return `~${t.value}`;
    case 'untag':
      return `-#${t.value}`;
    case 'unmood':
      return `-~${t.value}`;
    case 'words':
      return `${t.value}w`;
    case 'series':
      return `series:${t.id}/${t.number}`;
    case 'unseries':
      return '-series';
    case 'url':
      return `url:${t.value}`;
    case 'unurl':
      return '-url';
    case 'wip':
      return 'wip';
    case 'unwip':
      return '-wip';
    case 'distinct':
      return `distinct:${t.id}`;
    case 'undistinct':
      return `-distinct:${t.id}`;
    case 'unknown':
      return t.raw;
  }
}
