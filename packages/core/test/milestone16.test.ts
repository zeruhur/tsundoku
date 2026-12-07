import { describe, expect, it } from 'vitest';
import {
  createSeriesIdAssigner,
  describePace,
  exportCsv,
  exportGoodreads,
  exportJson,
  formatCsv,
  formatLine,
  goalProgress,
  importGoodreads,
  load,
  parse,
  parseCsv,
  parseCsvRecords,
  seriesName,
  seriesNameEvents,
} from '../src/index.js';

const ASOF = '2026-12-07';
const codes = (text: string) => load(text, ASOF).diagnostics.map((d) => d.code);

describe('series names (SPEC 14.1)', () => {
  it('parses and writes "/" lines, with a note', () => {
    for (const line of ['/ 2026-12-07 sao Sword Art Online', '/ 2026-12-07 sao Sword Art Online | from the covers']) {
      const r = parse(line);
      expect(r.diagnostics).toEqual([]);
      expect(formatLine(r.events[0]!)).toBe(line);
    }
    expect(parse('/ 2026-12-07 sao Sword Art Online').events[0]).toMatchObject({ op: '/', series: 'sao', name: 'Sword Art Online' });
  });

  it('rejects a line without a valid id or a name', () => {
    expect(parse('/ 2026-12-07 sao').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
    expect(parse('/ 2026-12-07 S Name').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
    expect(parse('/ 2026-13-01 sao Name').diagnostics.map((d) => d.code)).toEqual(['E_DATE']);
    expect(parse('/').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
  });

  it('the last name in date order wins, whatever the position in the file', () => {
    const text = ['+ [sao1] Kawahara | SAO 1 | series:sao/1', '/ 2026-12-08 sao Sword Art Online', '/ 2026-12-01 sao SAO'].join('\n');
    const s = load(text, ASOF);
    expect(s.seriesNames).toEqual({ sao: 'Sword Art Online' });
    expect(seriesName(s, 'sao')).toBe('Sword Art Online');
    expect(seriesName(s, 'other')).toBe('other');
    const shuffled = load(text.split('\n').reverse().join('\n'), ASOF);
    expect(shuffled.seriesNames).toEqual(s.seriesNames);
  });

  it('warns W_UNKNOWN_SERIES when no book belongs to the series, and keeps the name', () => {
    const text = ['+ [sao1] Kawahara | SAO 1 | series:sao/1', '/ 2026-12-07 sa0 Sword Art Online'].join('\n');
    const s = load(text, ASOF);
    expect(s.diagnostics).toEqual([expect.objectContaining({ line: 2, level: 'warning', code: 'W_UNKNOWN_SERIES', message: expect.stringContaining('did you mean "sao"') })]);
    expect(s.seriesNames).toEqual({ sa0: 'Sword Art Online' });
  });

  it('a book removed from its series with -series leaves the name without a book', () => {
    expect(codes(['+ [sao1] Kawahara | SAO 1 | series:sao/1', '/ 2026-12-07 sao Sword Art Online', '@ 2026-12-08 sao1 -series'].join('\n'))).toEqual(['W_UNKNOWN_SERIES']);
  });

  it('seriesNameEvents names only series without a name, once each', () => {
    const s = load(['+ [a1] A | One | series:named/1', '/ 2026-12-01 named Already Named'].join('\n'), ASOF);
    const names = new Map([
      ['named', 'Other Name'],
      ['fresh', 'Fresh Series'],
    ]);
    expect(seriesNameEvents(s, ['named', 'fresh', 'fresh', 'nameless'], names, ASOF).map(formatLine)).toEqual(['/ 2026-12-07 fresh Fresh Series']);
  });

  it('the assigner keeps the first name given for each id', () => {
    const assign = createSeriesIdAssigner([]);
    expect(assign('The Expanse')).toBe('expanse');
    expect(assign('Expanse')).toBe('expanse');
    expect([...assign.names]).toEqual([['expanse', 'The Expanse']]);
  });

  it('a Goodreads import names new series, not series that already have a name', () => {
    const header = 'Book Id,Title,Author,Exclusive Shelf,Date Added';
    const csv = [header, '1,"Leviathan Wakes (The Expanse, #1)",James Corey,to-read,2024/01/01', '2,"Overlord (Overlord, #1)",Kugane Maruyama,to-read,2024/01/02'].join('\n');
    const existing = load(['+ [ov2] Kugane Maruyama | Overlord 2 | series:overlord/2', '/ 2026-01-01 overlord The Overlord'].join('\n'), ASOF);
    const r = importGoodreads(csv, existing, { importDate: ASOF });
    expect(r.lines.filter((l) => l.startsWith('/'))).toEqual(['/ 2026-12-07 expanse The Expanse']);
    expect(r.summary.lines).toBe(r.lines.length - 1);
    const merged = load(['+ [ov2] Kugane Maruyama | Overlord 2 | series:overlord/2', '/ 2026-01-01 overlord The Overlord', ...r.lines].join('\n'), ASOF);
    expect(merged.diagnostics).toEqual([]);
    expect(merged.seriesNames).toEqual({ expanse: 'The Expanse', overlord: 'The Overlord' });
    expect(merged.books.find((b) => b.title === 'Overlord')?.series).toEqual({ id: 'overlord', number: 1 });
  });
});

describe('reading goals (SPEC 14.2)', () => {
  it('parses and writes "!" lines for books and pages', () => {
    for (const line of ['! 2026-12-07 2027 52', '! 2026-12-07 2027 15000p', '! 2026-12-07 2027 0 | no goal this year']) {
      const r = parse(line);
      expect(r.diagnostics).toEqual([]);
      expect(formatLine(r.events[0]!)).toBe(line);
    }
    expect(parse('! 2026-12-07 2027 15000p').events[0]).toMatchObject({ op: '!', year: 2027, unit: 'pages', target: 15000 });
  });

  it('rejects malformed goals', () => {
    for (const line of ['! 2026-12-07 2027', '! 2026-12-07 27 52', '! 2026-12-07 2027 52b', '! 2026-12-07 2027 52 15000p', '! 2026-12-07 2027 -3']) {
      expect(parse(line).diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
    }
    expect(parse('! 2026-02-30 2027 52').diagnostics.map((d) => d.code)).toEqual(['E_DATE']);
  });

  it('a later line replaces the goal of the same kind; 0 removes it', () => {
    const s = load(['! 2026-01-02 2026 30', '! 2026-01-01 2026 20', '! 2026-01-01 2026 9000p', '! 2026-06-01 2025 10', '! 2026-07-01 2025 0'].join('\n'), ASOF);
    expect(s.goals).toEqual([{ year: 2026, books: 30, pages: 9000 }]);
  });

  it('progress counts finished readings, rereads included, caught-up excluded, with effective pages', () => {
    const text = [
      '+ [aaa] A | Alpha | 300p',
      '+ [bbb] B | Beta | 30000w wip',
      '+ [ccc] C | Gamma',
      '= 2026-02-01 aaa',
      '> 2026-03-01 aaa',
      '= 2026-03-10 aaa',
      '> 2026-04-01 bbb',
      '= 2026-04-10 bbb caught-up',
      '= 2025-12-31 ccc',
      '= 2026-05-01 ccc',
      '! 2026-01-01 2026 12',
      '! 2026-01-01 2026 1000p',
    ].join('\n');
    const p = goalProgress(load(text, '2026-07-02'), 2026)!;
    // 2026-07-02 is day 183 of 365.
    expect(p).toMatchObject({ year: 2026, elapsedDays: 183, daysInYear: 365 });
    expect(p.books).toEqual({ target: 12, done: 3, expected: 6, delta: -3, ratio: 0.25, perWeek: expect.any(Number) });
    expect(p.books!.perWeek).toBeCloseTo(0.4, 5);
    // 300 + 300 for the two readings of "aaa"; "ccc" has no length.
    expect(p.pages).toMatchObject({ target: 1000, done: 600, expected: 501, delta: 99 });
    expect(describePace(p.books!, 'books')).toBe('3 books behind pace');
    expect(describePace(p.pages!, 'pages')).toBe('99 pages ahead of pace');
  });

  it('a past year counts every day, a future year none; no goal gives undefined', () => {
    const s = load(['! 2026-01-01 2024 5', '! 2026-01-01 2027 5'].join('\n'), ASOF);
    expect(goalProgress(s, 2024)).toMatchObject({ elapsedDays: 366, daysInYear: 366, books: { expected: 5, perWeek: 0 } });
    expect(goalProgress(s, 2027)).toMatchObject({ elapsedDays: 0, books: { expected: 0, done: 0 } });
    expect(goalProgress(s, 2026)).toBeUndefined();
  });

  it('a reached goal says so and needs nothing more per week', () => {
    const s = load(['+ [aaa] A | Alpha', '= 2026-01-05 aaa', '! 2026-01-01 2026 1'].join('\n'), ASOF);
    const p = goalProgress(s, 2026)!;
    expect(p.books).toMatchObject({ done: 1, perWeek: 0, ratio: 1 });
    expect(describePace(p.books!, 'books')).toBe('reached');
  });
});

const LIBRARY = [
  '+ 2024-01-01 [calv] Italo Calvino | Le città invisibili | 164p it year:1972 owned format:paper isbn:9788804668237 #fiction #italian ~light',
  '+ 2024-01-02 [sao1] Reki Kawahara | Sword Art Online 1 | 250p series:sao/1 owned format:ebook',
  '+ 2024-01-03 [omens] Terry Pratchett & Neil Gaiman | Good Omens, "annotated" | wanted',
  '+ 2024-01-04 [gone] Someone | Gone Book | ?',
  '+ 2024-01-05 [twice] Ursula K. Le Guin | A Wizard of Earthsea | 183p isbn:0553383043 owned',
  '/ 2024-01-02 sao Sword Art Online',
  '= 2024-02-01 calv *4.5 | lovely',
  '> 2024-03-01 sao1',
  '- 2024-03-02 gone',
  '= 2023-01-01 twice *3.5',
  '= 2024-05-01 twice *4',
  '^ 2024-05-02 twice',
  '& 2024-01-01 [faves] Favourites',
  '& 2024-01-01 faves + calv',
  '! 2024-01-01 2024 20',
].join('\n');

describe('exports (SPEC 14.3)', () => {
  const state = load(LIBRARY, ASOF);

  it('the state has no diagnostics', () => {
    expect(state.diagnostics).toEqual([]);
  });

  it('formatCsv quotes what needs quoting and reads back with parseCsv', () => {
    const rows = [
      ['a', 'b,c', 'd "e"'],
      ['line\nbreak', '', 'plain'],
    ];
    const text = formatCsv(rows);
    expect(text).toBe('a,"b,c","d ""e"""\r\n"line\nbreak",,plain\r\n');
    expect(parseCsv(text)).toEqual(rows);
  });

  it('JSON holds books, lists, series names and goals', () => {
    const data = JSON.parse(exportJson(state)) as Record<string, unknown>;
    expect(data).toMatchObject({ format: 'tsundoku-export', version: 1, asOf: ASOF, seriesNames: { sao: 'Sword Art Online' }, goals: [{ year: 2024, books: 20 }] });
    expect((data['books'] as { id: string }[]).map((b) => b.id)).toEqual(['calv', 'sao1', 'omens', 'gone', 'twice']);
    expect((data['lists'] as { id: string }[]).map((l) => l.id)).toEqual(['faves']);
    expect(data).not.toHaveProperty('diagnostics');
  });

  it('CSV has one row per book with the series name', () => {
    const { header, records } = parseCsvRecords(exportCsv(state));
    expect(header[0]).toBe('id');
    expect(records).toHaveLength(5);
    expect(records[0]).toMatchObject({ id: 'calv', title: 'Le città invisibili', author: 'Italo Calvino', state: 'read', status: 'owned', pages: '164', isbn: '9788804668237', formats: 'paper', tags: 'fiction, italian', moods: 'light', lists: 'faves', added: '2024-01-01', 'times read': '1', 'last read': '2024-02-01', rating: '4.5' });
    expect(records[1]).toMatchObject({ id: 'sao1', series: 'sao', volume: '1', 'series name': 'Sword Art Online', state: 'reading' });
    expect(records[2]).toMatchObject({ title: 'Good Omens, "annotated"', author: 'Terry Pratchett & Neil Gaiman', status: 'wanted' });
  });

  it('Goodreads CSV: shelves, whole-star ratings, ISBN columns, series in the title', () => {
    const g = exportGoodreads(state);
    expect(g.left).toEqual(['gone']);
    expect(g.books).toBe(4);
    const { header, records } = parseCsvRecords(g.csv);
    expect(header).toContain('Exclusive Shelf');
    const by = (title: string) => records.find((r) => r['Title']!.startsWith(title))!;
    expect(by('Le città')).toMatchObject({ Author: 'Italo Calvino', 'Author l-f': 'Calvino, Italo', ISBN13: '="9788804668237"', ISBN: '', 'My Rating': '5', Binding: 'Paperback', 'Number of Pages': '164', 'Original Publication Year': '1972', 'Date Read': '2024/02/01', 'Date Added': '2024/01/01', Bookshelves: 'fiction, italian', 'Exclusive Shelf': 'read', 'Read Count': '1', 'Owned Copies': '1' });
    expect(by('Sword Art Online 1')).toMatchObject({ Title: 'Sword Art Online 1 (Sword Art Online, #1)', 'Exclusive Shelf': 'currently-reading', Binding: 'Kindle Edition' });
    expect(by('Good Omens')).toMatchObject({ Author: 'Terry Pratchett', 'Additional Authors': 'Neil Gaiman', 'My Rating': '0', 'Exclusive Shelf': 'to-read', 'Owned Copies': '0' });
    // Back in the pile after two readings: still "read", with both counted.
    expect(by('A Wizard')).toMatchObject({ ISBN: '="0553383043"', 'Exclusive Shelf': 'read', 'Read Count': '2', 'Date Read': '2024/05/01', 'My Rating': '4' });
  });

  it('the Goodreads CSV reads back through the Goodreads import', () => {
    const r = importGoodreads(exportGoodreads(state).csv, load('', ASOF), { importDate: ASOF });
    expect(r.summary.warnings).toEqual([]);
    expect(r.summary.added).toBe(4);
    const back = load(r.lines.join('\n'), ASOF);
    expect(back.diagnostics).toEqual([]);
    expect(back.seriesNames).toEqual({ 'sword-art-online': 'Sword Art Online' });
  });
});

describe('series ids in imports (issue #14)', () => {
  const existing = () =>
    load(
      [
        '+ [sanderson-via] Brandon Sanderson | La via dei re | series:cronache/1',
        '+ [sanderson-parole] Brandon Sanderson | Parole di luce | series:cronache/2',
      ].join('\n'),
      ASOF,
    );

  it('a Goodreads import of another author does not join an unnamed series with the same derived id', () => {
    const csv = ['Book Id,Title,Author,Exclusive Shelf,Date Added', '1,"Il trono di spade (Le Cronache del Ghiaccio e del Fuoco, #1)",George R.R. Martin,to-read,2024/01/01'].join('\n');
    const r = importGoodreads(csv, existing(), { importDate: ASOF });
    expect(r.lines).toContain('/ 2026-12-07 cronache-2 Le Cronache del Ghiaccio e del Fuoco');
    expect(r.lines.some((l) => l.includes('series:cronache/'))).toBe(false);
    expect(r.lines.some((l) => l.startsWith('/ 2026-12-07 cronache '))).toBe(false);
  });

  it('the same author joins it, and the import names it', () => {
    const csv = ['Book Id,Title,Author,Exclusive Shelf,Date Added', '1,"Giuramento (Le Cronache Stormlight, #3)",Brandon Sanderson,to-read,2024/01/01'].join('\n');
    const r = importGoodreads(csv, existing(), { importDate: ASOF });
    expect(r.lines).toContain("/ 2026-12-07 cronache Le Cronache Stormlight");
    expect(r.lines.some((l) => l.includes('series:cronache/3'))).toBe(true);
  });
});
