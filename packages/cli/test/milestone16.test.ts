import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load, parseMoods, parseRecipes } from '@zeruhur/tsundoku-core';
import { main, type Io } from '../src/cli.js';

const ASOF = '2026-12-07';
const BASE = [
  '+ 2026-01-01 [sao1] Reki Kawahara | Sword Art Online 1 | 250p series:sao/1 owned',
  '+ 2026-01-01 [sao2] Reki Kawahara | Sword Art Online 2 | 240p series:sao/2 owned',
  '+ 2026-01-01 [gone] Someone | Gone | ?',
  '= 2026-03-01 sao1 *4.5',
  '- 2026-03-02 gone',
  '',
].join('\n');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsdku-16-'));
  writeFileSync(join(dir, 'tsundoku.txt'), BASE, 'utf8');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function run(args: string[], opts: Partial<Io> = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s), cwd: dir, today: ASOF, ...opts });
  return { code, stdout, stderr };
}
const file = () => readFileSync(join(dir, 'tsundoku.txt'), 'utf8');
const lastLine = () => file().trimEnd().split('\n').at(-1);

describe('series names (SPEC 14.1)', () => {
  it('series name writes "/" and the name shows in series and series show', async () => {
    const r = await run(['series', 'name', 'sao', 'Sword', 'Art', 'Online']);
    expect(r.code).toBe(0);
    expect(lastLine()).toBe('/ 2026-12-07 sao Sword Art Online');
    expect((await run(['series'])).stdout).toContain('sao (Sword Art Online)  2 volumes, 1 read');
    expect((await run(['series', 'show', 'sao'])).stdout.split('\n')[0]).toBe('Sword Art Online');
    expect(JSON.parse((await run(['series', '--json'])).stdout)[0]).toMatchObject({ id: 'sao', name: 'Sword Art Online' });
  });

  it('refuses an unknown series, a missing name and " | "', async () => {
    expect((await run(['series', 'name', 'nope', 'Name'])).code).toBe(1);
    expect((await run(['series', 'name', 'sao'])).code).toBe(2);
    expect((await run(['series', 'name', 'sao', 'A | B'])).code).toBe(2);
    expect(file()).toBe(BASE);
  });

  it('series detect writes the name once, before the first volume of a new series', async () => {
    writeFileSync(join(dir, 'tsundoku.txt'), ['+ [lev] James Corey | Leviathan Wakes (The Expanse, #1)', '+ [cal] James Corey | Caliban\'s War (The Expanse, #2)', ''].join('\n'));
    expect((await run(['series', 'detect', '--yes'])).code).toBe(0);
    expect(file().trimEnd().split('\n').slice(2)).toEqual(['/ 2026-12-07 expanse The Expanse', '@ 2026-12-07 lev series:expanse/1', '@ 2026-12-07 cal series:expanse/2']);
  });
});

describe('goals (SPEC 14.2)', () => {
  it('goal YYYY N and Np write "!" lines; goal shows progress', async () => {
    expect((await run(['goal', '2026', '24'])).code).toBe(0);
    expect(lastLine()).toBe('! 2026-12-07 2026 24');
    expect((await run(['goal', '2026', '5000p', '--note', 'a stretch'])).code).toBe(0);
    expect(lastLine()).toBe('! 2026-12-07 2026 5000p | a stretch');
    const show = await run(['goal']);
    expect(show.stdout).toContain('goal 2026: 1 / 24 books (4%), 21 books behind pace');
    expect(show.stdout).toContain('goal 2026: 250 / 5000 pages (5%)');
    const json = JSON.parse((await run(['goal', '2026', '--json'])).stdout);
    expect(json).toMatchObject({ year: 2026, books: { target: 24, done: 1 }, pages: { target: 5000, done: 250 } });
  });

  it('stats shows the goal of the current year, and --json carries it', async () => {
    await run(['goal', '2026', '24']);
    expect((await run(['stats'])).stdout.split('\n')[0]).toContain('goal 2026: 1 / 24 books');
    expect(JSON.parse((await run(['stats', '--json'])).stdout).goal).toMatchObject({ year: 2026 });
    expect(JSON.parse((await run(['stats', '--year', '2025', '--json'])).stdout).goal).toBeNull();
    expect((await run(['stats', '--review', '2026'])).stdout).toContain('goal 2026: 1 / 24 books');
  });

  it('a future year shows only the target; 0 removes; bad input is refused', async () => {
    await run(['goal', '2027', '30']);
    expect((await run(['goal', '2027'])).stdout).toBe('goal 2027: 30 books\n');
    await run(['goal', '2027', '0']);
    expect((await run(['goal', '2027'])).stdout).toBe('no goal for 2027\n');
    expect((await run(['goal', '27', '30'])).code).toBe(2);
    expect((await run(['goal', '2027', 'many'])).code).toBe(2);
  });
});

describe('export (SPEC 14.3)', () => {
  it('json by default, to standard output', async () => {
    const r = await run(['export']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ format: 'tsundoku-export', books: [{ id: 'sao1' }, { id: 'sao2' }, { id: 'gone' }] });
  });

  it('csv and goodreads to a file; removed books never finished are reported', async () => {
    const csv = await run(['export', '--format', 'csv', '--out', 'books.csv']);
    expect(csv.code).toBe(0);
    expect(readFileSync(join(dir, 'books.csv'), 'utf8').split('\r\n')[0]).toMatch(/^id,title,author,state/);
    const gr = await run(['export', '--format', 'goodreads', '--out', 'gr.csv']);
    expect(gr.stderr).toContain('wrote 2 books');
    expect(gr.stderr).toContain('left out (removed, never finished): gone');
    expect(readFileSync(join(dir, 'gr.csv'), 'utf8')).toContain('"Sword Art Online 1 (sao, #1)"');
  });

  it('refuses an unknown format', async () => {
    expect((await run(['export', '--format', 'xml'])).code).toBe(2);
  });
});

describe('init (SPEC 14.4)', () => {
  it('creates the missing files, all valid, and never overwrites', async () => {
    const target = join(dir, 'data');
    const r = await run(['init', 'data']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('created  tsundoku.txt');
    for (const f of ['tsundoku.txt', 'recipes.txt', 'moods.txt', '.gitattributes']) expect(existsSync(join(target, f))).toBe(true);
    expect(load(readFileSync(join(target, 'tsundoku.txt'), 'utf8'), ASOF).diagnostics).toEqual([]);
    expect(readFileSync(join(target, 'tsundoku.txt'), 'utf8')).toContain('created on 2026-12-07');
    expect(parseRecipes(readFileSync(join(target, 'recipes.txt'), 'utf8')).diagnostics).toEqual([]);
    expect(parseMoods(readFileSync(join(target, 'moods.txt'), 'utf8')).diagnostics).toEqual([]);
    expect(readFileSync(join(target, '.gitattributes'), 'utf8')).toBe('tsundoku.txt merge=union\n');
    expect((await run(['check', '--file', 'data/tsundoku.txt', '--recipes', 'data/recipes.txt', '--moods', 'data/moods.txt'])).code).toBe(0);

    writeFileSync(join(target, 'tsundoku.txt'), BASE);
    const again = await run(['init', 'data', '--json']);
    expect(JSON.parse(again.stdout).files).toContainEqual({ file: 'tsundoku.txt', action: 'kept' });
    expect(readFileSync(join(target, 'tsundoku.txt'), 'utf8')).toBe(BASE);
  });

  it('adds the merge line to an existing .gitattributes that lacks it', async () => {
    writeFileSync(join(dir, '.gitattributes'), '* text=auto');
    const r = await run(['init']);
    expect(r.stdout).toContain('updated  .gitattributes');
    expect(r.stdout).toContain('kept     tsundoku.txt (already there)');
    expect(readFileSync(join(dir, '.gitattributes'), 'utf8')).toBe('* text=auto\ntsundoku.txt merge=union\n');
    expect((await run(['init'])).stdout).toContain('kept     .gitattributes');
  });
});

describe('--version', () => {
  it('prints the version given by the entry point', async () => {
    expect((await run(['--version'], { version: '9.9.9' })).stdout).toBe('tsdku 9.9.9\n');
  });
});

describe('series detect with an existing series (issue #14)', () => {
  const FILE = [
    '+ [sanderson-via] Brandon Sanderson | La via dei re | series:cronache/1',
    '+ [sanderson-parole] Brandon Sanderson | Parole di luce | series:cronache/2',
    '+ [martin-trono] George R.R. Martin | Il trono di spade (Le Cronache del Ghiaccio e del Fuoco, #1)',
    '+ [martin-scontro] George R.R. Martin | Lo scontro dei re (Le Cronache del Ghiaccio e del Fuoco, #2)',
    "+ [sanderson-giuro] Brandon Sanderson | Giuramento (Le Cronache Stormlight, #3)",
    '',
  ].join('\n');

  it('gives another author a new id, joins the same author, and says so in the preview', async () => {
    writeFileSync(join(dir, 'tsundoku.txt'), FILE);
    const dry = await run(['series', 'detect', '--dry-run']);
    expect(dry.stdout).toContain('martin-trono (Il trono di spade (Le Cronache del Ghiaccio e del Fuoco, #1)): series cronache-2 volume 1\n');
    expect(dry.stdout).toContain("sanderson-giuro (Giuramento (Le Cronache Stormlight, #3)): series cronache volume 3, joins existing series cronache, 2 volumes");
    expect(file()).toBe(FILE);

    expect((await run(['series', 'detect', '--yes'])).code).toBe(0);
    const added = file().trimEnd().split('\n').slice(5);
    expect(added).toEqual([
      '/ 2026-12-07 cronache-2 Le Cronache del Ghiaccio e del Fuoco',
      '@ 2026-12-07 martin-trono series:cronache-2/1',
      '@ 2026-12-07 martin-scontro series:cronache-2/2',
      "/ 2026-12-07 cronache Le Cronache Stormlight",
      '@ 2026-12-07 sanderson-giuro series:cronache/3',
    ]);
    expect((await run(['check'])).code).toBe(0);
    expect((await run(['check'])).stdout).toContain('0 warnings');
  });
});

describe('list export (SPEC 14.3)', () => {
  const FILE = [
    '+ 2026-01-01 [aaa] Ursula K. Le Guin | A Wizard of Earthsea | owned',
    '+ 2026-01-01 [bbb] Ursula K. Le Guin | The Dispossessed | wanted',
    '= 2026-03-01 aaa *4',
    '& 2026-01-01 [lgx] Le Guin',
    '& 2026-01-01 lgx + aaa bbb',
    '',
  ].join('\n');

  it('Markdown by default to standard output, CSV with --format, to a file with --out; nothing is written to the data', async () => {
    writeFileSync(join(dir, 'tsundoku.txt'), FILE);
    const mdOut = await run(['list', 'export', 'lgx']);
    expect(mdOut.code).toBe(0);
    expect(mdOut.stdout).toContain('# Le Guin\n\n1 / 2 read.\n\n- [x] 1. **A Wizard of Earthsea**, Ursula K. Le Guin: read 2026-03-01, rated 4/5\n- [ ] 2. **The Dispossessed**, Ursula K. Le Guin: to get\n');
    expect((await run(['list', 'export', 'lgx', '--format', 'md'])).stdout).toBe(mdOut.stdout);
    expect((await run(['list', 'export', 'lgx', '--format', 'csv'])).stdout.split('\r\n')[1]).toBe('1,aaa,A Wizard of Earthsea,Ursula K. Le Guin,,,,,"read 2026-03-01, rated 4/5",read,owned,2026-03-01,4,');
    const toFile = await run(['list', 'export', 'lgx', '--out', 'lgx.md']);
    expect(toFile.stderr).toContain('wrote list lgx to');
    expect(readFileSync(join(dir, 'lgx.md'), 'utf8')).toBe(mdOut.stdout);
    expect(file()).toBe(FILE);
  });

  it('refuses an unknown list, a missing id and an unknown format', async () => {
    writeFileSync(join(dir, 'tsundoku.txt'), FILE);
    expect((await run(['list', 'export', 'nope'])).code).toBe(1);
    expect((await run(['list', 'export'])).code).toBe(2);
    expect((await run(['list', 'export', 'lgx', '--format', 'pdf'])).code).toBe(2);
  });
});
