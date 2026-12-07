import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.js';

const ASOF = '2026-12-07';
const BASE = [
  '+ 2020-05-01 [dune] Frank Herbert | Dune | 612p en format:paper',
  '+ 2018-03-01 [dune-k] Frank Herbert | Dune | format:ebook asin:B00B7NPRY8 #classic',
  '+ 2020-01-07 [du2] F. Herbert | Dune: Deluxe Edition',
  '+ 2021-01-01 [calv] Calvino | Le citta invisibli',
  '> 2021-02-01 dune-k',
  '',
].join('\n');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsdku-m-'));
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

describe('rename (SPEC 13.1)', () => {
  it('writes %, with author, title or both', async () => {
    expect((await run(['rename', 'calv', '--title', 'Le città invisibili'])).code).toBe(0);
    expect(lastLine()).toBe('% 2026-12-07 calv | Le città invisibili');
    expect((await run(['rename', 'calv', '--author', 'Italo Calvino', '--note', 'typo'])).code).toBe(0);
    expect(lastLine()).toBe('% 2026-12-07 calv Italo Calvino | | typo');
    const show = await run(['moods', 'book', 'calv']);
    expect(show.code).toBe(0);
  });

  it('needs a known id and something to change', async () => {
    expect((await run(['rename', 'calv'])).code).toBe(2);
    expect((await run(['rename', 'nobody', '--title', 'X'])).code).toBe(1);
  });
});

describe('dupes (SPEC 13.5)', () => {
  it('lists groups with reasons, and --likely only similar ones', async () => {
    const r = await run(['dupes', '--json']);
    expect(r.code).toBe(0);
    const groups = JSON.parse(r.stdout);
    expect(groups[0]).toMatchObject({ ids: ['dune', 'dune-k', 'du2'], confidence: 'likely' });
    const text = await run(['dupes']);
    expect(text.stdout).toContain('tsdku merge dune dune-k');
    const likely = JSON.parse((await run(['dupes', '--likely', '--json'])).stdout);
    expect(likely).toHaveLength(1);
  });
});

describe('merge and distinct (SPEC 13.2, 13.4)', () => {
  it('previews, asks, and writes <', async () => {
    const no = await run(['merge', 'dune', 'dune-k'], { prompt: async () => 'n' });
    expect(no.stdout).toContain('dune-k brings: asin B00B7NPRY8; formats ebook; tags #classic; 1 reading');
    expect(no.stdout).toContain('nothing written');
    expect(lastLine()).toBe('> 2021-02-01 dune-k');
    const yes = await run(['merge', 'dune', 'dune-k', '--yes']);
    expect(yes.code).toBe(0);
    expect(lastLine()).toBe('< 2026-12-07 dune dune-k');
    expect((await run(['merge', 'dune', 'dune-k', '--yes'])).code).toBe(1);
    expect((await run(['merge', 'dune', 'dune-k'])).code).toBe(1);
  });

  it('refuses without a terminal or --yes', async () => {
    expect((await run(['merge', 'dune', 'dune-k'])).code).toBe(2);
  });

  it('writes the kept id for a merged id', async () => {
    await run(['merge', 'dune', 'dune-k', '--yes']);
    expect((await run(['finish', 'dune-k', '--rating', '4'])).code).toBe(0);
    expect(lastLine()).toBe('= 2026-12-07 dune *4');
    await run(['list', 'new', 'arr', 'Arrakis']);
    expect((await run(['list', 'add', 'arr', 'dune-k', 'dune'])).code).toBe(0);
    expect(lastLine()).toBe('& 2026-12-07 arr + dune');
  });

  it('distinct writes the token once', async () => {
    expect((await run(['distinct', 'dune', 'du2'])).code).toBe(0);
    expect(lastLine()).toBe('@ 2026-12-07 dune distinct:du2');
    const again = await run(['distinct', 'du2', 'dune']);
    expect(again.stdout).toContain('already marked');
    const groups = JSON.parse((await run(['dupes', '--json'])).stdout);
    const pairs = groups[0].pairs.map((p: { a: string; b: string }) => `${p.a}|${p.b}`);
    expect(pairs).not.toContain('dune|du2');
    expect(pairs).toContain('dune|dune-k');
  });

  it('-distinct is accepted by set', async () => {
    await run(['distinct', 'dune', 'du2']);
    expect((await run(['set', 'dune', '-distinct:du2'])).code).toBe(0);
    expect(lastLine()).toBe('@ 2026-12-07 dune -distinct:du2');
  });
});

describe('undo (SPEC 13.6)', () => {
  it('removes the last lines after confirmation', async () => {
    await run(['start', 'calv']);
    const r = await run(['undo'], { prompt: async () => 'y' });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('> 2026-12-07 calv');
    expect(file()).toBe(BASE);
    expect((await run(['undo', '2', '--yes'])).code).toBe(0);
    expect(lastLine()).toBe('+ 2020-01-07 [du2] F. Herbert | Dune: Deluxe Edition');
  });

  it('refuses when the rest would have errors, unless --force', async () => {
    writeFileSync(join(dir, 'tsundoku.txt'), '> 2026-01-01 late\n+ 2025-01-01 [late] A | B\n', 'utf8');
    const r = await run(['undo', '--yes']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('E_UNKNOWN_ID');
    expect((await run(['undo', '--yes', '--force'])).code).toBe(0);
    expect(file()).toBe('> 2026-01-01 late\n');
  });

  it('needs a terminal or --yes', async () => {
    expect((await run(['undo'])).code).toBe(2);
    expect(file()).toBe(BASE);
  });
});
