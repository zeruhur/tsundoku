import { addDuration, compareDates } from './dates.js';
import { suggestId } from './ids.js';
import type { AddEvent, Book, Diagnostic, Event, ParseResult, State, Token } from './types.js';

function newBook(e: AddEvent): Book {
  return {
    id: e.id,
    author: e.authors,
    title: e.title,
    addedOn: e.date,
    status: 'unknown',
    tags: [],
    character: {},
    unknownTokens: [],
    state: 'available',
    readings: [],
    notes: [],
    line: e.line,
  };
}

/** Applies attribute tokens to a book (SPEC 2.3). Returns true when a `due:` token was applied. */
export function applyTokens(book: Book, tokens: Token[]): boolean {
  let setDue = false;
  for (const t of tokens) {
    switch (t.kind) {
      case 'pages':
        book.pages = t.value;
        break;
      case 'language':
        book.language = t.value;
        break;
      case 'year':
        book.year = t.value;
        break;
      case 'status':
        setStatus(book, t.value);
        break;
      case 'loan':
        setStatus(book, 'loan');
        book.loanSource = t.source;
        break;
      case 'via':
        book.via = t.value;
        break;
      case 'due':
        book.due = t.value;
        setDue = true;
        break;
      case 'isbn':
        book.isbn = t.value;
        break;
      case 'asin':
        book.asin = t.value;
        break;
      case 'tag':
        if (!book.tags.includes(t.value)) book.tags.push(t.value);
        break;
      case 'untag':
        book.tags = book.tags.filter((x) => x !== t.value);
        break;
      case 'character':
        if (t.value === 'light' || t.value === 'dense') book.character.weight = t.value;
        else book.character.tone = t.value;
        break;
      case 'uncharacter':
        if (book.character.weight === t.value) delete book.character.weight;
        if (book.character.tone === t.value) delete book.character.tone;
        break;
      case 'unknown':
        if (!book.unknownTokens.includes(t.raw)) book.unknownTokens.push(t.raw);
        break;
    }
  }
  return setDue;
}

function setStatus(book: Book, status: Book['status']): void {
  if (book.status === 'wanted' && status !== 'wanted') delete book.via;
  if (book.status === 'loan' && status !== 'loan') {
    delete book.due;
    delete book.loanSource;
  }
  book.status = status;
}

/** Ends a pause whose end date is on or before `date`. */
function settlePause(book: Book, date: string): void {
  if (book.state === 'paused' && book.pausedUntil !== undefined && book.pausedUntil <= date) {
    book.state = 'available';
    delete book.pausedUntil;
  }
}

function openReading(book: Book) {
  for (let i = book.readings.length - 1; i >= 0; i--) {
    if (book.readings[i]!.outcome === 'open') return book.readings[i]!;
  }
  return undefined;
}

/**
 * Derives the state of every book by replaying events in `(date, line)` order
 * (SPEC 3). `asOf` is the reference date for pauses and overdue loans.
 */
export function derive(parsed: ParseResult, asOf: string): State {
  const diagnostics: Diagnostic[] = [...parsed.diagnostics];
  const err = (line: number, code: Diagnostic['code'], message: string, suggestion?: string) => {
    const d: Diagnostic = { line, level: 'error', code, message };
    if (suggestion !== undefined) d.suggestion = suggestion;
    diagnostics.push(d);
  };
  const warn = (line: number, code: Diagnostic['code'], message: string) => diagnostics.push({ line, level: 'warning', code, message });

  // 1. Id table from `+` lines. Explicit ids win over derived ones.
  const adds = parsed.events.filter((e): e is AddEvent => e.op === '+');
  const byId = new Map<string, AddEvent>();
  for (const pass of [false, true]) {
    for (const e of adds) {
      if (Boolean(e.derivedId) !== pass) continue;
      const prev = byId.get(e.id);
      if (prev) {
        const what = e.derivedId ? `derived id "${e.id}" collides with an existing id: give an explicit [id]` : `duplicate id "${e.id}" (first added on line ${prev.line})`;
        err(e.line, 'E_DUPLICATE_ID', what);
        continue;
      }
      byId.set(e.id, e);
    }
  }

  const books = new Map<string, Book>();
  const valid = [...byId.values()].sort((a, b) => a.line - b.line);
  const dueLine = new Map<string, number>();
  for (const e of valid) {
    const b = newBook(e);
    if (applyTokens(b, e.tokens)) dueLine.set(b.id, e.line);
    if (e.note !== undefined) b.notes.push({ date: e.date, line: e.line, text: e.note });
    books.set(b.id, b);
  }

  // 2. Other events, in date then line order.
  const others: Event[] = [];
  for (const e of parsed.events) {
    if (e.op === '+') continue;
    if (!books.has(e.id)) {
      const s = suggestId(e.id, books.keys());
      err(e.line, 'E_UNKNOWN_ID', `unknown id "${e.id}"${s ? ` (did you mean "${s}"?)` : ''}`, s);
      continue;
    }
    others.push(e);
  }
  others.sort((a, b) => compareDates(a.date, b.date) || a.line - b.line);

  for (const e of others) {
    if (e.op === '+') continue;
    const book = books.get(e.id)!;
    settlePause(book, e.date);
    const addNote = () => {
      if (e.note !== undefined) book.notes.push({ date: e.date, line: e.line, text: e.note });
    };
    switch (e.op) {
      case '@':
        if (applyTokens(book, e.tokens)) dueLine.set(book.id, e.line);
        addNote();
        break;
      case '>':
        if (book.state === 'reading') {
          warn(e.line, 'W_ALREADY_READING', `"${book.id}" is already being read`);
          break;
        }
        book.readings.push({ start: e.date, end: null, outcome: 'open', ...(e.note !== undefined ? { note: e.note } : {}) });
        book.state = 'reading';
        delete book.pausedUntil;
        addNote();
        break;
      case '=': {
        const open = book.state === 'reading' ? openReading(book) : undefined;
        const r = open ?? { start: null, end: null, outcome: 'open' as const };
        r.end = e.date;
        r.outcome = 'finished';
        if (e.rating !== undefined) r.rating = e.rating;
        if (e.note !== undefined) r.note = e.note;
        if (!open) book.readings.push(r);
        book.state = 'read';
        delete book.pausedUntil;
        addNote();
        break;
      }
      case 'x': {
        const open = book.state === 'reading' ? openReading(book) : undefined;
        if (!open) {
          warn(e.line, 'W_NO_OPEN_READING', `"${book.id}" has no open reading to abandon`);
          break;
        }
        open.end = e.date;
        open.outcome = 'abandoned';
        if (e.note !== undefined) open.note = e.note;
        book.state = 'available';
        addNote();
        break;
      }
      case '-':
        if (book.state !== 'available' && book.state !== 'paused') {
          err(e.line, 'E_INVALID_TRANSITION', `cannot ${e.pause ? 'pause' : 'remove'} "${book.id}" while it is ${book.state}`);
          break;
        }
        if (e.pause) {
          book.state = 'paused';
          book.pausedUntil = addDuration(e.date, e.pause);
        } else {
          book.state = 'removed';
          delete book.pausedUntil;
        }
        addNote();
        break;
      case '^':
        if (book.state !== 'read' && book.state !== 'removed') {
          warn(e.line, 'W_NOOP', `"${book.id}" is ${book.state}: nothing to put back`);
          break;
        }
        book.state = 'available';
        addNote();
        break;
    }
  }

  const result = [...books.values()];
  for (const b of result) {
    settlePause(b, asOf);
    b.readings.sort((x, y) => compareDates(x.end ?? x.start, y.end ?? y.start));
    if (b.status === 'loan' && b.due !== undefined && b.due < asOf && b.state !== 'read') {
      warn(dueLine.get(b.id) ?? b.line, 'W_LOAN_OVERDUE', `loan of "${b.id}" was due on ${b.due}`);
    }
  }

  diagnostics.sort((a, b) => a.line - b.line);
  return { asOf, books: result, diagnostics };
}

// Computed helpers (SPEC 3.4).

export function finishedReadings(b: Book) {
  return b.readings.filter((r) => r.outcome === 'finished');
}

export function finishedCount(b: Book): number {
  return finishedReadings(b).length;
}

export function abandonedCount(b: Book): number {
  return b.readings.filter((r) => r.outcome === 'abandoned').length;
}

export function lastFinished(b: Book): string | undefined {
  let last: string | undefined;
  for (const r of finishedReadings(b)) if (r.end !== null && (last === undefined || r.end > last)) last = r.end;
  return last;
}

export function lastRating(b: Book): number | undefined {
  const rated = finishedReadings(b).filter((r) => r.rating !== undefined);
  return rated[rated.length - 1]?.rating;
}

export function isReread(b: Book): boolean {
  return b.state === 'available' && finishedCount(b) >= 1;
}

export function findBook(state: State, id: string): Book | undefined {
  return state.books.find((b) => b.id === id);
}

/** Formats a diagnostic as in SPEC 3.5: `line 42: error E_UNKNOWN_ID: ...`. */
export function formatDiagnostic(d: Diagnostic): string {
  return `line ${d.line}: ${d.level} ${d.code}: ${d.message}`;
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.level === 'error');
}
