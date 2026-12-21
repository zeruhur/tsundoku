/**
 * Access to the data repository through the GitHub Contents API (SPEC 7.4).
 * The token is sent only to api.github.com, in a header, and is never
 * logged or put in a URL.
 */

export interface RepoConfig {
  owner: string;
  repo: string;
  /** Branch name; empty for the default branch. */
  branch: string;
  /** Folder of the data files in the repository; empty for the root. */
  folder: string;
}

export interface RepoFile {
  path: string;
  text: string;
  /** Blob sha, needed to write the file back. */
  sha: string;
}

export type HttpFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const API = 'https://api.github.com';

/** `folder/name`, without leading or trailing slashes. */
export function repoPath(cfg: RepoConfig, name: string): string {
  const folder = cfg.folder.replace(/^\/+|\/+$/g, '');
  return folder ? `${folder}/${name}` : name;
}

export function contentsUrl(cfg: RepoConfig, path: string): string {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  const ref = cfg.branch.trim() ? `?ref=${encodeURIComponent(cfg.branch.trim())}` : '';
  return `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${enc}${ref}`;
}

/** Decodes the base64 `content` of the Contents API (with line breaks) as UTF-8. */
export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
}

function explain(status: number): string {
  switch (status) {
    case 401:
      return 'the token was refused: check that it is valid and not expired';
    case 403:
      return 'access denied: the token needs Contents read permission on this repository, or the rate limit was reached';
    case 404:
      return 'repository or branch not found, or the token cannot see it';
    default:
      return `GitHub answered ${status}`;
  }
}

/**
 * Reads one file. Returns null when the file does not exist in a repository
 * that does exist (an optional file such as `moods.txt`).
 */
export async function readRepoFile(cfg: RepoConfig, token: string, name: string, fetch: HttpFetch): Promise<RepoFile | null> {
  const path = repoPath(cfg, name);
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(contentsUrl(cfg, path), { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubError(`${path}: ${explain(res.status)}`, res.status);
  const body = (await res.json()) as { type?: string; content?: string; encoding?: string; sha?: string; size?: number };
  if (body.type !== 'file' || typeof body.sha !== 'string') throw new GitHubError(`${path} is not a file`, 422);
  if (body.encoding === 'base64' && typeof body.content === 'string' && (body.content !== '' || body.size === 0)) {
    return { path, text: decodeBase64Utf8(body.content), sha: body.sha };
  }
  // Files over 1 MB come without content: ask for the raw text.
  const raw = await fetch(contentsUrl(cfg, path), { headers: { ...headers, Accept: 'application/vnd.github.raw+json' } });
  if (!raw.ok) throw new GitHubError(`${path}: ${explain(raw.status)}`, raw.status);
  return { path, text: await raw.text(), sha: body.sha };
}

/** Checks that the repository itself is reachable, to tell "no file" from "no access". */
export async function checkRepo(cfg: RepoConfig, token: string, fetch: HttpFetch): Promise<void> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, { headers });
  if (!res.ok) throw new GitHubError(`${cfg.owner}/${cfg.repo}: ${explain(res.status)}`, res.status);
}

export interface DataFiles {
  tsundoku: RepoFile;
  recipes: RepoFile | null;
  moods: RepoFile | null;
}

/** Reads `tsundoku.txt` (required), `recipes.txt` and `moods.txt` (optional). */
export async function readDataFiles(cfg: RepoConfig, token: string, fetch: HttpFetch): Promise<DataFiles> {
  await checkRepo(cfg, token, fetch);
  const [tsundoku, recipes, moods] = await Promise.all([
    readRepoFile(cfg, token, 'tsundoku.txt', fetch),
    readRepoFile(cfg, token, 'recipes.txt', fetch),
    readRepoFile(cfg, token, 'moods.txt', fetch),
  ]);
  if (!tsundoku) throw new GitHubError(`${repoPath(cfg, 'tsundoku.txt')} not found in ${cfg.owner}/${cfg.repo}`, 404);
  return { tsundoku, recipes, moods };
}

/** Encodes text as UTF-8 and then base64, as the Contents API wants it. */
export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The file changed on GitHub since it was read: read it again and retry. */
export class ConflictError extends GitHubError {
  constructor(path: string, status: number) {
    super(`${path} changed on GitHub while saving`, status);
  }
}

/**
 * Saves a file with the `sha` it was read with. GitHub answers 409, or 422
 * on some `sha` mismatches, when the file changed in the meantime: that is a
 * `ConflictError`. Returns the new blob sha.
 */
export async function writeRepoFile(cfg: RepoConfig, token: string, path: string, text: string, sha: string | undefined, message: string, fetch: HttpFetch): Promise<string> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const body: Record<string, string> = { message, content: encodeBase64Utf8(text) };
  if (sha !== undefined) body.sha = sha;
  if (cfg.branch.trim()) body['branch'] = cfg.branch.trim();
  const res = await fetch(contentsUrl({ ...cfg, branch: '' }, path), { method: 'PUT', headers, body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) throw new ConflictError(path, res.status);
  if (!res.ok) throw new GitHubError(`${path}: ${explain(res.status)}`, res.status);
  const out = (await res.json()) as { content?: { sha?: string } };
  if (typeof out.content?.sha !== 'string') throw new GitHubError(`${path}: unexpected answer from GitHub`, res.status);
  return out.content.sha;
}
