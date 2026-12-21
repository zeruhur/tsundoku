import type { KvStore } from './db';
import { readDataFiles, type HttpFetch, type RepoConfig } from './github';

/** The data files as last read, with where they came from. */
export interface Snapshot {
  origin: 'github' | 'demo' | 'local' | 'device';
  revision?: string;
  dirty?: boolean;
  libraryId?: string;
  /** "owner/repo" for GitHub snapshots. */
  repo?: string;
  branch?: string;
  folder?: string;
  /** ISO timestamp of the read. */
  fetchedAt: string;
  tsundoku: string;
  recipes: string | null;
  moods: string | null;
  /** Blob sha of tsundoku.txt. */
  sha?: string;
}

const SNAPSHOT_KEY = 'snapshot';

/** Reads the files from GitHub and keeps them for offline use (SPEC 7.4). */
export async function loadFromGitHub(cfg: RepoConfig, token: string, fetch: HttpFetch, store: KvStore | null, now = new Date()): Promise<Snapshot> {
  const files = await readDataFiles(cfg, token, fetch);
  const snap: Snapshot = {
    origin: 'github',
    repo: `${cfg.owner}/${cfg.repo}`,
    branch: cfg.branch,
    folder: cfg.folder,
    fetchedAt: now.toISOString(),
    tsundoku: files.tsundoku.text,
    recipes: files.recipes?.text ?? null,
    moods: files.moods?.text ?? null,
    sha: files.tsundoku.sha,
  };
  if (store) await store.set('files', SNAPSHOT_KEY, snap);
  return snap;
}

/** Keeps a snapshot, for example after a write changed `tsundoku.txt`. */
export async function saveSnapshot(store: KvStore, snap: Snapshot): Promise<void> {
  await store.set('files', SNAPSHOT_KEY, snap);
}

/** The last snapshot read from GitHub, if any. */
export async function cachedSnapshot(store: KvStore): Promise<Snapshot | undefined> {
  const snap=await store.get<Snapshot>('files', SNAPSHOT_KEY);
  return snap?.origin==='device' ? store.get<Snapshot>('files','device') : snap;
}

export async function forgetSnapshot(store: KvStore): Promise<void> {
  await store.delete('files', SNAPSHOT_KEY);
}

export function demoSnapshot(files: { tsundoku: string; recipes: string; moods: string }, now = new Date()): Snapshot {
  return { origin: 'demo', fetchedAt: now.toISOString(), ...files };
}

/** A snapshot read from a file on this device (no GitHub, no account). */
export function localSnapshot(tsundoku: string, now = new Date()): Snapshot {
  return { origin: 'local', fetchedAt: now.toISOString(), tsundoku, recipes: null, moods: null };
}

const LOCAL_HANDLE_KEY = 'localFileHandle';

/** Remembers the file handle across reloads, so the app does not ask the user to pick it again (SPEC 7.4). */
export async function saveLocalFileHandle(store: KvStore, handle: FileSystemFileHandle): Promise<void> {
  await store.set('files', LOCAL_HANDLE_KEY, handle);
}

export async function loadLocalFileHandle(store: KvStore): Promise<FileSystemFileHandle | undefined> {
  return store.get<FileSystemFileHandle>('files', LOCAL_HANDLE_KEY);
}

export async function clearLocalFileHandle(store: KvStore): Promise<void> {
  await store.delete('files', LOCAL_HANDLE_KEY);
}
