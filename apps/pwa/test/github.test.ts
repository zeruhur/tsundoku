import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/db';
import { cachedSnapshot, forgetSnapshot, loadFromGitHub } from '../src/data';
import { contentsUrl, decodeBase64Utf8, GitHubError, readDataFiles, readRepoFile, repoPath, type HttpFetch, type RepoConfig } from '../src/github';
import { githubTokenCreateUrl, loadRepoConfig, loadToken, parseRepoInput, saveRepoConfig, saveToken, type KeyValueStorage } from '../src/settings';

const cfg: RepoConfig = { owner: 'someone', repo: 'tsundoku-data', branch: '', folder: '' };

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const s = btoa(bin);
  // The Contents API wraps base64 at 60 characters.
  return s.replace(/(.{60})/g, '$1\n');
}

type Route = { status: number; body?: unknown; text?: string };

/** A fetch that answers from a table of URLs and records every call. */
function fakeFetch(routes: Record<string, Route | ((init?: { headers?: Record<string, string> }) => Route)>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: HttpFetch = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const r = routes[url];
    const route = typeof r === 'function' ? r(init) : (r ?? { status: 404, body: { message: 'Not Found' } });
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      json: async () => route.body,
      text: async () => route.text ?? JSON.stringify(route.body),
    };
  };
  return { fetch, calls };
}

const API = 'https://api.github.com/repos/someone/tsundoku-data';
const file = (text: string, sha = 'abc') => ({ status: 200, body: { type: 'file', encoding: 'base64', content: b64(text), sha, size: text.length } });

describe('paths and URLs', () => {
  it('joins the folder without extra slashes', () => {
    expect(repoPath(cfg, 'tsundoku.txt')).toBe('tsundoku.txt');
    expect(repoPath({ ...cfg, folder: '/data/books/' }, 'tsundoku.txt')).toBe('data/books/tsundoku.txt');
  });

  it('adds the branch as ref and encodes path segments', () => {
    expect(contentsUrl({ ...cfg, branch: 'main' }, 'my data/tsundoku.txt')).toBe(`${API}/contents/my%20data/tsundoku.txt?ref=main`);
    expect(contentsUrl(cfg, 'tsundoku.txt')).toBe(`${API}/contents/tsundoku.txt`);
  });
});

describe('decodeBase64Utf8', () => {
  it('decodes UTF-8 text wrapped on several lines', () => {
    const text = 'Le città invisibili | Natsume Sōseki | 心\n'.repeat(5);
    expect(decodeBase64Utf8(b64(text))).toBe(text);
  });
});

describe('readRepoFile', () => {
  it('sends the token only in the Authorization header', async () => {
    const { fetch, calls } = fakeFetch({ [`${API}/contents/tsundoku.txt`]: file('+ [a] A | B\n', 'sha1') });
    const f = await readRepoFile(cfg, 'secret-token', 'tsundoku.txt', fetch);
    expect(f).toEqual({ path: 'tsundoku.txt', text: '+ [a] A | B\n', sha: 'sha1' });
    expect(calls[0]!.headers['Authorization']).toBe('Bearer secret-token');
    expect(calls[0]!.url).not.toContain('secret-token');
  });

  it('sends no Authorization header without a token', async () => {
    const { fetch, calls } = fakeFetch({ [`${API}/contents/tsundoku.txt`]: file('') });
    await readRepoFile(cfg, '', 'tsundoku.txt', fetch);
    expect(calls[0]!.headers['Authorization']).toBeUndefined();
  });

  it('returns null for a missing file', async () => {
    const { fetch } = fakeFetch({});
    expect(await readRepoFile(cfg, 't', 'moods.txt', fetch)).toBeNull();
  });

  it('throws GitHubError with the status on 401 and 403', async () => {
    for (const status of [401, 403]) {
      const { fetch } = fakeFetch({ [`${API}/contents/tsundoku.txt`]: { status } });
      const err = await readRepoFile(cfg, 'secret-token', 'tsundoku.txt', fetch).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GitHubError);
      expect((err as GitHubError).status).toBe(status);
      expect((err as GitHubError).message).not.toContain('secret-token');
    }
  });

  it('refuses a directory', async () => {
    const { fetch } = fakeFetch({ [`${API}/contents/tsundoku.txt`]: { status: 200, body: [{ type: 'file' }] } });
    await expect(readRepoFile(cfg, 't', 'tsundoku.txt', fetch)).rejects.toBeInstanceOf(GitHubError);
  });

  it('asks for the raw text when a large file comes without content', async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/contents/tsundoku.txt`]: (init) =>
        init?.headers?.['Accept'] === 'application/vnd.github.raw+json'
          ? { status: 200, text: 'big file\n' }
          : { status: 200, body: { type: 'file', encoding: 'none', content: '', sha: 'big', size: 2_000_000 } },
    });
    expect(await readRepoFile(cfg, 't', 'tsundoku.txt', fetch)).toEqual({ path: 'tsundoku.txt', text: 'big file\n', sha: 'big' });
    expect(calls).toHaveLength(2);
  });
});

describe('readDataFiles and snapshots', () => {
  const routes = {
    [API]: { status: 200, body: { full_name: 'someone/tsundoku-data' } },
    [`${API}/contents/tsundoku.txt`]: file('+ [a] Author | Title\n', 'sha-t'),
    [`${API}/contents/recipes.txt`]: file('recipe quick\n'),
  };

  it('reads tsundoku.txt and the optional files', async () => {
    const { fetch } = fakeFetch(routes);
    const files = await readDataFiles(cfg, 't', fetch);
    expect(files.tsundoku.text).toBe('+ [a] Author | Title\n');
    expect(files.recipes?.text).toBe('recipe quick\n');
    expect(files.moods).toBeNull();
  });

  it('fails when tsundoku.txt is missing', async () => {
    const { fetch } = fakeFetch({ [API]: routes[API]! });
    await expect(readDataFiles(cfg, 't', fetch)).rejects.toMatchObject({ status: 404 });
  });

  it('tells a missing repository from a missing file', async () => {
    const { fetch } = fakeFetch({});
    await expect(readDataFiles(cfg, 't', fetch)).rejects.toThrow(/repository or branch not found/);
  });

  it('keeps the last snapshot for offline use, without the token', async () => {
    const { fetch } = fakeFetch(routes);
    const store = memoryStore();
    const snap = await loadFromGitHub(cfg, 'secret-token', fetch, store, new Date('2026-12-03T10:00:00Z'));
    expect(snap).toEqual({
      origin: 'github',
      repo: 'someone/tsundoku-data',
      branch: cfg.branch, folder: cfg.folder,
      fetchedAt: '2026-12-03T10:00:00.000Z',
      tsundoku: '+ [a] Author | Title\n',
      recipes: 'recipe quick\n',
      moods: null,
      sha: 'sha-t',
    });
    expect(await cachedSnapshot(store)).toEqual(snap);
    expect(JSON.stringify(snap)).not.toContain('secret-token');
    await forgetSnapshot(store);
    expect(await cachedSnapshot(store)).toBeUndefined();
  });

  it('keeps the old snapshot when a read fails', async () => {
    const store = memoryStore();
    await loadFromGitHub(cfg, 't', fakeFetch(routes).fetch, store);
    await expect(loadFromGitHub(cfg, 't', fakeFetch({}).fetch, store)).rejects.toBeInstanceOf(GitHubError);
    expect((await cachedSnapshot(store))?.sha).toBe('sha-t');
  });
});

describe('settings', () => {
  function mapStorage(): KeyValueStorage & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  }

  it('parses owner/repo and GitHub URLs', () => {
    expect(parseRepoInput('someone/tsundoku-data')).toEqual({ owner: 'someone', repo: 'tsundoku-data', branch: '', folder: '' });
    expect(parseRepoInput(' https://github.com/someone/tsundoku-data.git ', 'main', 'data')).toEqual({
      owner: 'someone',
      repo: 'tsundoku-data',
      branch: 'main',
      folder: 'data',
    });
    expect(parseRepoInput('https://github.com/someone/tsundoku-data/')).not.toBeNull();
    expect(parseRepoInput('someone')).toBeNull();
    expect(parseRepoInput('https://example.com/someone/repo')).toBeNull();
  });

  it('saves and loads the repository and the token', () => {
    const s = mapStorage();
    expect(loadRepoConfig(s)).toBeNull();
    saveRepoConfig(s, { ...cfg, branch: 'main' });
    expect(loadRepoConfig(s)).toEqual({ ...cfg, branch: 'main' });
    saveToken(s, 'tok');
    expect(loadToken(s)).toBe('tok');
    saveToken(s, '');
    expect(s.map.has('tsundoku.token')).toBe(false);
  });

  it('ignores a damaged config', () => {
    const s = mapStorage();
    s.setItem('tsundoku.repo', '{not json');
    expect(loadRepoConfig(s)).toBeNull();
    s.setItem('tsundoku.repo', JSON.stringify({ owner: 'x' }));
    expect(loadRepoConfig(s)).toBeNull();
  });
});

describe('githubTokenCreateUrl', () => {
  it('links to a fine-grained token pre-filled with the owner and write access to Contents', () => {
    const url = new URL(githubTokenCreateUrl('someone'));
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(url.searchParams.get('target_name')).toBe('someone');
    expect(url.searchParams.get('contents')).toBe('write');
    expect(url.searchParams.get('name')).toBeTruthy();
  });
});
