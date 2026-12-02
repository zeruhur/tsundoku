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
      [['pause', 'dune', '1m'], 'E_INVALID_TRANSITION'],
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
    for (const args of [['finish', 'kokoro', '--rating', '6'], ['pause', 'kokoro'], ['add', 'no title'], ['start'], ['season'], ['path'], ['next', '--mood', 'sleepy'], ['next', '--bogus']]) {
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
    expect(file()).toContain('\n\n; import goodreads 2026-12-02\n+ 2024-03-01 [rinaldi-ponte]');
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
