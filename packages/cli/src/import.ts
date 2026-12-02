import type { Diagnostic, State } from '@zeruhur/tsundoku-core';
import { CliError, type Ctx } from './cli.js';

export interface ImportHooks {
  out: (s: string) => void;
  err: (s: string) => void;
  loadState: () => { text: string; state: State };
  append: (lines: string[]) => { warnings: Diagnostic[] };
}

export async function runImport(_ctx: Ctx, _file: string, _hooks: ImportHooks): Promise<number> {
  throw new CliError('import goodreads is not available yet');
}
