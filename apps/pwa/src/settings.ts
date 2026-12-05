import type { RepoConfig } from './github';

/** The subset of `Storage` the settings need, so that tests can pass a map. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const REPO_KEY = 'tsundoku.repo';
/** The token lives only here, in the PWA's own storage (SPEC 7.4, CLAUDE.md). */
const TOKEN_KEY = 'tsundoku.token';

export function loadRepoConfig(storage: KeyValueStorage): RepoConfig | null {
  const raw = storage.getItem(REPO_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<RepoConfig>;
    if (typeof v.owner !== 'string' || typeof v.repo !== 'string' || !v.owner || !v.repo) return null;
    return { owner: v.owner, repo: v.repo, branch: typeof v.branch === 'string' ? v.branch : '', folder: typeof v.folder === 'string' ? v.folder : '' };
  } catch {
    return null;
  }
}

export function saveRepoConfig(storage: KeyValueStorage, cfg: RepoConfig): void {
  storage.setItem(REPO_KEY, JSON.stringify(cfg));
}

export function loadToken(storage: KeyValueStorage): string {
  return storage.getItem(TOKEN_KEY) ?? '';
}

export function saveToken(storage: KeyValueStorage, token: string): void {
  if (token) storage.setItem(TOKEN_KEY, token);
  else storage.removeItem(TOKEN_KEY);
}

/** "owner/repo" or a GitHub URL, to a config with the given branch and folder. */
export function parseRepoInput(input: string, branch = '', folder = ''): RepoConfig | null {
  const s = input.trim().replace(/\.git$/, '');
  const m = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/?$/.exec(s);
  if (!m) return null;
  return { owner: m[1]!, repo: m[2]!, branch: branch.trim(), folder: folder.trim() };
}

/**
 * A link to GitHub's own "new fine-grained token" page, with the name,
 * owner and Contents permission pre-filled, so the user only has to pick the
 * repository and press Generate. GitHub does not support pre-selecting the
 * repository itself through the URL.
 */
export function githubTokenCreateUrl(owner: string): string {
  const params = new URLSearchParams({
    name: 'Tsundoku PWA',
    description: 'Read and write tsundoku.txt for the Tsundoku app',
    target_name: owner,
    contents: 'write',
    expires_in: '365',
  });
  return `https://github.com/settings/personal-access-tokens/new?${params.toString()}`;
}

/** Optional Google Books API key, for lookups and searches (SPEC 9.1). Kept like the token. */
const GOOGLE_KEY = 'tsundoku.googleBooksKey';

export function loadGoogleBooksKey(storage: KeyValueStorage): string {
  return storage.getItem(GOOGLE_KEY) ?? '';
}

export function saveGoogleBooksKey(storage: KeyValueStorage, key: string): void {
  if (key) storage.setItem(GOOGLE_KEY, key);
  else storage.removeItem(GOOGLE_KEY);
}
