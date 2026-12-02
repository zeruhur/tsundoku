import { describe, expect, it } from 'vitest';
import { formatLine, parse, type Event } from '../src/index.js';
import { readExample, SPEC_EXAMPLE } from './helpers.js';

function strip(e: Event): Omit<Event, 'line'> {
  const { line: _line, derivedId: _d, ...rest } = e as Event & { derivedId?: boolean };
  return rest;
}

describe('canonical writer', () => {
  it('writes canonical + lines', () => {
    const [e] = parse('+ [abc] A & B | T | #z ~light owned 12p it | n').events;
    expect(formatLine(e!)).toBe('+ [abc] A & B | T | 12p it owned #z ~light | n');
    const [f] = parse('+ 2026-12-02 Calvino | Le città invisibili | | a gift from Anna').events;
    expect(formatLine(f!)).toBe('+ 2026-12-02 [calvino-citta] Calvino | Le città invisibili | | a gift from Anna');
    const [g] = parse('+ 2026-12-02 [abc] A | T | |').events;
    expect(formatLine(g!)).toBe('+ 2026-12-02 [abc] A | T');
  });

  it('writes canonical event lines', () => {
    expect(formatLine({ op: '=', line: 0, date: '2026-01-01', id: 'abc', rating: 4, note: 'ok' })).toBe('= 2026-01-01 abc *4 | ok');
    expect(formatLine({ op: '-', line: 0, date: '2026-01-01', id: 'abc', pause: { n: 3, unit: 'm' } })).toBe('- 2026-01-01 abc pause:3m');
    expect(formatLine({ op: '@', line: 0, date: '2026-01-01', id: 'abc', tokens: [{ kind: 'tag', value: 'a' }, { kind: 'loan', source: 'lib' }, { kind: 'due', value: '2027-01-01' }] })).toBe(
      '@ 2026-01-01 abc loan:lib due:2027-01-01 #a',
    );
  });

  it('round-trips every event of the example files', () => {
    for (const text of [SPEC_EXAMPLE, readExample('tsundoku.txt')]) {
      for (const e of parse(text).events) {
        const again = parse(formatLine(e)).events[0]!;
        expect(strip(again)).toEqual(strip(e));
      }
    }
  });

  it('round-trips hand-built events', () => {
    const events: Event[] = [
      { op: '+', line: 1, date: null, id: 'kokoro', authors: ['Natsume Soseki'], title: 'Kokoro|Il cuore', tokens: [{ kind: 'pages', value: 248 }] },
      { op: '+', line: 1, date: '2026-01-01', id: 'abc', authors: ['A'], title: 'T', tokens: [], note: 'only a note' },
      { op: '@', line: 1, date: '2026-01-01', id: 'abc', tokens: [{ kind: 'status', value: 'unknown' }, { kind: 'untag', value: 'x' }, { kind: 'uncharacter', value: 'dense' }] },
      { op: '=', line: 1, date: '2026-01-01', id: 'abc', rating: 3.25 },
      { op: 'x', line: 1, date: '2026-01-01', id: 'abc', note: 'a | b' },
      { op: '^', line: 1, date: '2026-01-01', id: 'abc' },
    ];
    for (const e of events) {
      const out = parse(formatLine(e));
      expect(out.diagnostics).toEqual([]);
      expect(strip(out.events[0]!)).toEqual(strip(e));
    }
  });
});
