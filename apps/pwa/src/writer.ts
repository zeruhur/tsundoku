import { checkAppend, type Diagnostic, type MoodConfig } from '@zeruhur/tsundoku-core';
import { ConflictError, GitHubError, readRepoFile, repoPath, writeRepoFile, type HttpFetch, type RepoConfig, type RepoFile } from './github';

/** The new lines would be ignored or are wrong against the file on GitHub: nothing was written. */
export class RefusedError extends Error {
  constructor(public problems: Diagnostic[]) {
    super(problems.map((d) => `${d.code}: ${d.message}`).join('; '));
  }
}

/** Retries after the first attempt, on a conflict (SPEC 7.4). */
export const CONFLICT_RETRIES = 3;

export interface AppendOptions {
  fetch: HttpFetch;
  /** Reference date for the check, today in local time. */
  asOf: string;
  moods?: MoodConfig;
  /** Commit message. */
  message: string;
}

/**
 * Appends lines to `tsundoku.txt` on GitHub (SPEC 7.4): reads the file and
 * its sha, checks the new lines against it as the CLI does, saves with the
 * same sha, and on a conflict reads again and retries, up to 3 times.
 * Returns the file as saved.
 */
export async function appendToRepo(cfg: RepoConfig, token: string, lines: string[], opts: AppendOptions): Promise<RepoFile> {
  const path = repoPath(cfg, 'tsundoku.txt');
  for (let attempt = 0; ; attempt++) {
    const file = await readRepoFile(cfg, token, 'tsundoku.txt', opts.fetch);
    if (!file) throw new GitHubError(`${path} not found in ${cfg.owner}/${cfg.repo}`, 404);
    const check = checkAppend(file.text, lines, opts.asOf, opts.moods);
    if (check.problems.length > 0) throw new RefusedError(check.problems);
    try {
      const sha = await writeRepoFile(cfg, token, path, check.text, file.sha, opts.message, opts.fetch);
      return { path, text: check.text, sha };
    } catch (e) {
      if (!(e instanceof ConflictError) || attempt >= CONFLICT_RETRIES) throw e;
    }
  }
}
