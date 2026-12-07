import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanKindleTitle, importKindleCatalog, kindleTitleSeries, load, parseKindleCatalog, stripEditionSuffix } from '../src/index.js';

const ASOF = '2026-12-04';
const xml = readFileSync(join(__dirname, 'fixtures', 'kindle-catalog.xml'), 'utf8');

describe('Kindle for PC catalog (SPEC 12.4)', () => {
  it('reads every item with ASIN, title, authors, purchase date, type and origins', () => {
    const items = parseKindleCatalog(xml);
    expect(items).toHaveLength(7);
    expect(items[0]).toEqual({
      asin: 'B0AAAAAAA1',
      title: 'The Glass Orchard (Orchard Cycle Book 2) (English Edition)',
      authors: ['Mira Vale'],
      purchased: '2021-03-14',
      contentType: 'EBOK',
      origins: ['Purchase'],
    });
    expect(items[1]!.title).toBe('Sale & ferro (Italian Edition)');
    expect(items[1]!.authors).toEqual(['Owen Hale', 'Tess Gray']);
    expect(items[3]!.contentType).toBe('EBSP');
  });

  it('writes books with format:ebook, asin and the purchase date; skips samples and documents', () => {
    const r = importKindleCatalog(xml, load('', ASOF), { importDate: ASOF });
    expect(r.lines).toEqual([
      '; import kindle 2026-12-04',
      '/ 2026-12-04 orchard-cycle Orchard Cycle',
      '+ 2021-03-14 [vale-glass] Mira Vale | The Glass Orchard | series:orchard-cycle/2 owned format:ebook asin:B0AAAAAAA1',
      '+ 2022-07-01 [hale-sale] Owen Hale & Tess Gray | Sale & ferro | owned format:ebook asin:B0AAAAAAA2',
      '+ 2025-01-05 [moss-quiet] R.T. Moss | Quiet Water | ? format:ebook asin:B0AAAAAAA3',
      '+ 2015-02-02 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned format:ebook asin:B000FBJCJQ',
    ]);
    expect(r.summary).toMatchObject({ rows: 7, added: 4, merged: 0, skipped: 3, skippedByShelf: { samples: 1, 'personal documents': 1, dictionaries: 1 } });
    expect(r.summary.doubtful).toEqual([{ row: 3, title: 'Quiet Water', reason: 'origin KindleUnlimited: status ? (not bought)' }]);
    // The lines parse back with no errors.
    expect(load(r.lines.join('\n'), ASOF).diagnostics).toEqual([]);
  });

  it('a book already in the file (by ASIN, or author and title) is merged, not added', () => {
    const existing = load('+ 2020-01-01 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned\n+ 2020-01-01 [someid] X Y | Whatever | asin:B0AAAAAAA1', ASOF);
    const r = importKindleCatalog(xml, existing, { importDate: ASOF });
    expect(r.summary.added).toBe(2);
    expect(r.summary.merged).toBe(2);
    expect(r.lines.join('\n')).not.toContain('B000FBJCJQ');
  });

  it('a second import of the same catalog adds nothing', () => {
    const first = importKindleCatalog(xml, load('', ASOF), { importDate: ASOF });
    const again = importKindleCatalog(xml, load(first.lines.join('\n'), ASOF), { importDate: ASOF });
    expect(again.lines).toEqual([]);
    expect(again.summary.merged).toBe(4);
  });

  it('a file that is not a catalog gives a warning and no lines', () => {
    const r = importKindleCatalog('<html><body>nope</body></html>', load('', ASOF), { importDate: ASOF });
    expect(r.lines).toEqual([]);
    expect(r.summary.warnings[0]).toMatch(/KindleSyncMetadataCache/);
  });

  it('publisher groups, edition notes and catalog numbers are dropped; real series stay', () => {
    expect(cleanKindleTitle('I sali (Fanucci Editore)')).toBe('I sali');
    expect(cleanKindleTitle('Il mare (eNewton Classici)')).toBe('Il mare');
    expect(cleanKindleTitle('Le onde (La Gaja scienza Vol. 1052)')).toBe('Le onde');
    expect(cleanKindleTitle('Le onde (Una collana qualsiasi Vol. 352)')).toBe('Le onde');
    expect(cleanKindleTitle('Salt (Illustrated)')).toBe('Salt');
    expect(cleanKindleTitle('Salt (Expanded, Annotated)')).toBe('Salt');
    expect(cleanKindleTitle('Salt (Tides Book 2) (Fanucci Narrativa)')).toBe('Salt (Tides Book 2)');
    expect(cleanKindleTitle('Salt (edizione italiana) (Tides Book 2)')).toBe('Salt (Tides Book 2)');
    expect(cleanKindleTitle('Salt (The Grey Worlds)')).toBe('Salt (The Grey Worlds)');
    expect(cleanKindleTitle('Salt (Wired Vol. 2)')).toBe('Salt (Wired Vol. 2)');
  });

  it('Amazon title habits: edition suffix and series in parentheses', () => {
    expect(stripEditionSuffix('Salt (English Edition)')).toBe('Salt');
    expect(stripEditionSuffix('Sale (Edizione italiana)')).toBe('Sale');
    expect(stripEditionSuffix('Sale (edizione italiana) (Le maree Book 1)')).toBe('Sale (Le maree Book 1)');
    expect(stripEditionSuffix('Salt (Tides Book 1)')).toBe('Salt (Tides Book 1)');
    expect(kindleTitleSeries('Salt (Tides Book 1)')).toEqual({ base: 'Salt', name: 'Tides', number: 1 });
    expect(kindleTitleSeries('Sale (Le maree, Libro 3)')).toEqual({ base: 'Sale', name: 'Le maree', number: 3 });
    expect(kindleTitleSeries('Salt (Tides)')).toBeUndefined();
    expect(kindleTitleSeries('Sale (Le maree—Libro 2)')).toEqual({ base: 'Sale', name: 'Le maree', number: 2 });
    expect(kindleTitleSeries('Salt: Il sale - The Grey Tides vol. 3')).toEqual({ base: 'Salt: Il sale', name: 'The Grey Tides', number: 3 });
    // A volume with no series name after the dash is not a series here.
    expect(kindleTitleSeries('The Notes of Someone - Volume 2')).toBeUndefined();
  });
});
