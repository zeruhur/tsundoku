import { isValidDate } from './dates.js';
import type { CharacterValue, Token } from './types.js';

const CHARACTER_VALUES: readonly CharacterValue[] = ['light', 'dense', 'escape', 'reflective'];
const TAG_RE = /^#[\p{L}\p{N}_-]+$/u;

/** `https://host...` with no spaces. */
export const COVER_URL_RE = /^https:\/\/[^\s/?#]+\S*$/;

export type TokenResult = { ok: true; token: Token } | { ok: false; code: 'E_DATE'; message: string };

/** Normalizes an ISBN-10 or ISBN-13: hyphens and spaces removed, `x` uppercased. Returns null if invalid. */
export function normalizeIsbn(raw: string): string | null {
  const s = raw.replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s) || /^\d{9}[\dX]$/.test(s)) return s;
  return null;
}

export function isCharacterValue(s: string): s is CharacterValue {
  return (CHARACTER_VALUES as readonly string[]).includes(s);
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
  if (/^[a-z]{2}$/.test(raw)) return ok({ kind: 'language', value: raw });
  if (raw === 'owned' || raw === 'wanted') return ok({ kind: 'status', value: raw });
  if (raw === '?') return ok({ kind: 'status', value: 'unknown' });
  if (TAG_RE.test(raw)) return ok({ kind: 'tag', value: raw.slice(1) });
  if (raw.startsWith('~')) {
    const v = raw.slice(1);
    return isCharacterValue(v) ? ok({ kind: 'character', value: v }) : unknown;
  }
  if (raw.startsWith('-#')) {
    if (context !== '@' || !TAG_RE.test(raw.slice(1))) return unknown;
    return ok({ kind: 'untag', value: raw.slice(2) });
  }
  if (raw === '-cover') return context === '@' ? ok({ kind: 'uncover' }) : unknown;
  if (raw.startsWith('-~')) {
    const v = raw.slice(2);
    if (context !== '@' || !isCharacterValue(v)) return unknown;
    return ok({ kind: 'uncharacter', value: v });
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
      case 'cover':
        // Manual cover URL, https only (SPEC 9.5).
        return COVER_URL_RE.test(value) ? ok({ kind: 'cover', value }) : unknown;
    }
  }
  return unknown;
}

const RANK: Record<Token['kind'], number> = {
  pages: 0,
  language: 1,
  year: 2,
  status: 3,
  loan: 3,
  via: 4,
  due: 5,
  isbn: 6,
  asin: 7,
  cover: 7.5,
  tag: 8,
  character: 9,
  untag: 10,
  uncharacter: 11,
  uncover: 11.5,
  unknown: 12,
};

/** Sorts tokens into the canonical order of SPEC 7.2. Stable within the same kind. */
export function sortTokens(tokens: Token[]): Token[] {
  return tokens
    .map((t, i) => ({ t, i }))
    .sort((a, b) => RANK[a.t.kind] - RANK[b.t.kind] || a.i - b.i)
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
    case 'tag':
      return `#${t.value}`;
    case 'character':
      return `~${t.value}`;
    case 'untag':
      return `-#${t.value}`;
    case 'uncharacter':
      return `-~${t.value}`;
    case 'unknown':
      return t.raw;
  }
}
