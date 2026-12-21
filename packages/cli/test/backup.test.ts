import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { decodeBackup, encodeBackup, exportJson, findRecipe, generate } from '@zeruhur/tsundoku-core';
import { buildModel } from '../../../apps/pwa/src/model';
import { previewLibrary } from '../../../apps/pwa/src/device';
import { undoText } from '../../../apps/pwa/src/writer';

const fixture = fileURLToPath(new URL('./portable', import.meta.url));
const bin = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const asOf = '2026-12-21';
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'portable-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const cli = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, [bin, ...args, '--as-of', asOf], { cwd, encoding: 'utf8' });

it('restores a CLI backup through the PWA with identical replay, queue and source files', () => {
  const file = join(dir, 'archive.json');
  expect(cli(fixture, 'backup', '--out', file).status).toBe(0);
  const files = decodeBackup(readFileSync(file, 'utf8'));
  expect(previewLibrary(files, asOf)).toMatchObject({ books: 5, events: 14, lists: 1, errors: [] });
  const model = buildModel({ ...files, origin: 'device', fetchedAt: '' }, asOf);
  const recipe = findRecipe(model.recipes, 'winter')!;
  const queue = generate(model.state, recipe, { kind: 'next', seed: 'snow' });
  expect(queue.queue.length).toBe(3);
  const last = '@ 2026-01-03 sun #short | last edit';
  expect(undoText(model.text, [last], asOf)).toBe(model.text.slice(0, -last.length - 1));
  const appBackup = join(dir, 'pwa.json');
  writeFileSync(appBackup, encodeBackup(model.snapshot));
  const target = join(dir, 'new');
  expect(cli(dir, 'restore', appBackup, '--out', target, '--dry-run').status).toBe(0);
  expect(existsSync(target)).toBe(false);
  expect(cli(dir, 'restore', appBackup, '--out', target).status).toBe(0);
  for (const name of ['tsundoku.txt', 'recipes.txt', 'moods.txt'])
    expect(readFileSync(join(target, name))).toEqual(readFileSync(join(fixture, name)));
  expect(JSON.parse(cli(target, 'export').stdout)).toEqual(JSON.parse(exportJson(model.state)));
  expect(JSON.parse(cli(target, 'next', '--recipe', 'winter', '--seed', 'snow', '--json').stdout)).toEqual(queue);
  expect(cli(dir, 'restore', appBackup, '--out', target).status).toBe(1);
  expect(cli(fixture, 'backup', '--out', appBackup).status).toBe(1);
});

it('blocks invalid companion data before creating a directory', () => {
  const files = { tsundoku: '', recipes: '[bad]\nmode: typo', moods: null };
  writeFileSync(join(dir, 'bad.json'), encodeBackup(files));
  const result = cli(dir, 'restore', 'bad.json', '--out', 'invalid', '--json');
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).problems[0].file).toBe('recipes.txt');
  expect(existsSync(join(dir, 'invalid'))).toBe(false);
});

it('preserves CRLF, BOM, Unicode and absent versus empty files without copying connection data', () => {
  const files = { tsundoku: '\uFEFF; 🌙\r\n+ [old] B | Étoile', recipes: '', moods: null };
  const input = { ...files, token: 'private', repo: 'private', sha: 'private' };
  const text = encodeBackup(input);
  expect(text).not.toContain('private');
  expect(decodeBackup(text)).toEqual(files);
  for (const override of [{ version: 2 }, { format: 'tsundoku-export' }, { moods: 42 }, { recipes: undefined }, { path: 'other' }])
    expect(() => decodeBackup(JSON.stringify({ ...JSON.parse(text), ...override }))).toThrow();
  expect(() => decodeBackup(text.slice(0,-5))).toThrow();
});
