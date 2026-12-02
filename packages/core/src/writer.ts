import { formatDuration } from './dates.js';
import { formatToken, sortTokens } from './tokens.js';
import type { Event } from './types.js';

function formatRating(r: number): string {
  // Up to two decimals, no trailing zeros: 4 -> *4, 3.5 -> *3.5, 3.25 -> *3.25.
  return `*${Number(r.toFixed(2))}`;
}

/** Canonical line writer (SPEC 7.2). */
export function formatLine(e: Event): string {
  if (e.op === '+') {
    const head = ['+', e.date, `[${e.id}]`, e.authors.join(' & ')].filter((x): x is string => x !== null).join(' ');
    const tokens = sortTokens(e.tokens).map(formatToken).join(' ');
    const segs = [head, e.title, tokens, e.note ?? ''];
    while (segs.length > 2 && segs[segs.length - 1] === '') segs.pop();
    // An empty middle segment is written as `| |`, as in SPEC 2.1.
    return segs.reduce((acc, s, i) => (i === 0 ? s : s === '' ? `${acc} |` : `${acc} | ${s}`), '');
  }

  const parts: string[] = [e.op, e.date, e.id];
  switch (e.op) {
    case '@':
      parts.push(...sortTokens(e.tokens).map(formatToken));
      break;
    case '=':
      if (e.rating !== undefined) parts.push(formatRating(e.rating));
      break;
    case '-':
      if (e.pause) parts.push(`pause:${formatDuration(e.pause)}`);
      break;
  }
  const head = parts.join(' ');
  return e.note !== undefined && e.note !== '' ? `${head} | ${e.note}` : head;
}
