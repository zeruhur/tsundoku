import { describe, expect, it } from 'vitest';
import {
  derive,
  DuplicateIndex,
  formatFromBinding,
  formatLine,
  importCsv,
  importDate,
  importGoodreads,
  load,
  localImportLines,
  matchesLine,
  normalizeLanguage,
  parse,
  parseFilterLine,
  passesFilterLine,
  planLocalImport,
  resolveCsvColumns,
  type AddEvent,
  type LocalBook,
} from '../src/index.js';

const ASOF = '2026-12-03';
const empty = load('', ASOF);

describe('format token (SPEC 12.1)', () => {
  it('parses on + and @, with -format only on @', () => {
    const p = parse(['+ 2026-01-01 [glass] Mira Vale | The Glass Orchard | format:ebook', '@ 2026-02-01 glass format:audio', '@ 2026-03-01 glass -format', '+ 2026-01-01 [other] A B | Other | -format format:kindle'].join('\n'));
    const add = p.events[0] as AddEvent;
    expect(add.tokens).toEqual([{ kind: 'format', value: 'ebook' }]);
    expect(p.events[1]).toMatchObject({ tokens: [{ kind: 'format', value: 'audio' }] });
    expect(p.events[2]).toMatchObject({ tokens: [{ kind: 'unformat' }] });
    expect((p.events[3] as AddEvent).tokens).toEqual([
      { kind: 'unknown', raw: '-format' },
      { kind: 'unknown', raw: 'format:kindle' },
    ]);
  });

  it('the format tokens of a line form a set that replaces the old one, -format clears it (SPEC 13.3)', () => {
    const text = '+ 2026-01-01 [glass] Mira Vale | The Glass Orchard | format:ebook\n@ 2026-02-01 glass format:paper\n';
    expect(load(text, ASOF).books[0]!.formats).toEqual(['paper']);
    expect(load(`${text}@ 2026-02-15 glass format:ebook format:paper\n`, ASOF).books[0]!.formats).toEqual(['paper', 'ebook']);
    expect(load(`${text}@ 2026-03-01 glass -format\n`, ASOF).books[0]!.formats).toEqual([]);
  });

  it('is written after due and before isbn, and round-trips', () => {
    const e: AddEvent = {
      op: '+',
      line: 0,
      date: '2026-01-01',
      id: 'glass',
      authors: ['Mira Vale'],
      title: 'The Glass Orchard',
      tokens: [
        { kind: 'isbn', value: '9780000000002' },
        { kind: 'format', value: 'ebook' },
        { kind: 'loan', source: 'library' },
        { kind: 'due', value: '2027-01-01' },
      ],
    };
    const line = formatLine(e);
    expect(line).toBe('+ 2026-01-01 [glass] Mira Vale | The Glass Orchard | loan:library due:2027-01-01 format:ebook isbn:9780000000002');
    expect(formatLine(parse(line).events[0]!)).toBe(line);
    expect(formatLine({ op: '@', line: 0, date: '2026-02-01', id: 'glass', tokens: [{ kind: 'unformat' }, { kind: 'tag', value: 'x' }] })).toBe('@ 2026-02-01 glass #x -format');
  });

  it('format: filter condition, neutral without a format; prefer and avoid need a known format', () => {
    const s = load('+ [ebk] A B | Ebook One | format:ebook\n+ [ppr] C D | Paper One | format:paper\n+ [non] E F | No Format\n', ASOF);
    expect(s.diagnostics).toEqual([]);
    const [e, p, n] = s.books;
    const line = parseFilterLine('format:ebook')!;
    expect(line).toEqual([{ negate: false, kind: 'format', value: 'ebook' }]);
    expect([e, p, n].map((b) => passesFilterLine(line, b!))).toEqual([true, false, true]);
    expect([e, p, n].map((b) => matchesLine(line, b!))).toEqual([true, false, false]);
    expect(passesFilterLine(parseFilterLine('!format:ebook')!, e!)).toBe(false);
    expect(parseFilterLine('format:kindle')).toBeNull();
  });
});

describe('formatFromBinding (SPEC 12.1)', () => {
  const rows: [string, string | undefined][] = [
    ['Kindle Edition', 'ebook'],
    ['ebook', 'ebook'],
    ['Nook', 'ebook'],
    ['Kindle Edition with Audio/Video', 'ebook'],
    ['Audio CD', 'audio'],
    ['Audiobook', 'audio'],
    ['Audio Cassette', 'audio'],
    ['Audible Audio', 'audio'],
    ['Paperback', 'paper'],
    ['Hardcover', 'paper'],
    ['Mass Market Paperback', 'paper'],
    ['Brossura', 'paper'],
    ['Copertina flessibile', 'paper'],
    ['', undefined],
    ['Unknown Binding', undefined],
    ['Box', undefined],
  ];
  it.each(rows)('%s', (binding, format) => expect(formatFromBinding(binding)).toBe(format));
});

describe('Goodreads Binding', () => {
  it('maps the binding of each row; empty and Unknown Binding give no format', () => {
    const csv = [
      'Title,Author,ISBN13,Binding,Date Added,Exclusive Shelf',
      'Alpha Book,Ann Writer,,Kindle Edition,2026/01/01,to-read',
      'Beta Book,Ann Writer,,Audiobook,2026/01/02,to-read',
      'Gamma Book,Ann Writer,,Unknown Binding,2026/01/03,to-read',
      'Delta Book,Ann Writer,,,2026/01/04,to-read',
    ].join('\n');
    const r = importGoodreads(csv, empty, { importDate: ASOF });
    expect(r.lines.slice(1)).toEqual([
      '+ 2026-01-01 [writer-alpha] Ann Writer | Alpha Book | ? format:ebook',
      '+ 2026-01-02 [writer-beta] Ann Writer | Beta Book | ? format:audio',
      '+ 2026-01-03 [writer-gamma] Ann Writer | Gamma Book | ?',
      '+ 2026-01-04 [writer-delta] Ann Writer | Delta Book | ?',
    ]);
  });

  it('finds a book already in the file by ASIN... through ISBN and title only, as Goodreads has no ASIN', () => {
    const state = load('+ [kept] Ann Writer | Alpha Book | asin:B0ABCDEFGH\n', ASOF);
    const r = importGoodreads('Title,Author,Exclusive Shelf\nAlpha Book,Ann Writer,to-read\n', state, { importDate: ASOF });
    expect(r.summary.merged).toBe(1);
  });
});

describe('helpers', () => {
  it('normalizes languages to ISO 639-1', () => {
    expect(['it', 'it-IT', 'IT_it', 'ita', 'en-GB', 'eng', 'fre', 'fra', 'ger', 'deu', '/languages/spa'].map(normalizeLanguage)).toEqual(['it', 'it', 'it', 'it', 'en', 'en', 'fr', 'fr', 'de', 'de', 'es']);
    expect(['und', 'mul', 'xx-yy-zz', '', 'italiano'].map(normalizeLanguage)).toEqual([undefined, undefined, 'xx', undefined, undefined]);
  });

  it('reads import dates', () => {
    expect(['2021-03-14', '2021/3/4', '2021-03-14T10:20:30Z', '2021-03-14T23:59:00+02:00', '2021-03-14 08:00'].map(importDate)).toEqual(['2021-03-14', '2021-03-04', '2021-03-14', '2021-03-14', '2021-03-14']);
    expect(['14/03/2021', '2021-02-30', '', 'soon'].map(importDate)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('finds duplicates by ISBN (10 or 13), then ASIN, then author and title', () => {
    const idx = new DuplicateIndex<string>();
    idx.add({ isbn: '8822780776', author: 'Marta Rinaldi', titles: ['Il ponte di vetro'] }, 'a');
    idx.add({ asin: 'b0abcdefgh', author: 'Rex Stone', titles: ['Heavy Going'] }, 'b');
    expect(idx.find({ isbn: '9788822780775', author: 'X', titles: ['Y'] })).toBe('a');
    expect(idx.find({ asin: 'B0ABCDEFGH', author: 'X', titles: ['Y'] })).toBe('b');
    expect(idx.find({ author: 'rex stone', titles: ['Heavy Going!'] })).toBe('b');
    expect(idx.find({ author: 'Rex Stone', titles: ['Light Going'] })).toBeUndefined();
  });
});

describe('importCsv (SPEC 12.3)', () => {
  const KINDLE = 'ASIN,Title,Authors,PurchaseDate\nB000FBJCJQ,The Left Hand of Darkness,Ursula K. Le Guin,2021-03-14\n';

  it('imports the Kindle example with --format ebook', () => {
    const r = importCsv(KINDLE, empty, { importDate: ASOF, format: 'ebook' });
    expect(r.lines).toEqual(['; import csv 2026-12-03', '+ 2021-03-14 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned format:ebook asin:B000FBJCJQ']);
    expect(r.summary).toMatchObject({ rows: 1, added: 1, merged: 0, skipped: 0, lines: 1 });
  });

  it('a second import of the same table adds nothing (ASIN, then author and title)', () => {
    const first = importCsv(KINDLE, empty, { importDate: ASOF, format: 'ebook' });
    const state = load(first.lines.join('\n'), ASOF);
    const again = importCsv(KINDLE, state, { importDate: ASOF, format: 'ebook' });
    expect(again.lines).toEqual([]);
    expect(again.summary.merged).toBe(1);
    const renamed = importCsv('asin,title,author\nB000FBJCJQ,Left Hand,Someone Else\n', state, { importDate: ASOF });
    expect(renamed.summary.merged).toBe(1);
  });

  it('matches every header alias, case-insensitive', () => {
    const aliases: [string, string][] = [
      ['Title', 'title'],
      ['AUTHOR', 'author'],
      ['authors', 'author'],
      ['ISBN', 'isbn'],
      ['isbn13', 'isbn'],
      ['ISBN10', 'isbn'],
      ['asin', 'asin'],
      ['Date', 'date'],
      ['added', 'date'],
      ['Date Added', 'date'],
      ['Purchase Date', 'date'],
      ['PurchaseDate', 'date'],
      ['acquired', 'date'],
      ['pages', 'pages'],
      ['Page Count', 'pages'],
      ['Language', 'language'],
      ['lang', 'language'],
      ['Format', 'format'],
      ['Binding', 'format'],
      ['Status', 'status'],
      ['tags', 'tags'],
      ['Shelves', 'tags'],
    ];
    for (const [header, field] of aliases) expect([...resolveCsvColumns([header]).columns.keys()]).toEqual([field]);
  });

  it('maps every field of a row', () => {
    const csv = [
      'Title,Authors,ISBN13,Date Added,Page Count,Lang,Binding,Status,Shelves',
      '"Il ponte di vetro (Vetri, #2)",Marta Rinaldi; Luca Bianchi,"=""9788822780775""",2024/03/01,212,ita,Brossura,wanted,"essays, to read; fav"',
    ].join('\n');
    const r = importCsv(csv, empty, { importDate: ASOF });
    expect(r.lines[1]).toBe('/ 2026-12-03 vetri Vetri');
    expect(r.lines[2]).toBe('+ 2024-03-01 [rinaldi-ponte] Marta Rinaldi & Luca Bianchi | Il ponte di vetro | 212p it series:vetri/2 wanted format:paper isbn:9788822780775 #essays #to-read #fav');
    expect(r.summary.doubtful).toEqual([]);
  });

  it('--map names custom headers; --format and --status fill rows without a value', () => {
    const csv = 'Nome,Autore,Formato,Stato\nLanterne,Paolo Serra,,\nLanterne rosse,Paolo Serra,audio,?\n';
    const r = importCsv(csv, empty, { importDate: ASOF, map: { Nome: 'title', autore: 'author', Formato: 'format', Stato: 'status' }, format: 'paper', status: 'wanted' });
    expect(r.lines.slice(1)).toEqual(['+ [serra-lanterne] Paolo Serra | Lanterne | wanted format:paper', '+ [serra-lanterne-2] Paolo Serra | Lanterne rosse | ? format:audio']);
  });

  it('several authors separated by & too', () => {
    const r = importCsv('title,author\nGood Omens,Terry Pratchett & Neil Gaiman\n', empty, { importDate: ASOF });
    expect(r.lines[1]).toBe('+ [pratchett-good] Terry Pratchett & Neil Gaiman | Good Omens | owned');
  });

  it('skips rows without title or author, and lists doubtful values', () => {
    const csv = ['title,author,isbn,asin,date,pages,language,format,status,tags', ',Nobody,,,,,,,,', 'No Author,,,,,,,,,', 'Odd Row,Kim Lo,123,bad,14/03/2021,many,klingon,scroll,borrowed,"ok,!!"'].join('\n');
    const r = importCsv(csv, empty, { importDate: ASOF });
    expect(r.summary).toMatchObject({ rows: 3, added: 1, skipped: 2 });
    expect(r.lines[1]).toBe('+ [lo-odd] Kim Lo | Odd Row | owned #ok');
    expect(r.summary.doubtful.map((d) => d.reason)).toEqual([
      'missing title or author: skipped',
      'missing title or author: skipped',
      'invalid ISBN "123": not imported',
      'invalid ASIN "bad": not imported',
      'invalid date "14/03/2021": added without a date',
      'invalid pages "many": not imported',
      'unknown language "klingon": not imported',
      'unknown status "borrowed": owned used',
      'unknown format "scroll"',
      'tag "!!" is not valid: dropped',
    ]);
  });

  it('merges the same work twice in one table, and warns about missing columns and duplicates', () => {
    const r = importCsv('title,author\nHeavy Going,Rex Stone\nheavy going!,rex stone\n', empty, { importDate: ASOF });
    expect(r.summary).toMatchObject({ added: 1, merged: 1 });
    const missing = importCsv('Nome,Autore\nx,y\n', empty, { importDate: ASOF });
    expect(missing.lines).toEqual([]);
    expect(missing.summary.warnings[0]).toMatch(/missing columns for title and author/);
    const twice = importCsv('title,author,Authors\nA Book,Ann Writer,Other\n', empty, { importDate: ASOF });
    expect(twice.summary.warnings).toEqual(['columns "author" and "Authors" both give author: the first is used']);
  });

  it('writes lines that parse with no diagnostics', () => {
    const r = importCsv('title,author,binding\nAlpha,Ann Writer,Kindle Edition\n', empty, { importDate: ASOF });
    expect(derive(parse(r.lines.join('\n')), ASOF).diagnostics).toEqual([]);
  });
});

describe('planLocalImport (SPEC 12.2)', () => {
  const books: LocalBook[] = [
    { source: 'a.epub', title: 'The Glass Orchard', authors: ['Mira Vale'], language: 'it-IT', isbn: '9780000000002', series: { name: 'Orchard Cycle', number: 2 }, words: 81234, origin: 'metadata' },
    { source: 'b.pdf', title: 'Unfinished Song', authors: ['Lia Moro'], pages: 230, origin: 'file-name' },
    { source: 'c.azw3', title: 'Heavy Going', authors: ['Rex Stone'], asin: 'B0ABCDEFGH', language: 'eng', origin: 'metadata', date: '2025-05-01' },
    { source: 'B0ZZZZZZZZ_EBOK/B0ZZZZZZZZ_EBOK.azw', authors: [], asin: 'B0ZZZZZZZZ', origin: 'none', notes: ['KFX format: headers not readable'] },
    { source: 'copy/a.mobi', title: 'The Glass Orchard', authors: ['Mira Vale'], origin: 'metadata' },
    { source: 'd.epub', title: 'Salt (Tides, #3)', authors: ['Owen Hale'], origin: 'metadata' },
    { source: 'e.epub', title: 'Atlas Vol. 2', authors: ['June Park'], origin: 'metadata' },
  ];
  const plan = planLocalImport(books, empty, { importDate: ASOF });

  it('proposes confident and doubtful books with format:ebook and owned', () => {
    expect(plan.map((p) => p.kind)).toEqual(['new', 'new', 'new', 'unusable', 'duplicate', 'new', 'new']);
    const lines = plan.flatMap((p) => (p.kind === 'new' ? [[p.confident, p.line, p.reasons] as const] : []));
    expect(lines).toEqual([
      [true, '+ 2026-12-03 [vale-glass] Mira Vale | The Glass Orchard | 81234w it series:orchard-cycle/2 owned format:ebook isbn:9780000000002', []],
      [false, '+ 2026-12-03 [moro-unfinished] Lia Moro | Unfinished Song | 230p owned format:ebook', ['title and author from the file name']],
      [true, '+ 2025-05-01 [stone-heavy] Rex Stone | Heavy Going | en owned format:ebook asin:B0ABCDEFGH', []],
      [true, '+ 2026-12-03 [hale-salt] Owen Hale | Salt | series:tides/3 owned format:ebook', []],
      [true, '+ 2026-12-03 [park-atlas] June Park | Atlas Vol. 2 | owned format:ebook', ['title suggests series "atlas" volume 2']],
    ]);
    expect(plan[3]).toEqual({ kind: 'unusable', source: 'B0ZZZZZZZZ_EBOK/B0ZZZZZZZZ_EBOK.azw', reasons: ['KFX format: headers not readable', 'no title'], asin: 'B0ZZZZZZZZ' });
    expect(plan[4]).toEqual({ kind: 'duplicate', source: 'copy/a.mobi', id: 'vale-glass', earlierSource: 'a.epub' });
  });

  it('--status sets the status of every new book', () => {
    const p = planLocalImport([books[0]!], empty, { importDate: ASOF, status: 'wanted' })[0]!;
    expect(p.kind === 'new' && p.line).toContain(' wanted format:ebook ');
  });

  it('a second run on the same files writes nothing', () => {
    const accepted = plan.filter((p): p is Extract<typeof p, { kind: 'new' }> => p.kind === 'new');
    const lines = localImportLines(accepted, ASOF);
    expect(lines[0]).toBe('; import folder 2026-12-03');
    const state = load(lines.join('\n'), ASOF);
    expect(state.diagnostics).toEqual([]);
    const again = planLocalImport(books, state, { importDate: ASOF });
    expect(again.filter((p) => p.kind === 'new')).toEqual([]);
    expect(localImportLines([], ASOF)).toEqual([]);
  });

  it('finds a book already in the file by ASIN even without a title', () => {
    const state = load('+ [kept] Someone | Something | asin:B0ZZZZZZZZ\n', ASOF);
    expect(planLocalImport([books[3]!], state, { importDate: ASOF })[0]).toEqual({ kind: 'duplicate', source: 'B0ZZZZZZZZ_EBOK/B0ZZZZZZZZ_EBOK.azw', id: 'kept' });
  });

  it('reports an unknown language', () => {
    const p = planLocalImport([{ source: 'x.epub', title: 'X Book', authors: ['A B'], language: 'klingon', origin: 'metadata' }], empty, { importDate: ASOF })[0]!;
    expect(p.kind === 'new' && p.reasons).toEqual(['unknown language "klingon"']);
  });
});
