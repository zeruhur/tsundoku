import { findBook, formatToken, seriesName, type Event, type State } from '@zeruhur/tsundoku-core';

/** One row of the Log screen. */
export interface LogEntry {
  /** Null for a `+` line without a date. */
  date: string | null;
  line: number;
  /** Book id, list id, series id or year the event is about. */
  target: { kind: 'book' | 'list' | 'series' | 'goal'; id: string };
  /** Title of the book or list, when known. */
  title: string;
  /** What happened, in a few words: "finished *4", "added", "paused for 3m". */
  action: string;
  note?: string;
}

function duration(d: { n: number; unit: string }): string {
  return `${d.n}${d.unit}`;
}

/** Describes an event for the Log, newest first is up to the caller. */
export function describeEvent(e: Event, state: State): LogEntry {
  const bookTitle = (id: string) => findBook(state, id)?.title ?? id;
  const listTitle = (id: string) => state.lists.find((l) => l.id === id)?.title ?? id;
  const base = { line: e.line, ...(e.note !== undefined ? { note: e.note } : {}) };
  if (e.op === '&') {
    const target = { kind: 'list' as const, id: e.list };
    const date = e.date;
    switch (e.sub) {
      case 'new':
        return { ...base, date, target, title: e.title, action: 'list created' };
      case '+':
        return { ...base, date, target, title: listTitle(e.list), action: `added ${e.ids.map(bookTitle).join(', ')}` };
      case '-':
        return { ...base, date, target, title: listTitle(e.list), action: `removed ${e.ids.map(bookTitle).join(', ')}` };
      case '=':
        return { ...base, date, target, title: listTitle(e.list), action: 'reordered' };
      case '@':
        return { ...base, date, target, title: e.title, action: 'renamed' };
      case 'x':
        return { ...base, date, target, title: listTitle(e.list), action: 'archived' };
      case '^':
        return { ...base, date, target, title: listTitle(e.list), action: 'reopened' };
    }
  }
  if (e.op === '/') {
    return { ...base, date: e.date, target: { kind: 'series', id: e.series }, title: e.name, action: `named series ${e.series}` };
  }
  if (e.op === '!') {
    const what = e.target === 0 ? `no ${e.unit} goal` : `goal of ${e.target} ${e.unit}`;
    return { ...base, date: e.date, target: { kind: 'goal', id: String(e.year) }, title: String(e.year), action: what };
  }
  const target = { kind: 'book' as const, id: e.id };
  const title = e.op === '+' ? e.title : bookTitle(e.id);
  switch (e.op) {
    case '+':
      return { ...base, date: e.date, target, title, action: 'added' };
    case '@':
      return { ...base, date: e.date, target, title, action: `updated ${e.tokens.map(formatToken).join(' ')}` };
    case '>':
      return { ...base, date: e.date, target, title, action: 'started' };
    case '=': {
      const parts = [e.caughtUp ? 'caught up' : 'finished'];
      if (e.rating !== undefined) parts.push(`*${e.rating}`);
      return { ...base, date: e.date, target, title, action: parts.join(' ') };
    }
    case 'x':
      return { ...base, date: e.date, target, title, action: 'abandoned' };
    case '-':
      return { ...base, date: e.date, target, title, action: e.pause ? `paused for ${duration(e.pause)}` : 'removed' };
    case '^':
      return { ...base, date: e.date, target, title, action: 'back in the pile' };
    case '%':
      return { ...base, date: e.date, target, title, action: `corrected to ${[e.authors?.join(' & '), e.title].filter(Boolean).join(' | ')}` };
    case '<':
      return { ...base, date: e.date, target, title, action: `merged ${e.drop} into this book` };
  }
}

/** Every event, newest first: by date descending, then line descending; undated `+` lines last. */
export function logEntries(events: Event[], state: State): LogEntry[] {
  return events
    .map((e) => describeEvent(e, state))
    .sort((a, b) => {
      if (a.date !== b.date) {
        if (a.date === null) return 1;
        if (b.date === null) return -1;
        return a.date < b.date ? 1 : -1;
      }
      return b.line - a.line;
    });
}
