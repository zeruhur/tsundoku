import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { localImportLines, planLocalImport, type LocalBook, type LocalProposal } from '@zeruhur/tsundoku-core';
import { describeFile, isEbookFile, isKindleBookFolder, type ByteSource } from '@zeruhur/tsundoku-ebooks';
import { CliError, todayLocal, type Ctx } from './cli.js';
import { statusOption, type ImportHooks } from './import.js';
import { defaultCacheDir } from './meta.js';

/**
 * `tsdku import folder PATH` (SPEC 12.2): reads the metadata of the ebook
 * files where they are, and proposes one `+` line per new book. Files are
 * never copied, moved or changed.
 */

const SKIPPED_FILE = 'import-skipped.json';

/** Ebook files under `root`: its own files and Kindle book folders, or every subfolder with `recursive`. */
export function findEbookFiles(root: string, recursive: boolean): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        // Kindle for PC keeps each book in a `B0XXXXXXXX_EBOK` folder: always look inside those.
        if (recursive || (depth === 0 && isKindleBookFolder(e.name))) walk(p, depth + 1);
      } else if (e.isFile() && isEbookFile(e.name)) out.push(p);
    }
  };
  walk(root, 0);
  return out;
}

/** Files read at the same time: on a cloud drive most of the time is spent waiting for each file. */
const CONCURRENCY = 8;
/** Bytes fetched ahead from the start and from the end of each file. */
const EDGE = 64 * 1024;

interface Prefetched {
  size: number;
  head: Uint8Array;
  tail: Uint8Array;
}

async function readAt(h: FileHandle, offset: number, length: number): Promise<Uint8Array> {
  const buf = new Uint8Array(length);
  let got = 0;
  while (got < length) {
    const { bytesRead } = await h.read(buf, got, length - got, offset + got);
    if (bytesRead === 0) break;
    got += bytesRead;
  }
  return got === length ? buf : buf.subarray(0, got);
}

/** The start and the end of a file, where the ZIP directory, the EPUB package and the MOBI headers usually are. */
async function prefetch(path: string): Promise<Prefetched> {
  const h = await open(path, 'r');
  try {
    const { size } = await h.stat();
    if (size <= 2 * EDGE) {
      const all = await readAt(h, 0, size);
      return { size: all.length, head: all, tail: all };
    }
    const [head, tail] = await Promise.all([readAt(h, 0, EDGE), readAt(h, size - EDGE, EDGE)]);
    return { size, head, tail };
  } finally {
    await h.close();
  }
}

/**
 * Random access to a file: ranges inside the prefetched start or end come
 * from memory, anything else is read from the file. The readers ask only for
 * the parts they need, so a folder on a cloud drive is not downloaded whole.
 */
function withFile<T>(path: string, pre: Prefetched, use: (src: ByteSource) => T): T {
  let fd: number | undefined;
  const { size, head, tail } = pre;
  try {
    return use({
      size,
      read: (offset, length) => {
        const start = Math.max(0, offset);
        const want = Math.max(0, Math.min(length, size - start));
        if (start + want <= head.length) return head.subarray(start, start + want);
        const tailStart = size - tail.length;
        if (start >= tailStart) return tail.subarray(start - tailStart, start - tailStart + want);
        fd ??= openSync(path, 'r');
        const buf = new Uint8Array(want);
        let got = 0;
        while (got < want) {
          const n = readSync(fd, buf, got, want - got, start + got);
          if (n === 0) break;
          got += n;
        }
        return got === want ? buf : buf.subarray(0, got);
      },
    });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function skippedPath(ctx: Ctx): string {
  return join(ctx.io.cacheDir ?? defaultCacheDir(ctx.io.env), SKIPPED_FILE);
}

function readSkipped(ctx: Ctx): Set<string> {
  const p = skippedPath(ctx);
  if (!existsSync(p)) return new Set();
  try {
    const data = JSON.parse(readFileSync(p, 'utf8')) as { files?: unknown };
    return new Set(Array.isArray(data.files) ? data.files.filter((f): f is string => typeof f === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeSkipped(ctx: Ctx, files: Set<string>): void {
  const p = skippedPath(ctx);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify({ files: [...files].sort() }, null, 2) + '\n');
}

function reasonsText(reasons: string[]): string {
  return reasons.length > 0 ? ` (${reasons.join('; ')})` : '';
}

export async function runFolderImport(ctx: Ctx, path: string, hooks: ImportHooks): Promise<number> {
  const root = resolve(ctx.io.cwd, path);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new CliError(`folder not found: ${root}`);
  const status = statusOption(ctx);
  const dryRun = Boolean(ctx.values['dry-run']);
  const includeDoubtful = Boolean(ctx.values['include-doubtful']);

  if (ctx.values['forget-skipped'] && existsSync(skippedPath(ctx))) rmSync(skippedPath(ctx));
  const skipped = readSkipped(ctx);

  const files = findEbookFiles(root, Boolean(ctx.values.recursive));
  const toRead = files.filter((f) => !skipped.has(f));
  const countWords = Boolean(ctx.values['count-words']);
  const describe = async (f: string): Promise<LocalBook> => {
    const source = relative(root, f) || f;
    try {
      const pre = await prefetch(f);
      const fb = withFile(f, pre, (src) => describeFile(f, src, { countWords }));
      const book: LocalBook = { ...fb, source, notes: fb.notes };
      if (ctx.values['date-from-mtime']) book.date = todayLocal(statSync(f).mtime);
      return book;
    } catch (e) {
      // A file that cannot be read (a cloud placeholder, a permission) is reported, not fatal.
      return { source, authors: [], origin: 'none', notes: [`could not read the file: ${(e as Error).message}`] };
    }
  };
  // Several files at a time, results kept in file order.
  const books: LocalBook[] = new Array(toRead.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < toRead.length) {
      const i = next++;
      books[i] = await describe(toRead[i]!);
      done++;
      ctx.io.progress?.(`reading ${done}/${toRead.length}: ${books[i]!.source}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toRead.length) }, worker));
  ctx.io.progress?.('');
  const { state } = hooks.loadState();
  const proposals = planLocalImport(books, state, { importDate: ctx.date, ...(status ? { status } : {}) });
  const fresh = proposals.filter((p): p is Extract<LocalProposal, { kind: 'new' }> => p.kind === 'new');
  const confident = fresh.filter((p) => p.confident);
  const doubtful = fresh.filter((p) => !p.confident);
  const duplicates = proposals.filter((p) => p.kind === 'duplicate');
  const unusable = proposals.filter((p): p is Extract<LocalProposal, { kind: 'unusable' }> => p.kind === 'unusable');
  // In file order, doubtful books only with --include-doubtful.
  const candidates = fresh.filter((p) => p.confident || includeDoubtful);
  const summary = {
    files: files.length,
    confident: confident.length,
    doubtful: doubtful.length,
    known: duplicates.length,
    unusable: unusable.length,
    skippedEarlier: files.length - toRead.length,
  };
  const absolute = (source: string) => resolve(root, source);

  if (ctx.json) {
    let written = false;
    const lines = localImportLines(candidates, ctx.date, state);
    if (!dryRun && lines.length > 0) {
      if (!ctx.values.yes) throw new CliError('use --yes to write with --json, or --dry-run to preview');
      hooks.append(['', ...lines]);
      written = true;
    }
    hooks.out(JSON.stringify({ proposals, summary, lines, written }, null, 2));
    return 0;
  }

  for (const p of confident) hooks.out(`new: ${p.line}${reasonsText(p.reasons)}\n     from ${p.source}`);
  for (const p of doubtful) hooks.out(`doubtful: ${p.line}${reasonsText(p.reasons)}\n     from ${p.source}`);
  for (const p of unusable) hooks.out(`not readable: ${p.source}${reasonsText(p.reasons)}${p.asin ? `; add it by hand with asin:${p.asin}` : ''}`);
  hooks.out(
    `files: ${summary.files}, new: ${summary.confident}, doubtful: ${summary.doubtful}, already in the file: ${summary.known}, not readable: ${summary.unusable}` +
      (summary.skippedEarlier > 0 ? `, skipped earlier: ${summary.skippedEarlier} (--forget-skipped to ask again)` : ''),
  );
  if (doubtful.length > 0 && !includeDoubtful) hooks.out('doubtful books are not written: check them, then use --include-doubtful');

  if (dryRun || candidates.length === 0) {
    if (candidates.length === 0) hooks.out('nothing to add');
    return 0;
  }

  let accepted = candidates;
  if (!ctx.values.yes) {
    if (!ctx.io.prompt) throw new CliError('not written: use --yes to write without a prompt, or --dry-run to preview');
    accepted = [];
    for (const p of candidates) {
      const answer = (await ctx.io.prompt(`${p.line}\n  from ${p.source}\nAdd? [y]es, [n]o, [q]uit: `)).trim().toLowerCase();
      if (answer === 'q' || answer === 'quit') break;
      if (answer === 'y' || answer === 'yes') accepted.push(p);
      else skipped.add(absolute(p.source));
    }
    writeSkipped(ctx, skipped);
  }
  if (accepted.length === 0) {
    hooks.out('not written');
    return 0;
  }
  const lines = localImportLines(accepted, ctx.date, state);
  const { warnings } = hooks.append(['', ...lines]);
  for (const w of warnings) hooks.err(`warning ${w.code}: line ${w.line}: ${w.message}`);
  hooks.out(`appended ${lines.length} lines to ${ctx.file}`);
  return 0;
}
