import { describe, expect, it } from 'vitest';
import { findBook, formatDiagnostic, isReread, lastRating, load, parse, derive, daysToFinish, type Book, type State } from '../src/index.js';
import { readExample, SPEC_EXAMPLE } from './helpers.js';

const BOOK = '+ 2026-01-01 [abc] Author | Title | 100p';
function run(lines: string[], asOf = '2026-12-02'): State {
  return load([BOOK, ...lines].join('\n'), asOf);
}
function codes(s: State) {
  return s.diagnostics.map((d) => d.code);
}
function book(s: State, id = 'abc'): Book {
  return findBook(s, id)!;
}

describe('example files', () => {
  it('derives the SPEC 2.4 example with no diagnostics', () => {
    const s = load(SPEC_EXAMPLE, '2026-12-02');
    expect(s.diagnostics).toEqual([]);
    const citinv = book(s, 'citinv');
    expect(citinv.state).toBe('read');
    expect(citinv.readings).toEqual([
      { start: '2025-02-01', end: '2025-02-15', outcome: 'finished', rating: 4, note: 'first read, a bit cold' },
      { start: '2026-11-03', end: '2026-11-20', outcome: 'finished', rating: 4.5, note: 'now I get it, the thin cities' },
    ]);
    const braudel = book(s, 'braudel');
    expect(braudel).toMatchObject({ state: 'paused', pausedUntil: '2027-02-26', status: 'owned' });
    expect(braudel.via).toBeUndefined();
    expect(braudel.readings).toEqual([{ start: '2026-11-24', end: '2026-11-25', outcome: 'abandoned', note: 'too dense right now' }]);
    expect(book(s, 'lefthand')).toMatchObject({ status: 'loan', loanSource: 'library', due: '2027-01-15', state: 'available' });
    expect(book(s, 'lefthand').via).toBeUndefined();
  });

  it('derives examples/tsundoku.txt with no diagnostics', () => {
    const s = load(readExample('tsundoku.txt'), '2026-12-02');
    expect(s.diagnostics).toEqual([]);
    expect(s.books.map((b) => [b.id, b.state])).toEqual([
      ['citinv', 'read'],
      ['braudel', 'paused'],
      ['lefthand', 'available'],
      ['earthsea', 'read'],
      ['meditations', 'available'],
      ['kokoro', 'available'],
      ['dune', 'reading'],
      ['pratchett-good', 'available'],
    ]);
    expect(book(s, 'kokoro').addedOn).toBeNull();
    expect(book(s, 'pratchett-good').author).toEqual(['Pratchett', 'Gaiman']);
    expect(book(s, 'citinv').moods).toEqual(['light', 'reflective']);
  });

  it('gives the same state when the lines are shuffled', () => {
    const text = readExample('tsundoku.txt');
    const normalize = (s: State) =>
      s.books
        .map((b) => ({ ...b, line: 0, notes: b.notes.map((n) => ({ ...n, line: 0 })).sort((x, y) => (x.text < y.text ? -1 : 1)) }))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    const base = normalize(load(text, '2026-12-02'));
    const lines = text.split('\n');
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let round = 0; round < 20; round++) {
      const shuffled = [...lines];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      const s = load(shuffled.join('\n'), '2026-12-02');
      expect(s.diagnostics).toEqual([]);
      expect(normalize(s)).toEqual(base);
    }
  });
});

describe('transition table (SPEC 3.3)', () => {
  it('> opens a reading from available', () => {
    const s = run(['> 2026-02-01 abc']);
    expect(book(s).state).toBe('reading');
    expect(book(s).readings).toEqual([{ start: '2026-02-01', end: null, outcome: 'open' }]);
  });
  it('> from read is a reread', () => {
    const s = run(['> 2026-02-01 abc', '= 2026-02-10 abc', '> 2026-03-01 abc']);
    expect(book(s).state).toBe('reading');
    expect(book(s).readings).toHaveLength(2);
  });
  it('> from paused and removed is allowed', () => {
    expect(book(run(['- 2026-02-01 abc pause:1y', '> 2026-03-01 abc'])).state).toBe('reading');
    expect(book(run(['- 2026-02-01 abc', '> 2026-03-01 abc'])).state).toBe('reading');
  });
  it('> from reading warns W_ALREADY_READING and is ignored', () => {
    const s = run(['> 2026-02-01 abc', '> 2026-02-05 abc']);
    expect(codes(s)).toEqual(['W_ALREADY_READING']);
    expect(book(s).readings).toHaveLength(1);
  });
  it('= closes the open reading as finished', () => {
    const s = run(['> 2026-02-01 abc', '= 2026-02-10 abc *3.5 | good']);
    expect(book(s).state).toBe('read');
    expect(book(s).readings).toEqual([{ start: '2026-02-01', end: '2026-02-10', outcome: 'finished', rating: 3.5, note: 'good' }]);
  });
  it('= from any other state records a reading with unknown start', () => {
    for (const pre of [[], ['- 2026-01-10 abc pause:1y'], ['- 2026-01-10 abc'], ['> 2026-01-05 abc', '= 2026-01-08 abc']]) {
      const s = run([...pre, '= 2026-02-10 abc *4']);
      expect(codes(s)).toEqual([]);
      expect(book(s).state).toBe('read');
      expect(book(s).readings.at(-1)).toEqual({ start: null, end: '2026-02-10', outcome: 'finished', rating: 4 });
    }
  });
  it('x closes the open reading as abandoned', () => {
    const s = run(['> 2026-02-01 abc', 'x 2026-02-10 abc | boring']);
    expect(book(s).state).toBe('available');
    expect(book(s).readings).toEqual([{ start: '2026-02-01', end: '2026-02-10', outcome: 'abandoned', note: 'boring' }]);
  });
  it('x without an open reading warns W_NO_OPEN_READING', () => {
    const s = run(['x 2026-02-10 abc']);
    expect(codes(s)).toEqual(['W_NO_OPEN_READING']);
    expect(book(s).state).toBe('available');
  });
  it('- pause from available and paused, the second pause replaces the end date', () => {
    const s = run(['- 2026-02-01 abc pause:1m']);
    expect(book(s, 'abc')).toMatchObject({ state: 'available' });
    const p = run(['- 2026-11-01 abc pause:3m'], '2026-12-02');
    expect(book(p)).toMatchObject({ state: 'paused', pausedUntil: '2027-02-01' });
    const twice = run(['- 2026-11-01 abc pause:3m', '- 2026-11-15 abc pause:2w'], '2026-11-20');
    expect(book(twice)).toMatchObject({ state: 'paused', pausedUntil: '2026-11-29' });
  });
  it('a pause ends on its own at the end date, relative to asOf', () => {
    const lines = ['- 2026-11-01 abc pause:1m'];
    expect(book(run(lines, '2026-11-30')).state).toBe('paused');
    expect(book(run(lines, '2026-12-01')).state).toBe('available');
    expect(book(run(lines, '2026-12-02')).pausedUntil).toBeUndefined();
  });
  it('a pause that ended before a later event does not block it', () => {
    const s = run(['- 2026-02-01 abc pause:1m', '^ 2026-04-01 abc']);
    expect(codes(s)).toEqual(['W_NOOP']);
  });
  it('- without duration removes from available and paused', () => {
    expect(book(run(['- 2026-02-01 abc'])).state).toBe('removed');
    expect(book(run(['- 2026-11-01 abc pause:3m', '- 2026-11-15 abc'])).state).toBe('removed');
  });
  it('- from read or removed, and removal from reading, is E_INVALID_TRANSITION', () => {
    for (const pre of [['= 2026-02-01 abc'], ['- 2026-02-01 abc']]) {
      for (const line of ['- 2026-03-01 abc', '- 2026-03-01 abc pause:1m']) {
        const s = run([...pre, line]);
        expect(codes(s)).toEqual(['E_INVALID_TRANSITION']);
      }
    }
    expect(codes(run(['> 2026-02-01 abc', '- 2026-03-01 abc']))).toEqual(['E_INVALID_TRANSITION']);
    // Also while a paused reading is still open.
    expect(codes(run(['> 2026-02-01 abc', '- 2026-03-01 abc pause:1m', '- 2026-03-05 abc']))).toEqual(['E_INVALID_TRANSITION']);
  });
  it('^ puts read and removed books back', () => {
    expect(book(run(['= 2026-02-01 abc', '^ 2026-03-01 abc'])).state).toBe('available');
    expect(book(run(['- 2026-02-01 abc', '^ 2026-03-01 abc'])).state).toBe('available');
  });
  it('^ from other states warns W_NOOP', () => {
    expect(codes(run(['^ 2026-03-01 abc']))).toEqual(['W_NOOP']);
    expect(codes(run(['> 2026-02-01 abc', '^ 2026-03-01 abc']))).toEqual(['W_NOOP']);
    expect(codes(run(['- 2026-11-01 abc pause:3m', '^ 2026-11-03 abc']))).toEqual(['W_NOOP']);
  });
  it('@ updates attributes in any state', () => {
    const s = run(['> 2026-02-01 abc', '@ 2026-02-02 abc 200p #x ~dense', '@ 2026-02-03 abc -#x ~light owned']);
    expect(book(s)).toMatchObject({ state: 'reading', pages: 200, tags: [], moods: ['light'], status: 'owned' });
  });
});

describe('attributes', () => {
  it('status changes clear via and due', () => {
    const s = load(['+ [abc] A | T | wanted via:buy', '@ 2026-01-01 abc loan:lib due:2026-02-01', '@ 2026-01-02 abc owned'].join('\n'), '2026-12-02');
    const b = book(s);
    expect(b.status).toBe('owned');
    expect(b.via).toBeUndefined();
    expect(b.due).toBeUndefined();
    expect(b.loanSource).toBeUndefined();
    expect(codes(s)).toEqual([]);
  });
  it('keeps unknown tokens and notes', () => {
    const s = load(['+ 2026-01-01 [abc] A | T | shiny | first', '> 2026-02-01 abc | started'].join('\n'), '2026-12-02');
    expect(book(s).unknownTokens).toEqual(['shiny']);
    expect(book(s).notes).toEqual([
      { date: '2026-01-01', line: 1, text: 'first' },
      { date: '2026-02-01', line: 2, text: 'started' },
    ]);
  });
  it('computes helpers', () => {
    const s = run(['> 2026-02-01 abc', '= 2026-02-10 abc *4', '^ 2026-03-01 abc']);
    expect(isReread(book(s))).toBe(true);
    expect(lastRating(book(s))).toBe(4);
  });
});

describe('diagnostics (SPEC 3.5)', () => {
  it('E_SYNTAX, E_DATE and E_RATING come from the parser', () => {
    expect(codes(run(['nonsense']))).toEqual(['E_SYNTAX']);
    expect(codes(run(['> 2026-02-30 abc']))).toEqual(['E_DATE']);
    expect(codes(run(['= 2026-02-01 abc *7']))).toEqual(['E_RATING']);
  });
  it('E_UNKNOWN_ID with a suggestion', () => {
    const s = load([SPEC_EXAMPLE, '> 2026-11-30 citimv'].join('\n'), '2026-12-02');
    expect(codes(s)).toEqual(['E_UNKNOWN_ID']);
    expect(s.diagnostics[0]!.suggestion).toBe('citinv');
    expect(formatDiagnostic(s.diagnostics[0]!)).toBe(`line 18: error E_UNKNOWN_ID: unknown id "citimv" (did you mean "citinv"?)`);
    expect(load('> 2026-01-01 zzzzzz', '2026-12-02').diagnostics[0]!.suggestion).toBeUndefined();
  });
  it('E_DUPLICATE_ID for a repeated id and a derived collision', () => {
    expect(codes(run(['+ 2026-01-02 [abc] Other | Book']))).toEqual(['E_DUPLICATE_ID']);
    const s = load(['+ Calvino | Le città invisibili', '+ [calvino-citta] Calvino | Other'].join('\n'), '2026-12-02');
    expect(s.diagnostics).toMatchObject([{ code: 'E_DUPLICATE_ID', line: 1 }]);
    expect(s.books.map((b) => b.title)).toEqual(['Other']);
  });
  it('E_INVALID_TRANSITION', () => {
    expect(codes(run(['> 2026-02-01 abc', '- 2026-02-02 abc']))).toEqual(['E_INVALID_TRANSITION']);
  });
  it('W_ALREADY_READING, W_NO_OPEN_READING, W_NOOP', () => {
    expect(codes(run(['> 2026-02-01 abc', '> 2026-02-02 abc']))).toEqual(['W_ALREADY_READING']);
    expect(codes(run(['x 2026-02-01 abc']))).toEqual(['W_NO_OPEN_READING']);
    expect(codes(run(['^ 2026-02-01 abc']))).toEqual(['W_NOOP']);
  });
  it('W_UNKNOWN_TOKEN', () => {
    expect(codes(run(['@ 2026-02-01 abc sparkly']))).toEqual(['W_UNKNOWN_TOKEN']);
  });
  it('W_LOAN_OVERDUE unless the book is read', () => {
    const lines = ['@ 2026-02-01 abc loan:lib due:2026-03-01'];
    const s = run(lines, '2026-03-02');
    expect(s.diagnostics).toMatchObject([{ code: 'W_LOAN_OVERDUE', line: 2, level: 'warning' }]);
    expect(codes(run(lines, '2026-03-01'))).toEqual([]);
    expect(codes(run([...lines, '= 2026-02-20 abc'], '2026-03-02'))).toEqual([]);
  });
  it('errors ignore the line; diagnostics are sorted by line', () => {
    const s = derive(parse([BOOK, 'x 2026-01-01 abc', '> 2026-02-30 abc', '> 2026-03-01 abc'].join('\n')), '2026-12-02');
    expect(s.diagnostics.map((d) => [d.line, d.code])).toEqual([
      [2, 'W_NO_OPEN_READING'],
      [3, 'E_DATE'],
    ]);
    expect(book(s).readings).toEqual([{ start: '2026-03-01', end: null, outcome: 'open' }]);
  });
});

describe('pause while reading (SPEC 3.3)', () => {
  const pre = ['> 2026-03-01 abc', '- 2026-03-10 abc pause:1m'];

  it('keeps the reading open and pauses the book until the end date', () => {
    const b = book(run(pre, '2026-03-20'));
    expect(b.state).toBe('paused');
    expect(b.pausedUntil).toBe('2026-04-10');
    expect(b.readings).toEqual([{ start: '2026-03-01', end: null, outcome: 'open', pauses: [{ from: '2026-03-10', until: '2026-04-10' }] }]);
  });

  it('goes back to reading, not to the pile, when the pause ends', () => {
    const b = book(run(pre, '2026-04-10'));
    expect(b.state).toBe('reading');
    expect(b.pausedUntil).toBeUndefined();
    expect(b.readings[0]!.outcome).toBe('open');
  });

  it('can be resumed early with >, without a new reading', () => {
    const s = run([...pre, '> 2026-03-20 abc'], '2026-03-25');
    expect(codes(s)).toEqual([]);
    const b = book(s);
    expect(b.state).toBe('reading');
    expect(b.readings).toEqual([{ start: '2026-03-01', end: null, outcome: 'open', pauses: [{ from: '2026-03-10', until: '2026-03-20' }] }]);
  });

  it('can be finished or abandoned while paused', () => {
    const f = book(run([...pre, '= 2026-03-15 abc *4']));
    expect(f.state).toBe('read');
    expect(f.readings).toEqual([{ start: '2026-03-01', end: '2026-03-15', outcome: 'finished', rating: 4, pauses: [{ from: '2026-03-10', until: '2026-03-15' }] }]);
    const x = book(run([...pre, 'x 2026-03-15 abc']));
    expect(x.state).toBe('available');
    expect(x.pausedUntil).toBeUndefined();
    expect(x.readings[0]!.outcome).toBe('abandoned');
  });

  it('can be caught up while paused', () => {
    const s = run(['@ 2026-02-01 abc wip', ...pre, '= 2026-03-15 abc caught-up']);
    expect(codes(s)).toEqual([]);
    expect(book(s).state).toBe('waiting');
  });

  it('a second pause replaces the end date and ends the first one', () => {
    const b = book(run([...pre, '- 2026-03-20 abc pause:2w'], '2026-03-25'));
    expect(b.pausedUntil).toBe('2026-04-03');
    expect(b.readings[0]!.pauses).toEqual([
      { from: '2026-03-10', until: '2026-03-20' },
      { from: '2026-03-20', until: '2026-04-03' },
    ]);
  });

  it('a pause from the pile still has no reading', () => {
    const b = book(run(['- 2026-03-10 abc pause:1m'], '2026-04-10'));
    expect(b.state).toBe('available');
    expect(b.readings).toEqual([]);
  });

  it('paused days do not count in days to finish', () => {
    const r = book(run([...pre, '> 2026-03-20 abc', '= 2026-03-31 abc'])).readings[0]!;
    // 31 days from 03-01 to 03-31, less 10 paused.
    expect(daysToFinish(r)).toBe(21);
  });
});
