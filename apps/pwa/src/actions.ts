import { classifyToken, formatLine, parseDuration, parseLine, RATING_RE, type Book, type Event, type Goal, type Token } from '@zeruhur/tsundoku-core';

/**
 * Lines for every write of the app, built as the CLI builds them (SPEC 7.3,
 * 8.7): the text is parsed again, so ids and tokens are checked exactly like
 * hand-written lines, then written in canonical form. The result is checked
 * against the file before it is queued.
 */

export type Built = { ok: true; line: string; event: Event } | { ok: false; error: string };

function build(text: string): Built {
  const r = parseLine(text, 1);
  const error = r.diagnostics.find((d) => d.level === 'error');
  if (!r.event || error) return { ok: false, error: error?.message ?? `invalid line "${text}"` };
  return { ok: true, line: formatLine(r.event), event: r.event };
}

function badNote(note: string | undefined): string | null {
  if (note === undefined || note.trim() === '') return null;
  if (/[\r\n]/.test(note)) return 'a note cannot contain line breaks';
  if (note.includes(' | ')) return 'a note cannot contain " | "';
  return null;
}

const noteSuffix = (note?: string) => (note && note.trim() ? ` | ${note.trim()}` : '');

export interface NewBook {
  date: string;
  author: string;
  title: string;
  /** Tokens as typed: `320p it owned #essay`. */
  tokens?: string;
  note?: string;
  /** Explicit id; empty to derive it from author and title. */
  id?: string;
}

export function addLine(b: NewBook): Built {
  const author = b.author.replace(/\s+/g, ' ').trim();
  const title = b.title.replace(/\s+/g, ' ').trim();
  if (author === '' || title === '') return { ok: false, error: 'author and title are both needed' };
  if (author.includes(' | ') || title.includes(' | ')) return { ok: false, error: 'author and title cannot contain " | "' };
  if (/[\r\n|]/.test(b.tokens ?? '')) return { ok: false, error: 'tokens cannot contain "|" or line breaks' };
  const noteError = badNote(b.note);
  if (noteError) return { ok: false, error: noteError };
  const id = b.id?.trim();
  const r = build(`+ ${b.date}${id ? ` [${id}]` : ''} ${author} | ${title} | ${(b.tokens ?? '').trim()}${noteSuffix(b.note)}`);
  if (r.ok && r.event.op !== '+') return { ok: false, error: 'invalid book' };
  return r;
}

export type BookAction =
  | { kind: 'start' }
  | { kind: 'finish'; rating?: string; caughtUp?: boolean }
  | { kind: 'abandon' }
  | { kind: 'pause'; duration: string }
  | { kind: 'remove' }
  | { kind: 'back' }
  | { kind: 'set'; tokens: string };

/** One event line on a book: `>`, `=`, `x`, `-` with or without pause, `^`, `@`. */
export function bookLine(id: string, date: string, action: BookAction, note?: string): Built {
  const noteError = badNote(note);
  if (noteError) return { ok: false, error: noteError };
  const base = { line: 0, date, id, ...(note && note.trim() ? { note: note.trim() } : {}) };
  switch (action.kind) {
    case 'start':
      return build(formatLine({ op: '>', ...base }));
    case 'finish': {
      const rating = action.rating?.trim();
      if (rating && !RATING_RE.test(`*${rating}`)) return { ok: false, error: `invalid rating "${rating}" (1 to 5, up to two decimals)` };
      return build(formatLine({ op: '=', ...base, ...(action.caughtUp ? { caughtUp: true } : {}), ...(rating ? { rating: Number(rating) } : {}) }));
    }
    case 'abandon':
      return build(formatLine({ op: 'x', ...base }));
    case 'pause': {
      const d = parseDuration(action.duration.trim());
      if (!d) return { ok: false, error: `invalid duration "${action.duration}" (for example 2w or 3m)` };
      return build(formatLine({ op: '-', ...base, pause: d }));
    }
    case 'remove':
      return build(formatLine({ op: '-', ...base }));
    case 'back':
      return build(formatLine({ op: '^', ...base }));
    case 'set':
      if (action.tokens.trim() === '') return { ok: false, error: 'no tokens to set' };
      if (/[\r\n|]/.test(action.tokens)) return { ok: false, error: 'tokens cannot contain "|" or line breaks' };
      return build(`@ ${date} ${id} ${action.tokens.trim()}${noteSuffix(note)}`);
  }
}

export type ListAction =
  | { kind: 'new'; title: string }
  | { kind: 'add' | 'remove' | 'order'; ids: string[] }
  | { kind: 'rename'; title: string }
  | { kind: 'archive' | 'reopen' };

/** One `&` line (SPEC 8.1). */
export function listLine(listId: string, date: string, action: ListAction, note?: string): Built {
  const noteError = badNote(note);
  if (noteError) return { ok: false, error: noteError };
  const n = noteSuffix(note);
  switch (action.kind) {
    case 'new':
    case 'rename': {
      const title = action.title.replace(/\s+/g, ' ').trim();
      if (title === '') return { ok: false, error: 'the list needs a title' };
      if (title.includes(' | ')) return { ok: false, error: 'a title cannot contain " | "' };
      return build(action.kind === 'new' ? `& ${date} [${listId}] ${title}${n}` : `& ${date} ${listId} @ ${title}${n}`);
    }
    case 'add':
    case 'remove':
    case 'order': {
      if (action.ids.length === 0) return { ok: false, error: 'no books given' };
      const op = action.kind === 'add' ? '+' : action.kind === 'remove' ? '-' : '=';
      return build(`& ${date} ${listId} ${op} ${action.ids.join(' ')}${n}`);
    }
    case 'archive':
      return build(`& ${date} ${listId} x${n}`);
    case 'reopen':
      return build(`& ${date} ${listId} ^${n}`);
  }
}

/** A list id suggested from a title: lowercase ASCII words joined by hyphens, 3 to 16 characters. */
export function suggestListId(title: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  let base = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // Cut at 16 characters, at a word boundary when the cut falls inside a word.
  if (base.length > 16) base = base[16] === '-' ? base.slice(0, 16) : base.slice(0, 16).replace(/-[^-]*$/, '') || base.slice(0, 16);
  base = base.replace(/-+$/, '');
  if (base.length < 3) base = `list${base ? `-${base}` : ''}`.slice(0, 16);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = `-${i}`;
    const id = `${base.slice(0, 16 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!used.has(id)) return id;
  }
}

/** Moves the item at `from` to position `to`, for drag to reorder. */
export function move<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x!);
  return out;
}
/** `% DATE id Author | Title` (SPEC 13.1): an empty author or title keeps the current one. */
export function renameLine(id: string, date: string, author: string, title: string, note?: string): Built {
  const a = author.replace(/\s+/g, ' ').trim();
  const t = title.replace(/\s+/g, ' ').trim();
  if (a === '' && t === '') return { ok: false, error: 'give an author, a title or both' };
  if (a.includes(' | ') || t.includes(' | ') || a.endsWith(' |')) return { ok: false, error: 'author and title cannot contain " | "' };
  const noteError = badNote(note);
  if (noteError) return { ok: false, error: noteError };
  const head = `% ${date} ${id}${a ? ` ${a}` : ''}`;
  const n = noteSuffix(note);
  return build(t ? `${head} | ${t}${n}` : n ? `${head} |${n}` : head);
}

/** `< DATE keep drop` (SPEC 13.2). */
export function mergeLine(keep: string, drop: string, date: string, note?: string): Built {
  if (keep === drop) return { ok: false, error: 'a book cannot be merged into itself' };
  const noteError = badNote(note);
  if (noteError) return { ok: false, error: noteError };
  return build(`< ${date} ${keep} ${drop}${noteSuffix(note)}`);
}

/** `@ DATE a distinct:b` (SPEC 13.4). */
export function distinctLine(a: string, b: string, date: string): Built {
  if (a === b) return { ok: false, error: 'a book is not distinct from itself' };
  return build(`@ ${date} ${a} distinct:${b}`);
}

/** What the book page offers. */
export type ActionKind = 'start' | 'finish' | 'caught-up' | 'abandon' | 'pause' | 'remove' | 'back' | 'set' | 'rename';

/** Actions offered in each state, from the transition table (SPEC 3.3, 10.3). */
export function actionsFor(book: Book): { kind: ActionKind; label: string }[] {
  const out: { kind: ActionKind; label: string }[] = [];
  const s = book.state;
  // A pause while reading keeps the reading open (SPEC 3.3).
  const open = book.readings.some((r) => r.outcome === 'open');
  if (s === 'reading' || (s === 'paused' && open)) {
    if (s === 'paused') out.push({ kind: 'start', label: 'Resume' });
    out.push({ kind: 'finish', label: 'Finish' });
    if (book.wip) out.push({ kind: 'caught-up', label: 'Caught up' });
    out.push({ kind: 'abandon', label: 'Abandon' });
    out.push({ kind: 'pause', label: s === 'paused' ? 'Change the pause' : 'Pause' });
  } else {
    const reread = s === 'read' || (s !== 'waiting' && book.readings.some((r) => r.outcome === 'finished'));
    out.push({ kind: 'start', label: s === 'waiting' ? 'Start the new chapters' : reread ? 'Read again' : 'Start' });
    if (s === 'available' || s === 'paused') {
      out.push({ kind: 'finish', label: 'Mark as read' });
      out.push({ kind: 'pause', label: s === 'paused' ? 'Change the pause' : 'Pause' });
      out.push({ kind: 'remove', label: 'Remove from the pile' });
    }
    if (s === 'read' || s === 'removed') out.push({ kind: 'back', label: 'Back to the pile' });
  }
  out.push({ kind: 'set', label: 'Edit tokens' });
  out.push({ kind: 'rename', label: 'Edit author and title' });
  return out;
}

/** Tokens with a value of one book only: never the same for many books at once. */
const PER_BOOK: ReadonlySet<Token['kind']> = new Set(['pages', 'words', 'year', 'isbn', 'asin', 'series', 'unseries', 'cover', 'uncover', 'url', 'unurl', 'distinct', 'undistinct']);

/** False when the token would not change the book (a tag it already has, a mood already set or suppressed). */
function changes(t: Token, b: Book): boolean {
  switch (t.kind) {
    case 'tag':
      return !b.tags.includes(t.value);
    case 'untag':
      return b.tags.includes(t.value);
    case 'mood':
      return !b.moods.includes(t.value) || b.suppressedMoods.includes(t.value);
    case 'unmood':
      return b.moods.includes(t.value) || !b.suppressedMoods.includes(t.value);
    case 'format':
      return !(b.formats.length === 1 && b.formats[0] === t.value);
    case 'unformat':
      return b.formats.length > 0;
    case 'language':
      return b.language !== t.value;
    case 'wip':
      return !b.wip;
    case 'unwip':
      return b.wip;
    case 'status':
      return b.status !== t.value;
    default:
      return true;
  }
}

export type Batch = { ok: true; lines: string[]; unchanged: string[] } | { ok: false; error: string };

/**
 * One `@` line per book with the same tokens (tags, moods, status, format,
 * language and their removals), to edit many books in one commit. Tokens
 * that would not change a book are left out of its line, and a book with
 * nothing left gets no line (`unchanged`).
 */
export function batchSetLines(books: Book[], date: string, tokens: string): Batch {
  const raw = tokens.trim().split(/\s+/).filter(Boolean);
  if (raw.length === 0) return { ok: false, error: 'no tokens to apply' };
  if (/[\r\n|]/.test(tokens)) return { ok: false, error: 'tokens cannot contain "|" or line breaks' };
  const parsed: { raw: string; token: Token }[] = [];
  for (const r of raw) {
    const c = classifyToken(r, '@');
    if (!c.ok || c.token.kind === 'unknown') return { ok: false, error: `"${r}" is not a token` };
    if (PER_BOOK.has(c.token.kind)) return { ok: false, error: `"${r}" belongs to one book: set it on the book's page` };
    parsed.push({ raw: r, token: c.token });
  }
  const lines: string[] = [];
  const unchanged: string[] = [];
  for (const b of books) {
    const keep = parsed.filter((p) => changes(p.token, b)).map((p) => p.raw);
    if (keep.length === 0) {
      unchanged.push(b.id);
      continue;
    }
    const built = bookLine(b.id, date, { kind: 'set', tokens: keep.join(' ') });
    if (!built.ok) return built;
    lines.push(built.line);
  }
  return { ok: true, lines, unchanged };
}

/**
 * `!` lines that turn the goal of `year` into the values given (SPEC 14.2):
 * a field left empty removes that goal, an unchanged one writes nothing.
 * Values are whole numbers from 0; 0 also removes.
 */
export function goalLines(year: number, date: string, current: Goal | undefined, books: string, pages: string): { ok: true; lines: string[] } | { ok: false; error: string } {
  const lines: string[] = [];
  for (const [unit, raw] of [['books', books], ['pages', pages]] as const) {
    const s = raw.trim();
    if (s !== '' && !/^\d+$/.test(s)) return { ok: false, error: `the ${unit} goal must be a whole number` };
    const target = s === '' ? 0 : Number(s);
    if (target === (current?.[unit] ?? 0)) continue;
    lines.push(formatLine({ op: '!', line: 0, date, year, unit, target }));
  }
  return { ok: true, lines };
}
