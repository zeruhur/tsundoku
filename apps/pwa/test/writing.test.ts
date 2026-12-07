import { describe, expect, it } from 'vitest';
import { checkAppend, load } from '@zeruhur/tsundoku-core';
import { actionsFor, addLine, batchSetLines, bookLine, listLine, move, suggestListId, type BookAction } from '../src/actions';
import { findBooks } from '../src/queries';
import { isbnFromBarcode } from '../src/scan';
import { memoryStore } from '../src/db';
import { decodeBase64Utf8, encodeBase64Utf8, GitHubError, type HttpFetch, type RepoConfig } from '../src/github';
import { buildModel } from '../src/model';
import { Outbox, type PendingWrite } from '../src/outbox';
import { appendToRepo, RefusedError, undoOnRepo, undoText, UndoRefusedError } from '../src/writer';
import { WriteHistory, HISTORY_LIMIT } from '../src/history';
import { distinctLine, mergeLine, renameLine } from '../src/actions';

const cfg: RepoConfig = { owner: 'someone', repo: 'tsundoku-data', branch: '', folder: 'data' };
const URL_FILE = 'https://api.github.com/repos/someone/tsundoku-data/contents/data/tsundoku.txt';
const FILE = '+ 2026-01-02 [glass] Mira Vale | The Glass Orchard | 320p owned\n+ 2026-01-03 [salt] Ada Wren | Salt Roads | 210p owned\n';

/**
 * A fake GitHub holding one file. `others` are lines that someone else
 * appends just before each of the first PUTs, to cause conflicts.
 */
function fakeGitHub(initial: string, others: string[][] = []) {
  let text = initial;
  let version = 1;
  const puts: { message: string; sha: string; branch?: string; text: string }[] = [];
  const calls: { method: string; url: string; auth?: string }[] = [];
  const fetch: HttpFetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, ...(init?.headers?.['Authorization'] ? { auth: init.headers['Authorization'] } : {}) });
    if (method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ type: 'file', encoding: 'base64', content: encodeBase64Utf8(text), sha: `v${version}`, size: text.length }), text: async () => text };
    }
    const body = JSON.parse(init!.body!) as { message: string; content: string; sha: string; branch?: string };
    const other = others.shift();
    if (other) {
      text += other.join('\n') + '\n';
      version++;
    }
    puts.push({ message: body.message, sha: body.sha, text: decodeBase64Utf8(body.content), ...(body.branch ? { branch: body.branch } : {}) });
    if (body.sha !== `v${version}`) return { ok: false, status: 409, json: async () => ({ message: 'conflict' }), text: async () => '' };
    text = decodeBase64Utf8(body.content);
    version++;
    return { ok: true, status: 200, json: async () => ({ content: { sha: `v${version}` } }), text: async () => '' };
  };
  return { fetch, puts, calls, text: () => text };
}

describe('base64', () => {
  it('round-trips UTF-8 text', () => {
    const s = 'Città, Straße, 東京, émoji 📚\n'.repeat(5000);
    expect(decodeBase64Utf8(encodeBase64Utf8(s))).toBe(s);
  });
});

describe('appendToRepo', () => {
  it('reads, checks and saves with the same sha', async () => {
    const gh = fakeGitHub(FILE);
    const saved = await appendToRepo({ ...cfg, branch: 'main' }, 'TOKEN', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'Start The Glass Orchard' });
    expect(gh.text()).toBe(`${FILE}> 2026-03-01 glass\n`);
    expect(saved).toEqual({ path: 'data/tsundoku.txt', text: gh.text(), sha: 'v2' });
    expect(gh.puts).toEqual([{ message: 'Start The Glass Orchard', sha: 'v1', branch: 'main', text: gh.text() }]);
    // The branch goes in the body of the PUT, not in its URL.
    expect(gh.calls.find((c) => c.method === 'PUT')!.url).toBe(URL_FILE);
    expect(gh.calls.every((c) => c.auth === 'Bearer TOKEN' && !c.url.includes('TOKEN'))).toBe(true);
  });

  it('reads again and retries on a conflict, keeping the other lines', async () => {
    const gh = fakeGitHub(FILE, [['> 2026-02-20 salt'], ['= 2026-02-28 salt *4']]);
    await appendToRepo(cfg, 't', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'm' });
    expect(gh.text()).toBe(`${FILE}> 2026-02-20 salt\n= 2026-02-28 salt *4\n> 2026-03-01 glass\n`);
    expect(gh.puts.map((p) => p.sha)).toEqual(['v1', 'v2', 'v3']);
  });

  it('gives up after 3 retries', async () => {
    const gh = fakeGitHub(FILE, [['# a'], ['# b'], ['# c'], ['# d'], ['# e']]);
    await expect(appendToRepo(cfg, 't', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'm' })).rejects.toBeInstanceOf(GitHubError);
    expect(gh.puts).toHaveLength(4);
  });

  it('refuses lines that the file on GitHub makes invalid', async () => {
    // Someone started the book from the CLI in the meantime.
    const gh = fakeGitHub(`${FILE}> 2026-02-20 glass\n`);
    const p = appendToRepo(cfg, 't', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'm' });
    await expect(p).rejects.toBeInstanceOf(RefusedError);
    await expect(p).rejects.toThrow(/W_ALREADY_READING/);
    expect(gh.puts).toEqual([]);
  });

  it('keeps CRLF line endings', async () => {
    const gh = fakeGitHub(FILE.replace(/\n/g, '\r\n'));
    await appendToRepo(cfg, 't', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'm' });
    expect(gh.text().endsWith('owned\r\n> 2026-03-01 glass\r\n')).toBe(true);
  });
});

describe('Outbox', () => {
  const ok = (sent: PendingWrite[]) => async (i: PendingWrite) => void sent.push(i);

  it('keeps the queue in the store and sends it in order', async () => {
    const store = memoryStore();
    const box = await Outbox.open(store);
    await box.add(['+ 2026-03-01 [lent] Ada Wren | Lent'], 'Add Lent', new Date(1));
    await box.add(['> 2026-03-01 lent'], 'Start Lent', new Date(2));
    expect((await Outbox.open(store)).lines()).toEqual(['+ 2026-03-01 [lent] Ada Wren | Lent', '> 2026-03-01 lent']);
    const sent: PendingWrite[] = [];
    const r = await box.flush(ok(sent));
    expect(sent.map((i) => i.label)).toEqual(['Add Lent', 'Start Lent']);
    expect(r.stopped).toBeUndefined();
    expect((await Outbox.open(store)).items).toEqual([]);
  });

  it('stops quietly when offline and sends later', async () => {
    const box = await Outbox.open(memoryStore());
    await box.add(['a'], 'A');
    await box.add(['b'], 'B');
    const r = await box.flush(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(r).toEqual({ sent: [], stopped: 'offline' });
    expect(box.items.map((i) => i.error)).toEqual([undefined, undefined]);
    const sent: PendingWrite[] = [];
    await box.flush(ok(sent));
    expect(sent.map((i) => i.label)).toEqual(['A', 'B']);
  });

  it('blocks on a refused write until retried or discarded', async () => {
    const box = await Outbox.open(memoryStore());
    await box.add(['a'], 'A');
    await box.add(['b'], 'B');
    let r = await box.flush(async () => {
      throw new RefusedError([{ line: 3, level: 'warning', code: 'W_ALREADY_READING', message: 'already reading' }]);
    });
    expect(r.stopped).toBe('blocked');
    expect(box.blocked()).toMatchObject({ label: 'A', refused: true, error: 'W_ALREADY_READING: already reading' });
    const sent: PendingWrite[] = [];
    r = await box.flush(ok(sent));
    expect(sent).toEqual([]);
    await box.discard(box.blocked()!.key);
    await box.flush(ok(sent));
    expect(sent.map((i) => i.label)).toEqual(['B']);
  });

  it('marks access problems and retries them on request', async () => {
    const box = await Outbox.open(memoryStore());
    await box.add(['a'], 'A');
    await box.flush(async () => {
      throw new GitHubError('access denied', 403);
    });
    expect(box.blocked()).toMatchObject({ error: 'access denied' });
    expect(box.blocked()!.refused).toBeUndefined();
    const sent: PendingWrite[] = [];
    await box.flush(ok(sent), { retry: true });
    expect(sent.map((i) => i.label)).toEqual(['A']);
  });

  it('treats server errors as a missing connection', async () => {
    const box = await Outbox.open(memoryStore());
    await box.add(['a'], 'A');
    const r = await box.flush(async () => {
      throw new GitHubError('GitHub answered 502', 502);
    });
    expect(r.stopped).toBe('offline');
    expect(box.blocked()).toBeUndefined();
  });
});

describe('model with pending lines', () => {
  it('shows queued writes as if saved', () => {
    const snap = { origin: 'github' as const, fetchedAt: '2026-03-01T10:00:00Z', tsundoku: FILE, recipes: null, moods: null };
    const m = buildModel(snap, '2026-03-02', ['> 2026-03-01 glass']);
    expect(m.state.books.find((b) => b.id === 'glass')!.state).toBe('reading');
    expect(m.text).toBe(`${FILE}> 2026-03-01 glass\n`);
  });
});

describe('line builders', () => {
  it('adds a book in canonical form, with a derived or explicit id', () => {
    const r = addLine({ date: '2026-03-01', author: ' Ada  Wren ', title: 'Lent Book', tokens: '#essay owned 300p it', note: 'from Ana' });
    expect(r).toMatchObject({ ok: true, line: '+ 2026-03-01 [wren-lent] Ada Wren | Lent Book | 300p it owned #essay | from Ana' });
    expect(r.ok && r.event.op === '+' && r.event.id).toBe('wren-lent');
    expect(addLine({ date: '2026-03-01', author: 'Ada Wren', title: 'Lent', id: 'lent' })).toMatchObject({ ok: true, line: '+ 2026-03-01 [lent] Ada Wren | Lent' });
  });

  it('refuses what would break the line', () => {
    expect(addLine({ date: '2026-03-01', author: '', title: 'T' }).ok).toBe(false);
    expect(addLine({ date: '2026-03-01', author: 'A | B', title: 'T' }).ok).toBe(false);
    expect(addLine({ date: '2026-03-01', author: 'A', title: 'T', note: 'one\ntwo' }).ok).toBe(false);
    expect(addLine({ date: '2026-03-01', author: 'A', title: 'T', id: 'X!' }).ok).toBe(false);
  });

  it('writes every book event', () => {
    const line = (a: Parameters<typeof bookLine>[2], note?: string) => {
      const r = bookLine('glass', '2026-03-01', a, note);
      return r.ok ? r.line : r.error;
    };
    expect(line({ kind: 'start' })).toBe('> 2026-03-01 glass');
    expect(line({ kind: 'finish', rating: '4.5' }, 'loved it')).toBe('= 2026-03-01 glass *4.5 | loved it');
    expect(line({ kind: 'finish', caughtUp: true })).toBe('= 2026-03-01 glass caught-up');
    expect(line({ kind: 'finish', rating: '6' })).toMatch(/invalid rating/);
    expect(line({ kind: 'abandon' })).toBe('x 2026-03-01 glass');
    expect(line({ kind: 'pause', duration: '3m' })).toBe('- 2026-03-01 glass pause:3m');
    expect(line({ kind: 'pause', duration: 'soon' })).toMatch(/invalid duration/);
    expect(line({ kind: 'remove' })).toBe('- 2026-03-01 glass');
    expect(line({ kind: 'back' })).toBe('^ 2026-03-01 glass');
    expect(line({ kind: 'set', tokens: '~light -#essay' })).toBe('@ 2026-03-01 glass ~light -#essay');
  });

  it('writes every list event', () => {
    const line = (a: Parameters<typeof listLine>[2], note?: string) => {
      const r = listLine('wolves', '2026-03-01', a, note);
      return r.ok ? r.line : r.error;
    };
    expect(line({ kind: 'new', title: 'Wolves and men' }, 'history')).toBe('& 2026-03-01 [wolves] Wolves and men | history');
    expect(line({ kind: 'add', ids: ['glass', 'salt'] })).toBe('& 2026-03-01 wolves + glass salt');
    expect(line({ kind: 'remove', ids: ['glass'] })).toBe('& 2026-03-01 wolves - glass');
    expect(line({ kind: 'order', ids: ['salt', 'glass'] })).toBe('& 2026-03-01 wolves = salt glass');
    expect(line({ kind: 'rename', title: 'Wolves' })).toBe('& 2026-03-01 wolves @ Wolves');
    expect(line({ kind: 'archive' })).toBe('& 2026-03-01 wolves x');
    expect(line({ kind: 'reopen' })).toBe('& 2026-03-01 wolves ^');
    expect(line({ kind: 'add', ids: [] })).toBe('no books given');
  });

  it('suggests list ids and moves items', () => {
    expect(suggestListId('Wolves and men')).toBe('wolves-and-men');
    expect(suggestListId('Città invisibili e altre storie')).toBe('citta-invisibili');
    expect(suggestListId('Io')).toBe('list-io');
    expect(suggestListId('Wolves', ['wolves', 'wolves-2'])).toBe('wolves-3');
    expect(move(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(move(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
  });
});

describe('actions offered on the book page', () => {
  const SOURCE = [
    '+ 2026-01-01 [pile] A B | In the pile',
    '+ 2026-01-01 [now] A B | Being read',
    '+ 2026-01-01 [web] A B | Web serial | wip',
    '+ 2026-01-01 [done] A B | Done',
    '+ 2026-01-01 [gone] A B | Gone',
    '+ 2026-01-01 [rest] A B | Resting',
    '+ 2026-01-01 [held] A B | Paused while read',
    '> 2026-01-02 now',
    '> 2026-01-02 held',
    '- 2026-01-10 held pause:1y',
    '> 2026-01-02 web',
    '= 2026-01-03 done *4',
    '- 2026-01-03 gone',
    '- 2026-01-03 rest pause:1y',
  ].join('\n');
  const state = load(SOURCE, '2026-02-01');
  const kinds = (id: string) => actionsFor(state.books.find((b) => b.id === id)!).map((a) => a.kind);

  it('follows the transition table', () => {
    expect(kinds('pile')).toEqual(['start', 'finish', 'pause', 'remove', 'set', 'rename']);
    expect(kinds('now')).toEqual(['finish', 'abandon', 'pause', 'set', 'rename']);
    expect(kinds('web')).toEqual(['finish', 'caught-up', 'abandon', 'pause', 'set', 'rename']);
    expect(kinds('held')).toEqual(['start', 'finish', 'abandon', 'pause', 'set', 'rename']);
    expect(actionsFor(state.books.find((b) => b.id === 'held')!)[0]!.label).toBe('Resume');
    expect(kinds('done')).toEqual(['start', 'back', 'set', 'rename']);
    expect(kinds('gone')).toEqual(['start', 'back', 'set', 'rename']);
    expect(kinds('rest')).toEqual(['start', 'finish', 'pause', 'remove', 'set', 'rename']);
    expect(actionsFor(state.books.find((b) => b.id === 'done')!)[0]!.label).toBe('Read again');
  });

  it('offers only lines that the file accepts', () => {
    for (const b of state.books) {
      for (const a of actionsFor(b)) {
        if (a.kind === 'set' || a.kind === 'rename') continue;
        const action: BookAction = a.kind === 'caught-up' ? { kind: 'finish', caughtUp: true } : a.kind === 'pause' ? { kind: 'pause', duration: '1m' } : { kind: a.kind };
        const built = bookLine(b.id, '2026-02-01', action);
        expect(built.ok).toBe(true);
        expect([b.id, a.kind, checkAppend(SOURCE, [built.ok ? built.line : ''], '2026-02-01').problems]).toEqual([b.id, a.kind, []]);
      }
    }
  });
});

describe('isbnFromBarcode', () => {
  it('reads book barcodes only', () => {
    expect(isbnFromBarcode('9780306406157')).toBe('9780306406157');
    expect(isbnFromBarcode('9791032305690')).toBe('9791032305690');
    // With a 5-digit price add-on.
    expect(isbnFromBarcode('978030640615751299')).toBe('9780306406157');
    expect(isbnFromBarcode('9780306406158')).toBeNull(); // bad check digit
    expect(isbnFromBarcode('4006381333931')).toBeNull(); // not a book
    expect(isbnFromBarcode('030640615X')).toBeNull();
  });
});

describe('batch edits and the Library', () => {
  const SOURCE = [
    '+ 2026-01-01 [one] A B | One | #fantasy ~cozy',
    '+ 2026-01-02 [two] A B | Two | format:ebook',
    '+ 2026-01-03 [three] C D | Three',
    '= 2026-02-01 one *4',
    '= 2026-03-01 two *5',
    '> 2026-03-02 three',
  ].join('\n');
  const state = load(SOURCE, '2026-04-01');

  it('writes one @ line per book, leaving out what would not change', () => {
    const r = batchSetLines(state.books, '2026-04-01', '#fantasy ~cozy');
    expect(r).toEqual({
      ok: true,
      lines: ['@ 2026-04-01 two #fantasy ~cozy', '@ 2026-04-01 three #fantasy ~cozy'],
      unchanged: ['one'],
    });
    if (r.ok) expect(checkAppend(SOURCE, r.lines, '2026-04-01').problems).toEqual([]);
  });

  it('leaves out a format a book already has', () => {
    expect(batchSetLines(state.books, '2026-04-01', 'format:ebook')).toEqual({ ok: true, lines: ['@ 2026-04-01 one format:ebook', '@ 2026-04-01 three format:ebook'], unchanged: ['two'] });
  });

  it('removes tags only where they are', () => {
    expect(batchSetLines(state.books, '2026-04-01', '-#fantasy')).toEqual({ ok: true, lines: ['@ 2026-04-01 one -#fantasy'], unchanged: ['two', 'three'] });
  });

  it('refuses unknown and per-book tokens', () => {
    expect(batchSetLines(state.books, '2026-04-01', 'fantasy')).toEqual({ ok: false, error: '"fantasy" is not a token' });
    expect(batchSetLines(state.books, '2026-04-01', '#x isbn:9780306406157').ok).toBe(false);
    expect(batchSetLines(state.books, '2026-04-01', '#x series:abc/1').ok).toBe(false);
    expect(batchSetLines(state.books, '2026-04-01', '  ').ok).toBe(false);
  });

  it('lists read books, last read first, or by rating', () => {
    expect(findBooks(state, 'finished', { sort: 'finished-desc' }).map((b) => b.id)).toEqual(['two', 'one']);
    expect(findBooks(state, 'finished', { sort: 'rating-desc' }).map((b) => b.id)).toEqual(['two', 'one']);
    expect(findBooks(state, 'all', { sort: 'title' }).map((b) => b.id)).toEqual(['one', 'three', 'two']);
    expect(findBooks(state, 'reading').map((b) => b.id)).toEqual(['three']);
  });
});

describe('data maintenance lines (SPEC 13.7, 13.8)', () => {
  it('builds %, < and distinct lines', () => {
    expect(renameLine('glass', '2026-03-01', '', 'The Glass Orchards')).toMatchObject({ ok: true, line: '% 2026-03-01 glass | The Glass Orchards' });
    expect(renameLine('glass', '2026-03-01', 'Mira Vale & Ada Wren', '', 'co-author')).toMatchObject({ ok: true, line: '% 2026-03-01 glass Mira Vale & Ada Wren | | co-author' });
    expect(renameLine('glass', '2026-03-01', ' ', '').ok).toBe(false);
    expect(renameLine('glass', '2026-03-01', 'A | B', '').ok).toBe(false);
    expect(mergeLine('glass', 'salt', '2026-03-01')).toMatchObject({ ok: true, line: '< 2026-03-01 glass salt' });
    expect(mergeLine('glass', 'glass', '2026-03-01').ok).toBe(false);
    expect(distinctLine('glass', 'salt', '2026-03-01')).toMatchObject({ ok: true, line: '@ 2026-03-01 glass distinct:salt' });
    expect(checkAppend(FILE, ['< 2026-03-01 glass salt'], '2026-03-01').problems).toEqual([]);
  });

  it('refuses distinct in a batch edit, as a per-book token', () => {
    const state = load(FILE, '2026-03-01');
    expect(batchSetLines(state.books, '2026-03-01', 'distinct:salt').ok).toBe(false);
  });
});

describe('write history (SPEC 13.6)', () => {
  it('keeps the last writes in the store, marks them saved, and forgets the oldest', async () => {
    const store = memoryStore();
    const h = await WriteHistory.open(store);
    for (let i = 0; i < HISTORY_LIMIT + 2; i++) await h.record({ key: `k${i}`, lines: [`> 2026-03-01 b${i}`], label: `w${i}`, createdAt: '' });
    expect(h.items).toHaveLength(HISTORY_LIMIT);
    expect(h.items[0]!.key).toBe('k2');
    await h.markSaved('k21');
    expect(h.last()).toMatchObject({ key: 'k21', saved: true });
    const again = await WriteHistory.open(store);
    expect(again.last()).toMatchObject({ key: 'k21', saved: true });
    await again.remove('k21');
    expect(again.last()!.key).toBe('k20');
  });
});

describe('undo on GitHub (SPEC 13.6)', () => {
  it('removes the lines with one commit when they are still the last lines', async () => {
    const gh = fakeGitHub(`${FILE}> 2026-03-01 glass\n`);
    const saved = await undoOnRepo(cfg, 'TOKEN', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-01', message: 'Undo: Start The Glass Orchard' });
    expect(gh.text()).toBe(FILE);
    expect(saved.text).toBe(FILE);
    expect(gh.puts.map((p) => p.message)).toEqual(['Undo: Start The Glass Orchard']);
  });

  it('refuses when the file changed after the write', async () => {
    const gh = fakeGitHub(`${FILE}> 2026-03-01 glass\n> 2026-03-02 salt\n`);
    await expect(undoOnRepo(cfg, 'TOKEN', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-02', message: 'Undo' })).rejects.toBeInstanceOf(UndoRefusedError);
    expect(gh.puts).toEqual([]);
  });

  it('retries on a conflict and refuses if the other write landed after ours', async () => {
    const gh = fakeGitHub(`${FILE}> 2026-03-01 glass\n`, [['> 2026-03-02 salt']]);
    await expect(undoOnRepo(cfg, 'TOKEN', ['> 2026-03-01 glass'], { fetch: gh.fetch, asOf: '2026-03-02', message: 'Undo' })).rejects.toBeInstanceOf(UndoRefusedError);
    expect(gh.text()).toBe(`${FILE}> 2026-03-01 glass\n> 2026-03-02 salt\n`);
  });

  it('refuses when the rest of the file would break', () => {
    expect(() => undoText('> 2026-03-01 late\n+ 2026-01-01 [late] A | B\n', ['+ 2026-01-01 [late] A | B'], '2026-03-01')).toThrow(UndoRefusedError);
  });
});

describe('goal lines (SPEC 14.2)', () => {
  it('writes only what changes; an empty field removes the goal', async () => {
    const { goalLines } = await import('../src/actions');
    expect(goalLines(2027, '2026-12-07', undefined, '52', '')).toEqual({ ok: true, lines: ['! 2026-12-07 2027 52'] });
    expect(goalLines(2027, '2026-12-07', { year: 2027, books: 52 }, '52', '15000')).toEqual({ ok: true, lines: ['! 2026-12-07 2027 15000p'] });
    expect(goalLines(2027, '2026-12-07', { year: 2027, books: 52, pages: 100 }, '', '100')).toEqual({ ok: true, lines: ['! 2026-12-07 2027 0'] });
    expect(goalLines(2027, '2026-12-07', { year: 2027, books: 52 }, '52', '')).toEqual({ ok: true, lines: [] });
    expect(goalLines(2027, '2026-12-07', undefined, '5.5', '')).toEqual({ ok: false, error: 'the books goal must be a whole number' });
  });
});

describe('log of series names and goals (SPEC 14)', () => {
  it('describes "/" and "!" lines', async () => {
    const { logEntries } = await import('../src/log');
    const text = ['+ [sao1] Kawahara | SAO 1 | series:sao/1', '/ 2026-12-07 sao Sword Art Online', '! 2026-12-07 2027 52', '! 2026-12-07 2027 0p'].join('\n');
    const { parse } = await import('@zeruhur/tsundoku-core');
    const entries = logEntries(parse(text).events, load(text, '2026-12-07'));
    expect(entries.map((e) => [e.target.kind, e.title, e.action])).toEqual(
      expect.arrayContaining([
        ['series', 'Sword Art Online', 'named series sao'],
        ['goal', '2027', 'goal of 52 books'],
        ['goal', '2027', 'no pages goal'],
      ]),
    );
  });
});
