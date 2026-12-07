import { isValidDate, looksLikeDate, parseDuration } from './dates.js';
import { deriveId, isValidId, splitAuthors } from './ids.js';
import { classifyToken, isDerivedMoodTerm, sortTokens } from './tokens.js';
import type { Diagnostic, Event, ParseResult, Token } from './types.js';

export const RATING_RE = /^\*([1-4](\.\d{1,2})?|5(\.0{1,2})?)$/;
const OPS = new Set(['+', '@', '>', '=', 'x', '-', '^', '&', '%', '<', '/', '!']);
const GOAL_RE = /^(\d+)(p?)$/;
const LIST_MEMBER_OPS = new Set(['+', '-', '=']);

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
  if (op === '&') return parseList(words, segments, line);
  if (op === '/' || op === '!') return parseSeriesOrGoal(op, words, segments, line);

  // Event lines: OP DATE id [tokens] [| note]
  const [date, id, ...rest] = words;
  if (date === undefined) return fail('E_SYNTAX', `missing date after "${op}"`);
  if (!isValidDate(date)) return fail('E_DATE', `invalid date "${date}"`);
  if (id === undefined) return fail('E_SYNTAX', `missing id after "${op} ${date}"`);
  if (!isValidId(id)) return fail('E_SYNTAX', `invalid id "${id}"`);
  if (op === '%') {
    // SPEC 13.1: `% DATE id Author | Title | note`; an empty author or title keeps the current one.
    const authors = splitAuthors(rest.join(' '));
    const title = segments[1] ?? '';
    if (authors.length === 0 && title === '') return fail('E_SYNTAX', `"%" needs an author, a title or both ("% ${date} ${id} Author | Title")`);
    const ev: Event = { op: '%', line, date, id };
    if (authors.length > 0) ev.authors = authors;
    if (title !== '') ev.title = title;
    return { event: withNote(ev, joinNote(segments.slice(2))), diagnostics };
  }
  const note = joinNote(segments.slice(1));
  if (op === '<') {
    // SPEC 13.2: `< DATE keep drop | note`.
    if (rest.length !== 1) return fail('E_SYNTAX', `"<" needs two ids: "< ${date} keep drop"`);
    const drop = rest[0]!;
    if (!isValidId(drop)) return fail('E_SYNTAX', `invalid id "${drop}"`);
    return { event: withNote({ op: '<', line, date, id, drop }, note), diagnostics };
  }

  switch (op) {
    case '@': {
      if (rest.length === 0) return fail('E_SYNTAX', `"@" needs at least one token`);
      const tokens: Token[] = [];
      for (const raw of rest) {
        const r = classifyToken(raw, '@');
        if (!r.ok) return fail(r.code, r.message);
        if (r.token.kind === 'unknown') diagnostics.push(unknownToken(line, raw));
        if (isReservedMood(r.token)) diagnostics.push(reservedMood(line, raw));
        tokens.push(r.token);
      }
      return { event: withNote({ op: '@', line, date, id, tokens: sortTokens(tokens) }, note), diagnostics };
    }
    case '=': {
      let rating: number | undefined;
      let caughtUp = false;
      for (const r of rest) {
        if (r === 'caught-up' && !caughtUp) {
          caughtUp = true;
          continue;
        }
        if (r.startsWith('*')) {
          if (rating !== undefined) return fail('E_SYNTAX', `unexpected text after "= ${date} ${id}": "${rest.join(' ')}"`);
          if (!RATING_RE.test(r)) return fail('E_RATING', `invalid rating "${r}" (expected *1 to *5, up to two decimals)`);
          rating = Number(r.slice(1));
          continue;
        }
        return fail('E_SYNTAX', `unexpected token "${r}" on "=" line`);
      }
      const ev: Event = { op: '=', line, date, id };
      if (caughtUp) ev.caughtUp = true;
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
    if (isReservedMood(r.token)) diagnostics.push(reservedMood(line, raw));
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

/** Thematic list lines (SPEC 8.1): `& DATE [list-id] Title | note` or `& DATE list-id SUBOP ... | note`. */
function parseList(words: string[], segments: string[], line: number): LineOutcome {
  const fail = (code: Diagnostic['code'], message: string): LineOutcome => ({ diagnostics: [{ line, level: 'error', code, message }] });
  const [date, target, ...rest] = words;
  if (date === undefined) return fail('E_SYNTAX', `missing date after "&"`);
  if (!isValidDate(date)) return fail('E_DATE', `invalid date "${date}"`);
  if (target === undefined) return fail('E_SYNTAX', `missing list id after "& ${date}"`);
  const note = joinNote(segments.slice(1));

  if (target.startsWith('[')) {
    const m = /^\[(.*)\]$/.exec(target);
    if (!m || !isValidId(m[1]!)) return fail('E_SYNTAX', `invalid list id "${target}"`);
    const title = rest.join(' ');
    if (title === '') return fail('E_SYNTAX', `missing title for list "${m[1]}"`);
    return { event: withNote({ op: '&', sub: 'new', line, date, list: m[1]!, title }, note), diagnostics: [] };
  }

  if (!isValidId(target)) return fail('E_SYNTAX', `invalid list id "${target}"`);
  const [sub, ...args] = rest;
  if (sub === undefined) return fail('E_SYNTAX', `missing sub-operator after "& ${date} ${target}" (expected + - = @ x ^)`);
  if (LIST_MEMBER_OPS.has(sub)) {
    if (args.length === 0) return fail('E_SYNTAX', `"& ${sub}" needs at least one book id`);
    const bad = args.find((a) => !isValidId(a));
    if (bad !== undefined) return fail('E_SYNTAX', `invalid book id "${bad}"`);
    return { event: withNote({ op: '&', sub: sub as '+' | '-' | '=', line, date, list: target, ids: args }, note), diagnostics: [] };
  }
  if (sub === '@') {
    const title = args.join(' ');
    if (title === '') return fail('E_SYNTAX', `"& @" needs a title`);
    return { event: withNote({ op: '&', sub: '@', line, date, list: target, title }, note), diagnostics: [] };
  }
  if (sub === 'x' || sub === '^') {
    if (args.length > 0) return fail('E_SYNTAX', `unexpected text after "& ${date} ${target} ${sub}": "${args.join(' ')}"`);
    return { event: withNote({ op: '&', sub, line, date, list: target }, note), diagnostics: [] };
  }
  return fail('E_SYNTAX', `unknown list sub-operator "${sub}" (expected + - = @ x ^)`);
}

/** `/ DATE series-id Name | note` and `! DATE YEAR N[p] | note` (SPEC 14). */
function parseSeriesOrGoal(op: '/' | '!', words: string[], segments: string[], line: number): LineOutcome {
  const fail = (code: Diagnostic['code'], message: string): LineOutcome => ({ diagnostics: [{ line, level: 'error', code, message }] });
  const [date, target, ...rest] = words;
  if (date === undefined) return fail('E_SYNTAX', `missing date after "${op}"`);
  if (!isValidDate(date)) return fail('E_DATE', `invalid date "${date}"`);
  const note = joinNote(segments.slice(1));
  if (op === '/') {
    if (target === undefined || !isValidId(target)) return fail('E_SYNTAX', `"/" needs a series id: "/ ${date} series-id Name"`);
    const name = rest.join(' ');
    if (name === '') return fail('E_SYNTAX', `missing name for series "${target}"`);
    return { event: withNote({ op: '/', line, date, series: target, name }, note), diagnostics: [] };
  }
  if (target === undefined || !/^\d{4}$/.test(target)) return fail('E_SYNTAX', `"!" needs a year: "! ${date} YYYY N" or "! ${date} YYYY Np"`);
  const m = rest.length === 1 ? GOAL_RE.exec(rest[0]!) : null;
  if (!m) return fail('E_SYNTAX', `"!" needs one target after the year: a number of books (52) or of pages (15000p)`);
  return { event: withNote({ op: '!', line, date, year: Number(target), unit: m[2] === 'p' ? 'pages' : 'books', target: Number(m[1]) }, note), diagnostics: [] };
}

function joinNote(segs: string[]): string | undefined {
  const s = segs.join(' | ').trim();
  return s === '' ? undefined : s;
}

function withNote<E extends Event>(ev: E, note: string | undefined): E {
  if (note !== undefined) ev.note = note;
  return ev;
}

/** `~short`, `~long`, `~familiar`, `~new` are derived terms, never moods (SPEC 11.1). */
function isReservedMood(t: Token): boolean {
  return (t.kind === 'mood' || t.kind === 'unmood') && isDerivedMoodTerm(t.value);
}

function reservedMood(line: number, raw: string): Diagnostic {
  return { line, level: 'warning', code: 'W_RESERVED_MOOD', message: `"${raw}" is a derived term, not a mood (ignored)` };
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
