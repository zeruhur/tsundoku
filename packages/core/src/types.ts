import type { Duration } from './dates.js';
import type { Condition } from './recipes.js';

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
  | 'W_CAUGHT_UP_NOT_WIP'
  // moods (SPEC 11)
  | 'W_RESERVED_MOOD'
  | 'E_MOODS_SYNTAX'
  | 'E_MOODS_PAIR'
  | 'E_MOODS_CONDITION'
  | 'E_DUPLICATE_PRESET'
  | 'W_IMPLIED_CONFLICT'
  | 'W_PRESET_SHADOWS_MOOD'
  // data maintenance (SPEC 13)
  | 'E_MERGE_SELF'
  | 'W_MERGE_REPEATED'
  // series names and reading goals (SPEC 14)
  | 'W_UNKNOWN_SERIES';

export interface Diagnostic {
  line: number;
  level: Level;
  code: DiagnosticCode;
  message: string;
  /** Closest existing id, for E_UNKNOWN_ID. */
  suggestion?: string;
}

export type Status = 'owned' | 'wanted' | 'loan' | 'unknown';

/** Format of the copy (SPEC 12.1). */
export type Format = 'paper' | 'ebook' | 'audio';

export const FORMATS: readonly Format[] = ['paper', 'ebook', 'audio'];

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
  | { kind: 'format'; value: Format }
  | { kind: 'unformat' }
  | { kind: 'distinct'; id: string }
  | { kind: 'undistinct'; id: string }
  | { kind: 'tag'; value: string }
  | { kind: 'mood'; value: string }
  | { kind: 'untag'; value: string }
  | { kind: 'unmood'; value: string }
  | { kind: 'words'; value: number }
  | { kind: 'series'; id: string; number: number }
  | { kind: 'unseries' }
  | { kind: 'url'; value: string }
  | { kind: 'unurl' }
  | { kind: 'wip' }
  | { kind: 'unwip' }
  | { kind: 'unknown'; raw: string };

export type Op = '+' | '@' | '>' | '=' | 'x' | '-' | '^' | '&' | '%' | '<' | '/' | '!';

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

/** `% DATE id Author | Title | note` (SPEC 13.1): an absent value keeps the current one. */
export interface CorrectEvent extends EventBase {
  op: '%';
  date: string;
  id: string;
  authors?: string[];
  title?: string;
}

/** `< DATE keep drop | note` (SPEC 13.2): `id` is the book that stays. */
export interface MergeEvent extends EventBase {
  op: '<';
  date: string;
  id: string;
  drop: string;
}

/** `/ DATE series-id Name | note` (SPEC 14.1): the display name of a series. */
export interface SeriesNameEvent extends EventBase {
  op: '/';
  date: string;
  series: string;
  name: string;
}

/** `! DATE YEAR N` or `! DATE YEAR Np` (SPEC 14.2): a reading goal; 0 removes it. */
export interface GoalEvent extends EventBase {
  op: '!';
  date: string;
  year: number;
  unit: 'books' | 'pages';
  target: number;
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
export type BookEvent = AddEvent | UpdateEvent | StartEvent | FinishEvent | AbandonEvent | RemoveEvent | BackEvent | CorrectEvent;
export type Event = BookEvent | ListEvent | MergeEvent | SeriesNameEvent | GoalEvent;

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
  /** Pauses taken while reading (SPEC 3.3): from the pause date to the day it ended (end date, resume or close). */
  pauses?: { from: string; until: string }[];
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
  /** Formats of the copies owned (`format:` tokens, SPEC 12.1, 13.3), in the order paper, ebook, audio. */
  formats: Format[];
  /** Ids merged into this book with `<` (SPEC 13.2). */
  aliases: string[];
  /** Books marked as different works with `distinct:` (SPEC 13.4). */
  distinct: string[];
  /** Manual cover URL (`cover:` token, SPEC 9.5). */
  cover?: string;
  /** Series membership (`series:ID/N` token, SPEC 10.1). */
  series?: { id: string; number: number };
  /** Link to the work on the web (`url:` token, SPEC 10.1). */
  url?: string;
  /** The work is still being published by its author (SPEC 10.1). */
  wip: boolean;
  tags: string[];
  /** Manual moods, without `~`, in the order they were set (SPEC 11.6). */
  moods: string[];
  /** Moods removed with `-~word`: implication rules cannot add them (SPEC 11.1). */
  suppressedMoods: string[];
  /** Effective moods after the implication rules of `moods.txt` (SPEC 11.3), set by `derive`. */
  effectiveMoods: EffectiveMood[];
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

/** A mood of a book with its source: `manual`, or the line of the implying rule (SPEC 11.6). */
export interface EffectiveMood {
  mood: string;
  source: 'manual' | number;
}

/** An implication rule of `moods.txt`: books matching `conditions` get `moods` (SPEC 11.2). */
export interface MoodRule {
  line: number;
  /** One filter line: OR of conditions. */
  conditions: Condition[];
  moods: string[];
  /** The left side as written, for messages. */
  text: string;
}

/** A preset of `moods.txt`: terms are mood words or derived terms, without `~` (SPEC 11.2). */
export interface MoodPreset {
  name: string;
  line: number;
  prefer: string[];
  avoid: string[];
}

/** The meaning of the mood words: pairs of opposites, implication rules, presets (SPEC 11.2). */
export interface MoodConfig {
  pairs: [string, string][];
  rules: MoodRule[];
  presets: MoodPreset[];
}

/** Reading goals of one year (SPEC 14.2). */
export interface Goal {
  year: number;
  /** Finished readings in the year. */
  books?: number;
  /** Effective pages of the finished readings in the year. */
  pages?: number;
}

export interface State {
  asOf: string;
  /** The mood configuration the state was derived with. */
  moods: MoodConfig;
  /** Books in the order of their `+` lines. */
  books: Book[];
  /** Thematic lists in the order of their create lines. */
  lists: ReadingList[];
  /** Display names of series, by series id (SPEC 14.1). */
  seriesNames: Record<string, string>;
  /** Reading goals, by year (SPEC 14.2). */
  goals: Goal[];
  diagnostics: Diagnostic[];
}
