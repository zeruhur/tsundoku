import { readEpub } from './epub.js';
import { asinFromKindleName, metadataFromFileName } from './filename.js';
import { readMobi } from './mobi.js';
import { readPdf } from './pdf.js';
import { fromBytes, isByteSource, readAll, type ByteSource } from './source.js';
import type { EbookMetadata, ReadOptions } from './types.js';

export * from './types.js';
export { fromBytes, openZip, type ByteSource, type ZipReader } from './source.js';
export { readEpub, countWords, xhtmlText } from './epub.js';
export { readPdf, pdfText } from './pdf.js';
export { readMobi, EXTH } from './mobi.js';
export { metadataFromFileName, asinFromKindleName, looksLikeName, baseName } from './filename.js';
export { validIsbn, validAsin, invertName } from './bytes.js';
export { parseXml, findAll, attr, decodeXmlEntities } from './xml.js';

/** Extensions read by the folder import (SPEC 12.2). */
export const EBOOK_EXTENSIONS = ['.epub', '.pdf', '.mobi', '.azw', '.azw3'] as const;

export function isEbookFile(path: string): boolean {
  const p = path.toLowerCase();
  return EBOOK_EXTENSIONS.some((e) => p.endsWith(e));
}

/** True for a Kindle for PC book folder (`B0XXXXXXXX_EBOK`). */
export function isKindleBookFolder(name: string): boolean {
  return asinFromKindleName(name) !== undefined && !name.includes('.');
}

/**
 * What a file says about its book, with the file name as fallback. Shaped as
 * the `LocalBook` of `@zeruhur/tsundoku-core` (without `date`), so the result
 * can be passed to `planLocalImport`.
 */
export interface FileBook {
  source: string;
  title?: string;
  authors: string[];
  language?: string;
  isbn?: string;
  asin?: string;
  series?: { name: string; number: number };
  pages?: number;
  words?: number;
  origin: 'metadata' | 'file-name' | 'none';
  notes: string[];
}

/** The start of a MOBI file up to the end of record 0, where the MOBI and EXTH headers are. */
function mobiHead(src: ByteSource): Uint8Array {
  const head = src.read(0, Math.min(src.size, 64 * 1024));
  if (head.length < 94) return head;
  // Record 1 starts where record 0 (the headers) ends.
  const rec1 = ((head[86]! << 24) | (head[87]! << 16) | (head[88]! << 8) | head[89]!) >>> 0;
  return rec1 > head.length && rec1 <= src.size && rec1 <= 4 * 1024 * 1024 ? src.read(0, rec1) : head;
}

/**
 * Reads the metadata of one file. With a `ByteSource`, an EPUB is read
 * through its ZIP directory and a MOBI through its first record only; a PDF
 * is read whole.
 */
export function readEbook(path: string, input: Uint8Array | ByteSource, opts: ReadOptions = {}): EbookMetadata {
  const p = path.toLowerCase();
  const src = isByteSource(input) ? input : fromBytes(input);
  if (p.endsWith('.epub')) return readEpub(src, opts);
  if (p.endsWith('.pdf')) return readPdf(readAll(src));
  return readMobi(mobiHead(src));
}

/**
 * Reads one file (SPEC 12.2): metadata from its headers, then the file and
 * folder names for what is missing. `origin` is `metadata` only when both
 * title and author come from the file's own metadata.
 */
export function describeFile(path: string, input: Uint8Array | ByteSource, opts: ReadOptions = {}): FileBook {
  let meta: EbookMetadata;
  try {
    meta = readEbook(path, input, opts);
  } catch {
    meta = { kind: 'epub', authors: [], notes: ['metadata not readable'] };
  }
  const byName = metadataFromFileName(path);
  const book: FileBook = { source: path, authors: meta.authors, origin: 'none', notes: [...meta.notes] };
  if (meta.title && meta.authors.length > 0) book.origin = 'metadata';
  if (meta.title) book.title = meta.title;
  if (!meta.title && byName.title) {
    book.title = byName.title;
    if (byName.authors.length > 0 && meta.authors.length === 0) book.authors = byName.authors;
    book.origin = 'file-name';
  } else if (meta.title && meta.authors.length === 0 && byName.authors.length > 0) {
    // Title from the metadata, author only from the name: still doubtful.
    book.authors = byName.authors;
    book.origin = 'file-name';
  }
  if (meta.language) book.language = meta.language;
  const isbn = meta.isbn ?? byName.isbn;
  if (isbn) book.isbn = isbn;
  const asin = meta.asin ?? byName.asin;
  if (asin) book.asin = asin;
  const series = meta.series ?? byName.series;
  if (series) book.series = series;
  if (meta.pages !== undefined) book.pages = meta.pages;
  if (meta.words !== undefined) book.words = meta.words;
  return book;
}
