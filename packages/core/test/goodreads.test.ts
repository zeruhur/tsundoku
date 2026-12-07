import { describe, expect, it } from 'vitest';
import { cleanIsbn, convertDate, derive, guessLanguage, importGoodreads, languageFromIsbn, load, parse, reviewToText, workKey } from '../src/index.js';
import { readExample, readFixture } from './helpers.js';

const ASOF = '2026-12-02';
const exampleText = readExample('tsundoku.txt');
const run = (opts: Partial<Parameters<typeof importGoodreads>[2]> = {}) =>
  importGoodreads(readFixture('goodreads.csv'), load(exampleText, ASOF), { importDate: ASOF, ...opts });

describe('helpers', () => {
  it('cleans ISBN values', () => {
    expect(cleanIsbn('="9788822780775"')).toBe('9788822780775');
    expect(cleanIsbn('=""')).toBeUndefined();
    expect(cleanIsbn('')).toBeUndefined();
    expect(cleanIsbn('="880466823X"')).toBe('880466823X');
  });
  it('converts dates', () => {
    expect(convertDate('2024/03/05')).toBe('2024-03-05');
    expect(convertDate('2024/3/5')).toBe('2024-03-05');
    expect(convertDate('')).toBeUndefined();
    expect(convertDate('2024/02/30')).toBeUndefined();
  });
  it('cleans review HTML', () => {
    expect(reviewToText('One.<br/><br />Two &amp; three&#39;s &quot;x&quot;<b>bold</b>')).toBe(`One. / Two & three's "x"bold`);
    expect(reviewToText('<p>A</p><p>B\n  C</p><ul><li>D</li></ul>')).toBe('A / B C / D');
    expect(reviewToText('a | b')).toBe('a / b');
    expect(reviewToText('')).toBe('');
  });
  it('detects language from the ISBN prefix', () => {
    expect(languageFromIsbn('9788822780775')).toBe('it');
    expect(languageFromIsbn('9780000000002')).toBe('en');
    expect(languageFromIsbn('9781000000001')).toBe('en');
    expect(languageFromIsbn('8822780776')).toBe('it');
    expect(languageFromIsbn('9783000000003')).toBeUndefined();
    expect(languageFromIsbn(undefined)).toBeUndefined();
  });
  it('normalizes works for duplicates', () => {
    expect(workKey('Owen Hale', 'The Salt Cartographer (Tides, #1)')).toBe(workKey('owen  hale', 'The Salt Cartographer'));
    expect(workKey('Italo Calvino', 'Le città invisibili')).toBe(workKey('Italo Calvino', 'Le citta invisibili!'));
  });
});

describe('importGoodreads on the synthetic fixture', () => {
  const r = run();
  const line = (prefix: string) => r.lines.filter((l) => l.startsWith(prefix));

  it('opens the block with a comment and produces valid lines', () => {
    expect(r.lines[0]).toBe('; import goodreads 2026-12-02');
    const merged = `${exampleText}\n${r.lines.join('\n')}\n`;
    const state = derive(parse(merged), ASOF);
    expect(state.diagnostics).toEqual([]);
  });

  it('read shelf: + and =, ISBN from ="...", pages, year, language, owned, tags without exclusive shelves, HTML review', () => {
    expect(line('+ 2024-03-01 [rinaldi-ponte]')).toEqual([
      '+ 2024-03-01 [rinaldi-ponte] Marta Rinaldi | Il ponte di vetro | 212p it year:2018 owned format:paper isbn:9788822780775 #favorites',
    ]);
    expect(line('= 2024-05-20 rinaldi-ponte')).toEqual(['= 2024-05-20 rinaldi-ponte *4 | Bellissimo. / Ricco di "idee", davvero & ben scritto.']);
  });

  it('empty Date Read, decimal rating, Read Count > 1, owned 0 on a read book, two editions merged', () => {
    expect(line('+ 2023-07-14 [hale-salt]')).toEqual(['+ 2023-07-14 [hale-salt] Owen Hale | The Salt Cartographer | 344p en year:2020 series:tides/1 ? format:paper isbn:9780000000002 #sci-fi']);
    expect(line('= 2023-07-14 hale-salt')).toEqual([
      '= 2023-07-14 hale-salt *3.25 | read date unknown / previous-reads:2 / Slow start. / Great ending, with "quotes" and a newline.',
    ]);
    // Second edition: no new +, its reading joins the same id. "4.0" becomes *4.
    expect(line('= 2025-01-10 hale-salt')).toEqual(['= 2025-01-10 hale-salt *4']);
    expect(r.lines.filter((l) => l.includes('Salt Cartographer'))).toHaveLength(1);
  });

  it('to-read and tbr, title with " | ", missing ISBN, wanted', () => {
    expect(line('+ 2026-01-05')).toEqual(['+ 2026-01-05 [brook-notes] Ada Brook | Notes / From A Quiet House | year:1951 wanted format:paper #essays']);
    expect(line('+ 2026-02-01')).toEqual(['+ 2026-02-01 [serra-lanterne] Paolo Serra | Lanterne | 180p it year:2022 owned format:paper isbn:9788800000005']);
  });

  it('someday gets #someday; reference and bundle are skipped and counted', () => {
    expect(line('+ 2025-03-03')).toEqual(['+ 2025-03-03 [park-someday] June Park | Someday Atlas | 96p year:2015 wanted format:paper isbn:9783000000003 #someday #travel']);
    expect(r.lines.some((l) => l.includes('Field Manual') || l.includes('Box Set'))).toBe(false);
    expect(r.summary.skippedByShelf).toEqual({ reference: 1, bundle: 1 });
  });

  it('gave-up-on and not-finished give +, > and x with Date Read or Date Added', () => {
    expect(r.lines.filter((l) => l.includes('stone-heavy'))).toEqual([
      '+ 2025-05-01 [stone-heavy] Rex Stone | Heavy Going | 610p year:1990 owned format:paper',
      '> 2025-06-01 stone-heavy',
      'x 2025-06-01 stone-heavy | Too slow.',
    ]);
    expect(r.lines.filter((l) => l.includes('moro-unfinished'))).toEqual([
      '+ 2025-08-15 [moro-unfinished] Lia Moro | Unfinished Song | 230p year:2018 wanted format:paper',
      '> 2025-08-15 moro-unfinished',
      'x 2025-08-15 moro-unfinished',
    ]);
  });

  it('wishlist gives wanted; currently-reading starts on the import date', () => {
    expect(line('+ 2026-03-10')).toEqual(['+ 2026-03-10 [gray-wish] Tess Gray | Wish Upon | 300p year:2023 wanted format:paper']);
    expect(r.lines.filter((l) => l.includes('ott-current'))).toEqual(['+ 2026-04-01 [ott-current] Ben Ott | Current Affair | 280p year:2024 owned format:paper', '> 2026-12-02 ott-current']);
  });

  it('a custom exclusive shelf is imported as + with a warning, or mapped by option', () => {
    expect(line('+ 2026-05-05')).toEqual(['+ 2026-05-05 [lo-odd] Kim Lo | Odd Shelf Book | 150p year:2020 owned format:paper']);
    expect(r.summary.warnings).toEqual([expect.stringContaining('"on-hold"')]);
    const mapped = run({ shelves: { 'on-hold': 'skip' } });
    expect(mapped.lines.some((l) => l.includes('Odd Shelf'))).toBe(false);
    expect(mapped.summary.skippedByShelf['on-hold']).toBe(1);
    expect(mapped.summary.warnings).toEqual([]);
  });

  it('books already in the file get only the missing = lines', () => {
    // Calvino matches by ISBN and its 2025-02-15 reading is already in the file.
    expect(r.lines.some((l) => l.includes('citinv') || l.includes('Calvino'))).toBe(false);
    // Meditations matches by author and title, and the file has no finished reading.
    expect(r.lines.filter((l) => l.includes('meditations'))).toEqual(['= 2024-09-09 meditations *5']);
  });

  it('ids: fallback for non-Latin titles, numeric suffix on collision', () => {
    expect(line('+ 2026-06-01')).toEqual(['+ 2026-06-01 [gr-1016] 夏目漱石 | こころ | 248p year:1914 owned format:paper']);
    expect(line('+ 2026-06-02')).toEqual(['+ 2026-06-02 [serra-lanterne-2] Paolo Serra | Lanterne rosse | 200p year:2023 owned format:paper']);
  });

  it('flags doubtful rows and sanitizes shelf names', () => {
    expect(r.summary.doubtful).toEqual([{ row: 19, title: 'Strange Rating', reason: 'invalid rating "3.125": not imported' }]);
    expect(r.lines).toContain('+ 2026-06-03 [mars-strange] Val Mars | Strange Rating | 100p year:2020 owned format:paper #book-club');
    expect(r.lines).toContain('= 2026-07-01 mars-strange');
  });

  it('summarizes', () => {
    expect(r.summary).toMatchObject({ rows: 18, added: 13, merged: 3, skipped: 2, lines: r.lines.length - 1 });
  });

  it('can turn off the language heuristic', () => {
    expect(run({ languageFromIsbn: false }).lines.find((l) => l.includes('rinaldi-ponte'))).toBe('+ 2024-03-01 [rinaldi-ponte] Marta Rinaldi | Il ponte di vetro | 212p year:2018 owned format:paper isbn:9788822780775 #favorites');
  });

  it('is idempotent: importing again on the merged file adds nothing', () => {
    const merged = load(`${exampleText}\n${r.lines.join('\n')}\n`, ASOF);
    const again = importGoodreads(readFixture('goodreads.csv'), merged, { importDate: ASOF });
    expect(again.lines).toEqual([]);
    expect(again.summary.added).toBe(0);
  });

  it('rejects a CSV that is not a Goodreads export', () => {
    const bad = importGoodreads('a,b\n1,2\n', load('', ASOF), { importDate: ASOF });
    expect(bad.lines).toEqual([]);
    expect(bad.summary.warnings[0]).toContain('missing columns');
  });
});

describe('language heuristic (SPEC 6.2)', () => {
  it('a marker in the title wins over the ISBN prefix', () => {
    expect(guessLanguage('È una specie di magia (Italian Edition)', '9781503989245')).toBe('it');
    expect(guessLanguage('Un libro (English Edition)', '9788800000005')).toBe('en');
    expect(guessLanguage('Cien años (Spanish Edition)', undefined)).toBe('es');
    expect(guessLanguage('Le livre (Édition française)', undefined)).toBe('fr');
    expect(guessLanguage('Das Buch (German Edition)', undefined)).toBe('de');
  });
  it('Amazon Publishing prefixes give no language; other 9780/9781 give en', () => {
    for (const isbn of ['9781503992894', '9781542000000', '9781477800000', '9781612180000']) expect(guessLanguage('Tentare di non amarti', isbn), isbn).toBeUndefined();
    expect(guessLanguage('Dune', '9780441013593')).toBe('en');
    expect(guessLanguage('Il nome della rosa', '9788845278655')).toBe('it');
  });
  it('applies on import', () => {
    const header = 'Book Id,Title,Author,ISBN13,Exclusive Shelf,Date Added,Owned Copies';
    const csv = [header, '1,È una specie di magia (Italian Edition),Ann Writer,"=""9781503989245""",to-read,2018/04/29,1', '2,Tentare di non amarti,Bea Writer,"=""9781503972025""",to-read,2016/07/23,1'].join('\n');
    const r = importGoodreads(csv, load('', '2026-12-02'), { importDate: '2026-12-02' });
    expect(r.lines.slice(1)).toEqual([
      '+ 2018-04-29 [writer-e] Ann Writer | È una specie di magia (Italian Edition) | it owned isbn:9781503989245',
      '+ 2016-07-23 [writer-tentare] Bea Writer | Tentare di non amarti | owned isbn:9781503972025',
    ]);
  });
});
