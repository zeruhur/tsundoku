import { load, parseFilterLine } from '@zeruhur/tsundoku-core';
import { describe, expect, it } from 'vitest';
import {
  coverCreditLine,
  coverSources,
  googleBooks,
  isStrongMatch,
  lookupIsbn,
  marcToIso,
  mergeCandidates,
  NetworkError,
  normalizeTitle,
  openLibrary,
  placeholderCover,
  planEnrich,
  proposalFromChoice,
  searchBooks,
  searchText,
  surname,
  throttle,
  toIsbn13,
  volumeToCandidate,
  withCache,
  withRetry,
  type CachedResponse,
} from '../src/index.js';
import { fixtureFetch, readFixtureText } from './mock.js';

describe('helpers', () => {
  it('maps MARC codes to ISO 639-1', () => {
    expect(marcToIso('/languages/ita')).toBe('it');
    expect(marcToIso('eng')).toBe('en');
    expect(marcToIso('fre')).toBe('fr');
    expect(marcToIso('ger')).toBe('de');
    expect(marcToIso('spa')).toBe('es');
    expect(marcToIso('jpn')).toBe('ja');
    expect(marcToIso('/languages/xxx')).toBeUndefined();
    expect(marcToIso(undefined)).toBeUndefined();
  });
  it('normalizes titles and surnames', () => {
    expect(normalizeTitle('The Salt Cartographer (Tides, #1)')).toBe('the salt cartographer');
    expect(normalizeTitle('Le città  invisibili!')).toBe('le citta invisibili');
    expect(surname('Ursula K. Le Guin')).toBe('guin');
    expect(surname('Le Guin')).toBe('guin');
  });
  it('converts ISBN-10 to ISBN-13', () => {
    expect(toIsbn13('8804668237')).toBe('9788804668237');
    expect(toIsbn13('978-0-441-01359-3')).toBe('9780441013593');
    expect(toIsbn13('123')).toBeUndefined();
  });
});

describe('Open Library (recorded responses)', () => {
  it('byIsbn reads the edition, the author record and the work year', async () => {
    const f = fixtureFetch();
    const [c] = await openLibrary.byIsbn('9780441013593', f);
    expect(c).toEqual({
      provider: 'openlibrary',
      title: 'Dune',
      authors: ['Frank Herbert'],
      year: 1965,
      pages: 528,
      language: 'en',
      isbn13: '9780441013593',
      isbn10: '0441013597',
      coverUrl: 'https://covers.openlibrary.org/b/id/15202648-M.jpg',
      sourceUrl: 'https://openlibrary.org/books/OL23126473M',
    });
    expect(f.calls.map((u) => new URL(u).pathname)).toEqual(['/isbn/9780441013593.json', '/authors/OL79034A.json', '/search.json']);
  });
  it('an edition without languages gives no language; ISBN-10 is kept', async () => {
    const [c] = await openLibrary.byIsbn('9788804668237', fixtureFetch());
    expect(c).toMatchObject({ title: '1984', authors: ['George Orwell'], year: 1949, pages: 321, isbn13: '9788804668237', isbn10: '8804668237' });
    expect(c!.language).toBeUndefined();
  });
  it('a 404 gives no candidate', async () => {
    expect(await openLibrary.byIsbn('9798888888883', fixtureFetch())).toEqual([]);
  });
  it('search: year, median pages, language only for single-language works, no ISBN', async () => {
    const res = await openLibrary.search({ title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin' }, fixtureFetch());
    expect(res).toHaveLength(5);
    expect(res[0]).toEqual({
      provider: 'openlibrary',
      title: 'The Left Hand of Darkness',
      authors: ['Ursula K. Le Guin'],
      year: 1969,
      pages: 304,
      coverUrl: 'https://covers.openlibrary.org/b/id/10618463-M.jpg',
      sourceUrl: 'https://openlibrary.org/works/OL59800W',
    });
    expect(res[1]!.language).toBe('en');
    expect(res.every((c) => c.isbn13 === undefined)).toBe(true);
  });
});

describe('Google Books (recorded responses)', () => {
  it('parses a volume; publishedDate is an uncertain year; thumbnails become https; no pageCount gives no pages', async () => {
    const [c] = await googleBooks().byIsbn('9788804668237', fixtureFetch());
    expect(c).toEqual({
      provider: 'googlebooks',
      title: '1984',
      authors: ['George Orwell'],
      year: 2016,
      yearUncertain: true,
      language: 'it',
      isbn13: '9788804668237',
      isbn10: '8804668237',
      coverUrl: 'https://books.google.com/books/content?id=-BXrDAEACAAJ&printsec=frontcover&img=1&zoom=1&source=gbs_api',
      sourceUrl: 'https://books.google.com/books/about/1984.html?hl=&id=-BXrDAEACAAJ',
    });
  });
  it('reads pages, language and both ISBNs; a key is passed when configured', async () => {
    const f = fixtureFetch();
    const [c] = await googleBooks({ apiKey: 'k1' }).byIsbn('9780441013593', f);
    expect(c).toMatchObject({ title: 'Dune', authors: ['Frank Herbert'], year: 2005, yearUncertain: true, pages: 548, language: 'en', isbn13: '9780441013593', isbn10: '0441013597' });
    expect(f.calls[0]).toContain('&key=k1');
  });
  it('no items gives no candidate', async () => {
    expect(await googleBooks().byIsbn('9798888888883', fixtureFetch())).toEqual([]);
  });
  it('ignores volumes without a title', () => {
    expect(volumeToCandidate({ volumeInfo: {} })).toBeUndefined();
  });
});

describe('lookup by ISBN', () => {
  it('merges field by field with provenance; Open Library wins', async () => {
    const { result, warnings } = await lookupIsbn('8804668237', { fetch: fixtureFetch() });
    expect(warnings).toEqual([]);
    expect(result).toMatchObject({ title: '1984', authors: ['George Orwell'], year: 1949, pages: 321, language: 'it', isbn13: '9788804668237' });
    expect(result!.sources).toEqual({
      title: 'openlibrary',
      authors: 'openlibrary',
      year: 'openlibrary',
      pages: 'openlibrary',
      language: 'googlebooks',
      isbn13: 'openlibrary',
      isbn10: 'openlibrary',
      coverUrl: 'openlibrary',
    });
    expect(result!.yearUncertain).toBeUndefined();
  });
  it('uses the Google Books year only when Open Library has none, marked uncertain', () => {
    const merged = mergeCandidates([
      { provider: 'openlibrary', title: 'T', authors: ['A'], sourceUrl: 'u1' },
      { provider: 'googlebooks', title: 'T', authors: ['A'], year: 2016, yearUncertain: true, sourceUrl: 'u2' },
    ]);
    expect(merged).toMatchObject({ year: 2016, yearUncertain: true, sources: { year: 'googlebooks' } });
  });
  it('returns null when nobody knows the ISBN', async () => {
    expect((await lookupIsbn('9798888888883', { fetch: fixtureFetch() })).result).toBeNull();
  });
  it('a failing provider becomes a warning', async () => {
    const { result, warnings } = await lookupIsbn('9780441013593', { fetch: fixtureFetch({ googleStatus: 429 }) });
    expect(result?.title).toBe('Dune');
    expect(warnings).toEqual(['googlebooks: HTTP 429']);
  });
  it('without network it throws NetworkError', async () => {
    await expect(lookupIsbn('9780441013593', { fetch: fixtureFetch({ offline: true }) })).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('search', () => {
  it('ranks exact title, then author surname, then provider order', async () => {
    const { result } = await searchBooks({ title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin' }, { fetch: fixtureFetch() });
    // Exact titles first (Open Library before Google Books), then the other matches; at most 10.
    expect(result.map((c) => [c.provider, c.title.slice(0, 30), c.isbn13 ?? null])).toEqual([
      ['openlibrary', 'The Left Hand of Darkness', null],
      ['googlebooks', 'The Left Hand of Darkness', '9781473221635'],
      ['googlebooks', 'The Left Hand of Darkness', '9781860491894'],
      ['googlebooks', 'The Left Hand of Darkness', '9781101665398'],
      ['googlebooks', 'The Left Hand Of Darkness', '9781405525275'],
      ['googlebooks', 'The Left Hand of Darkness', '9780441478101'],
      ['googlebooks', 'The Left Hand of Darkness', '9781399638319'],
      ['googlebooks', 'The Left Hand of Darkness', null],
      ['openlibrary', 'Ursula K. Le Guin: Hainish Nov', null],
      ['openlibrary', 'Earthsea & The Left Hand of Da', null],
    ]);
  });
  it('merges candidates with the same ISBN-13', async () => {
    const same = { search: async () => [{ provider: 'googlebooks' as const, title: 'X', authors: ['A'], isbn13: '9780441013593', pages: 10, sourceUrl: 's2' }], byIsbn: async () => [] };
    const first = { search: async () => [{ provider: 'openlibrary' as const, title: 'X', authors: ['A'], isbn13: '9780441013593', sourceUrl: 's1' }], byIsbn: async () => [] };
    const { result } = await searchBooks({ title: 'X' }, { fetch: fixtureFetch(), providers: [{ name: 'openlibrary', ...first }, { name: 'googlebooks', ...same }] });
    expect(result).toEqual([{ provider: 'openlibrary', title: 'X', authors: ['A'], isbn13: '9780441013593', pages: 10, sourceUrl: 's1', sources: { pages: 'googlebooks' } }]);
  });
  it('strong match needs the same normalized title and author surname', () => {
    const c = { provider: 'openlibrary' as const, title: 'Kokoro', authors: ['夏目漱石', 'Yoko Ogihara'], sourceUrl: '' };
    expect(isStrongMatch({ title: 'Kokoro', author: ['Natsume Soseki'] }, c)).toBe(false);
    expect(isStrongMatch({ title: 'Kokoro (Penguin Classics)', author: ['Soseki'] }, { ...c, authors: ['Natsume Soseki'] })).toBe(true);
  });
});

describe('enrich --dry-run on the fixture file (SPEC 9.4)', () => {
  const state = () => load(readFixtureText('enrich.txt'), '2026-12-02');

  it('proposes the expected @ lines and never overwrites existing values', async () => {
    const s = await planEnrich(state(), { fetch: fixtureFetch(), date: '2026-12-02' });
    expect(s.proposals.map((p) => p.line)).toEqual([
      '@ 2026-12-02 dune 528p en year:1965',
      // 300p is kept although Open Library says 321.
      '@ 2026-12-02 orwell it year:1949',
      // Language "en" is kept. ISBN and pages from the first strong match that is an edition (Google Books), the work year from Open Library.
      '@ 2026-12-02 lefthand 311p year:1969 isbn:9781473221635',
      // ISBN unknown to every provider: title search, series removed, strong match.
      '@ 2026-12-02 dune404 605p year:1965',
    ]);
    expect(s.proposals.map((p) => p.match)).toEqual(['isbn', 'isbn', 'strong', 'strong']);
    expect(s.proposals[1]!.values).toEqual([
      { field: 'year', value: 1949, provider: 'openlibrary' },
      { field: 'lang', value: 'it', provider: 'googlebooks' },
    ]);
    expect(s.complete).toBe(1);
  });

  it('lists title-only searches without a strong match as doubtful, with the top 3 candidates', async () => {
    const s = await planEnrich(state(), { fetch: fixtureFetch(), date: '2026-12-02' });
    expect(s.doubtful.map((d) => d.id)).toEqual(['kokoro', 'lefthand2']);
    expect(s.doubtful[0]!.candidates).toHaveLength(3);
    expect(s.notFound.map((n) => [n.id, n.reason])).toEqual([
      ['nothing', 'no search results'],
      ['ghost', 'ISBN not found and no search results'],
    ]);
  });

  it('--only and --filter limit the fields and the books', async () => {
    const s = await planEnrich(state(), { fetch: fixtureFetch(), date: '2026-12-02', fields: ['pages'], filter: parseFilterLine('author:Herbert, author:Orwell')! });
    expect(s.proposals.map((p) => p.line)).toEqual(['@ 2026-12-02 dune 528p', '@ 2026-12-02 dune404 605p']);
    expect(s.notFound).toEqual([]);
  });
});

describe('search text and failure reasons', () => {
  it('searchText drops series in parentheses and search syntax', () => {
    expect(searchText('The Laran Gambit (Darkover)')).toBe('The Laran Gambit');
    expect(searchText('Come il respiro del vento (Italian Edition)')).toBe('Come il respiro del vento');
    expect(searchText('Girls Like Us (Some Girls Do, #2)')).toBe('Girls Like Us');
    expect(searchText('Dune: Messiah [Deluxe] + extras')).toBe('Dune Messiah extras');
    expect(searchText("L'amica geniale")).toBe("L'amica geniale");
  });
  it('a title with a series sends the clean title to both providers', async () => {
    const f = fixtureFetch();
    await searchBooks({ title: 'The Left Hand of Darkness (Hainish Cycle, #4)', author: 'Ursula K. Le Guin' }, { fetch: f });
    expect(f.calls.every((u) => !decodeURIComponent(u).includes('Hainish'))).toBe(true);
  });
  it('not found names the providers that failed', async () => {
    const s = await planEnrich(load(readFixtureText('enrich.txt'), '2026-12-02'), { fetch: fixtureFetch({ googleStatus: 429 }), date: '2026-12-02', filter: parseFilterLine('author:Atall')! });
    expect(s.notFound.map((n) => n.reason)).toEqual([
      'no search results (failed: googlebooks: HTTP 429)',
      'ISBN not found and no search results (failed: googlebooks: HTTP 429)',
    ]);
  });
});

describe('fetch helpers', () => {
  it('throttle runs requests one at a time with a pause between them', async () => {
    const log: string[] = [];
    let open = 0;
    const base = async (u: string) => {
      open++;
      log.push(`start ${u} (${open} open)`);
      await Promise.resolve();
      open--;
      return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
    };
    const t = throttle(base, 1000, async (ms) => void log.push(`sleep ${ms}`));
    await Promise.all([t('a'), t('b'), t('c')]);
    expect(log).toEqual(['start a (1 open)', 'sleep 1000', 'start b (1 open)', 'sleep 1000', 'start c (1 open)']);
  });
  it('withCache serves 200 and 404 answers for 30 days', async () => {
    const store = new Map<string, CachedResponse>();
    const s = { get: async (k: string) => store.get(k), set: async (k: string, v: CachedResponse) => void store.set(k, v) };
    let now = 0;
    const f = fixtureFetch();
    const cached = withCache(f, s, { now: () => now });
    await cached('https://openlibrary.org/isbn/9780441013593.json');
    await cached('https://openlibrary.org/isbn/9798888888883.json');
    const again = await cached('https://openlibrary.org/isbn/9780441013593.json');
    expect(((await again.json()) as { title: string }).title).toBe('Dune');
    expect((await cached('https://openlibrary.org/isbn/9798888888883.json')).status).toBe(404);
    expect(f.calls).toHaveLength(2);
    now = 31 * 24 * 3600 * 1000;
    await cached('https://openlibrary.org/isbn/9780441013593.json');
    expect(f.calls).toHaveLength(3);
  });
});

describe('covers (SPEC 9.5)', () => {
  it('resolves in order: manual, Open Library by ISBN, Google Books thumbnail', () => {
    expect(coverSources({ cover: 'https://example.org/c.jpg', isbn: '8804668237' }, { googleThumbnail: 'http://books.google.com/x' })).toEqual([
      { url: 'https://example.org/c.jpg', credit: 'manual' },
      { url: 'https://covers.openlibrary.org/b/isbn/9788804668237-M.jpg?default=false', credit: 'Open Library' },
      { url: 'https://books.google.com/x', credit: 'Google Books' },
    ]);
    expect(coverSources({})).toEqual([]);
    expect(coverCreditLine('Open Library')).toBe('Cover: Open Library');
    expect(coverCreditLine('manual')).toBeUndefined();
  });
  it('generates an escaped SVG placeholder', () => {
    const svg = placeholderCover('A very long title about <wolves> & men in the north', 'Ann & Bob');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('&lt;wolves&gt;');
    expect(svg).toContain('Ann &amp; Bob');
  });
});

describe('recorded Google Books responses, when present', () => {
  it('every recorded volume parses with title, authors and an identifier', async () => {
    const { existsSync, readdirSync, readFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/googlebooks/recorded');
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const body = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { items?: unknown[] };
      for (const item of body.items ?? []) {
        const c = volumeToCandidate(item);
        expect(c, f).toBeDefined();
        expect(c!.authors.length + (c!.isbn13 ? 1 : 0), f).toBeGreaterThan(0);
      }
    }
  });
});

describe('withRetry', () => {
  const ok = { ok: true, status: 200, json: async () => ({}), text: async () => '' };
  it('retries thrown errors and 5xx with growing waits, then succeeds', async () => {
    const sleeps: number[] = [];
    const seen: string[] = [];
    let n = 0;
    const flaky = async () => {
      n++;
      if (n === 1) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
      if (n === 2) return { ...ok, ok: false, status: 503 };
      return ok;
    };
    const f = withRetry(flaky, { sleep: async (ms) => void sleeps.push(ms), onRetry: (_u, a, r) => void seen.push(`${a} ${r}`) });
    expect((await f('https://x')).status).toBe(200);
    expect(sleeps).toEqual([2000, 5000]);
    expect(seen).toEqual(['1 UND_ERR_CONNECT_TIMEOUT', '2 HTTP 503']);
  });
  it('gives up after the last retry, and never retries a 429', async () => {
    let n = 0;
    const down = async () => {
      n++;
      throw new TypeError('fetch failed');
    };
    await expect(withRetry(down, { sleep: async () => undefined })('https://x')).rejects.toThrow('fetch failed');
    expect(n).toBe(4);
    let m = 0;
    const quota = async () => {
      m++;
      return { ...ok, ok: false, status: 429 };
    };
    expect((await withRetry(quota, { sleep: async () => undefined })('https://x')).status).toBe(429);
    expect(m).toBe(1);
  });
});

describe('enrich: several strong matches and nothing new', () => {
  it('a found book with no value for its missing fields is "no-data", not "not-found"', async () => {
    const s = await planEnrich(load('+ 2026-01-01 [dunex] Frank Herbert | Dune | 600p year:1965 isbn:9798888888883', '2026-12-02'), { fetch: fixtureFetch(), date: '2026-12-02' });
    // Open Library search gives neither ISBN nor a single language for Dune.
    expect(s.proposals).toEqual([]);
    expect(s.notFound).toEqual([]);
    expect(s.noData.map((n) => [n.id, n.missing])).toEqual([['dunex', ['lang']]]);
  });
});

describe('enrich: language only from an edition', () => {
  it('a work-level search result with one language does not set the language', async () => {
    const one = { provider: 'openlibrary' as const, title: 'In Patagonia', authors: ['Bruce Chatwin'], language: 'en', year: 1977, sourceUrl: 'w' };
    const providers = [{ name: 'openlibrary' as const, byIsbn: async () => [], search: async () => [one] }];
    const s = await planEnrich(load('+ 2026-01-01 [patagonia] Bruce Chatwin | In Patagonia | 264p', '2026-12-02'), { fetch: fixtureFetch(), providers, date: '2026-12-02' });
    expect(s.proposals.map((p) => p.line)).toEqual(['@ 2026-12-02 patagonia year:1977']);
    const edition = { ...one, provider: 'googlebooks' as const, language: 'it', isbn13: '9788845900000', year: 2002, yearUncertain: true };
    const s2 = await planEnrich(load('+ 2026-01-01 [patagonia] Bruce Chatwin | In Patagonia | 264p', '2026-12-02'), {
      fetch: fixtureFetch(),
      providers: [{ name: 'openlibrary', byIsbn: async () => [], search: async () => [one, edition] }],
      date: '2026-12-02',
    });
    expect(s2.proposals.map((p) => p.line)).toEqual(['@ 2026-12-02 patagonia it year:1977 isbn:9788845900000']);
  });
});

describe('proposalFromChoice', () => {
  const item = { kind: 'doubtful' as const, id: 'kokoro', title: 'Kokoro', author: ['Natsume Soseki'], missing: ['lang' as const, 'year' as const], candidates: [] };
  it('uses only the missing fields, and the language only from an edition', () => {
    const work = { provider: 'openlibrary' as const, title: 'Kokoro', authors: ['夏目漱石'], year: 1914, language: 'ja', sourceUrl: 'w' };
    expect(proposalFromChoice(item, work, '2026-12-02')?.line).toBe('@ 2026-12-02 kokoro year:1914');
    const edition = { ...work, provider: 'googlebooks' as const, isbn13: '9788800000005', language: 'it' };
    expect(proposalFromChoice(item, edition, '2026-12-02')).toMatchObject({ match: 'chosen', line: '@ 2026-12-02 kokoro it year:1914' });
  });
  it('is null when the record has nothing for the missing fields', () => {
    const bare = { provider: 'openlibrary' as const, title: 'Kokoro', authors: [], language: 'ja', sourceUrl: 'w' };
    expect(proposalFromChoice({ ...item, missing: ['lang'] }, bare, '2026-12-02')).toBeNull();
  });
});
