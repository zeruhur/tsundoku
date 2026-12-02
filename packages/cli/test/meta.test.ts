import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixtureFetch } from '../../metadata/test/mock.js';
import { main, type Io } from '../src/cli.js';

const here = dirname(fileURLToPath(import.meta.url));
const enrichFixture = resolve(here, '../../metadata/test/fixtures/enrich.txt');
const ASOF = '2026-12-02';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsdku-meta-'));
  copyFileSync(enrichFixture, join(dir, 'tsundoku.txt'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function run(args: string[], opts: Partial<Io> = {}) {
  let stdout = '';
  let stderr = '';
  const fetch = opts.fetch ?? fixtureFetch();
  const code = await main([...args, '--no-cache', '--delay', '0'], {
    stdout: (s) => (stdout += s),
    stderr: (s) => (stderr += s),
    cwd: dir,
    today: ASOF,
    fetch,
    env: {},
    sleep: async () => undefined,
    ...opts,
  });
  return { code, stdout, stderr };
}
// Line endings normalized: git may check the fixtures out with CRLF on Windows.
const file = () => readFileSync(join(dir, 'tsundoku.txt'), 'utf8').replace(/\r\n/g, '\n');
const lastLine = () => file().trimEnd().split('\n').at(-1);

describe('lookup', () => {
  it('by ISBN prints the merged record with the provider of each value', async () => {
    const r = await run(['lookup', '978-88-04-66823-7']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('title    1984  (openlibrary)');
    expect(r.stdout).toContain('year     1949  (openlibrary)');
    expect(r.stdout).toContain('language it  (googlebooks)');
    expect(r.stdout).toContain('source   https://openlibrary.org/books/OL30370493M  (openlibrary)');
  });
  it('by text lists ranked candidates', async () => {
    const r = await run(['lookup', '--title', 'The Left Hand of Darkness', '--author', 'Ursula K. Le Guin']);
    expect(r.code).toBe(0);
    expect(r.stdout.split('\n')[0]).toBe(' 1. Ursula K. Le Guin | The Left Hand of Darkness (1969, 304p) [openlibrary]');
    expect(r.stdout).toContain('isbn:9781473221635');
  });
  it('unknown ISBN exits 1; no network exits 3', async () => {
    expect((await run(['lookup', '9798888888883'])).code).toBe(1);
    const off = await run(['lookup', '9780441013593'], { fetch: fixtureFetch({ offline: true }) });
    expect(off.code).toBe(3);
    expect(off.stderr).toContain('cannot reach the metadata providers');
  });
  it('retries network errors three times before giving up, and explains a keyless 429', async () => {
    const off = await run(['lookup', '9780441013593'], { fetch: fixtureFetch({ offline: true }) });
    expect(off.code).toBe(3);
    expect(off.stderr.match(/retry \d\/3 for openlibrary\.org/g)).toHaveLength(3);
    expect(off.stderr.match(/retry \d\/3 for www\.googleapis\.com/g)).toHaveLength(3);
    const keyless = await run(['lookup', '9780441013593'], { fetch: fixtureFetch({ googleStatus: 429 }) });
    expect(keyless.stderr).toContain('no API key: run "tsdku config set google-books-key" or set GOOGLE_BOOKS_API_KEY');
    const keyed = await run(['lookup', '9780441013593'], { fetch: fixtureFetch({ googleStatus: 429 }), env: { GOOGLE_BOOKS_API_KEY: 'k' } });
    expect(keyed.stderr).not.toContain('no API key');
  });
  it('a provider error alone is a warning', async () => {
    const r = await run(['lookup', '9780441013593'], { fetch: fixtureFetch({ googleStatus: 429 }) });
    expect(r.code).toBe(0);
    expect(r.stderr).toContain('warning: googlebooks: HTTP 429');
  });
});

describe('add --isbn and --search', () => {
  it('add --isbn writes author, title, pages, language, year and ISBN; given tokens win', async () => {
    const r = await run(['add', '--isbn', '9780441013593', 'owned', '600p', '--id', 'dune2']);
    expect(r.code).toBe(0);
    expect(lastLine()).toBe('+ 2026-12-02 [dune2] Frank Herbert | Dune | 600p en year:1965 owned isbn:9780441013593');
    expect(r.stderr).toContain('source pages: openlibrary');
  });
  it('add --isbn with an unknown ISBN fails without writing', async () => {
    const before = file();
    const r = await run(['add', '--isbn', '9798888888883']);
    expect(r.code).toBe(1);
    expect(file()).toBe(before);
  });
  it('add --search lets the user pick on a terminal, and needs one', async () => {
    const r = await run(['add', '--search', 'The Left Hand of Darkness', '--id', 'lhod'], { prompt: async () => '2' });
    expect(r.code).toBe(0);
    expect(lastLine()).toBe('+ 2026-12-02 [lhod] Ursula K. Le Guin | The Left Hand of Darkness | 300p en year:1987 isbn:9780441478125');
    expect((await run(['add', '--search', 'x'], { fetch: fixtureFetch() })).code).toBe(1);
  });
});

describe('enrich', () => {
  it('--dry-run proposes the expected @ lines and writes nothing', async () => {
    const before = file();
    const r = await run(['enrich', '--dry-run']);
    expect(r.code).toBe(0);
    expect(file()).toBe(before);
    expect(r.stdout).toContain('  @ 2026-12-02 dune 528p en year:1965');
    expect(r.stdout).toContain('  @ 2026-12-02 orwell it year:1949');
    expect(r.stdout).toContain('  @ 2026-12-02 lefthand 311p year:1969 isbn:9781473221635');
    expect(r.stdout).toContain('doubtful: kokoro (Natsume Soseki | Kokoro), no strong match');
    expect(r.stdout).toContain('doubtful: lefthand2 (Le Guin | Left Hand of Darkness), no strong match');
    expect(r.stdout).toContain('  @ 2026-12-02 dune404 605p year:1965');
    expect(r.stdout).toContain('dry run: proposed 4, filled 0, doubtful 2, not found 2, nothing new 0');
  });
  it('--yes writes strong matches; the file then validates', async () => {
    const r = await run(['enrich', '--yes', '--json']);
    const j = JSON.parse(r.stdout);
    expect(j.written).toEqual(['dune', 'orwell', 'lefthand', 'dune404']);
    expect(file().trimEnd().split('\n').slice(-4)).toEqual([
      '@ 2026-12-02 dune 528p en year:1965',
      '@ 2026-12-02 orwell it year:1949',
      '@ 2026-12-02 lefthand 311p year:1969 isbn:9781473221635',
      '@ 2026-12-02 dune404 605p year:1965',
    ]);
    expect((await run(['check'])).code).toBe(0);
    // A second run has nothing left to fill for those books.
    const again = JSON.parse((await run(['enrich', '--dry-run', '--json'])).stdout);
    expect(again.proposals).toEqual([]);
  });
  it('asks one by one: yes, no, skip all', async () => {
    // dune: y, orwell: n, lefthand: s (skip all proposals), kokoro (doubtful): s (skip all doubtful).
    const answers = ['y', 'n', 's', 's'];
    const r = await run(['enrich'], { prompt: async () => answers.shift()! });
    expect(r.code).toBe(0);
    expect(answers).toEqual([]);
    expect(lastLine()).toBe('@ 2026-12-02 dune 528p en year:1965');
    expect(file().match(/^@ /gm)).toHaveLength(1);
  });
  it('lets the user pick a candidate for a doubtful book', async () => {
    // Proposals: s. kokoro: an invalid answer, then 1. lefthand2: n.
    const answers = ['s', 'x', '1', 'n'];
    const asked: string[] = [];
    const r = await run(['enrich'], { prompt: async (q) => (asked.push(q), answers.shift()!) });
    expect(r.code).toBe(0);
    expect(answers).toEqual([]);
    expect(asked.filter((q) => q.startsWith('Pick 1-3'))).toHaveLength(3);
    expect(r.stdout).toContain('doubtful: kokoro (Natsume Soseki | Kokoro), no strong match. Missing: isbn, pages, year, lang. Top candidates:');
    expect(r.stdout).toContain('     https://openlibrary.org/works/OL1174972W');
    expect(r.stdout).toContain('answer with a number from 1 to 3, n or s');
    // Open Library work: pages (median) and work year; no ISBN, no language from a work.
    expect(file().match(/^@ .*/gm)).toEqual(['@ 2026-12-02 kokoro 280p year:1914']);
    expect(r.stdout).toContain('doubtful 2 (1 filled by choice)');
    expect((await run(['check'])).code).toBe(0);
  });
  it('never offers a choice with --yes or --dry-run', async () => {
    const asked: string[] = [];
    await run(['enrich', '--yes'], { prompt: async (q) => (asked.push(q), 'n') });
    await run(['enrich', '--dry-run'], { prompt: async (q) => (asked.push(q), 'n') });
    expect(asked).toEqual([]);
  });
  it('--only and --filter', async () => {
    const r = await run(['enrich', '--dry-run', '--json', '--only', 'year', '--filter', 'author:Orwell']);
    expect(JSON.parse(r.stdout).proposals.map((p: { line: string }) => p.line)).toEqual(['@ 2026-12-02 orwell year:1949']);
  });
  it('needs a terminal, --yes or --dry-run; validates options', async () => {
    expect((await run(['enrich'])).code).toBe(2);
    expect((await run(['enrich', '--dry-run', '--only', 'color'])).code).toBe(2);
    expect((await run(['enrich', '--dry-run', '--filter', 'pages=3'])).code).toBe(2);
  });
});

describe('disk cache and throttling', () => {
  it('caches responses on disk and waits between requests', async () => {
    const cacheDir = join(dir, 'cache');
    const fetch = fixtureFetch();
    const sleeps: number[] = [];
    const go = () =>
      main(['lookup', '9780441013593', '--delay', '2'], {
        stdout: () => undefined,
        stderr: () => undefined,
        cwd: dir,
        today: ASOF,
        fetch,
        env: {},
        cacheDir,
        sleep: async (ms) => void sleeps.push(ms),
      });
    expect(await go()).toBe(0);
    const first = fetch.calls.length;
    expect(first).toBeGreaterThan(1);
    expect(sleeps.every((ms) => ms === 2000)).toBe(true);
    expect(sleeps).toHaveLength(first - 1);
    expect(readdirSync(cacheDir).length).toBe(first);
    expect(await go()).toBe(0);
    expect(fetch.calls.length).toBe(first);
  });
});

describe('config', () => {
  const cfg = () => join(dir, 'config', 'config.json');
  it('set asks for the key, saves it in the config file and never prints it', async () => {
    const r = await run(['config', 'set', 'google-books-key'], { configPath: cfg(), prompt: async () => '  AIzaTESTKEY1234  ' });
    expect(r.code).toBe(0);
    expect(r.stdout).not.toContain('AIzaTESTKEY1234');
    expect(r.stdout).toContain('set (15 characters, ends with ...1234)');
    expect(JSON.parse(readFileSync(cfg(), 'utf8'))).toEqual({ googleBooksApiKey: 'AIzaTESTKEY1234' });
    const show = await run(['config'], { configPath: cfg() });
    expect(show.stdout).toContain(`config file: ${cfg()}`);
    expect(show.stdout).not.toContain('AIzaTESTKEY1234');
  });
  it('the key from the file is sent to Google Books; the environment wins', async () => {
    await run(['config', 'set', 'google-books-key', 'FILEKEY'], { configPath: cfg() });
    const f = fixtureFetch();
    await run(['lookup', '9780441013593'], { configPath: cfg(), fetch: f });
    expect(f.calls.find((u) => u.includes('googleapis'))).toContain('&key=FILEKEY');
    const g = fixtureFetch();
    await run(['lookup', '9780441013593'], { configPath: cfg(), fetch: g, env: { GOOGLE_BOOKS_API_KEY: 'ENVKEY' } });
    expect(g.calls.find((u) => u.includes('googleapis'))).toContain('&key=ENVKEY');
  });
  it('unset removes it; the 429 hint then points to config', async () => {
    await run(['config', 'set', 'google-books-key', 'FILEKEY'], { configPath: cfg() });
    await run(['config', 'unset', 'google-books-key'], { configPath: cfg() });
    expect(JSON.parse(readFileSync(cfg(), 'utf8'))).toEqual({});
    const r = await run(['lookup', '9780441013593'], { configPath: cfg(), fetch: fixtureFetch({ googleStatus: 429 }) });
    expect(r.stderr).toContain('run "tsdku config set google-books-key"');
  });
  it('rejects unknown keys, missing values without a terminal, and spaces', async () => {
    expect((await run(['config', 'set', 'color', 'x'], { configPath: cfg() })).code).toBe(2);
    expect((await run(['config', 'set', 'google-books-key'], { configPath: cfg() })).code).toBe(2);
    expect((await run(['config', 'set', 'google-books-key', 'a b'], { configPath: cfg() })).code).toBe(2);
    expect((await run(['config', 'bogus'], { configPath: cfg() })).code).toBe(2);
  });
});
