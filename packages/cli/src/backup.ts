import { openSync, closeSync, existsSync, mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodeBackup, encodeBackup, replayLibrary, type LibraryFiles } from '@zeruhur/tsundoku-core';
import { CliError, out, type Ctx } from './cli.js';

function read(path: string, optional = false) {
  if (optional && !existsSync(path)) return null;
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

// Unlink only a file we created, including when a write runs out of space.
function writeNew(path: string, text: string) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, text, 'utf8');
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    unlinkSync(path);
    throw e;
  }
}

function restore(dir: string, files: LibraryFiles) {
  mkdirSync(dir, { mode: 0o700 });
  const created: string[] = [];
  try {
    for (const key of ['tsundoku', 'recipes', 'moods'] as const) {
      if (files[key] === null) continue;
      const path = join(dir, key + '.txt');
      writeNew(path, files[key]);
      created.push(path);
    }
  } catch (e) {
    for (const path of created) unlinkSync(path);
    rmdirSync(dir);
    throw e;
  }
}

export function cmdBackup(ctx: Ctx, command: 'backup' | 'restore', rest: string[]) {
  const dry = Boolean(ctx.values['dry-run']);
  const target = ctx.values.out;
  const saving = command === 'backup';
  if (rest.length !== (saving ? 0 : 1) || (!dry && !target))
    throw new CliError('usage: tsdku backup --out FILE | tsdku restore BACKUP --out NEW_DIR [--dry-run]', 2);
  try {
    const files = saving ? {
      tsundoku: read(ctx.file)!,
      recipes: read(ctx.recipesPath, !ctx.recipesExplicit),
      moods: read(ctx.moodsPath, !ctx.moodsExplicit),
    } : decodeBackup(read(resolve(ctx.io.cwd, rest[0]!))!);
    const { state, events, problems } = replayLibrary(files, ctx.asOf);
    const errors = problems.filter(p => p.diagnostic.level === 'error');
    const summary = { books: state.books.length, lists: state.lists.length, events: events.length,
      warnings: problems.length - errors.length, errors: errors.length, problems, dryRun: dry };
    if (!dry && !errors.length) {
      const path = resolve(ctx.io.cwd, String(target));
      if (saving) writeNew(path, encodeBackup(files));
      else restore(path, files);
    }
    if (ctx.json) out(ctx, JSON.stringify(summary));
    else {
      for (const {file, diagnostic: d} of problems) out(ctx, file + ':' + d.line + ' ' + d.code + ' ' + d.message);
      out(ctx, summary.books + ' books, ' + summary.lists + ' lists, ' + summary.events + ' events, ' +
        summary.warnings + ' warnings, ' + summary.errors + ' errors');
      out(ctx, dry || errors.length ? 'No files written.' : (saving ? 'Backup saved to ' : 'Restored to ') + target);
    }
    return errors.length ? 1 : 0;
  } catch (e) {
    throw new CliError((e as Error).message);
  }
}
