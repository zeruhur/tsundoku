import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkAppend, importKindleCatalog, load, localImportLines, planLocalImport } from '@zeruhur/tsundoku-core';
import { makeEpub, makePdf, pdfString } from '../../../packages/ebooks/test/build';
import { decodeText, describeAll, describePicked, ebookFiles, edgeSource, pickedPath, type PickedFile } from '../src/importing';

/** A picked file as the browser gives it, from bytes. */
function picked(path: string, bytes: Uint8Array, lastModified?: number): PickedFile & { reads: number } {
  const blob = new Blob([new Uint8Array(bytes)]);
  const f = {
    name: path.split('/').pop()!,
    size: bytes.length,
    webkitRelativePath: path.includes('/') ? path : '',
    reads: 0,
    slice(start?: number, end?: number) {
      f.reads++;
      return blob.slice(start, end);
    },
    ...(lastModified !== undefined ? { lastModified } : {}),
  };
  return f;
}

const fixture = (name: string) => readFileSync(new URL(`../../../packages/core/test/fixtures/${name}`, import.meta.url));

describe('Kindle catalog in the browser', () => {
  it('decodes UTF-8, UTF-8 with a BOM and UTF-16', () => {
    const text = '<response>Città</response>';
    const utf8 = new TextEncoder().encode(text);
    expect(decodeText(utf8)).toBe(text);
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe(text);
    const le = new Uint8Array(2 + text.length * 2);
    le.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) le[2 + 2 * i] = text.charCodeAt(i);
    expect(decodeText(le)).toBe(text);
    const be = new Uint8Array(2 + text.length * 2);
    be.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) be[3 + 2 * i] = text.charCodeAt(i);
    expect(decodeText(be)).toBe(text);
  });

  it('the decoded catalog gives the lines of tsdku import kindle, and they append cleanly', () => {
    const xml = decodeText(new Uint8Array(fixture('kindle-catalog.xml')));
    const state = load('', '2026-12-04');
    const r = importKindleCatalog(xml, state, { importDate: '2026-12-04' });
    expect(r.lines[0]).toBe('; import kindle 2026-12-04');
    expect(r.summary.added).toBeGreaterThan(0);
    expect(checkAppend('', ['', ...r.lines], '2026-12-04').hadErrors).toBe(false);
  });
});

describe('ebook files picked in the browser', () => {
  it('finds the files of the folder and of Kindle book folders, or every subfolder', () => {
    const files = ['Books/b.epub', 'Books/a.pdf', 'Books/notes.txt', 'Books/B0AAAAAAA1_EBOK/x.azw', 'Books/sub/c.mobi'].map((p) => picked(p, new Uint8Array(1)));
    expect(ebookFiles(files, false).map(pickedPath)).toEqual(['B0AAAAAAA1_EBOK/x.azw', 'a.pdf', 'b.epub']);
    expect(ebookFiles(files, true).map(pickedPath)).toEqual(['B0AAAAAAA1_EBOK/x.azw', 'a.pdf', 'b.epub', 'sub/c.mobi']);
    // Files picked one by one have no folder.
    expect(ebookFiles([picked('lone.epub', new Uint8Array(1))], false).map(pickedPath)).toEqual(['lone.epub']);
  });

  it('a read outside the start and the end is a miss', () => {
    const e = edgeSource(1000, new Uint8Array(100), new Uint8Array(100));
    expect(e.src.read(0, 50).length).toBe(50);
    expect(e.src.read(950, 50).length).toBe(50);
    expect(e.missed()).toBe(false);
    expect(() => e.src.read(500, 10)).toThrow();
    expect(e.missed()).toBe(true);
  });

  it('reads an EPUB 3 with series and the date of the file', async () => {
    const epub = makeEpub({ version: 3, title: 'The Salt Road', authors: [{ name: 'Ines Morrow' }], language: 'en', isbn: '9780000000002', collection: { name: 'Salt', position: '2' } });
    const book = await describePicked(picked('Books/salt.epub', epub, Date.UTC(2024, 4, 6, 12)), { dateFromFile: true });
    expect(book).toMatchObject({ source: 'salt.epub', title: 'The Salt Road', authors: ['Ines Morrow'], origin: 'metadata', series: { name: 'Salt', number: 2 }, date: '2024-05-06' });
  });

  it('a large PDF is read again whole when its edges are not enough', async () => {
    // Enough pages to pass the bytes read ahead from each end.
    const pdf = makePdf({ pages: 3000, title: pdfString('Long Shadows'), author: pdfString('Ada Quill') });
    expect(pdf.length).toBeGreaterThan(2 * 64 * 1024);
    const f = picked('long.pdf', pdf);
    const book = await describePicked(f);
    expect(book.title).toBe('Long Shadows');
    expect(book.authors).toEqual(['Ada Quill']);
    expect(f.reads).toBe(3);
  });

  it('a file that cannot be read is reported', async () => {
    const f: PickedFile = { name: 'gone.epub', size: 10, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('not available offline')) }) };
    const book = await describePicked(f);
    expect(book).toMatchObject({ source: 'gone.epub', origin: 'none' });
    expect(book.notes?.[0]).toContain('not available offline');
  });

  it('plans the import, finds the books already in the file, and appends one commit', async () => {
    const files = [
      picked('Books/salt.epub', makeEpub({ version: 3, title: 'The Salt Road', authors: [{ name: 'Ines Morrow' }], language: 'en' })),
      picked('Books/known.epub', makeEpub({ version: 2, title: 'Quiet Water', authors: [{ name: 'R.T. Moss' }] })),
      picked('Books/Nobody - Untitled.pdf', makePdf({ pages: 2 })),
    ];
    let progress = 0;
    const books = await describeAll(files, {}, (done) => void (progress = done));
    expect(progress).toBe(3);
    const existing = '+ 2026-01-01 [quiet] R.T. Moss | Quiet Water |\n';
    const proposals = planLocalImport(books, load(existing, '2026-12-04'), { importDate: '2026-12-04' });
    expect(proposals.map((p) => p.kind).sort()).toEqual(['duplicate', 'new', 'new']);
    const confident = proposals.filter((p) => p.kind === 'new' && p.confident);
    expect(confident).toHaveLength(1);
    const lines = localImportLines(confident as { line: string }[], '2026-12-04');
    expect(lines[0]).toBe('; import folder 2026-12-04');
    expect(lines[1]).toContain('Ines Morrow | The Salt Road |');
    expect(checkAppend(existing, ['', ...lines], '2026-12-04').hadErrors).toBe(false);
  });
});
