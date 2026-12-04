import { describe, expect, it } from 'vitest';
import { appendText, checkAppend } from '../src/index.js';

const FILE = ['+ 2026-01-02 [glass] Mira Vale | The Glass Orchard | 320p owned', '+ 2026-01-03 [salt] Ada Wren | Salt Roads | 210p owned', '> 2026-02-01 salt', ''].join('\n');

describe('appendText', () => {
  it('keeps LF or CRLF and adds a final line ending', () => {
    expect(appendText('a\n', ['b'])).toBe('a\nb\n');
    expect(appendText('a\r\n', ['b', 'c'])).toBe('a\r\nb\r\nc\r\n');
    expect(appendText('a', ['b'])).toBe('a\nb\n');
    expect(appendText('', ['b'])).toBe('b\n');
    expect(appendText('a\n', [])).toBe('a\n');
  });
});

describe('checkAppend', () => {
  it('accepts a valid line and returns the new state', () => {
    const r = checkAppend(FILE, ['> 2026-03-01 glass'], '2026-03-02');
    expect(r.problems).toEqual([]);
    expect(r.state.books.find((b) => b.id === 'glass')!.state).toBe('reading');
    expect(r.text.endsWith('> 2026-03-01 glass\n')).toBe(true);
  });

  it('refuses errors and ignored lines on the new lines only', () => {
    expect(checkAppend(FILE, ['> 2026-03-01 nope'], '2026-03-02').problems.map((d) => d.code)).toEqual(['E_UNKNOWN_ID']);
    expect(checkAppend(FILE, ['> 2026-03-01 salt'], '2026-03-02').problems.map((d) => d.code)).toEqual(['W_ALREADY_READING']);
    expect(checkAppend(FILE, ['+ 2026-03-01 [glass] X Y | Other'], '2026-03-02').problems.map((d) => d.code)).toEqual(['E_DUPLICATE_ID']);
  });

  it('reports errors already in the file without blocking', () => {
    const r = checkAppend(`${FILE}> 2026-02-02 ghost\n`, ['= 2026-03-01 salt *4'], '2026-03-02');
    expect(r.problems).toEqual([]);
    expect(r.hadErrors).toBe(true);
  });

  it('counts lines right when the file has no final line ending', () => {
    const r = checkAppend('+ 2026-01-02 [glass] Mira Vale | The Glass Orchard', ['> 2026-01-03 nope'], '2026-03-02');
    expect(r.problems.map((d) => d.line)).toEqual([2]);
  });

  it('keeps other warnings apart', () => {
    const r = checkAppend(FILE, ['+ 2026-03-01 [lent] Ada Wren | Lent Book | loan:ana due:2026-03-05'], '2026-04-01');
    expect(r.problems).toEqual([]);
    expect(r.warnings.map((d) => d.code)).toEqual(['W_LOAN_OVERDUE']);
  });
});
