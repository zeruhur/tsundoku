import { CONFIG } from './config.js';
import { addDuration, compareDates } from './dates.js';
import { finishedCount } from './book.js';
import { suggestId } from './ids.js';
import { defaultMoodConfig, effectiveMoods } from './moods.js';
import { isDerivedMoodTerm } from './tokens.js';
import { oppositeMood } from './book.js';
import { FORMATS } from './types.js';
import type { AddEvent, Book, Diagnostic, Event, Goal, ListEvent, MergeEvent, MoodConfig, ParseResult, ReadingList, State, Token } from './types.js';

function newBook(e: AddEvent): Book {
  return {
    id: e.id,
    author: e.authors,
    title: e.title,
    addedOn: e.date,
    status: 'unknown',
    wip: false,
    formats: [],
    aliases: [],
    distinct: [],
    tags: [],
    moods: [],
    suppressedMoods: [],
    effectiveMoods: [],
    unknownTokens: [],
    state: 'available',
    readings: [],
    notes: [],
    lists: [],
    line: e.line,
  };
}

/**
 * Applies attribute tokens to a book (SPEC 2.3). Returns true when a `due:`
 * token was applied. `pairs` are the opposite moods (SPEC 11.1).
 */
export function applyTokens(book: Book, tokens: Token[], pairs: MoodConfig['pairs'] = CONFIG.defaultMoodPairs): boolean {
  let setDue = false;
  // The format tokens of one line form a set that replaces the previous one (SPEC 13.3).
  let formatsReset = false;
  for (const t of tokens) {
    switch (t.kind) {
      case 'pages':
        book.pages = t.value;
        break;
      case 'words':
        book.words = t.value;
        break;
      case 'series':
        book.series = { id: t.id, number: t.number };
        break;
      case 'unseries':
        delete book.series;
        break;
      case 'url':
        book.url = t.value;
        break;
      case 'unurl':
        delete book.url;
        break;
      case 'wip':
        book.wip = true;
        break;
      case 'unwip':
        book.wip = false;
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
      case 'cover':
        book.cover = t.value;
        break;
      case 'uncover':
        delete book.cover;
        break;
      case 'format':
        if (!formatsReset) {
          book.formats = [];
          formatsReset = true;
        }
        if (!book.formats.includes(t.value)) book.formats.push(t.value);
        book.formats.sort((a, b) => FORMATS.indexOf(a) - FORMATS.indexOf(b));
        break;
      case 'unformat':
        book.formats = [];
        break;
      case 'distinct':
        if (t.id !== book.id && !book.distinct.includes(t.id)) book.distinct.push(t.id);
        break;
      case 'undistinct':
        book.distinct = book.distinct.filter((x) => x !== t.id);
        break;
      case 'tag':
        if (!book.tags.includes(t.value)) book.tags.push(t.value);
        break;
      case 'untag':
        book.tags = book.tags.filter((x) => x !== t.value);
        break;
      case 'mood': {
        // Derived terms are reserved (W_RESERVED_MOOD from the parser): ignored.
        if (isDerivedMoodTerm(t.value)) break;
        // Setting a mood lifts its suppression and replaces its opposite (SPEC 11.1).
        book.suppressedMoods = book.suppressedMoods.filter((m) => m !== t.value);
        const opposite = oppositeMood(pairs, t.value);
        if (opposite !== undefined) book.moods = book.moods.filter((m) => m !== opposite);
        if (!book.moods.includes(t.value)) book.moods.push(t.value);
        break;
      }
      case 'unmood':
        if (isDerivedMoodTerm(t.value)) break;
        // Removes the manual mood and suppresses it (SPEC 11.1).
        book.moods = book.moods.filter((m) => m !== t.value);
        if (!book.suppressedMoods.includes(t.value)) book.suppressedMoods.push(t.value);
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
/** Ends a pause whose end date is reached: back to `reading` when a reading is open (a pause while reading), else `available`. */
function settlePause(book: Book, date: string): void {
  if (book.state === 'paused' && book.pausedUntil !== undefined && book.pausedUntil <= date) {
    book.state = openReading(book) ? 'reading' : 'available';
    delete book.pausedUntil;
  }
}

/** Ends the current pause of an open reading early, on `date` (resume, finish, abandon, or a new pause). */
function cutPause(book: Book, date: string): void {
  const p = openReading(book)?.pauses?.at(-1);
  if (p && date < p.until) p.until = date < p.from ? p.from : date;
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
 * `moods` is the content of `moods.txt` (SPEC 11); default: the built-in pairs.
 */
export function derive(parsed: ParseResult, asOf: string, moods: MoodConfig = defaultMoodConfig()): State {
  const diagnostics: Diagnostic[] = [...parsed.diagnostics];
  const err = (line: number, code: Diagnostic['code'], message: string, suggestion?: string) => {
    const d: Diagnostic = { line, level: 'error', code, message };
    if (suggestion !== undefined) d.suggestion = suggestion;
    diagnostics.push(d);
  };
  const warn = (line: number, code: Diagnostic['code'], message: string) => diagnostics.push({ line, level: 'warning', code, message });

  // Series duplicates (SPEC 10.1): warns on the second `+` or `@` that claims
  // a series id and volume number another book already holds.
  const seriesOwner = new Map<string, string>();
  const checkSeriesDuplicate = (book: Book, line: number) => {
    if (!book.series) return;
    const key = `${book.series.id}/${book.series.number}`;
    const owner = seriesOwner.get(key);
    if (owner !== undefined && owner !== book.id) {
      warn(line, 'W_SERIES_DUPLICATE', `"${book.id}" and "${owner}" are both series "${book.series.id}" volume ${book.series.number}`);
    }
    seriesOwner.set(key, book.id);
  };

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

  // Merges (SPEC 13.2): independent of date and position, applied in line order.
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let x = id;
    const seen = new Set<string>();
    while (parent.has(x) && !seen.has(x)) {
      seen.add(x);
      x = parent.get(x)!;
    }
    return x;
  };
  const unknownAdded = (line: number, id: string) => {
    const s = suggestId(id, byId.keys());
    err(line, 'E_UNKNOWN_ID', `unknown id "${id}"${s ? ` (did you mean "${s}"?)` : ''}`, s);
  };
  const merges = parsed.events.filter((e): e is MergeEvent => e.op === '<').sort((a, b) => a.line - b.line);
  const mergeNotes: MergeEvent[] = [];
  for (const m of merges) {
    if (!byId.has(m.id) || !byId.has(m.drop)) {
      for (const id of [m.id, m.drop]) if (!byId.has(id)) unknownAdded(m.line, id);
      continue;
    }
    if (parent.has(m.drop)) {
      warn(m.line, 'W_MERGE_REPEATED', `"${m.drop}" was already merged into "${parent.get(m.drop)}"`);
      continue;
    }
    if (root(m.id) === root(m.drop)) {
      err(m.line, 'E_MERGE_SELF', `"${m.drop}" and "${m.id}" are already the same book`);
      continue;
    }
    parent.set(m.drop, m.id);
    mergeNotes.push(m);
  }

  const books = new Map<string, Book>();
  const valid = [...byId.values()].sort((a, b) => a.line - b.line);
  const dueLine = new Map<string, number>();
  for (const e of valid) {
    if (parent.has(e.id)) continue;
    const b = newBook(e);
    if (applyTokens(b, e.tokens, moods.pairs)) dueLine.set(b.id, e.line);
    checkSeriesDuplicate(b, e.line);
    if (e.note !== undefined) b.notes.push({ date: e.date, line: e.line, text: e.note });
    books.set(b.id, b);
  }
  // The `+` line of a merged record fills what its book lacks (SPEC 13.2).
  for (const e of valid) {
    if (!parent.has(e.id)) continue;
    const target = books.get(root(e.id))!;
    const src = newBook(e);
    applyTokens(src, e.tokens, moods.pairs);
    if (e.note !== undefined) src.notes.push({ date: e.date, line: e.line, text: e.note });
    fillFrom(target, src, moods.pairs);
    target.aliases.push(e.id);
    checkSeriesDuplicate(target, e.line);
  }
  for (const m of mergeNotes) {
    if (m.note !== undefined) books.get(root(m.id))!.notes.push({ date: m.date, line: m.line, text: m.note });
  }
  for (const b of books.values()) {
    b.aliases.sort();
    const group = new Set([b.id, ...b.aliases]);
    b.distinct = [...new Set(b.distinct.map(root))].filter((id) => !group.has(id));
  }

  const unknownBook = unknownAdded;

  // Thematic lists (SPEC 8): the first create line of each id, in file order.
  const lists = new Map<string, ReadingList>();
  for (const e of parsed.events) {
    if (e.op !== '&' || e.sub !== 'new') continue;
    const prev = lists.get(e.list);
    if (prev) {
      err(e.line, 'E_DUPLICATE_LIST', `duplicate list "${e.list}" (first created on line ${prev.line})`);
      continue;
    }
    const l: ReadingList = { id: e.list, title: e.title, createdOn: e.date, status: 'open', members: [], line: e.line };
    if (e.note !== undefined) l.note = e.note;
    lists.set(e.list, l);
  }

  // 2. Other events, in date then line order.
  const others: Event[] = [];
  const aliased = new Map<number, string>();
  const aliasedInList = new Set<string>();
  for (const e of parsed.events) {
    if (e.op === '+') continue;
    if (e.op === '&') {
      if (e.sub === 'new') continue;
      if (!lists.has(e.list)) {
        const s = suggestId(e.list, lists.keys());
        err(e.line, 'E_UNKNOWN_LIST', `unknown list "${e.list}"${s ? ` (did you mean "${s}"?)` : ''}`, s);
        continue;
      }
      if (e.sub === '+' || e.sub === '-' || e.sub === '=') {
        const missing = e.ids.filter((id) => !byId.has(id));
        if (missing.length > 0) {
          for (const id of missing) unknownBook(e.line, id);
          continue;
        }
        // Merged ids name their book (SPEC 13.2), once.
        if (e.ids.some((id) => parent.has(id))) {
          const ids = [...new Set(e.ids.map(root))];
          for (const id of e.ids) if (parent.has(id)) aliasedInList.add(`${e.line}|${root(id)}`);
          others.push({ ...e, ids });
          continue;
        }
      }
      others.push(e);
      continue;
    }
    if (e.op === '<') continue;
    if (e.op === '/' || e.op === '!') {
      others.push(e);
      continue;
    }
    if (!byId.has(e.id)) {
      unknownBook(e.line, e.id);
      continue;
    }
    if (parent.has(e.id)) {
      // An event of a merged record counts for its book; identical events count once (SPEC 13.2).
      aliased.set(e.line, e.id);
      others.push({ ...e, id: root(e.id) });
      continue;
    }
    others.push(e);
  }
  others.sort((a, b) => compareDates(a.date, b.date) || a.line - b.line);

  // Series names and goals (SPEC 14): the last line in replay order wins.
  const seriesNames = new Map<string, { name: string; line: number }>();
  const goals = new Map<number, Goal>();

  const seen = new Map<string, string>();
  // List members added through a merged id: a later `+` of the same book is not a duplicate.
  const mergedMember = new Set<string>();
  for (const e of others) {
    if (e.op === '+' || e.op === '<') continue;
    if (e.op === '&') {
      const viaMerge = (id: string) => aliasedInList.has(`${e.line}|${id}`);
      applyListEvent(lists.get(e.list)!, e, warn, (id) => viaMerge(id) || mergedMember.has(`${e.list}|${id}`));
      if (e.sub === '+') for (const id of e.ids) if (viaMerge(id)) mergedMember.add(`${e.list}|${id}`);
      continue;
    }
    if (e.op === '/') {
      seriesNames.set(e.series, { name: e.name, line: e.line });
      continue;
    }
    if (e.op === '!') {
      const g = goals.get(e.year) ?? { year: e.year };
      if (e.target === 0) delete g[e.unit];
      else g[e.unit] = e.target;
      goals.set(e.year, g);
      continue;
    }
    if (e.op !== '@' && e.op !== '%') {
      const key = eventKey(e);
      const original = aliased.get(e.line) ?? e.id;
      const first = seen.get(key);
      if (first !== undefined && first !== original) continue;
      if (first === undefined) seen.set(key, original);
    }
    const book = books.get(e.id)!;
    settlePause(book, e.date);
    const addNote = () => {
      if (e.note !== undefined) book.notes.push({ date: e.date, line: e.line, text: e.note });
    };
    switch (e.op) {
      case '%':
        // SPEC 13.1: the id never changes.
        if (e.authors) book.author = e.authors;
        if (e.title !== undefined) book.title = e.title;
        addNote();
        break;
      case '@': {
        const hadWip = book.wip;
        if (applyTokens(book, e.tokens, moods.pairs)) dueLine.set(book.id, e.line);
        checkSeriesDuplicate(book, e.line);
        // SPEC 10.3: `-wip` on a `waiting` book means the work is complete.
        if (book.state === 'waiting' && hadWip && !book.wip) book.state = 'available';
        addNote();
        break;
      }
      case '>':
        if (book.state === 'reading') {
          warn(e.line, 'W_ALREADY_READING', `"${book.id}" is already being read`);
          break;
        }
        if (book.state === 'paused' && openReading(book)) {
          // A reading paused while open is resumed, not started again.
          cutPause(book, e.date);
          book.state = 'reading';
          delete book.pausedUntil;
          addNote();
          break;
        }
        book.readings.push({ start: e.date, end: null, outcome: 'open', ...(e.note !== undefined ? { note: e.note } : {}) });
        book.state = 'reading';
        delete book.pausedUntil;
        addNote();
        break;
      case '=': {
        if (e.caughtUp) {
          const open = book.state === 'reading' || book.state === 'paused' ? openReading(book) : undefined;
          if (!open) {
            err(e.line, 'E_INVALID_TRANSITION', `cannot mark "${book.id}" caught-up while it is ${book.state}`);
            break;
          }
          if (!book.wip) warn(e.line, 'W_CAUGHT_UP_NOT_WIP', `"${book.id}" is marked caught-up but is not "wip"`);
          cutPause(book, e.date);
          open.end = e.date;
          open.outcome = 'caught-up';
          if (e.rating !== undefined) open.rating = e.rating;
          if (e.note !== undefined) open.note = e.note;
          book.state = 'waiting';
          delete book.pausedUntil;
          addNote();
          break;
        }
        const open = book.state === 'reading' || book.state === 'paused' ? openReading(book) : undefined;
        if (open) cutPause(book, e.date);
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
        const open = book.state === 'reading' || book.state === 'paused' ? openReading(book) : undefined;
        if (!open) {
          warn(e.line, 'W_NO_OPEN_READING', `"${book.id}" has no open reading to abandon`);
          break;
        }
        cutPause(book, e.date);
        open.end = e.date;
        open.outcome = 'abandoned';
        if (e.note !== undefined) open.note = e.note;
        book.state = 'available';
        delete book.pausedUntil;
        addNote();
        break;
      }
      case '-': {
        // A pause is allowed while reading: the reading stays open (SPEC 3.3).
        const open = openReading(book);
        const allowed = e.pause ? book.state !== 'read' && book.state !== 'removed' : (book.state === 'available' || book.state === 'paused' || book.state === 'waiting') && !open;
        if (!allowed) {
          const why = !e.pause && open ? 'while a reading is open: finish or abandon it first' : `while it is ${book.state}`;
          err(e.line, 'E_INVALID_TRANSITION', `cannot ${e.pause ? 'pause' : 'remove'} "${book.id}" ${why}`);
          break;
        }
        if (e.pause) {
          book.state = 'paused';
          book.pausedUntil = addDuration(e.date, e.pause);
          if (open) {
            cutPause(book, e.date);
            (open.pauses ??= []).push({ from: e.date, until: book.pausedUntil });
          }
        } else {
          book.state = 'removed';
          delete book.pausedUntil;
        }
        addNote();
        break;
      }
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

  const listResult = [...lists.values()].sort((a, b) => a.line - b.line);
  for (const l of listResult) for (const id of l.members) books.get(id)?.lists.push(l.id);
  for (const b of result) b.lists.sort();

  // Effective moods (SPEC 11.3), once every attribute and list is known.
  for (const b of result) b.effectiveMoods = effectiveMoods(b, moods);

  // A name for a series that no book belongs to is probably a typo (SPEC 14.1).
  const usedSeries = new Set(result.map((b) => b.series?.id).filter((x): x is string => x !== undefined));
  const names: Record<string, string> = {};
  for (const [id, n] of [...seriesNames].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    names[id] = n.name;
    if (!usedSeries.has(id)) {
      const s = suggestId(id, usedSeries);
      warn(n.line, 'W_UNKNOWN_SERIES', `no book belongs to series "${id}"${s ? ` (did you mean "${s}"?)` : ''}`);
    }
  }
  const goalList = [...goals.values()].filter((g) => g.books !== undefined || g.pages !== undefined).sort((a, b) => a.year - b.year);

  diagnostics.sort((a, b) => a.line - b.line);
  return { asOf, moods, books: result, lists: listResult, seriesNames: names, goals: goalList, diagnostics };
}

/** Identity of a reading event, to count once the same event recorded on two merged records (SPEC 13.2). */
function eventKey(e: Event): string {
  if (e.op === '&' || e.op === '+' || e.op === '/' || e.op === '!') return '';
  const extra = e.op === '=' ? `${e.rating ?? ''}|${e.caughtUp ? 'c' : ''}` : e.op === '-' ? JSON.stringify(e.pause ?? null) : '';
  return `${e.op}|${e.date}|${e.id}|${extra}`;
}

/** Fills `target` with what `src` has and `target` lacks: the `+` line of a merged record (SPEC 13.2). */
function fillFrom(target: Book, src: Book, pairs: MoodConfig['pairs']): void {
  if (target.pages === undefined && src.pages !== undefined) target.pages = src.pages;
  if (target.words === undefined && src.words !== undefined) target.words = src.words;
  if (target.language === undefined && src.language !== undefined) target.language = src.language;
  if (target.year === undefined && src.year !== undefined) target.year = src.year;
  if (target.series === undefined && src.series !== undefined) target.series = src.series;
  if (target.isbn === undefined && src.isbn !== undefined) target.isbn = src.isbn;
  if (target.asin === undefined && src.asin !== undefined) target.asin = src.asin;
  if (target.cover === undefined && src.cover !== undefined) target.cover = src.cover;
  if (target.url === undefined && src.url !== undefined) target.url = src.url;
  if (!target.wip && src.wip) target.wip = true;
  if (target.status === 'unknown' && src.status !== 'unknown') {
    target.status = src.status;
    if (src.via !== undefined) target.via = src.via;
    if (src.loanSource !== undefined) target.loanSource = src.loanSource;
    if (src.due !== undefined) target.due = src.due;
  }
  if (src.addedOn !== null && (target.addedOn === null || src.addedOn < target.addedOn)) target.addedOn = src.addedOn;
  for (const t of src.tags) if (!target.tags.includes(t)) target.tags.push(t);
  for (const m of src.moods) {
    const opposite = oppositeMood(pairs, m);
    if (!target.moods.includes(m) && (opposite === undefined || !target.moods.includes(opposite))) target.moods.push(m);
  }
  for (const m of src.suppressedMoods) if (!target.suppressedMoods.includes(m) && !target.moods.includes(m)) target.suppressedMoods.push(m);
  for (const f of src.formats) if (!target.formats.includes(f)) target.formats.push(f);
  target.formats.sort((a, b) => FORMATS.indexOf(a) - FORMATS.indexOf(b));
  for (const d of src.distinct) if (!target.distinct.includes(d)) target.distinct.push(d);
  for (const u of src.unknownTokens) if (!target.unknownTokens.includes(u)) target.unknownTokens.push(u);
  target.notes.push(...src.notes);
  target.notes.sort((a, b) => a.line - b.line);
}

/** Applies one list event (SPEC 8.2). Member ops on an archived list are applied with a warning. */
function applyListEvent(l: ReadingList, e: ListEvent, warn: (line: number, code: Diagnostic['code'], message: string) => void, fromMerge: (id: string) => boolean = () => false): void {
  if ((e.sub === '+' || e.sub === '-' || e.sub === '=') && l.status === 'archived') {
    warn(e.line, 'W_LIST_ARCHIVED', `list "${l.id}" is archived`);
  }
  switch (e.sub) {
    case 'new':
      return;
    case '+':
      for (const id of e.ids) {
        if (l.members.includes(id)) {
          if (!fromMerge(id)) warn(e.line, 'W_LIST_DUPLICATE', `"${id}" is already in list "${l.id}"`);
        } else l.members.push(id);
      }
      return;
    case '-':
      for (const id of e.ids) {
        if (!l.members.includes(id)) warn(e.line, 'W_LIST_NOT_MEMBER', `"${id}" is not in list "${l.id}"`);
        else l.members = l.members.filter((m) => m !== id);
      }
      return;
    case '=': {
      // Listed members move to the front in the given order; the others keep their relative order.
      const front: string[] = [];
      for (const id of e.ids) {
        if (!l.members.includes(id)) warn(e.line, 'W_LIST_NOT_MEMBER', `"${id}" is not in list "${l.id}"`);
        else if (!front.includes(id)) front.push(id);
      }
      l.members = [...front, ...l.members.filter((m) => !front.includes(m))];
      return;
    }
    case '@':
      l.title = e.title;
      if (e.note !== undefined) l.note = e.note;
      return;
    case 'x':
      if (l.status === 'archived') {
        warn(e.line, 'W_NOOP', `list "${l.id}" is already archived`);
        return;
      }
      l.status = 'archived';
      l.archivedOn = e.date;
      return;
    case '^':
      if (l.status === 'open') {
        warn(e.line, 'W_NOOP', `list "${l.id}" is not archived`);
        return;
      }
      l.status = 'open';
      delete l.archivedOn;
      return;
  }
}

/** Progress of a thematic list (SPEC 8.3). */
export interface ListProgress {
  list: string;
  total: number;
  /** Members with at least one finished reading, at any date. */
  done: string[];
  /** Members in state `reading` or `waiting` (and not done). */
  reading: string[];
  /** All other members, by status. */
  toRead: Record<Book['status'], string[]>;
  /** `done / total`, for example `3 / 8`. */
  label: string;
}

export function progress(list: ReadingList, state: State): ListProgress {
  const p: ListProgress = { list: list.id, total: list.members.length, done: [], reading: [], toRead: { owned: [], loan: [], wanted: [], unknown: [] }, label: '' };
  for (const id of list.members) {
    const b = state.books.find((x) => x.id === id);
    if (!b) continue;
    if (finishedCount(b) >= 1) p.done.push(id);
    // A `waiting` work in progress shows as reading (SPEC 10.3).
    else if (b.state === 'reading' || b.state === 'waiting') p.reading.push(id);
    else p.toRead[b.status].push(id);
  }
  p.label = `${p.done.length} / ${p.total}`;
  return p;
}

export function findList(state: State, id: string): ReadingList | undefined {
  return state.lists.find((l) => l.id === id);
}

// Computed helpers (SPEC 3.4) live in book.ts, so that recipes can use them.
export { abandonedCount, effectiveLength, finishedCount, finishedReadings, isReread, lastFinished, lastRating } from './book.js';

/** The book with this id, or the book it was merged into (SPEC 13.2). */
export function findBook(state: State, id: string): Book | undefined {
  return state.books.find((b) => b.id === id) ?? state.books.find((b) => b.aliases.includes(id));
}

/** The id to write for `id`: itself, or the book it was merged into (SPEC 13.2). */
export function resolveId(state: State, id: string): string {
  return findBook(state, id)?.id ?? id;
}

/** Formats a diagnostic as in SPEC 3.5: `line 42: error E_UNKNOWN_ID: ...`. */
export function formatDiagnostic(d: Diagnostic): string {
  return `line ${d.line}: ${d.level} ${d.code}: ${d.message}`;
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.level === 'error');
}
