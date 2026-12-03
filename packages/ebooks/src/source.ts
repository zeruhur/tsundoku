import { inflateSync } from 'fflate';

/**
 * Random access to the bytes of a file. The readers ask only for the parts
 * they need (the ZIP directory and a few entries of an EPUB, the first
 * record of a MOBI), so that a folder on a network or cloud drive is not
 * downloaded whole. The package still has no `fs`: the caller provides
 * `read`.
 */
export interface ByteSource {
  size: number;
  /** Up to `length` bytes from `offset`; fewer only at the end of the file. */
  read(offset: number, length: number): Uint8Array;
}

export function fromBytes(bytes: Uint8Array): ByteSource {
  return { size: bytes.length, read: (offset, length) => bytes.subarray(offset, Math.min(bytes.length, offset + length)) };
}

export function isByteSource(x: Uint8Array | ByteSource): x is ByteSource {
  return !(x instanceof Uint8Array);
}

export function readAll(src: ByteSource): Uint8Array {
  return src.read(0, src.size);
}

const le16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const le32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

interface ZipEntry {
  method: number;
  flags: number;
  compressed: number;
  offset: number;
}

/** The entries of a ZIP archive, read from its central directory or, failing that, from the whole file. */
export interface ZipReader {
  names: string[];
  /** True when the central directory was missing and the entries were found from the start of the file. */
  damaged: boolean;
  get(name: string): Uint8Array | undefined;
}

/** Reads the central directory only; undefined when it cannot (ZIP64, damaged end of file). */
function findEnd(src: ByteSource, tailLength: number): { tail: Uint8Array; eocd: number } | undefined {
  const tail = src.read(src.size - tailLength, tailLength);
  for (let i = tail.length - 22; i >= 0; i--) if (le32(tail, i) === 0x06054b50) return { tail, eocd: i };
  return undefined;
}

function centralDirectory(src: ByteSource): Map<string, ZipEntry> | undefined {
  // The end record is the last 22 bytes, unless the archive has a comment (up to 64 KB).
  const end = findEnd(src, Math.min(src.size, 1024)) ?? (src.size > 1024 ? findEnd(src, Math.min(src.size, 22 + 0xffff)) : undefined);
  if (!end) return undefined;
  const { tail, eocd } = end;
  const count = le16(tail, eocd + 10);
  const size = le32(tail, eocd + 12);
  const start = le32(tail, eocd + 16);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff || start + size > src.size) return undefined;
  const dir = src.read(start, size);
  const out = new Map<string, ZipEntry>();
  const decoder = new TextDecoder('utf-8');
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.length || le32(dir, p) !== 0x02014b50) return undefined;
    const nameLength = le16(dir, p + 28);
    const name = decoder.decode(dir.subarray(p + 46, p + 46 + nameLength));
    out.set(name, { flags: le16(dir, p + 8), method: le16(dir, p + 10), compressed: le32(dir, p + 20), offset: le32(dir, p + 42) });
    p += 46 + nameLength + le16(dir, p + 30) + le16(dir, p + 32);
  }
  return out;
}

function entryData(src: ByteSource, e: ZipEntry): Uint8Array | undefined {
  if (e.flags & 1) return undefined; // encrypted entry
  const header = src.read(e.offset, 30);
  if (header.length < 30 || le32(header, 0) !== 0x04034b50) return undefined;
  const data = src.read(e.offset + 30 + le16(header, 26) + le16(header, 28), e.compressed);
  if (e.method === 0) return data;
  if (e.method === 8) return inflateSync(data);
  return undefined;
}

/** Offset of the first `PK\x07\x08` data descriptor at or after `from`, or -1. */
function findDescriptor(src: ByteSource, from: number): number {
  const window = 1024 * 1024;
  for (let start = from; start < src.size; start += window - 3) {
    const chunk = src.read(start, window);
    for (let i = 0; i + 4 <= chunk.length; i++) if (le32(chunk, i) === 0x08074b50) return start + i;
    if (chunk.length < window) break;
  }
  return -1;
}

/**
 * Walks the local headers from the start of the file. Used when the central
 * directory is missing, as in a file cut short by an interrupted download:
 * the entries before the cut are still readable.
 */
function localHeaders(src: ByteSource): Map<string, ZipEntry> {
  const out = new Map<string, ZipEntry>();
  const decoder = new TextDecoder('utf-8');
  let p = 0;
  while (p + 30 <= src.size) {
    const h = src.read(p, 30);
    if (h.length < 30 || le32(h, 0) !== 0x04034b50) break;
    const flags = le16(h, 6);
    const nameLength = le16(h, 26);
    const dataStart = p + 30 + nameLength + le16(h, 28);
    let compressed = le32(h, 18);
    let next = dataStart + compressed;
    if (flags & 8 && compressed === 0) {
      // Sizes in a data descriptor after the data.
      const d = findDescriptor(src, dataStart);
      if (d < 0) break;
      compressed = d - dataStart;
      next = d + 16;
    }
    if (dataStart + compressed > src.size) break;
    out.set(decoder.decode(src.read(p + 30, nameLength)), { flags: flags & ~8, method: le16(h, 8), compressed, offset: p });
    p = next;
  }
  return out;
}

export function openZip(src: ByteSource): ZipReader {
  let dir = centralDirectory(src);
  let damaged = false;
  if (!dir) {
    if (src.size < 30 || le32(src.read(0, 4), 0) !== 0x04034b50) throw new Error('not a ZIP file');
    dir = localHeaders(src);
    if (dir.size === 0) throw new Error('not a readable ZIP file');
    damaged = true;
  }
  const entries = dir;
  return {
    names: [...entries.keys()],
    damaged,
    get: (name) => {
      const e = entries.get(name);
      if (!e) return undefined;
      try {
        return entryData(src, e);
      } catch {
        return undefined;
      }
    },
  };
}
