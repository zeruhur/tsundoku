import { describe, expect, it } from 'vitest';
import { deriveId, parse, parseLine, splitSegments, uniqueId, type Event } from '../src/index.js';
import { readExample, SPEC_EXAMPLE } from './helpers.js';

function one(line: string) {
  return parseLine(line, 1);
}
function codes(line: string) {
  return one(line).diagnostics.map((d) => d.code);
}

describe('example files', () => {
  it('parses the SPEC 2.4 example with zero diagnostics', () => {
    const r = parse(SPEC_EXAMPLE);
    expect(r.diagnostics).toEqual([]);
    expect(r.events).toHaveLength(13);
  });

  it('parses examples/tsundoku.txt with zero diagnostics', () => {
    const r = parse(readExample('tsundoku.txt'));
    expect(r.diagnostics).toEqual([]);
    expect(r.events.filter((e) => e.op === '+')).toHaveLength(8);
  });

  it('keeps line numbers and ignores comments and blank lines', () => {
    const r = parse('; comment\n\n   \n> 2026-01-01 abc\r\n');
    expect(r.events).toEqual([{ op: '>', line: 4, date: '2026-01-01', id: 'abc' }]);
  });
});

describe('segments', () => {
  it('splits on " | " and keeps empty segments', () => {
    expect(splitSegments('+ A | T | | a note')).toEqual(['+ A', 'T', '', 'a note']);
    expect(splitSegments('+ A | T|x | 1p')).toEqual(['+ A', 'T|x', '1p']);
  });
});

describe('+ lines', () => {
  it('parses date, id, authors, title, tokens and note', () => {
    const r = one('+ 2026-10-05 [omens] Pratchett & Gaiman | Good Omens | 412p en year:1990 owned #fantasy ~light | a gift');
    expect(r.diagnostics).toEqual([]);
    expect(r.event).toEqual({
      op: '+',
      line: 1,
      date: '2026-10-05',
      id: 'omens',
      authors: ['Pratchett', 'Gaiman'],
      title: 'Good Omens',
      tokens: [
        { kind: 'pages', value: 412 },
        { kind: 'language', value: 'en' },
        { kind: 'year', value: 1990 },
        { kind: 'status', value: 'owned' },
        { kind: 'tag', value: 'fantasy' },
        { kind: 'character', value: 'light' },
      ],
      note: 'a gift',
    });
  });

  it('allows a missing date and a derived id', () => {
    const r = one('+ Calvino | Le città invisibili');
    expect(r.event).toMatchObject({ date: null, id: 'calvino-citta', derivedId: true, tokens: [] });
  });

  it('takes a note with an empty token segment', () => {
    const r = one('+ 2026-12-02 Calvino | Le città invisibili | | a gift from Anna');
    expect(r.event).toMatchObject({ tokens: [], note: 'a gift from Anna' });
  });

  it('reports E_SYNTAX for a missing title or author and a bad id', () => {
    expect(codes('+ 2026-01-01 Calvino')).toEqual(['E_SYNTAX']);
    expect(codes('+ 2026-01-01 | Title')).toEqual(['E_SYNTAX']);
    expect(codes('+ 2026-01-01 [AB] Calvino | Title')).toEqual(['E_SYNTAX']);
  });

  it('reports E_DATE for an invalid date', () => {
    expect(codes('+ 2026-02-30 Calvino | Title')).toEqual(['E_DATE']);
  });

  it('reports W_UNKNOWN_TOKEN and keeps the token', () => {
    const r = one('+ [abc] A | T | 12p shiny ~weird -#tag');
    expect(r.diagnostics.map((d) => d.code)).toEqual(['W_UNKNOWN_TOKEN', 'W_UNKNOWN_TOKEN', 'W_UNKNOWN_TOKEN']);
    expect(r.event?.op === '+' && r.event.tokens).toEqual([
      { kind: 'pages', value: 12 },
      { kind: 'unknown', raw: 'shiny' },
      { kind: 'unknown', raw: '~weird' },
      { kind: 'unknown', raw: '-#tag' },
    ]);
  });
});

describe('tokens', () => {
  const tok = (t: string) => {
    const r = one(`@ 2026-01-01 abc ${t}`);
    return r.event?.op === '@' ? r.event.tokens[0] : r.diagnostics[0]?.code;
  };
  it('recognizes every token shape', () => {
    expect(tok('164p')).toEqual({ kind: 'pages', value: 164 });
    expect(tok('it')).toEqual({ kind: 'language', value: 'it' });
    expect(tok('year:1969')).toEqual({ kind: 'year', value: 1969 });
    expect(tok('owned')).toEqual({ kind: 'status', value: 'owned' });
    expect(tok('wanted')).toEqual({ kind: 'status', value: 'wanted' });
    expect(tok('?')).toEqual({ kind: 'status', value: 'unknown' });
    expect(tok('via:library')).toEqual({ kind: 'via', value: 'library' });
    expect(tok('loan:library')).toEqual({ kind: 'loan', source: 'library' });
    expect(tok('due:2027-01-15')).toEqual({ kind: 'due', value: '2027-01-15' });
    expect(tok('isbn:978-88-04-66823-7')).toEqual({ kind: 'isbn', value: '9788804668237' });
    expect(tok('isbn:880466823x')).toEqual({ kind: 'isbn', value: '880466823X' });
    expect(tok('asin:B000FBJCJQ')).toEqual({ kind: 'asin', value: 'B000FBJCJQ' });
    expect(tok('#saggio_breve')).toEqual({ kind: 'tag', value: 'saggio_breve' });
    expect(tok('#città')).toEqual({ kind: 'tag', value: 'città' });
    expect(tok('~dense')).toEqual({ kind: 'character', value: 'dense' });
    expect(tok('-#essay')).toEqual({ kind: 'untag', value: 'essay' });
    expect(tok('-~dense')).toEqual({ kind: 'uncharacter', value: 'dense' });
    expect(tok('isbn:123')).toEqual({ kind: 'unknown', raw: 'isbn:123' });
    expect(tok('due:2027-02-30')).toBe('E_DATE');
  });

  it('sorts tokens canonically', () => {
    const r = one('@ 2026-01-01 abc #b ~light owned 100p #a');
    expect(r.event?.op === '@' && r.event.tokens.map((t) => t.kind)).toEqual(['pages', 'status', 'tag', 'tag', 'character']);
  });
});

describe('event lines', () => {
  it('parses every operator', () => {
    expect(one('> 2026-01-01 abc | note').event).toEqual({ op: '>', line: 1, date: '2026-01-01', id: 'abc', note: 'note' });
    expect(one('= 2026-01-01 abc *3.25').event).toEqual({ op: '=', line: 1, date: '2026-01-01', id: 'abc', rating: 3.25 });
    expect(one('= 2026-01-01 abc').event).toEqual({ op: '=', line: 1, date: '2026-01-01', id: 'abc' });
    expect(one('x 2026-01-01 abc | too long').event).toEqual({ op: 'x', line: 1, date: '2026-01-01', id: 'abc', note: 'too long' });
    expect(one('- 2026-01-01 abc pause:2w').event).toEqual({ op: '-', line: 1, date: '2026-01-01', id: 'abc', pause: { n: 2, unit: 'w' } });
    expect(one('- 2026-01-01 abc | gave it away').event).toEqual({ op: '-', line: 1, date: '2026-01-01', id: 'abc', note: 'gave it away' });
    expect(one('^ 2026-01-01 abc').event).toEqual({ op: '^', line: 1, date: '2026-01-01', id: 'abc' });
  });

  it('accepts every valid rating and rejects the others with E_RATING', () => {
    for (const r of ['*1', '*4', '*3.5', '*3.25', '*5', '*5.0', '*5.00', '*1.01']) expect(codes(`= 2026-01-01 abc ${r}`)).toEqual([]);
    for (const r of ['*0', '*6', '*5.5', '*3.125', '*', '*-1', '*4.']) expect(codes(`= 2026-01-01 abc ${r}`)).toEqual(['E_RATING']);
  });

  it('reports E_DATE and E_SYNTAX', () => {
    expect(codes('> 2026-02-30 abc')).toEqual(['E_DATE']);
    expect(codes('> yesterday abc')).toEqual(['E_DATE']);
    expect(codes('>')).toEqual(['E_SYNTAX']);
    expect(codes('> 2026-01-01')).toEqual(['E_SYNTAX']);
    expect(codes('> 2026-01-01 Abc')).toEqual(['E_SYNTAX']);
    expect(codes('> 2026-01-01 abc extra')).toEqual(['E_SYNTAX']);
    expect(codes('- 2026-01-01 abc pause:soon')).toEqual(['E_SYNTAX']);
    expect(codes('@ 2026-01-01 abc')).toEqual(['E_SYNTAX']);
    expect(codes('~ 2026-01-01 abc')).toEqual(['E_SYNTAX']);
    expect(codes('hello world')).toEqual(['E_SYNTAX']);
  });
});

describe('derived ids', () => {
  it('follows SPEC 2.2', () => {
    expect(deriveId(['Calvino'], 'Le città invisibili')).toBe('calvino-citta');
    expect(deriveId(['Terry Pratchett', 'Neil Gaiman'], 'Good Omens')).toBe('pratchett-good');
    expect(deriveId(['Ursula K. Le Guin'], 'The Left Hand of Darkness')).toBe('guin-left');
    expect(deriveId(['Elena Ferrante'], "L'amica geniale")).toBe('ferrante-amica');
    expect(deriveId(['Fyodor Dostoyevsky'], 'Crime and Punishment')).toBe('dostoyevsky-crim');
    expect(deriveId(['Natsume Sōseki'], 'Kokoro')).toBe('soseki-kokoro');
  });

  it('makes ids unique with numeric suffixes', () => {
    const taken = new Set(['dostoyevsky-crim', 'dostoyevsky-cr-2']);
    expect(uniqueId('dostoyevsky-crim', (id) => taken.has(id))).toBe('dostoyevsky-cr-3');
  });
});

export type { Event };
