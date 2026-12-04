import type { LocalBook } from '@zeruhur/tsundoku-core';
import { describeFile, fromBytes, isEbookFile, isKindleBookFolder, type ByteSource } from '@zeruhur/tsundoku-ebooks';
import { todayLocal } from './model';

/**
 * Imports from files the user picks in the browser (SPEC 12.2, 12.4): the
 * Kindle for PC catalog and a folder of ebook files. The files are only read;
 * nothing is uploaded. This module is loaded on demand, with the ebook readers.
 */

/** Text of a file in UTF-8 or, with a byte order mark, UTF-16 (Kindle for PC writes either). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
}

/** What the import needs of a browser `File`: also satisfied by a `Blob` with a name, in tests. */
export interface PickedFile {
  name: string;
  size: number;
  /** Path inside the picked folder, `Folder/sub/file.epub`; empty when a single file was picked. */
  webkitRelativePath?: string;
  lastModified?: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/** The path of a picked file without the picked folder itself: `sub/file.epub`. */
export function pickedPath(f: PickedFile): string {
  const rel = f.webkitRelativePath ?? '';
  if (!rel) return f.name;
  const parts = rel.split('/');
  return parts.length > 1 ? parts.slice(1).join('/') : rel;
}

/**
 * The ebook files of a picked folder, as `tsdku import folder` finds them:
 * the folder's own files and Kindle book folders (`B0XXXXXXXX_EBOK`), or
 * every subfolder with `recursive`. Sorted by path.
 */
export function ebookFiles<T extends PickedFile>(files: Iterable<T>, recursive: boolean): T[] {
  const out: T[] = [];
  for (const f of files) {
    const path = pickedPath(f);
    if (!isEbookFile(path)) continue;
    const dirs = path.split('/').slice(0, -1);
    if (recursive || dirs.length === 0 || (dirs.length === 1 && isKindleBookFolder(dirs[0]!))) out.push(f);
  }
  return out.sort((a, b) => (pickedPath(a) < pickedPath(b) ? -1 : pickedPath(a) > pickedPath(b) ? 1 : 0));
}

/** Bytes read ahead from the start and the end of each file. */
const EDGE = 64 * 1024;

async function bytes(f: PickedFile, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await f.slice(start, end).arrayBuffer());
}

/**
 * A synchronous view of the start and the end of a file, for the ebook
 * readers. A read outside them is recorded as a miss, and the caller reads
 * the whole file instead.
 */
export function edgeSource(size: number, head: Uint8Array, tail: Uint8Array): { src: ByteSource; missed(): boolean } {
  let missed = false;
  const src: ByteSource = {
    size,
    read: (offset, length) => {
      const start = Math.max(0, offset);
      const want = Math.max(0, Math.min(length, size - start));
      if (start + want <= head.length) return head.subarray(start, start + want);
      const tailStart = size - tail.length;
      if (start >= tailStart) return tail.subarray(start - tailStart, start - tailStart + want);
      missed = true;
      throw new Error('outside the bytes read ahead');
    },
  };
  return { src, missed: () => missed };
}

export interface DescribeOptions {
  countWords?: boolean;
  /** Date of the `+` from the file's last change, as `--date-from-mtime`. */
  dateFromFile?: boolean;
}

/**
 * The metadata of one picked file. Only the start and the end are read when
 * they are enough (EPUB directory and package, MOBI headers); otherwise the
 * whole file. A file that cannot be read is reported, not fatal.
 */
export async function describePicked(f: PickedFile, opts: DescribeOptions = {}): Promise<LocalBook> {
  const source = pickedPath(f);
  try {
    const read = { countWords: opts.countWords ?? false };
    let fb;
    if (f.size <= 2 * EDGE) fb = describeFile(source, await bytes(f, 0, f.size), read);
    else {
      const [head, tail] = await Promise.all([bytes(f, 0, EDGE), bytes(f, f.size - EDGE, f.size)]);
      const edges = edgeSource(f.size, head, tail);
      fb = describeFile(source, edges.src, read);
      if (edges.missed()) fb = describeFile(source, fromBytes(await bytes(f, 0, f.size)), read);
    }
    const book: LocalBook = { ...fb, source };
    if (opts.dateFromFile && f.lastModified) book.date = todayLocal(new Date(f.lastModified));
    return book;
  } catch (e) {
    return { source, authors: [], origin: 'none', notes: [`could not read the file: ${(e as Error).message}`] };
  }
}

/** Reads the files a few at a time, results in file order. */
export async function describeAll(files: PickedFile[], opts: DescribeOptions = {}, progress?: (done: number, total: number) => void, concurrency = 4): Promise<LocalBook[]> {
  const out: LocalBook[] = new Array(files.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      out[i] = await describePicked(files[i]!, opts);
      progress?.(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  return out;
}
