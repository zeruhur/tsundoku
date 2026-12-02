import { isValidDate, looksLikeDate, parseDuration } from './dates.js';
import { deriveId, isValidId, splitAuthors } from './ids.js';
import { classifyToken, sortTokens } from './tokens.js';
import type { Diagnostic, Event, ParseResult, Token } from './types.js';

export const RATING_RE = /^\*([1-4](\.\d{1,2})?|5(\.0{1,2})?)$/;
const OPS = new Set(['+', '@', '>', '=', 'x', '-', '^']);

/**
 * Splits a line into segments on ` | `. A segment may be empty, so
 * `A | T | | note` gives `["A", "T", "", "note"]`. A `|` not surrounded by
 * spaces stays in the text.
 */
export function splitSegments(line: string): string[] {
  return line.split(/ \|(?= |$)/).map((s) => s.trim());
}

type LineOutcome = { event?: Event; diagnostics: Diagnostic[] };

/** Parses one line. `line` is the 1-based line number used in events and diagnostics. */
export function parseLine(rawLine: string, line: number): LineOutcome {
  const text = rawLine.trim();
  if (text === '' || text.startsWith(';')) return { diagnostics: [] };

  const diagnostics: Diagnostic[] = [];
  const fail = (code: Diagnostic['code'], message: string): LineOutcome => ({
    diagnostics: [...diagnostics, { line, level: 'error', code, message }],
  });

  const op = text.split(/\s/, 1)[0]!;
  if (!OPS.has(op) || (text.length > 1 && !/\s/.test(text[1]!))) {
    return fail('E_SYNTAX', `line does not start with an operator: "${truncate(text)}"`);
  }

  const segments = splitSegments(text);
  const head = segments[0]!;
  const words = head.split(/\s+/).slice(1);

  if (op === '+') return parseAdd(words, segments, line, diagnostics);

  // Event lines: OP DATE id [tokens] [| note]
  const [date, id, ...rest] = words;
  if (date === undefined) return fail('E_SYNTAX', `missing date after "${op}"`);
  if (!isValidDate(date)) return fail('E_DATE', `invalid date "${date}"`);
  if (id === undefined) return fail('E_SYNTAX', `missing id after "${op} ${date}"`);
  if (!isValidId(id)) return fail('E_SYNTAX', `invalid id "${id}"`);
  const note = joinNote(segments.slice(1));

  switch (op) {
    case '@': {
      if (rest.length === 0) return fail('E_SYNTAX', `"@" needs at least one token`);
      const tokens: Token[] = [];
      for (const raw of rest) {
        const r = classifyToken(raw, '@');
        if (!r.ok) return fail(r.code, r.message);
        if (r.token.kind === 'unknown') diagnostics.push(unknownToken(line, raw));
        tokens.push(r.token);
      }
      return { event: withNote({ op: '@', line, date, id, tokens: sortTokens(tokens) }, note), diagnostics };
    }
    case '=': {
      if (rest.length > 1) return fail('E_SYNTAX', `unexpected text after "= ${date} ${id}": "${rest.join(' ')}"`);
      let rating: number | undefined;
      if (rest.length === 1) {
        const r = rest[0]!;
        if (!r.startsWith('*')) return fail('E_SYNTAX', `unexpected token "${r}" on "=" line`);
        if (!RATING_RE.test(r)) return fail('E_RATING', `invalid rating "${r}" (expected *1 to *5, up to two decimals)`);
        rating = Number(r.slice(1));
      }
      const ev: Event = { op: '=', line, date, id };
      if (rating !== undefined) ev.rating = rating;
      return { event: withNote(ev, note), diagnostics };
    }
    case '-': {
      if (rest.length > 1) return fail('E_SYNTAX', `unexpected text after "- ${date} ${id}": "${rest.join(' ')}"`);
      if (rest.length === 1) {
        const r = rest[0]!;
        const dur = r.startsWith('pause:') ? parseDuration(r.slice('pause:'.length)) : null;
        if (!dur) return fail('E_SYNTAX', `expected "pause:DURATION" (for example pause:3m), got "${r}"`);
        return { event: withNote({ op: '-', line, date, id, pause: dur }, note), diagnostics };
      }
      return { event: withNote({ op: '-', line, date, id }, note), diagnostics };
    }
    case '>':
    case 'x':
    case '^': {
      if (rest.length > 0) return fail('E_SYNTAX', `unexpected text after "${op} ${date} ${id}": "${rest.join(' ')}"`);
      return { event: withNote({ op, line, date, id }, note), diagnostics };
    }
  }
  return fail('E_SYNTAX', `unknown operator "${op}"`);
}

function parseAdd(words: string[], segments: string[], line: number, diagnostics: Diagnostic[]): LineOutcome {
  const fail = (code: Diagnostic['code'], message: string): LineOutcome => ({
    diagnostics: [...diagnostics, { line, level: 'error', code, message }],
  });
  let i = 0;
  let date: string | null = null;
  if (words[i] !== undefined && looksLikeDate(words[i]!)) {
    if (!isValidDate(words[i]!)) return fail('E_DATE', `invalid date "${words[i]}"`);
    date = words[i]!;
    i++;
  }
  let id: string | undefined;
  const w = words[i];
  if (w !== undefined && w.startsWith('[')) {
    const m = /^\[(.*)\]$/.exec(w);
    if (!m || !isValidId(m[1]!)) return fail('E_SYNTAX', `invalid id "${w}"`);
    id = m[1]!;
    i++;
  }
  const authorText = words.slice(i).join(' ');
  const authors = splitAuthors(authorText);
  if (authors.length === 0) return fail('E_SYNTAX', `missing author on "+" line`);
  const title = segments[1] ?? '';
  if (title === '') return fail('E_SYNTAX', `missing title on "+" line (expected "Author | Title")`);

  const tokens: Token[] = [];
  const tokenText = segments[2] ?? '';
  for (const raw of tokenText.split(/\s+/).filter((t) => t.length > 0)) {
    const r = classifyToken(raw, '+');
    if (!r.ok) return fail(r.code, r.message);
    if (r.token.kind === 'unknown') diagnostics.push(unknownToken(line, raw));
    tokens.push(r.token);
  }
  const note = joinNote(segments.slice(3));

  let derivedId = false;
  if (id === undefined) {
    const d = deriveId(authors, title);
    if (d === null) return fail('E_SYNTAX', `cannot derive an id from "${authorText} | ${title}": give an explicit [id]`);
    id = d;
    derivedId = true;
  }
  const ev: Event = { op: '+', line, date, id, authors, title, tokens: sortTokens(tokens) };
  if (derivedId) ev.derivedId = true;
  return { event: withNote(ev, note), diagnostics };
}

function joinNote(segs: string[]): string | undefined {
  const s = segs.join(' | ').trim();
  return s === '' ? undefined : s;
}

function withNote<E extends Event>(ev: E, note: string | undefined): E {
  if (note !== undefined) ev.note = note;
  return ev;
}

function unknownToken(line: number, raw: string): Diagnostic {
  return { line, level: 'warning', code: 'W_UNKNOWN_TOKEN', message: `unknown token "${raw}" (kept as raw)` };
}

function truncate(s: string, n = 40): string {
  return s.length > n ? s.slice(0, n) + '...' : s;
}

/** Parses a whole `tsundoku.txt`. Never throws: problems become diagnostics. */
export function parse(text: string): ParseResult {
  const events: Event[] = [];
  const diagnostics: Diagnostic[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const r = parseLine(raw, idx + 1);
    if (r.event) events.push(r.event);
    diagnostics.push(...r.diagnostics);
  });
  return { events, diagnostics };
}
