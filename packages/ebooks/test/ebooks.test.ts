import { describe, expect, it } from 'vitest';
import { countWords, describeFile, EXTH, isEbookFile, isKindleBookFolder, looksLikeName, metadataFromFileName, readEbook, readEpub, readMobi, readPdf, validIsbn, xhtmlText } from '../src/index.js';
import { makeEpub, makeKfx, makeMobi, makePdf, pdfString, pdfUtf16 } from './build.js';

describe('EPUB', () => {
  it('EPUB 2: title, authors by opf:role, language, ISBN by scheme, Calibre series', () => {
    const m = readEpub(
      makeEpub({
        version: 2,
        title: 'The Glass Orchard',
        authors: [{ name: 'Mira Vale', role: 'aut' }, { name: 'Tom Ink', role: 'trl' }, { name: 'Ada Brook' }],
        language: 'it-IT',
        isbn: '978-0-00-000000-2',
        calibre: { name: 'Orchard Cycle', index: '2.0' },
      }),
    );
    expect(m).toEqual({
      kind: 'epub',
      title: 'The Glass Orchard',
      authors: ['Mira Vale', 'Ada Brook'],
      language: 'it-IT',
      isbn: '9780000000002',
      series: { name: 'Orchard Cycle', number: 2 },
      notes: [],
    });
  });

  it('EPUB 3: roles from refining metas, urn:isbn, belongs-to-collection with group-position', () => {
    const m = readEpub(
      makeEpub({
        version: 3,
        title: 'Salt &amp; Iron',
        authors: [{ name: 'Owen Hale', role: 'aut' }, { name: 'Sam Edit', role: 'edt' }],
        language: 'en',
        isbn: '9780000000019',
        collection: { name: 'Tides', position: '1.5' },
        opfDir: '',
      }),
    );
    expect(m.title).toBe('Salt & Iron');
    expect(m.authors).toEqual(['Owen Hale']);
    expect(m.isbn).toBe('9780000000019');
    expect(m.series).toEqual({ name: 'Tides', number: 1.5 });
  });

  it('ignores a collection that is not a series, and reads the Calibre series instead', () => {
    const m = readEpub(makeEpub({ version: 3, title: 'T', authors: [{ name: 'A B' }], collection: { name: 'Box', position: '1', type: 'set' }, calibre: { name: 'Real', index: '3' } }));
    expect(m.series).toEqual({ name: 'Real', number: 3 });
  });

  it('does not take a UUID or a bad check digit for an ISBN', () => {
    expect(readEpub(makeEpub({ version: 2, title: 'T', authors: [{ name: 'A B' }], isbn: '9780000000003' })).isbn).toBeUndefined();
    expect(readEpub(makeEpub({ version: 3, title: 'T', authors: [{ name: 'A B' }] })).isbn).toBeUndefined();
  });

  it('counts words of the spine only when asked, skipping head and style', () => {
    const epub = makeEpub({ version: 3, title: 'T', authors: [{ name: 'A B' }], chapters: ['<h1>One two</h1><p>three&nbsp;four, five.</p>', '<p>吾輩は猫である。</p>'] });
    expect(readEpub(epub).words).toBeUndefined();
    const words = readEpub(epub, { countWords: true }).words!;
    // 5 English words, and the Japanese sentence split into several words.
    expect(words).toBeGreaterThan(6);
    expect(countWords('one two three')).toBe(3);
    expect(countWords('吾輩は猫である')).toBeGreaterThan(1);
  });

  it('does not count words of an encrypted book', () => {
    const m = readEpub(makeEpub({ version: 2, title: 'T', authors: [{ name: 'A B' }], rights: true }), { countWords: true });
    expect(m.words).toBeUndefined();
    expect(m.notes).toContain('encrypted text: words not counted');
  });

  it('reports a file that is not a ZIP', () => {
    expect(readEpub(new Uint8Array([1, 2, 3])).notes).toEqual(['not a readable EPUB (ZIP)']);
  });

  it('extracts visible text', () => {
    expect(xhtmlText('<head><title>x</title></head><body><p>a &amp; b</p><script>no</script></body>').replace(/\s+/g, ' ').trim()).toBe('a & b');
  });
});

describe('PDF', () => {
  it('reads title, author, language and the exact page count', () => {
    const m = readPdf(makePdf({ pages: 3, title: pdfString('Field Notes (Second Draft)'), author: pdfString('Lia Moro; Ben Ott'), lang: 'it-IT' }));
    expect(m).toEqual({ kind: 'pdf', title: 'Field Notes (Second Draft)', authors: ['Lia Moro', 'Ben Ott'], language: 'it-IT', pages: 3, notes: [] });
  });

  it('decodes UTF-16 strings', () => {
    const m = readPdf(makePdf({ pages: 1, title: pdfUtf16('Città – 夏'), author: pdfUtf16('Zoë Ray') }));
    expect(m.title).toBe('Città – 夏');
    expect(m.authors).toEqual(['Zoë Ray']);
  });

  it('reads objects in a compressed object stream with a cross-reference stream', () => {
    const m = readPdf(makePdf({ pages: 12, title: pdfString('Packed Book'), author: pdfString('Kim Lo'), objectStream: true }));
    expect(m.title).toBe('Packed Book');
    expect(m.authors).toEqual(['Kim Lo']);
    expect(m.pages).toBe(12);
  });

  it('falls back to XMP when the info dictionary has no title', () => {
    const m = readPdf(makePdf({ pages: 2, xmp: { title: 'From XMP', creators: ['Val Mars'] } }));
    expect(m.title).toBe('From XMP');
    expect(m.authors).toEqual(['Val Mars']);
  });

  it('has no title or author without metadata, and ignores placeholder titles', () => {
    expect(readPdf(makePdf({ pages: 5 }))).toEqual({ kind: 'pdf', authors: [], pages: 5, notes: [] });
    const junk = readPdf(makePdf({ pages: 1, title: pdfString('Microsoft Word - draft7.docx'), author: pdfString('') }));
    expect(junk.title).toBeUndefined();
    expect(junk.notes[0]).toMatch(/placeholder title/);
  });

  it('keeps the page count of an encrypted file and reads no strings', () => {
    const m = readPdf(makePdf({ pages: 4, title: pdfString('Secret'), encrypted: true }));
    expect(m.pages).toBe(4);
    expect(m.title).toBeUndefined();
    expect(m.notes).toEqual(['encrypted: title and author not readable']);
  });

  it('reports a file that is not a PDF', () => {
    expect(readPdf(new TextEncoder().encode('hello')).notes).toEqual(['not a PDF']);
  });
});

describe('MOBI, AZW, AZW3', () => {
  it('reads the EXTH header: updated title, authors, ISBN, ASIN, language', () => {
    const m = readMobi(
      makeMobi({
        fullName: 'Long Full Name',
        exth: [
          { type: EXTH.author, value: 'Rex Stone' },
          { type: EXTH.author, value: 'Ann Writer' },
          { type: EXTH.isbn, value: '978-0-00-000002-6' },
          { type: EXTH.asin, value: 'B0ABCDEFGH' },
          { type: EXTH.cdeType, value: 'EBOK' },
          { type: EXTH.title, value: 'Heavy Going' },
          { type: EXTH.language, value: 'en-GB' },
        ],
      }),
    );
    expect(m).toEqual({ kind: 'mobi', title: 'Heavy Going', authors: ['Rex Stone', 'Ann Writer'], isbn: '9780000000026', asin: 'B0ABCDEFGH', language: 'en-GB', notes: [] });
  });

  it('uses the full name, the locale and Windows-1252 when EXTH has less', () => {
    const m = readMobi(makeMobi({ fullName: 'Café Stories', encoding: 1252, locale: 0x0410, exth: [{ type: EXTH.author, value: 'José Lima' }] }));
    expect(m.title).toBe('Café Stories');
    expect(m.authors).toEqual(['José Lima']);
    expect(m.language).toBe('it');
  });

  it('reads the headers of a book with DRM and says so', () => {
    const m = readMobi(makeMobi({ fullName: 'Locked', encrypted: true, exth: [{ type: EXTH.author, value: 'A B' }] }));
    expect(m.title).toBe('Locked');
    expect(m.notes).toEqual(['encrypted text (metadata read from the headers)']);
  });

  it('reports KFX files as unreadable', () => {
    expect(readMobi(makeKfx())).toEqual({ kind: 'mobi', authors: [], notes: ['KFX format: headers not readable'] });
  });
});

describe('file names', () => {
  it('Author - Title and Title - Author', () => {
    expect(metadataFromFileName('books/Ursula K. Le Guin - The Left Hand of Darkness.epub')).toEqual({ title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] });
    expect(metadataFromFileName('The Left Hand of Darkness - Ursula K. Le Guin.pdf')).toEqual({ title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] });
    expect(metadataFromFileName('Le Guin, Ursula K. - The Dispossessed.mobi')).toEqual({ title: 'The Dispossessed', authors: ['Ursula K. Le Guin'] });
    expect(metadataFromFileName('Italo Calvino - Il barone rampante - Edizione 2.epub')).toEqual({ title: 'Il barone rampante - Edizione 2', authors: ['Italo Calvino'] });
    expect(metadataFromFileName('Rex_Stone_-_Heavy_Going.pdf')).toEqual({ title: 'Heavy Going', authors: ['Rex Stone'] });
    expect(metadataFromFileName('Notes from nowhere.pdf')).toEqual({ title: 'Notes from nowhere', authors: [] });
  });

  it('a leading (Series N) group gives the series; trailing years and tags are dropped', () => {
    expect(metadataFromFileName('(Salt Roads 2) Hale, Owen - The Grey Shore.epub')).toEqual({ title: 'The Grey Shore', authors: ['Owen Hale'], series: { name: 'Salt Roads', number: 2 } });
    expect(metadataFromFileName('(Saggi - Ita) Vale, Mira - Le cose lente.epub')).toEqual({ title: 'Le cose lente', authors: ['Mira Vale'] });
    expect(metadataFromFileName('[ebook - ita] Mira Vale - Le cose lente.epub')).toEqual({ title: 'Le cose lente', authors: ['Mira Vale'] });
    expect(metadataFromFileName('Mira Vale - Il frutteto (editore - 2008).epub')).toEqual({ title: 'Il frutteto', authors: ['Mira Vale'] });
    expect(metadataFromFileName('Vale, Mira - Il frutteto (2008) [XYZ].epub')).toEqual({ title: 'Il frutteto', authors: ['Mira Vale'] });
  });

  it('underscores standing for a colon or initials dots', () => {
    expect(metadataFromFileName('Owen Hale - The city of Q_ A tale of salt.epub')).toEqual({ title: 'The city of Q: A tale of salt', authors: ['Owen Hale'] });
    expect(metadataFromFileName('R_T_ Moss - Quiet Water.epub')).toEqual({ title: 'Quiet Water', authors: ['R.T. Moss'] });
  });

  it("Anna's Archive and z-library names", () => {
    expect(metadataFromFileName('Il frutteto di vetro -- Mira Vale -- Roma, 2022 -- Editore -- isbn13 9780000000002 -- 0123456789abcdef -- Anna’s Archive.epub')).toEqual({ title: 'Il frutteto di vetro', authors: ['Mira Vale'], isbn: '9780000000002' });
    expect(metadataFromFileName('Il frutteto di vetro -- Unknown -- 2024 -- Editore -- 0123456789abcdef -- Anna’s Archive.epub')).toEqual({ title: 'Il frutteto di vetro', authors: [] });
    expect(metadataFromFileName('Il frutteto di vetro (Mira Vale) (z-lib.org).epub')).toEqual({ title: 'Il frutteto di vetro', authors: ['Mira Vale'] });
    expect(metadataFromFileName('Il libro dei sali (Неизв) (z-lib.org).epub')).toEqual({ title: 'Il libro dei sali', authors: [] });
  });

  it('Kindle for PC folders and files give the ASIN', () => {
    expect(metadataFromFileName('My Kindle Content/B0ABCDEFGH_EBOK/B0ABCDEFGH_EBOK.azw')).toEqual({ authors: [], asin: 'B0ABCDEFGH' });
    expect(metadataFromFileName('My Kindle Content/B0ABCDEFGH_EBOK/Some Book.azw3').asin).toBe('B0ABCDEFGH');
    expect(isKindleBookFolder('B0ABCDEFGH_EBOK')).toBe(true);
    expect(isKindleBookFolder('B0ABCDEFGH_EBOK.azw')).toBe(false);
    expect(isKindleBookFolder('Books')).toBe(false);
  });

  it('tells names from titles', () => {
    expect(looksLikeName('Ursula K. Le Guin')).toBe(true);
    expect(looksLikeName('Leonardo da Vinci')).toBe(true);
    expect(looksLikeName('The Left Hand of Darkness')).toBe(false);
    expect(looksLikeName('Il nome della rosa')).toBe(false);
  });

  it('knows the ebook extensions', () => {
    expect(['a.epub', 'b.PDF', 'c.mobi', 'd.azw', 'e.azw3'].every(isEbookFile)).toBe(true);
    expect(['a.azw.res', 'b.txt', 'c.kfx'].some(isEbookFile)).toBe(false);
  });
});

describe('describeFile', () => {
  it('metadata wins; origin is metadata only with title and author from the file', () => {
    const b = describeFile('Wrong Author - Wrong Title.epub', makeEpub({ version: 3, title: 'Right', authors: [{ name: 'Mira Vale' }], language: 'ita' }));
    expect(b).toMatchObject({ source: 'Wrong Author - Wrong Title.epub', title: 'Right', authors: ['Mira Vale'], language: 'ita', origin: 'metadata' });
  });

  it('falls back to the file name when the PDF has no metadata', () => {
    const b = describeFile('docs/Lia Moro - Unfinished Song.pdf', makePdf({ pages: 230 }));
    expect(b).toEqual({ source: 'docs/Lia Moro - Unfinished Song.pdf', title: 'Unfinished Song', authors: ['Lia Moro'], pages: 230, origin: 'file-name', notes: [] });
  });

  it('a title from metadata with the author from the name is doubtful', () => {
    expect(describeFile('Lia Moro - x.pdf', makePdf({ pages: 1, title: pdfString('Real Title') })).origin).toBe('file-name');
  });

  it('a KFX book in a Kindle folder keeps the ASIN and has no title', () => {
    const b = describeFile('B0ABCDEFGH_EBOK/B0ABCDEFGH_EBOK.azw', makeKfx());
    expect(b).toEqual({ source: 'B0ABCDEFGH_EBOK/B0ABCDEFGH_EBOK.azw', authors: [], asin: 'B0ABCDEFGH', origin: 'none', notes: ['KFX format: headers not readable'] });
  });
});

describe('partial reads (ByteSource)', () => {
  /** A source over `bytes` that counts the bytes handed out. */
  function counting(bytes: Uint8Array) {
    const src = { size: bytes.length, served: 0, read: (o: number, l: number) => {
      const part = bytes.subarray(o, Math.min(bytes.length, o + l));
      src.served += part.length;
      return part;
    } };
    return src;
  }
  // Text that does not compress much, so the chapter dominates the file size.
  let seed = 7;
  const noise = Array.from({ length: 200_000 }, () => String.fromCharCode(97 + (((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16) % 26))).join('');

  it('an EPUB is read through its ZIP directory: same metadata, a small part of the bytes', () => {
    const bytes = makeEpub({ version: 3, title: 'Salt', authors: [{ name: 'Owen Hale' }], collection: { name: 'Tides', position: '2' }, chapters: [`<p>${noise}</p>`] });
    const src = counting(bytes);
    const m = readEbook('book.epub', src);
    expect(m).toEqual(readEpub(bytes));
    expect(m.series).toEqual({ name: 'Tides', number: 2 });
    expect(bytes.length).toBeGreaterThan(100_000);
    expect(src.served).toBeLessThan(bytes.length / 20);
  });

  it('counting words still reads the spine through the directory', () => {
    const bytes = makeEpub({ version: 2, title: 'Salt', authors: [{ name: 'Owen Hale' }], chapters: ['<p>one two three</p>', '<p>four five</p>'] });
    expect(readEbook('book.epub', counting(bytes), { countWords: true }).words).toBe(5);
  });

  it('a file cut short is read from its first entries; a non-ZIP is reported', () => {
    const bytes = makeEpub({ version: 2, title: 'Salt', authors: [{ name: 'Owen Hale' }], chapters: [`<p>${noise}</p>`] });
    const cut = readEbook('book.epub', counting(bytes.subarray(0, Math.floor(bytes.length * 0.7))));
    expect(cut.title).toBe('Salt');
    expect(cut.authors).toEqual(['Owen Hale']);
    expect(cut.notes).toEqual(['damaged file (cut short): read from its first entries']);
    expect(readEbook('book.epub', counting(bytes.subarray(0, 40))).notes).toEqual(['not a readable EPUB (ZIP)']);
    expect(readEbook('book.epub', counting(new Uint8Array([1, 2, 3]))).notes).toEqual(['not a readable EPUB (ZIP)']);
    expect(readEbook('book.epub', counting(new Uint8Array(5000))).notes).toEqual(['damaged file: only zero bytes']);
    const mangled = new Uint8Array([0x50, 0x4b, 3, 4, 0x14, 0, 0, 8, 0, 0, 0x24, 0xef, 0xbf, 0xbd, 0x75, 0x45, ...new Array(40).fill(0x20)]);
    expect(readEbook('book.epub', counting(mangled)).notes).toEqual(['damaged file: changed by a text conversion']);
  });

  it('placeholder ISBNs are ignored', () => {
    expect(validIsbn('0000000000000')).toBeUndefined();
    expect(validIsbn('9780000000002')).toBe('9780000000002');
  });

  it('a MOBI is read up to the end of record 0', () => {
    const head = makeMobi({ fullName: 'Long Book', exth: [{ type: EXTH.author, value: 'Rin Sato' }] });
    // Record 1 is declared at the end of the real headers; pad the file with a large text record.
    const bytes = new Uint8Array(head.length + 2_000_000);
    bytes.set(head);
    const src = counting(bytes);
    const m = readEbook('book.azw3', src);
    expect(m.title).toBe('Long Book');
    expect(m.authors).toEqual(['Rin Sato']);
    expect(src.served).toBeLessThan(200_000);
  });
});

describe('validIsbn', () => {
  it('checks the check digit of ISBN-10 and ISBN-13', () => {
    expect(validIsbn('0-306-40615-2')).toBe('0306406152');
    expect(validIsbn('080442957X')).toBe('080442957X');
    expect(validIsbn('9780306406157')).toBe('9780306406157');
    expect(validIsbn('9780306406158')).toBeUndefined();
  });
});
