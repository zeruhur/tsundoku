import { readFileSync } from 'node:fs';
import { parseFilterLine } from '@zeruhur/tsundoku-core';
import { describe, expect, it } from 'vitest';
import { demoSnapshot, type Snapshot } from '../src/data';
import { logEntries } from '../src/log';
import { buildModel, todayLocal } from '../src/model';
import { pileBooks, readingBooks } from '../src/queries';
import { CSP, NAVIGATION_TIMEOUT_MS, serviceWorkerSource } from '../src/sw-source';

const example = (name: string) => readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');
const demo = demoSnapshot({ tsundoku: example('tsundoku.txt'), recipes: example('recipes.txt'), moods: example('moods.txt') }, new Date('2026-12-03T00:00:00Z'));
const model = buildModel(demo, '2026-12-03');

function snap(tsundoku: string, extra: Partial<Snapshot> = {}): Snapshot {
  return { origin: 'demo', fetchedAt: '2026-12-03T00:00:00.000Z', tsundoku, recipes: null, moods: null, ...extra };
}

describe('buildModel', () => {
  it('reads the example files with no problems', () => {
    expect(model.problems).toEqual([]);
    expect(model.recipes).toBeDefined();
    expect(model.moods).toBeDefined();
    expect(model.events.length).toBeGreaterThan(10);
  });

  it('collects diagnostics of every file, with the file name', () => {
    const m = buildModel(snap('> 2026-01-01 nobody\n', { recipes: 'nonsense here\n', moods: '~a <> \n' }), '2026-12-03');
    const files = new Set(m.problems.map((p) => p.file));
    expect(files.has('tsundoku.txt')).toBe(true);
    expect(m.problems.find((p) => p.file === 'tsundoku.txt')?.diagnostic.code).toBe('E_UNKNOWN_ID');
    expect(files.has('recipes.txt')).toBe(true);
    expect(files.has('moods.txt')).toBe(true);
  });

  it('works without recipes.txt and moods.txt', () => {
    const m = buildModel(snap(example('tsundoku.txt')), '2026-12-03');
    expect(m.recipes).toBeUndefined();
    expect(m.moods).toBeUndefined();
    expect(m.problems).toEqual([]);
  });

  it('formats today in local time', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('logEntries', () => {
  const log = logEntries(model.events, model.state);

  it('puts the newest first and undated additions last', () => {
    expect(log[0]).toMatchObject({ date: '2026-12-02', target: { kind: 'list', id: 'le-guin' }, action: 'reordered', title: 'Le Guin reading path' });
    expect(log[log.length - 1]).toMatchObject({ date: null, target: { kind: 'book', id: 'kokoro' }, action: 'added' });
    const dated = log.filter((e) => e.date !== null).map((e) => e.date!);
    expect([...dated].sort().reverse()).toEqual(dated);
  });

  it('describes each kind of event', () => {
    const by = (line: number) => log.find((e) => e.line === line);
    expect(by(15)).toMatchObject({ action: 'finished *4', title: 'Le città invisibili', note: 'first read, a bit cold' });
    expect(by(18)).toMatchObject({ action: 'updated owned' });
    expect(by(21)).toMatchObject({ action: 'abandoned', title: 'Il Mediterraneo' });
    expect(by(22)).toMatchObject({ action: 'paused for 3m' });
    expect(by(23)).toMatchObject({ action: 'back in the pile' });
    expect(by(26)).toMatchObject({ action: 'started', title: 'Dune' });
    expect(by(29)).toMatchObject({ action: 'list created', note: 'Earthsea first, then Hainish' });
    expect(by(30)).toMatchObject({ action: 'added The Left Hand of Darkness, A Wizard of Earthsea' });
  });

  it('describes caught-up readings, removals and list edits', () => {
    const text = [
      '+ 2026-01-01 [serial] A | Serial | 100p wip',
      '+ 2026-01-01 [gone] B | Gone | 100p',
      '> 2026-01-02 serial',
      '= 2026-01-10 serial caught-up',
      '- 2026-01-11 gone',
      '& 2026-01-12 [mylist] List',
      '& 2026-01-12 mylist + serial',
      '& 2026-01-13 mylist - serial',
      '& 2026-01-14 mylist @ New name',
      '& 2026-01-15 mylist x',
      '& 2026-01-16 mylist ^',
    ].join('\n');
    const m = buildModel(snap(text), '2026-12-03');
    expect(m.problems.filter((p) => p.diagnostic.level === 'error')).toEqual([]);
    const actions = logEntries(m.events, m.state).map((e) => e.action);
    expect(actions).toEqual(['reopened', 'archived', 'renamed', 'removed Serial', 'added Serial', 'list created', 'removed', 'caught up', 'started', 'added', 'added']);
  });
});

describe('pileBooks', () => {
  const titles = (q: Parameters<typeof pileBooks>[1]) => pileBooks(model.state, q).map((b) => b.title);

  it('lists available books, newest addition first, undated last', () => {
    expect(titles({})).toEqual(['The Left Hand of Darkness', 'Good Omens', 'Meditations', 'Kokoro']);
    expect(titles({ sort: 'added-asc' })).toEqual(['Kokoro', 'Meditations', 'Good Omens', 'The Left Hand of Darkness']);
  });

  it('sorts by title, author and length', () => {
    expect(titles({ sort: 'title' })).toEqual(['Good Omens', 'Kokoro', 'Meditations', 'The Left Hand of Darkness']);
    expect(titles({ sort: 'author' })).toEqual(['The Left Hand of Darkness', 'Meditations', 'Kokoro', 'Good Omens']);
    expect(titles({ sort: 'pages' })).toEqual(['Kokoro', 'Meditations', 'The Left Hand of Darkness', 'Good Omens']);
  });

  it('searches title and author, any case', () => {
    expect(titles({ text: 'le guin' })).toEqual(['The Left Hand of Darkness']);
    expect(titles({ text: 'OMENS' })).toEqual(['Good Omens']);
  });

  it('applies a recipe filter line', () => {
    expect(titles({ filter: parseFilterLine('#fantasy') })).toEqual(['Good Omens']);
  });
});

describe('readingBooks', () => {
  it('lists books being read with the start of the reading', () => {
    expect(readingBooks(model.state).map((r) => [r.book.id, r.since])).toEqual([['dune', '2026-11-28']]);
  });
});

describe('service worker', () => {
  it('precaches the shell and leaves other origins alone', () => {
    const src = serviceWorkerSource('v1', ['assets/index.js', 'index.html']);
    expect(src).toContain("const CACHE = 'tsundoku-app-v1'");
    expect(src).toContain('["./","assets/index.js","index.html"]');
    expect(src).toContain('if (url.origin !== self.location.origin) return;');
    expect(src).not.toContain('api.github.com');
  });

  it('serves pages from the network first, the cache offline, and installs past the HTTP cache', () => {
    const src = serviceWorkerSource('v1', ['assets/index.js']);
    expect(src).toContain("if (req.mode === 'navigate') {\n    event.respondWith(page(req));");
    expect(src).toContain("fetch(req, { cache: 'no-cache' })");
    expect(src).toContain("await cache.put('./', res.clone());");
    expect(src).toContain("return (await cache.match('./')) || Response.error();");
    expect(src).toContain("new Request(f, { cache: 'reload' })");
    expect(src).toContain(`const TIMEOUT = ${NAVIGATION_TIMEOUT_MS};`);
    // The generated source must be valid JavaScript.
    expect(() => new Function(src)).not.toThrow();
  });

  it('has a strict script policy', () => {
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("object-src 'none'");
    expect(CSP).not.toContain('unsafe-eval');
  });
});
