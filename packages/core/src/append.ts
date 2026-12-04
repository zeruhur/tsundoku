import { parse } from './parser.js';
import { derive } from './state.js';
import type { Diagnostic, MoodConfig, State } from './types.js';

/**
 * Warnings that make a written line pointless: the line would be ignored.
 * A writer (the CLI, the PWA) refuses lines that raise them, as it refuses
 * lines with errors (SPEC 7.3, 8.7).
 */
export const REFUSED_WARNINGS: ReadonlySet<string> = new Set(['W_ALREADY_READING', 'W_NO_OPEN_READING', 'W_NOOP', 'W_LIST_DUPLICATE', 'W_LIST_NOT_MEMBER', 'W_RESERVED_MOOD']);

/** `existing` with `lines` appended, keeping its line ending (CRLF or LF) and adding a final one. */
export function appendText(existing: string, lines: string[]): string {
  if (lines.length === 0) return existing;
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const prefix = existing === '' || existing.endsWith('\n') ? '' : eol;
  return existing + prefix + lines.join(eol) + eol;
}

/** Line number of the first appended line. */
function firstNewLine(existing: string): number {
  if (existing === '') return 1;
  const count = existing.split(/\r?\n/).length;
  return existing.endsWith('\n') ? count : count + 1;
}

export interface AppendCheck {
  /** The file with the new lines. */
  text: string;
  /** State of the new file. */
  state: State;
  /** Errors and refused warnings on the new lines: when not empty, nothing should be written. */
  problems: Diagnostic[];
  /** Other warnings on the new lines (for example `W_LOAN_OVERDUE`). */
  warnings: Diagnostic[];
  /** True when the file already had errors before the new lines. */
  hadErrors: boolean;
}

/**
 * Checks new lines against a file before writing them: the new lines must
 * not raise errors or refused warnings. Errors elsewhere in the file are
 * reported in `hadErrors` but do not block the write.
 */
export function checkAppend(existing: string, lines: string[], asOf: string, moods?: MoodConfig): AppendCheck {
  const text = appendText(existing, lines);
  const first = firstNewLine(existing);
  const state = derive(parse(text), asOf, moods);
  const isNew = (d: Diagnostic) => d.line >= first;
  const problems = state.diagnostics.filter((d) => isNew(d) && (d.level === 'error' || REFUSED_WARNINGS.has(d.code)));
  const warnings = state.diagnostics.filter((d) => isNew(d) && d.level === 'warning' && !REFUSED_WARNINGS.has(d.code));
  const hadErrors = state.diagnostics.some((d) => !isNew(d) && d.level === 'error');
  return { text, state, problems, warnings, hadErrors };
}
