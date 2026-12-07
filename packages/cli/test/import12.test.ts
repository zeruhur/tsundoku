import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.js';
import { EXTH } from '@zeruhur/tsundoku-ebooks';
import { makeEpub, makeKfx, makeMobi, makePdf, pdfString } from '../../ebooks/test/build.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const ASOF = '2026-12-03';

let dir: string;
let books: string;
let cache: string;

/** A folder with every kind of file the import reads (SPEC 12.2), all synthetic. */
function makeLibrary(): void {
  books = join(dir, 'books');
  mkdirSync(join(books, 'B0YYYYYYYY_EBOK'), { recursive: true });
  mkdirSync(join(books, 'B0ZZZZZZZZ_EBOK'), { recursive: true });
  mkdirSync(join(books, 'sub'), { recursive: true });
  const w = (name: string, bytes: Uint8Array) => writeFileSync(join(books, name), bytes);
  w('Mira Vale - wrong name.epub', makeEpub({ version: 2, title: 'The Glass Orchard', authors: [{ name: 'Mira Vale', role: 'aut' }], language: 'it-IT', isbn: '9780000000002', calibre: { name: 'Orchard Cycle', index: '2' } }));
  w('salt.epub', makeEpub({ version: 3, title: 'Salt and Iron', authors: [{ name: 'Owen Hale' }], language: 'en', collection: { name: 'Tides', position: '1' }, chapters: ['<p>one two three four</p>'] }));
  w('field-notes.pdf', makePdf({ pages: 48, title: pdfString('Field Notes'), author: pdfString('Ben Ott') }));
  w('Lia Moro - Unfinished Song.pdf', makePdf({ pages: 230 }));
  w('heavy.azw3', makeMobi({ fullName: 'Heavy Going', exth: [{ type: EXTH.author, value: 'Rex Stone' }, { type: EXTH.title, value: 'Heavy Going' }, { type: EXTH.language, value: 'en' }] }));
  w('B0YYYYYYYY_EBOK/B0YYYYYYYY_EBOK.azw', makeMobi({ fullName: 'Quiet Rooms', exth: [{ type: EXTH.author, value: 'Tess Gray' }] }));
  w('B0ZZZZZZZZ_EBOK/B0ZZZZZZZZ_EBOK.azw', makeKfx());
  w('B0ZZZZZZZZ_EBOK/B0ZZZZZZZZ_EBOK.azw.res', new Uint8Array([1, 2, 3]));
  w('notes.txt', new TextEncoder().encode('not a book'));
  w('sub/deep.epub', makeEpub({ version: 3, title: 'Deep Water', authors: [{ name: 'June Park' }] }));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsdku-'));
  cache = join(dir, 'cache');
  copyFileSync(join(root, 'examples/tsundoku.txt'), join(dir, 'tsundoku.txt'));
  makeLibrary();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function run(args: string[], opts: Partial<Io> = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s), cwd: dir, today: ASOF, cacheDir: cache, ...opts });
  return { code, stdout, stderr };
}
const file = () => readFileSync(join(dir, 'tsundoku.txt'), 'utf8').replace(/\r\n/g, '\n');
const written = () => file().split('; import folder 2026-12-03\n')[1]?.trimEnd().split('\n') ?? [];
const added = () => written().filter((l) => !l.startsWith('/ '));
const SERIES_NAMES = ['/ 2026-12-03 orchard-cycle Orchard Cycle', '/ 2026-12-03 tides Tides'];

const CONFIDENT = [
  '+ 2026-12-03 [gray-quiet] Tess Gray | Quiet Rooms | owned format:ebook asin:B0YYYYYYYY',
  '+ 2026-12-03 [vale-glass] Mira Vale | The Glass Orchard | it series:orchard-cycle/2 owned format:ebook isbn:9780000000002',
  '+ 2026-12-03 [ott-field] Ben Ott | Field Notes | 48p owned format:ebook',
  '+ 2026-12-03 [stone-heavy] Rex Stone | Heavy Going | en owned format:ebook',
  '+ 2026-12-03 [hale-salt] Owen Hale | Salt and Iron | en series:tides/1 owned format:ebook',
];
const DOUBTFUL = '+ 2026-12-03 [moro-unfinished] Lia Moro | Unfinished Song | 230p owned format:ebook';

describe('import folder (SPEC 12.2)', () => {
  it('--dry-run lists new, doubtful and unreadable books and writes nothing', async () => {
    const before = file();
    const r = await run(['import', 'folder', 'books', '--dry-run']);
    expect(r.code).toBe(0);
    for (const l of CONFIDENT) expect(r.stdout).toContain(`new: ${l}`);
    expect(r.stdout).toContain(`doubtful: ${DOUBTFUL} (title and author from the file name)`);
    expect(r.stdout).toMatch(/not readable: B0ZZZZZZZZ_EBOK[\\/]B0ZZZZZZZZ_EBOK\.azw \(KFX format: headers not readable; no title\); add it by hand with asin:B0ZZZZZZZZ/);
    expect(r.stdout).toContain('files: 7, new: 5, doubtful: 1, already in the file: 0, not readable: 1');
    expect(r.stdout).toContain('doubtful books are not written');
    expect(r.stdout).not.toContain('Deep Water');
    expect(file()).toBe(before);
  });

  it('shows one progress line per file on a terminal, and clears it at the end', async () => {
    const lines: string[] = [];
    await run(['import', 'folder', 'books', '--dry-run'], { progress: (t) => lines.push(t) });
    expect(lines).toHaveLength(8);
    // Files are read several at a time: the count grows in order, the names in completion order.
    lines.slice(0, 7).forEach((l, i) => expect(l).toMatch(new RegExp(`^reading ${i + 1}/7: \\S`)));
    expect(lines[7]).toBe('');
  });

  it('--yes writes the confident books; a second run writes nothing', async () => {
    const r = await run(['import', 'folder', 'books', '--yes']);
    expect(r.code).toBe(0);
    expect(added()).toEqual(CONFIDENT);
    // Series names come first (SPEC 14.1).
    expect(written().slice(0, 2)).toEqual(SERIES_NAMES);
    const before = file();
    const again = await run(['import', 'folder', 'books', '--yes']);
    expect(again.stdout).toContain('files: 7, new: 0, doubtful: 1, already in the file: 5, not readable: 1');
    expect(again.stdout).toContain('nothing to add');
    expect(file()).toBe(before);
    expect((await run(['check'])).code).toBe(0);
  });

  it('--include-doubtful writes the doubtful books too, and then they are known', async () => {
    await run(['import', 'folder', 'books', '--yes', '--include-doubtful']);
    // Files in name order: the Kindle folders, then "Lia Moro - ...", then the others.
    expect(added()).toEqual([CONFIDENT[0], DOUBTFUL, ...CONFIDENT.slice(1)]);
    const again = await run(['import', 'folder', 'books', '--yes', '--include-doubtful']);
    expect(again.stdout).toContain('new: 0, doubtful: 0, already in the file: 6');
  });

  it('asks book by book; skipped files are remembered until --forget-skipped', async () => {
    const answers = ['y', 'n', 'y', 'q'];
    const asked: string[] = [];
    const r = await run(['import', 'folder', 'books'], { prompt: async (q) => (asked.push(q), answers.shift()!) });
    expect(r.code).toBe(0);
    expect(asked).toHaveLength(4);
    expect(added()).toEqual([CONFIDENT[0], CONFIDENT[2]]);
    const skipped = JSON.parse(readFileSync(join(cache, 'import-skipped.json'), 'utf8')).files as string[];
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(/Mira Vale - wrong name\.epub$/);

    const second: string[] = [];
    const r2 = await run(['import', 'folder', 'books', '--dry-run']);
    expect(r2.stdout).toContain('skipped earlier: 1 (--forget-skipped to ask again)');
    expect(r2.stdout).not.toContain('The Glass Orchard');
    await run(['import', 'folder', 'books'], { prompt: async (q) => (second.push(q), 'n') });
    expect(second.some((q) => q.includes('The Glass Orchard'))).toBe(false);

    const r3 = await run(['import', 'folder', 'books', '--dry-run', '--forget-skipped']);
    expect(r3.stdout).toContain('The Glass Orchard');
  });

  it('without a terminal and without --yes, nothing is written', async () => {
    const r = await run(['import', 'folder', 'books']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('use --yes');
  });

  it('--recursive reads every subfolder', async () => {
    const r = await run(['import', 'folder', 'books', '--dry-run', '--recursive']);
    expect(r.stdout).toContain('+ 2026-12-03 [park-deep] June Park | Deep Water | owned format:ebook');
    expect(r.stdout).toContain('files: 8,');
  });

  it('--status, --date-from-mtime and --count-words', async () => {
    const t = new Date(2025, 4, 6, 12, 0, 0);
    utimesSync(join(books, 'salt.epub'), t, t);
    const r = await run(['import', 'folder', 'books', '--dry-run', '--status', 'wanted', '--date-from-mtime', '--count-words']);
    expect(r.stdout).toContain('+ 2025-05-06 [hale-salt] Owen Hale | Salt and Iron | 4w en series:tides/1 wanted format:ebook');
    expect((await run(['import', 'folder', 'books', '--status', 'lent'])).code).toBe(2);
  });

  it('--json gives the proposals and the summary', async () => {
    const r = await run(['import', 'folder', 'books', '--json', '--dry-run']);
    const data = JSON.parse(r.stdout);
    expect(data.summary).toEqual({ files: 7, confident: 5, doubtful: 1, known: 0, unusable: 1, skippedEarlier: 0 });
    expect(data.written).toBe(false);
    expect(data.lines[0]).toBe('; import folder 2026-12-03');
    expect((await run(['import', 'folder', 'books', '--json'])).code).toBe(1);
  });

  it('reports a missing folder', async () => {
    const r = await run(['import', 'folder', 'nowhere']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('folder not found');
  });
});

describe('import csv (SPEC 12.3)', () => {
  it('imports the Kindle example with --format ebook', async () => {
    writeFileSync(join(dir, 'kindle.csv'), 'ASIN,Title,Authors,PurchaseDate\nB000FBJCJQ,The Left Hand of Darkness,Ursula K. Le Guin,2021-03-14\n');
    const r = await run(['import', 'csv', 'kindle.csv', '--format', 'ebook', '--yes']);
    expect(r.code).toBe(0);
    expect(file().trimEnd().split('\n').slice(-2)).toEqual(['; import csv 2026-12-03', '+ 2021-03-14 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned format:ebook asin:B000FBJCJQ']);
    const again = await run(['import', 'csv', 'kindle.csv', '--format', 'ebook', '--yes']);
    expect(again.stdout).toContain('nothing to add');
  });

  it('--map from inline JSON or a file, --status, and option errors', async () => {
    writeFileSync(join(dir, 'mine.csv'), 'Nome,Autore\nLanterne,Paolo Serra\n');
    const inline = await run(['import', 'csv', 'mine.csv', '--map', '{"Nome": "title", "Autore": "author"}', '--status', '?', '--dry-run']);
    expect(inline.stdout).toContain('+ [serra-lanterne] Paolo Serra | Lanterne | ?');
    writeFileSync(join(dir, 'map.json'), '{"Nome": "title", "Autore": "author"}');
    expect((await run(['import', 'csv', 'mine.csv', '--map', 'map.json', '--dry-run'])).stdout).toContain('Paolo Serra | Lanterne | owned');
    expect((await run(['import', 'csv', 'mine.csv', '--map', '{"Nome": "name"}'])).code).toBe(2);
    expect((await run(['import', 'csv', 'mine.csv', '--format', 'kindle'])).code).toBe(2);
    const noMap = await run(['import', 'csv', 'mine.csv', '--dry-run']);
    expect(noMap.stderr).toContain('missing columns for title and author');
  });

  it('usage error for an unknown source', async () => {
    expect((await run(['import', 'calibre', 'x'])).code).toBe(2);
  });
});

describe('import kindle (SPEC 12.4)', () => {
  const fixture = join(root, 'packages/core/test/fixtures/kindle-catalog.xml');

  it('--dry-run previews the books and the skipped items; --yes writes them once', async () => {
    copyFileSync(fixture, join(dir, 'catalog.xml'));
    const before = file();
    const dry = await run(['import', 'kindle', 'catalog.xml', '--dry-run']);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('+ 2021-03-14 [vale-glass] Mira Vale | The Glass Orchard | series:orchard-cycle/2 owned format:ebook asin:B0AAAAAAA1');
    expect(dry.stdout).toContain('rows: 7, added: 4, merged: 0, skipped: 3, doubtful: 1, lines: 5');
    expect(dry.stdout).toContain('skipped: samples 1, personal documents 1, dictionaries 1');
    expect(dry.stdout).toContain('doubtful, record 3 (Quiet Water): origin KindleUnlimited: status ? (not bought)');
    expect(file()).toBe(before);
    expect((await run(['import', 'kindle', 'catalog.xml', '--yes'])).code).toBe(0);
    expect(file()).toContain('; import kindle 2026-12-03');
    expect((await run(['import', 'kindle', 'catalog.xml', '--yes'])).stdout).toContain('nothing to add');
    expect((await run(['check'])).code).toBe(0);
  });

  it('without FILE reads the Kindle for PC cache under LOCALAPPDATA', async () => {
    const local = join(dir, 'appdata');
    mkdirSync(join(local, 'Amazon', 'Kindle', 'Cache'), { recursive: true });
    const env = { LOCALAPPDATA: local };
    const missing = await run(['import', 'kindle', '--dry-run'], { env });
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('Kindle for PC catalog not found');
    copyFileSync(fixture, join(local, 'Amazon', 'Kindle', 'Cache', 'KindleSyncMetadataCache.xml'));
    expect((await run(['import', 'kindle', '--dry-run'], { env })).stdout).toContain('added: 4');
  });

  it('without FILE also finds the Microsoft Store app catalog', async () => {
    const local = join(dir, 'appdata');
    const cache = join(local, 'Packages', 'AMZNKindle.AmazonKindleReadingApp_abc123', 'LocalState', 'Classic', 'Data', 'Cache');
    mkdirSync(cache, { recursive: true });
    copyFileSync(fixture, join(cache, 'KindleSyncMetadataCache.xml'));
    expect((await run(['import', 'kindle', '--dry-run'], { env: { LOCALAPPDATA: local } })).stdout).toContain('added: 4');
  });
});

describe('format token in the CLI', () => {
  it('set and remove the format', async () => {
    expect((await run(['set', 'kokoro', 'format:paper'])).code).toBe(0);
    expect(file().trimEnd().split('\n').at(-1)).toBe('@ 2026-12-03 kokoro format:paper');
    expect((await run(['set', 'kokoro', '-format'])).code).toBe(0);
    expect(file().trimEnd().split('\n').at(-1)).toBe('@ 2026-12-03 kokoro -format');
  });

  it('--prefer "format:ebook" on next', async () => {
    await run(['set', 'kokoro', 'format:ebook']);
    const r = await run(['next', '--prefer', 'format:ebook', '--json']);
    expect(JSON.parse(r.stdout).queue[0].id).toBe('kokoro');
  });
});
