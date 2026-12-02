import { describe, expect, it } from 'vitest';
import { parseCsv, parseCsvRecords } from '../src/index.js';

describe('csv', () => {
  it('handles quotes, commas, doubled quotes and newlines', () => {
    expect(parseCsv('a,"b, c","say ""hi""","multi\nline"\n1,2,3,4')).toEqual([
      ['a', 'b, c', 'say "hi"', 'multi\nline'],
      ['1', '2', '3', '4'],
    ]);
  });
  it('handles BOM, CRLF, empty fields and a missing final newline', () => {
    expect(parseCsv('﻿x,y\r\n,\r\n"",z')).toEqual([
      ['x', 'y'],
      ['', ''],
      ['', 'z'],
    ]);
  });
  it('skips blank lines and keeps a trailing empty field', () => {
    expect(parseCsv('a,b\n\nc,\n')).toEqual([
      ['a', 'b'],
      ['c', ''],
    ]);
  });
  it('maps records by header name', () => {
    const r = parseCsvRecords('B,A\n2,1\n4');
    expect(r.header).toEqual(['B', 'A']);
    expect(r.records).toEqual([
      { B: '2', A: '1' },
      { B: '4', A: '' },
    ]);
  });
  it('does not throw on an unterminated quote', () => {
    expect(parseCsv('a,"open\nstill')).toEqual([['a', 'open\nstill']]);
  });
});
