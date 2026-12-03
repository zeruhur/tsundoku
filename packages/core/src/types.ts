import type { Duration } from './dates.js';

export type Level = 'error' | 'warning';

export type DiagnosticCode =
  | 'E_SYNTAX'
  | 'E_DATE'
  | 'E_UNKNOWN_ID'
  | 'E_DUPLICATE_ID'
  | 'E_INVALID_TRANSITION'
  | 'E_RATING'
  | 'W_ALREADY_READING'
  | 'W_NO_OPEN_READING'
  | 'W_NOOP'
  | 'W_UNKNOWN_TOKEN'
  | 'W_LOAN_OVERDUE'
  // thematic lists (SPEC 8)
  | 'E_UNKNOWN_LIST'
  | 'E_DUPLICATE_LIST'
  | 'W_LIST_DUPLICATE'
  | 'W_LIST_NOT_MEMBER'
  | 'W_LIST_ARCHIVED'
  // recipes.txt
  | 'E_RECIPE_SYNTAX'
  | 'E_RECIPE_DIRECTIVE'
  | 'E_RECIPE_MODE'
  | 'E_RECIPE_WEIGHT'
  | 'E_RECIPE_CONDITION'
  | 'E_RECIPE_SEQUENCE'
  | 'E_RECIPE_ORDER'
  | 'E_RECIPE_REREADS'
  | 'E_RECIPE_SERIES'
  | 'E_DUPLICATE_RECIPE'
  | 'W_RECIPE_IGNORED'
  // series, words and works in progress (SPEC 10)
  | 'W_SERIES_DUPLICATE'
  | 'W_CAUGHT_UP_NOT_WIP';

export interface Diagnostic {
  line: number;
  level: Level;
  code: DiagnosticCode;
  message: string;
  /** Closest existing id, for E_UNKNOWN_ID. */
  suggestion?: string;
}

export type Status = 'owned' | 'wanted' | 'loan' | 'unknown';
export type CharacterValue = 'light' | 'dense' | 'escape' | 'reflective';

export type Token =
  | { kind: 'pages'; value: number }
  | { kind: 'language'; value: string }
  | { kind: 'year'; value: number }
  | { kind: 'status'; value: 'owned' | 'wanted' | 'unknown' }
  | { kind: 'loan'; source: string }
  | { kind: 'via'; value: string }
  | { kind: 'due'; value: string }
  | { kind: 'isbn'; value: string }
  | { kind: 'asin'; value: string }
  | { kind: 'cover'; value: string }
  | { kind: 'uncover' }
  | { kind: 'tag'; value: string }
  | { kind: 'character'; value: CharacterValue }
  | { kind: 'untag'; value: string }
  | { kind: 'uncharacter'; value: CharacterValue }
  | { kind: 'words'; value: number }
  | { kind: 'series'; id: string; number: number }
  | { kind: 'unseries' }
  | { kind: 'url'; value: string }
  | { kind: 'unurl' }
  | { kind: 'wip' }
  | { kind: 'unwip' }
  | { kind: 'unknown'; raw: string };

export type Op = '+' | '@' | '>' | '=' | 'x' | '-' | '^' | '&';

interface EventBase {
  /** 1-based line number in the source text. 0 for events built in code. */
  line: number;
  note?: string;
}

export interface AddEvent extends EventBase {
  op: '+';
  date: string | null;
  id: string;
  /** True when the id was not written and was derived from author and title. */
  derivedId?: boolean;
  authors: string[];
  title: string;
  tokens: Token[];
}

export interface UpdateEvent extends EventBase {
  op: '@';
  date: string;
  id: string;
  tokens: Token[];
}

export interface StartEvent extends EventBase {
  op: '>';
  date: string;
  id: string;
}

export interface FinishEvent extends EventBase {
  op: '=';
  date: string;
  id: string;
  rating?: number;
  /** `caught-up` on a work in progress (SPEC 10.3). */
  caughtUp?: boolean;
}

export interface AbandonEvent extends EventBase {
  op: 'x';
  date: string;
  id: string;
}

export interface RemoveEvent extends EventBase {
  op: '-';
  date: string;
  id: string;
  pause?: Duration;
}

export interface BackEvent extends EventBase {
  op: '^';
  date: string;
  id: string;
}

/** `& DATE [list-id] Title | note` */
export interface ListCreateEvent extends EventBase {
  op: '&';
  sub: 'new';
  date: string;
  list: string;
  title: string;
}

/** `& DATE list-id + id...`, `- id...`, `= id...` */
export interface ListMembersEvent extends EventBase {
  op: '&';
  sub: '+' | '-' | '=';
  date: string;
  list: string;
  ids: string[];
}

/** `& DATE list-id @ Title | note` */
export interface ListRenameEvent extends EventBase {
  op: '&';
  sub: '@';
  date: string;
  list: string;
  title: string;
}

/** `& DATE list-id x | note` and `& DATE list-id ^ | note` */
export interface ListStatusEvent extends EventBase {
  op: '&';
  sub: 'x' | '^';
  date: string;
  list: string;
}

export type ListEvent = ListCreateEvent | ListMembersEvent | ListRenameEvent | ListStatusEvent;
export type BookEvent = AddEvent | UpdateEvent | StartEvent | FinishEvent | AbandonEvent | RemoveEvent | BackEvent;
export type Event = BookEvent | ListEvent;

export interface ParseResult {
  events: Event[];
  diagnostics: Diagnostic[];
}

export type BookState = 'available' | 'reading' | 'read' | 'paused' | 'removed' | 'waiting';

export interface Reading {
  start: string | null;
  end: string | null;
  outcome: 'open' | 'finished' | 'abandoned' | 'caught-up';
  rating?: number;
  note?: string;
}

export interface BookNote {
  date: string | null;
  line: number;
  text: string;
}

export interface Book {
  id: string;
  author: string[];
  title: string;
  addedOn: string | null;
  pages?: number;
  /** Length in words (SPEC 10.1); used for effective length when `pages` is unknown. */
  words?: number;
  language?: string;
  year?: number;
  status: Status;
  via?: string;
  loanSource?: string;
  due?: string;
  isbn?: string;
  asin?: string;
  /** Manual cover URL (`cover:` token, SPEC 9.5). */
  cover?: string;
  /** Series membership (`series:ID/N` token, SPEC 10.1). */
  series?: { id: string; number: number };
  /** Link to the work on the web (`url:` token, SPEC 10.1). */
  url?: string;
  /** The work is still being published by its author (SPEC 10.1). */
  wip: boolean;
  tags: string[];
  character: { weight?: 'light' | 'dense'; tone?: 'escape' | 'reflective' };
  unknownTokens: string[];
  state: BookState;
  pausedUntil?: string;
  readings: Reading[];
  notes: BookNote[];
  /** Ids of the thematic lists the book belongs to, sorted (SPEC 8). */
  lists: string[];
  /** Line of the `+` event. */
  line: number;
}

/** A thematic list (SPEC 8.3). */
export interface ReadingList {
  id: string;
  title: string;
  note?: string;
  createdOn: string;
  status: 'open' | 'archived';
  archivedOn?: string;
  /** Book ids, in list order. */
  members: string[];
  /** Line of the create event. */
  line: number;
}

export interface State {
  asOf: string;
  /** Books in the order of their `+` lines. */
  books: Book[];
  /** Thematic lists in the order of their create lines. */
  lists: ReadingList[];
  diagnostics: Diagnostic[];
}
