import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const bin = resolve(here, '../dist/index.js');
const ASOF = '2026-12-02';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsdku-'));
  copyFileSync(join(root, 'examples/tsundoku.txt'), join(dir, 'tsundoku.txt'));
  copyFileSync(join(root, 'examples/recipes.txt'), join(dir, 'recipes.txt'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function run(args: string[], opts: Partial<Io> = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, {
    stdout: (s) => (stdout += s),
    stderr: (s) => (stderr += s),
    cwd: dir,
    today: ASOF,
    ...opts,
  });
  return { code, stdout, stderr };
}
// Line endings normalized: git may check the fixtures out with CRLF on Windows.
const file = () => readFileSync(join(dir, 'tsundoku.txt'), 'utf8').replace(/\r\n/g, '\n');
const lastLine = () => file().trimEnd().split('\n').at(-1);

describe('end to end with the built binary', () => {
  it('runs add, start, finish, next and check on a temp copy', () => {
    const tsdku = (...args: string[]) => spawnSync(process.execPath, [bin, ...args, '--as-of', ASOF], { cwd: dir, encoding: 'utf8' });
    expect(existsSync(bin)).toBe(true);

    const add = tsdku('add', 'Ursula K. Le Guin | The Dispossessed', '387p', 'en', 'owned', '#scifi', '--json');
    expect(add.status).toBe(0);
    expect(JSON.parse(add.stdout).id).toBe('guin-dispossesse');
    expect(lastLine()).toBe('+ 2026-12-02 [guin-dispossesse] Ursula K. Le Guin | The Dispossessed | 387p en owned #scifi');

    expect(tsdku('start', 'guin-dispossesse').status).toBe(0);
    expect(lastLine()).toBe('> 2026-12-02 guin-dispossesse');

    const fin = tsdku('finish', 'guin-dispossesse', '--rating', '4.5', '--note', 'anarres');
    expect(fin.status).toBe(0);
    expect(lastLine()).toBe('= 2026-12-02 guin-dispossesse *4.5 | anarres');

    const next = tsdku('next', '--json');
    expect(next.status).toBe(0);
    const result = JSON.parse(next.stdout);
    expect(result.queue).toHaveLength(3);
    expect(result.queue.map((q: { id: string }) => q.id)).not.toContain('guin-dispossesse');

    const check = tsdku('check');
    expect(check.status).toBe(0);
    expect(check.stdout).toContain('9 books, 1 list, 0 errors');
  });

  it('check exits 1 on errors', () => {
    writeFileSync(join(dir, 'tsundoku.txt'), file() + '> 2026-12-01 citimv\n');
    const r = spawnSync(process.execPath, [bin, 'check', '--as-of', ASOF], { cwd: dir, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('line 32: error E_UNKNOWN_ID: unknown id "citimv" (did you mean "citinv"?)');
  });
});

describe('check', () => {
  it('reports recipe diagnostics with the file name', async () => {
    writeFileSync(join(dir, 'recipes.txt'), '[rec]\nmode: weighted\ncolor: red\n');
    const r = await run(['check']);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('recipes.txt: line 3: error E_RECIPE_DIRECTIVE');
  });
  it('works without recipes.txt unless it is given explicitly', async () => {
    rmSync(join(dir, 'recipes.txt'));
    expect((await run(['check'])).code).toBe(0);
    expect((await run(['check', '--recipes', 'nope.txt'])).code).toBe(1);
  });
  it('--json', async () => {
    const r = await run(['check', '--json']);
    expect(JSON.parse(r.stdout)).toMatchObject({ errors: 0, warnings: 0, diagnostics: [] });
  });
  it('fails cleanly on a missing file', async () => {
    const r = await run(['check', '--file', 'missing.txt']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('file not found');
  });
});

describe('write commands', () => {
  it('appends canonical lines for every event command', async () => {
    const cases: [string[], string][] = [
      [['start', 'kokoro', '--note', 'at last'], '> 2026-12-02 kokoro | at last'],
      [['abandon', 'kokoro'], 'x 2026-12-02 kokoro'],
      [['pause', 'kokoro', '2w'], '- 2026-12-02 kokoro pause:2w'],
      [['remove', 'kokoro', '--date', '2026-12-03'], '- 2026-12-03 kokoro'],
      [['back', 'kokoro', '--date', '2026-12-04'], '^ 2026-12-04 kokoro'],
      [['set', 'kokoro', '#classic', 'loan:library', 'due:2027-01-10'], '@ 2026-12-02 kokoro loan:library due:2027-01-10 #classic'],
      [['finish', 'meditations', '--rating', '5'], '= 2026-12-02 meditations *5'],
    ];
    for (const [args, line] of cases) {
      const r = await run(args);
      expect(r.stderr).toBe('');
      expect(r.code).toBe(0);
      expect(lastLine()).toBe(line);
    }
    expect((await run(['check'])).code).toBe(0);
  });

  it('refuses lines that would be errors or ignored', async () => {
    const before = file();
    const bad: [string[], string][] = [
      [['start', 'citimv'], 'E_UNKNOWN_ID'],
      [['start', 'dune'], 'W_ALREADY_READING'],
      [['abandon', 'kokoro'], 'W_NO_OPEN_READING'],
      [['back', 'kokoro'], 'W_NOOP'],
      [['remove', 'dune'], 'E_INVALID_TRANSITION'],
      [['add', 'Calvino | Le città invisibili', '--id', 'citinv'], 'E_DUPLICATE_ID'],
    ];
    for (const [args, code] of bad) {
      const r = await run(args);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain(code);
    }
    expect(file()).toBe(before);
  });

  it('rejects bad arguments with exit code 2', async () => {
    for (const args of [['finish', 'kokoro', '--rating', '6'], ['pause', 'kokoro'], ['add', 'no title'], ['start'], ['season'], ['path'], ['next', '--mood', 'Sleepy'], ['next', '--mood', '#scifi'], ['next', '--prefer', 'pages=3'], ['next', '--bogus']]) {
      expect((await run(args)).code).toBe(2);
    }
  });

  it('add derives the id, warns on unknown tokens and suggests --id on collision', async () => {
    const r = await run(['add', 'Calvino | Le città invisibili', '164p', 'shiny', '--note', 'second copy']);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain('W_UNKNOWN_TOKEN');
    expect(lastLine()).toBe('+ 2026-12-02 [calvino-citta] Calvino | Le città invisibili | 164p shiny | second copy');
    const again = await run(['add', 'Calvino | Le città invisibili']);
    expect(again.code).toBe(1);
    expect(again.stderr).toContain('--id');
  });

  it('add creates the file when missing and keeps CRLF files consistent', async () => {
    const r = await run(['add', 'A Writer | A Title', '--file', 'new.txt']);
    expect(r.code).toBe(0);
    expect(readFileSync(join(dir, 'new.txt'), 'utf8')).toBe('+ 2026-12-02 [writer-title] A Writer | A Title\n');
    writeFileSync(join(dir, 'crlf.txt'), '+ [abc] A | B\r\n+ [def] C | D');
    await run(['start', 'abc', '--file', 'crlf.txt']);
    expect(readFileSync(join(dir, 'crlf.txt'), 'utf8')).toBe('+ [abc] A | B\r\n+ [def] C | D\r\n> 2026-12-02 abc\r\n');
  });

  it('write commands other than add need an existing file', async () => {
    const r = await run(['start', 'abc', '--file', 'missing.txt']);
    expect(r.code).toBe(1);
    expect(existsSync(join(dir, 'missing.txt'))).toBe(false);
  });
});

describe('generation commands', () => {
  it('next prints three candidates', async () => {
    const r = await run(['next']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('recipe: default (weighted)');
    expect(r.stdout.match(/^\d\. /gm)).toHaveLength(3);
  });
  it('drawn without a seed prints the seed so the draw can be repeated', async () => {
    const r = await run(['path', '--recipe', 'clear-the-pile', '--json']);
    const first = JSON.parse(r.stdout);
    expect(first.seed).toMatch(/^[0-9a-f]{8}$/);
    const again = JSON.parse((await run(['path', '--recipe', 'clear-the-pile', '--json', '--seed', first.seed])).stdout);
    expect(again.queue).toEqual(first.queue);
  });
  it('season uses history, or asks for the pace when there is none', async () => {
    const r = await run(['season', '3m', '--json']);
    expect(JSON.parse(r.stdout).pace.source).toBe('history');
    const asked: string[] = [];
    const prompted = await run(['season', '1m', '--window', '1w'], { prompt: async (q) => (asked.push(q), '300') });
    expect(asked).toHaveLength(1);
    expect(prompted.stdout).toContain('pace 300 pages/month (given)');
    const empty = await run(['season', '1m', '--window', '1w'], { prompt: async () => '' });
    expect(empty.stdout).toContain('pace 500 pages/month (default, no history)');
    const noTty = await run(['season', '1m', '--window', '1w']);
    expect(noTty.stdout).toContain('default, no history');
  });
  it('path needs a known recipe', async () => {
    expect((await run(['path', '--recipe', 'nope'])).code).toBe(1);
    const r = await run(['path', '--recipe', 'le-guin-path']);
    expect(r.stdout).toContain('lefthand');
  });
  it('mood terms change the order', async () => {
    const r = await run(['next', '--mood', 'escape', '--json']);
    expect(JSON.parse(r.stdout).queue[0].id).toBe('pratchett-good');
  });
});

describe('stats', () => {
  it('prints and returns JSON', async () => {
    const r = await run(['stats']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('pace: 27.3 pages/month');
    const j = JSON.parse((await run(['stats', '--json', '--year', '2026'])).stdout);
    expect(j.years).toEqual([expect.objectContaining({ year: 2026, booksFinished: 1, readingsFinished: 1, booksAbandoned: 1 })]);
  });
});

describe('import goodreads', () => {
  const csv = join(root, 'packages/core/test/fixtures/goodreads.csv');
  it('--dry-run shows the preview and summary without writing', async () => {
    const before = file();
    const r = await run(['import', 'goodreads', csv, '--dry-run']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Preview:');
    expect(r.stdout).toContain('; import goodreads 2026-12-02');
    expect(r.stdout).toContain('rows: 18, added: 13, merged: 3, skipped: 2, doubtful: 1');
    expect(r.stderr).toContain('unknown exclusive shelf "on-hold"');
    expect(file()).toBe(before);
  });
  it('asks before writing, and needs --yes without a terminal', async () => {
    const before = file();
    expect((await run(['import', 'goodreads', csv])).code).toBe(1);
    expect((await run(['import', 'goodreads', csv], { prompt: async () => 'n' })).stdout).toContain('not written');
    expect(file()).toBe(before);
    const r = await run(['import', 'goodreads', csv], { prompt: async () => 'y' });
    expect(r.code).toBe(0);
    expect(file().startsWith(before)).toBe(true);
    expect(file()).toContain('\n\n; import goodreads 2026-12-02\n/ 2026-12-02 tides Tides\n');
    expect(file()).toContain('\n+ 2024-03-01 [rinaldi-ponte]');
    expect((await run(['check'])).code).toBe(0);
    const again = await run(['import', 'goodreads', csv, '--yes']);
    expect(again.stdout).toContain('nothing to add');
  });
  it('--json --yes writes and reports; --shelves maps custom shelves', async () => {
    writeFileSync(join(dir, 'shelves.json'), JSON.stringify({ 'on-hold': 'skip' }));
    const r = await run(['import', 'goodreads', csv, '--json', '--yes', '--shelves', 'shelves.json']);
    const j = JSON.parse(r.stdout);
    expect(j.written).toBe(true);
    expect(j.summary.skippedByShelf).toEqual({ reference: 1, bundle: 1, 'on-hold': 1 });
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ 'on-hold': 'later' }));
    expect((await run(['import', 'goodreads', csv, '--dry-run', '--shelves', 'bad.json'])).code).toBe(1);
  });
  it('usage errors', async () => {
    expect((await run(['import', 'storygraph', 'x.csv'])).code).toBe(2);
    expect((await run(['import', 'goodreads', 'missing.csv'])).code).toBe(1);
  });
});

describe('thematic lists', () => {
  it('list new --from "#scifi" writes the expected two lines', async () => {
    const r = await run(['list', 'new', 'scifi', 'Science fiction', '--from', '#scifi']);
    expect(r.code).toBe(0);
    expect(file().trimEnd().split('\n').slice(-2)).toEqual(['& 2026-12-02 [scifi] Science fiction', '& 2026-12-02 scifi + dune lefthand']);
    expect((await run(['check'])).code).toBe(0);
  });

  it('list new --from-recipe, --note, and an empty starter', async () => {
    const r = await run(['list', 'new', 'guin', 'Le Guin', '--from-recipe', 'le-guin-path', '--note', 'starter']);
    expect(r.code).toBe(0);
    expect(file().trimEnd().split('\n').slice(-2)).toEqual(['& 2026-12-02 [guin] Le Guin | starter', '& 2026-12-02 guin + earthsea lefthand']);
    const empty = await run(['list', 'new', 'nothing', 'Nothing', '--from', '#nope']);
    expect(empty.code).toBe(0);
    expect(empty.stderr).toContain('no book matches');
    expect(lastLine()).toBe('& 2026-12-02 [nothing] Nothing');
    expect((await run(['list', 'new', 'plain', 'Plain list'])).code).toBe(0);
    expect(lastLine()).toBe('& 2026-12-02 [plain] Plain list');
  });

  it('writes every list event and shows progress', async () => {
    const steps: [string[], string][] = [
      [['list', 'new', 'wolves', 'Wolves and men', '--note', 'history, ethology, myth'], '& 2026-12-02 [wolves] Wolves and men | history, ethology, myth'],
      [['list', 'add', 'wolves', 'kokoro', 'dune', 'earthsea'], '& 2026-12-02 wolves + kokoro dune earthsea'],
      [['list', 'remove', 'wolves', 'dune'], '& 2026-12-02 wolves - dune'],
      [['list', 'order', 'wolves', 'earthsea'], '& 2026-12-02 wolves = earthsea'],
      [['list', 'rename', 'wolves', 'Wolves'], '& 2026-12-02 wolves @ Wolves'],
      [['list', 'archive', 'wolves', '--note', 'enough'], '& 2026-12-02 wolves x | enough'],
      [['list', 'reopen', 'wolves'], '& 2026-12-02 wolves ^'],
    ];
    for (const [args, line] of steps) {
      const r = await run(args);
      expect(r.stderr, args.join(' ')).toBe('');
      expect(r.code).toBe(0);
      expect(lastLine()).toBe(line);
    }
    const show = await run(['list', 'show', 'wolves']);
    expect(show.stdout).toContain('wolves: Wolves (open), 1 / 2 done');
    expect(show.stdout).toMatch(/1\. earthsea .*finished 2024-04-20 \*4\.5/);
    expect(show.stdout).toMatch(/2\. kokoro /);
    const all = JSON.parse((await run(['list', '--json'])).stdout);
    expect(all.map((l: { id: string; progress: { label: string } }) => [l.id, l.progress.label])).toEqual([
      ['le-guin', '1 / 2'],
      ['wolves', '1 / 2'],
    ]);
  });

  it('list hides archived lists unless --all', async () => {
    await run(['list', 'archive', 'le-guin']);
    expect((await run(['list'])).stdout).toContain('no open lists');
    expect((await run(['list', '--all'])).stdout).toContain('le-guin  Le Guin reading path  1 / 2 (archived)');
  });

  it('refuses list lines that would be errors or ignored', async () => {
    const before = file();
    const bad: [string[], string][] = [
      [['list', 'add', 'le-guin', 'earthsea'], 'W_LIST_DUPLICATE'],
      [['list', 'remove', 'le-guin', 'dune'], 'W_LIST_NOT_MEMBER'],
      [['list', 'order', 'le-guin', 'dune'], 'W_LIST_NOT_MEMBER'],
      [['list', 'reopen', 'le-guin'], 'W_NOOP'],
      [['list', 'add', 'wolfs', 'dune'], 'E_UNKNOWN_LIST'],
      [['list', 'add', 'le-guin', 'citimv'], 'E_UNKNOWN_ID'],
      [['list', 'new', 'le-guin', 'Again'], 'E_DUPLICATE_LIST'],
    ];
    for (const [args, code] of bad) {
      const r = await run(args);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.stderr).toContain(code);
    }
    expect(file()).toBe(before);
    for (const args of [['list', 'add', 'le-guin'], ['list', 'new', 'x1y', 'A | B'], ['list', 'new', 'abc', 'T', '--from', '#a', '--from-recipe', 'b'], ['list', 'new', 'abc', 'T', '--from', 'pages=3'], ['list', 'bogus', 'abc'], ['list', 'show']]) {
      expect((await run(args)).code, args.join(' ')).toBe(2);
    }
  });

  it('member ops on an archived list are written with a warning', async () => {
    await run(['list', 'archive', 'le-guin']);
    const r = await run(['list', 'add', 'le-guin', 'dune']);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain('W_LIST_ARCHIVED');
  });

  it('--list on next, season and path', async () => {
    const next = JSON.parse((await run(['next', '--list', 'le-guin', '--json'])).stdout);
    expect(next.recipe).toBe('list');
    expect(next.queue.map((q: { id: string }) => q.id)).toEqual(['lefthand']);
    const path = JSON.parse((await run(['path', '--list', 'le-guin', '--json'])).stdout);
    expect(path.queue.map((q: { id: string }) => q.id)).toEqual(['lefthand']);
    const season = JSON.parse((await run(['season', '3m', '--list', 'le-guin', '--recipe', 'clear-the-pile', '--seed', 'x', '--json'])).stdout);
    expect(season.recipe).toBe('clear-the-pile');
    expect(season.queue).toEqual([]);
    expect((await run(['next', '--list', 'nope'])).code).toBe(1);
  });
});

describe('stats v2', () => {
  const fixture = join(root, 'packages/core/test/fixtures/stats.txt');
  it('--json is chart-ready and --month limits the period', async () => {
    const j = JSON.parse((await run(['stats', '--file', fixture, '--as-of', '2026-12-31', '--month', '2026-05', '--json'])).stdout);
    expect(j.v2.monthly).toEqual([{ period: '2026-05', finished: 1, pages: 400, abandoned: 0 }]);
    expect(j.v2.ratingDistribution).toHaveLength(9);
  });
  it('--review prints the year in review', async () => {
    const r = await run(['stats', '--file', fixture, '--as-of', '2026-12-31', '--review', '2026']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('books finished: 3, readings: 3, pages: 900, average rating: 4.75');
    expect(r.stdout).toContain('authors read for the first time: 2');
    const j = JSON.parse((await run(['stats', '--file', fixture, '--as-of', '2026-12-31', '--review', '2025', '--json'])).stdout);
    expect(j.listsCompleted).toEqual([{ list: 'duo', title: 'Duo list', completedOn: '2025-07-05' }]);
  });
  it('rejects bad periods', async () => {
    expect((await run(['stats', '--month', '2026-13'])).code).toBe(2);
    expect((await run(['stats', '--review', '26'])).code).toBe(2);
  });
});

describe('series, words and works in progress (SPEC 10.6)', () => {
  const SERIES = [
    '+ 2026-01-01 [vol1] A | Vol One | 200p owned series:saga/1',
    '+ 2026-01-02 [vol2] A | Vol Two | 200p owned series:saga/2',
    '+ 2026-01-03 [vol3] A | Vol Three | 200p wanted series:saga/3',
    '+ 2026-01-04 [vol4] A | Vol Four | 200p owned series:saga/4',
    '= 2026-02-01 vol1 *4',
    '+ 2026-01-05 [lev] James Corey | Leviathan Wakes (The Expanse, #1) | owned',
    '+ 2026-01-06 [over3] Kugane Maruyama | Overlord, Vol. 3 | owned',
  ];
  const write = (lines: string[]) => writeFileSync(join(dir, 'tsundoku.txt'), lines.join('\n') + '\n');

  it('series lists every series with the next volume', async () => {
    write(SERIES);
    const r = await run(['series']);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('saga  4 volumes, 1 read, next: vol2 (volume 2, available, owned)\n');
    expect(JSON.parse((await run(['series', '--json'])).stdout)[0]).toMatchObject({ id: 'saga', volumes: 4, read: 1, next: { id: 'vol2', number: 2 } });
  });
  it('series show lists the volumes in order with state, status and last reading', async () => {
    write(SERIES);
    const r = await run(['series', 'show', 'saga']);
    expect(r.stdout.split('\n')[0]).toBe('1. vol1  A | Vol One  read, owned  finished 2026-02-01 *4');
    expect(r.stdout.split('\n')[2]).toBe('3. vol3  A | Vol Three  available, wanted  -');
    expect((await run(['series', 'show', 'nope'])).code).toBe(1);
  });
  it('next proposes only volume 2 of the series; season queues 2 and 3 in order', async () => {
    write(SERIES.slice(0, 5));
    expect(JSON.parse((await run(['next', '--json'])).stdout).queue.map((q: { id: string }) => q.id)).toEqual(['vol2']);
    const season = JSON.parse((await run(['season', '1m', '--pace', '400', '--json'])).stdout);
    expect(season.queue.map((q: { id: string }) => q.id)).toEqual(['vol2', 'vol3']);
  });
  it('series detect --dry-run proposes @ lines; --from-volume adds the Vol. N form', async () => {
    write(SERIES);
    const before = file();
    const r = await run(['series', 'detect', '--dry-run']);
    expect(r.stdout).toContain('  @ 2026-12-02 lev series:expanse/1');
    expect(r.stdout).not.toContain('over3');
    expect(r.stdout).toContain('dry run: proposed 1, written 0');
    expect(file()).toBe(before);
    const v = await run(['series', 'detect', '--dry-run', '--from-volume']);
    expect(v.stdout).toContain('  @ 2026-12-02 over3 series:overlord/3');
  });
  it('series detect --yes writes the parenthesized form only', async () => {
    write(SERIES);
    const r = await run(['series', 'detect', '--yes', '--from-volume']);
    expect(r.stdout).toContain('proposed 2, written 1');
    expect(lastLine()).toBe('@ 2026-12-02 lev series:expanse/1');
    expect((await run(['series', 'detect', '--yes'])).stdout).toContain('proposed 0, written 0');
  });
  it('series detect asks on a terminal, and refuses without one', async () => {
    write(SERIES);
    expect((await run(['series', 'detect'])).code).toBe(2);
    const answers = ['n', 'y'];
    const r = await run(['series', 'detect', '--from-volume'], { prompt: async () => answers.shift()! });
    expect(r.stdout).toContain('proposed 2, written 1');
    expect(lastLine()).toBe('@ 2026-12-02 over3 series:overlord/3');
  });
  it('finish --caught-up, set -wip, and the waiting state', async () => {
    write(['+ 2026-01-01 [wolfsong] Some Author | Some Story | 180000w en wip', '> 2026-11-01 wolfsong']);
    expect((await run(['finish', 'wolfsong', '--caught-up', '--note', 'chapter 34'])).code).toBe(0);
    expect(lastLine()).toBe('= 2026-12-02 wolfsong caught-up | chapter 34');
    expect((await run(['finish', 'wolfsong', '--caught-up'])).stderr).toContain('E_INVALID_TRANSITION');
    expect((await run(['abandon', 'wolfsong'])).stderr).toContain('W_NO_OPEN_READING');
    expect(JSON.parse((await run(['next', '--json'])).stdout).queue).toEqual([]);
    expect((await run(['set', 'wolfsong', '-wip'])).code).toBe(0);
    expect(lastLine()).toBe('@ 2026-12-02 wolfsong -wip');
    expect(JSON.parse((await run(['next', '--json'])).stdout).queue[0]).toMatchObject({ id: 'wolfsong', pages: 600 });
  });
  it('set accepts removal tokens that look like options', async () => {
    write(['+ 2026-01-01 [abc] A | T | #x ~dense wip url:https://a.org/1 series:saga/1 cover:https://a.org/c.jpg']);
    const r = await run(['set', 'abc', '-#x', '-~dense', '-cover', '-series', '-url', '-wip', 'owned', '--note', 'clean up']);
    expect(r.code).toBe(0);
    expect(lastLine()).toBe('@ 2026-12-02 abc owned -#x -~dense -cover -series -wip -url | clean up');
  });
  it('finish --caught-up on a book without wip writes with a warning', async () => {
    write(['+ 2026-01-01 [abc] A | T', '> 2026-11-01 abc']);
    const r = await run(['finish', 'abc', '--caught-up']);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain('W_CAUGHT_UP_NOT_WIP');
  });
  it('stats report words', async () => {
    write(['+ 2026-01-01 [abc] A | T | 60000w', '= 2026-11-01 abc']);
    const j = JSON.parse((await run(['stats', '--json'])).stdout);
    expect(j.totals).toMatchObject({ pages: 200, words: 60000 });
    expect((await run(['stats'])).stdout).toContain('words read: 60000');
  });
  it('import goodreads --series-from-volume', async () => {
    const csv = join(dir, 'export.csv');
    writeFileSync(csv, 'Book Id,Title,Author,Exclusive Shelf,Date Added\n1,"Overlord, Vol. 3",Kugane Maruyama,to-read,2024/01/05\n');
    const plain = await run(['import', 'goodreads', csv, '--dry-run']);
    expect(plain.stdout).toContain('Overlord, Vol. 3 | ?');
    const applied = await run(['import', 'goodreads', csv, '--dry-run', '--series-from-volume']);
    expect(applied.stdout).toContain('Kugane Maruyama | Overlord | series:overlord/3 ?');
  });
});

describe('moods (SPEC 11.7)', () => {
  const MOODS = ['pair: light dense', 'pair: cozy tense', '#fantasy => ~cozy ~immersive', '#horror => ~tense', '[evening]', 'prefer: ~cozy short', 'avoid: ~dense'];
  const BOOKS = [
    '+ 2026-01-01 [elf] A | Elves | 100p owned #fantasy',
    '+ 2026-01-02 [ghost] B | Ghosts | 300p owned #horror ~dense',
    '+ 2026-01-03 [both] C | Both | 200p owned #fantasy #horror',
    '+ 2026-01-04 [mine] D | Mine | 200p owned #fantasy ~tense',
  ];
  const write = (books: string[], moods?: string[]) => {
    writeFileSync(join(dir, 'tsundoku.txt'), books.join('\n') + '\n');
    if (moods) writeFileSync(join(dir, 'moods.txt'), moods.join('\n') + '\n');
  };

  it('moods lists the vocabulary with manual and implied counts, pairs and presets', async () => {
    write(BOOKS, MOODS);
    const r = await run(['moods']);
    expect(r.code).toBe(0);
    expect(r.stdout.split('\n')).toEqual([
      '~cozy       0 manual, 1 implied  (opposite ~tense)',
      '~dense      1 manual, 0 implied  (opposite ~light)',
      '~immersive  0 manual, 3 implied',
      '~light      0 manual, 0 implied  (opposite ~dense)',
      '~tense      1 manual, 1 implied  (opposite ~cozy)',
      'pairs: light/dense, cozy/tense',
      'rules: 2',
      'presets:',
      '  evening  prefer ~cozy short; avoid ~dense',
      '',
    ]);
  });
  it('moods book shows each effective mood with its source and the dropped ones', async () => {
    write([...BOOKS, '@ 2026-02-01 elf -~immersive'], MOODS);
    expect((await run(['moods', 'book', 'mine'])).stdout.split('\n')).toEqual([
      'mine  D | Mine',
      '~tense  manual',
      '~immersive  implied by rule at line 3 (#fantasy)',
      '~cozy  dropped: the manual ~tense wins (rule at line 3 (#fantasy))',
      '',
    ]);
    expect((await run(['moods', 'book', 'both'])).stdout).toContain('~cozy  dropped: its opposite is implied too, so the book is neutral (rule at line 3 (#fantasy))');
    expect((await run(['moods', 'book', 'elf'])).stdout).toContain('~immersive  suppressed (rule at line 3 (#fantasy))');
    expect((await run(['moods', 'book', 'nope'])).code).toBe(1);
  });
  it('moods try reports the books a new rule would touch, without writing', async () => {
    write(BOOKS, MOODS);
    const before = file();
    const r = await run(['moods', 'try', '#horror => ~dark ~cozy']);
    expect(r.code).toBe(0);
    expect(r.stdout.split('\n')).toEqual(['rule: #horror => ~dark ~cozy', 'matches 2 books, changes 2', '  ghost  gains ~dark, loses ~tense', '  both  gains ~dark', '']);
    expect(file()).toBe(before);
    expect((await run(['moods', 'try', '~light => ~cozy'])).code).toBe(2);
  });
  it('check validates moods.txt, with the file name before each line', async () => {
    write(BOOKS, [...MOODS, 'pair: cozy grim', '#fantasy => ~tense', '[evening]']);
    const r = await run(['check']);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('moods.txt: line 8: error E_MOODS_PAIR');
    expect(r.stdout).toContain('moods.txt: line 9: warning W_IMPLIED_CONFLICT');
    expect(r.stdout).toContain('moods.txt: line 10: error E_DUPLICATE_PRESET');
    expect(JSON.parse((await run(['check', '--json'])).stdout).moods.diagnostics.map((d: { code: string }) => d.code)).toEqual([
      // line 4: #fantasy and #horror give "both" cozy and tense.
      'W_IMPLIED_CONFLICT',
      'E_MOODS_PAIR',
      'W_IMPLIED_CONFLICT',
      'E_DUPLICATE_PRESET',
    ]);
  });
  it('the example moods.txt passes check on the example file', async () => {
    copyFileSync(join(root, 'examples/moods.txt'), join(dir, 'moods.txt'));
    const r = await run(['check']);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('8 books, 1 list, 0 errors, 0 warnings\n');
  });
  it('--moods PATH reads another file, and a missing explicit file is an error', async () => {
    write(BOOKS);
    writeFileSync(join(dir, 'other.txt'), MOODS.join('\n'));
    expect((await run(['moods', 'book', 'elf', '--moods', 'other.txt'])).stdout).toContain('~cozy  implied by rule at line 3');
    expect((await run(['moods', 'book', 'elf'])).stdout).toBe('elf  A | Elves\nno moods\n');
    expect((await run(['moods', '--moods', 'missing.txt'])).code).toBe(1);
  });
  it('next takes a preset, mood words, --prefer and --avoid', async () => {
    write(BOOKS, MOODS);
    const q = JSON.parse((await run(['next', '--mood', 'evening', '--json'])).stdout).queue;
    expect(q.map((x: { id: string; score: number }) => [x.id, x.score])).toEqual([
      // elf: ~cozy and short; both and mine: short (200 pages). ghost (~dense) is avoided.
      ['elf', 4],
      ['both', 2],
      ['mine', 2],
    ]);
    const p = JSON.parse((await run(['path', '--recipe', 'default', '--prefer', '#horror', '--avoid', '~dense', '--json'])).stdout).queue;
    expect(p.map((x: { id: string; score: number }) => [x.id, x.score])).toEqual([
      ['both', 2],
      ['elf', 1],
      ['ghost', 1],
      ['mine', 1],
    ]);
  });
  it('set writes and removes moods; a reserved mood is refused', async () => {
    write(BOOKS, MOODS);
    expect((await run(['set', 'elf', '-~cozy', '~quiet'])).code).toBe(0);
    expect(lastLine()).toBe('@ 2026-12-02 elf ~quiet -~cozy');
    expect((await run(['moods', 'book', 'elf'])).stdout).toContain('~cozy  suppressed');
    const r = await run(['set', 'elf', '~short']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('W_RESERVED_MOOD');
    expect(lastLine()).toBe('@ 2026-12-02 elf ~quiet -~cozy');
  });
});

describe('planned capacity', () => {
  it('distinguishes an explicit override from a fallback', async () => {
    const historical = await run(['season', '3m', '--pace', '600', '--json']);
    expect(JSON.parse(historical.stdout).pace.source).toBe('history');
    const planned = await run(['season', '3m', '--pace-override', '600', '--reserve', '200', '--json']);
    expect(JSON.parse(planned.stdout)).toMatchObject({targetPages:1600,pace:{source:'override',pagesPerMonth:600}});
    for (const args of [['--pace-override', '0'], ['--pace-override','Infinity'], ['--reserve','1.2']]) {
      expect((await run(['season','3m',...args])).code).toBe(2);
    }
  });
});
