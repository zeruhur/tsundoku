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
  // recipes.txt
  | 'E_RECIPE_SYNTAX'
  | 'E_RECIPE_DIRECTIVE'
  | 'E_RECIPE_MODE'
  | 'E_RECIPE_WEIGHT'
  | 'E_RECIPE_CONDITION'
  | 'E_RECIPE_SEQUENCE'
  | 'E_RECIPE_ORDER'
  | 'E_RECIPE_REREADS'
  | 'E_DUPLICATE_RECIPE'
  | 'W_RECIPE_IGNORED';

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
  | { kind: 'tag'; value: string }
  | { kind: 'character'; value: CharacterValue }
  | { kind: 'untag'; value: string }
  | { kind: 'uncharacter'; value: CharacterValue }
  | { kind: 'unknown'; raw: string };

export type Op = '+' | '@' | '>' | '=' | 'x' | '-' | '^';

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

export type Event = AddEvent | UpdateEvent | StartEvent | FinishEvent | AbandonEvent | RemoveEvent | BackEvent;

export interface ParseResult {
  events: Event[];
  diagnostics: Diagnostic[];
}

export type BookState = 'available' | 'reading' | 'read' | 'paused' | 'removed';

export interface Reading {
  start: string | null;
  end: string | null;
  outcome: 'open' | 'finished' | 'abandoned';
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
  language?: string;
  year?: number;
  status: Status;
  via?: string;
  loanSource?: string;
  due?: string;
  isbn?: string;
  asin?: string;
  tags: string[];
  character: { weight?: 'light' | 'dense'; tone?: 'escape' | 'reflective' };
  unknownTokens: string[];
  state: BookState;
  pausedUntil?: string;
  readings: Reading[];
  notes: BookNote[];
  /** Line of the `+` event. */
  line: number;
}

export interface State {
  asOf: string;
  /** Books in the order of their `+` lines. */
  books: Book[];
  diagnostics: Diagnostic[];
}
