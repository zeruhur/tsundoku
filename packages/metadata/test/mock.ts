import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FetchLike } from '../src/index.js';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

function respond(status: number, body: string) {
  return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(body) as unknown, text: async () => body };
}
function file(path: string) {
  return respond(200, readFileSync(join(fixtures, path), 'utf8'));
}

/**
 * A fetch that serves the recorded fixtures and never touches the network.
 * Unknown requests throw, so a test fails loudly if the code asks for something unexpected.
 */
export function fixtureFetch(opts: { googleStatus?: number; offline?: boolean } = {}): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (input: string) => {
    calls.push(input);
    if (opts.offline) throw new TypeError('fetch failed');
    const url = new URL(input);
    if (url.hostname === 'openlibrary.org') {
      let m = /^\/isbn\/(\d+)\.json$/.exec(url.pathname);
      if (m) return existsSync(join(fixtures, `openlibrary/isbn-${m[1]}.json`)) ? file(`openlibrary/isbn-${m[1]}.json`) : respond(404, '{"error": "notfound"}');
      m = /^\/(works|authors)\/(\w+)\.json$/.exec(url.pathname);
      if (m) return file(`openlibrary/${m[1]!.slice(0, -1)}-${m[2]}.json`);
      if (url.pathname === '/search.json') {
        const isbn = url.searchParams.get('isbn');
        if (isbn) return file(`openlibrary/search-isbn-${isbn}.json`);
        // Recorded queries, matched exactly on title and author.
        const key = `${url.searchParams.get('title')}|${url.searchParams.get('author')}`;
        const recorded: Record<string, string> = {
          'The Left Hand of Darkness|Ursula K. Le Guin': 'search-lefthand-ursula.json',
          'Left Hand of Darkness|Le Guin': 'search-left-hand-le-guin.json',
          'Kokoro|Natsume Soseki': 'search-kokoro-soseki.json',
          'Zzqx Unfindable Volume|Nobody Atall': 'search-unfindable.json',
          'Dune|Frank Herbert': 'search-dune-herbert.json',
        };
        if (recorded[key]) return file(`openlibrary/${recorded[key]}`);
        if (url.searchParams.get('q') === 'The Left Hand of Darkness') return file('openlibrary/search-q-left-hand.json');
      }
    }
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/books/v1/volumes') {
      if (opts.googleStatus) return respond(opts.googleStatus, '{"error": {"code": 429}}');
      const q = url.searchParams.get('q') ?? '';
      // Recorded responses (scripts/record-fixtures.mjs), matched on the exact query.
      const recorded: Record<string, string> = {
        'isbn:9788804668237': 'isbn-9788804668237.json',
        'isbn:9780441013593': 'isbn-9780441013593.json',
        'intitle:The Left Hand of Darkness inauthor:Ursula K. Le Guin': 'search-lefthand.json',
      };
      if (recorded[q]) return file(`googlebooks/recorded/${recorded[q]}`);
      // Queries that were not recorded: synthetic answers in the same shape.
      if (q === 'The Left Hand of Darkness') return file('googlebooks/search-lefthand.synthetic.json');
      return file('googlebooks/empty.synthetic.json');
    }
    throw new Error(`unexpected request in test: ${input}`);
  }) as FetchLike & { calls: string[] };
  f.calls = calls;
  return f;
}

export function readFixtureText(name: string): string {
  return readFileSync(join(fixtures, name), 'utf8');
}
