import { openLibraryCoverByIsbn } from './openlibrary.js';
import { toIsbn13 } from './util.js';

export type CoverCredit = 'manual' | 'Open Library' | 'Google Books';

export interface CoverSource {
  url: string;
  credit: CoverCredit;
}

/**
 * Cover URLs to try, in order (SPEC 9.5): the manual `cover:` token, Open
 * Library by ISBN (404 instead of a blank image), then the Google Books
 * thumbnail when the caller already has one. When every URL fails, show
 * `placeholderCover`.
 */
export function coverSources(book: { cover?: string; isbn?: string }, opts: { googleThumbnail?: string } = {}): CoverSource[] {
  const out: CoverSource[] = [];
  if (book.cover) out.push({ url: book.cover, credit: 'manual' });
  const i13 = toIsbn13(book.isbn);
  if (i13) out.push({ url: openLibraryCoverByIsbn(i13), credit: 'Open Library' });
  if (opts.googleThumbnail) out.push({ url: opts.googleThumbnail.replace(/^http:\/\//, 'https://'), credit: 'Google Books' });
  return out;
}

/** "Cover: Open Library", shown in the book view; nothing for manual covers. */
export function coverCreditLine(credit: CoverCredit): string | undefined {
  return credit === 'manual' ? undefined : `Cover: ${credit}`;
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** Wraps text into lines of at most `width` characters, at most `max` lines. */
function wrap(text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + word).length > width) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  if (lines.length > max) {
    const kept = lines.slice(0, max);
    kept[max - 1] = kept[max - 1]!.slice(0, width - 3) + '...';
    return kept;
  }
  return lines;
}

/** A generated placeholder cover with title and author, as an SVG document. */
export function placeholderCover(title: string, author: string): string {
  const titleLines = wrap(title, 16, 5);
  const authorLines = wrap(author, 20, 2);
  const t = titleLines.map((l, i) => `<text x="100" y="${70 + i * 24}" font-size="20" font-weight="bold" text-anchor="middle">${escapeXml(l)}</text>`).join('');
  const a = authorLines.map((l, i) => `<text x="100" y="${250 + i * 18}" font-size="14" text-anchor="middle">${escapeXml(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300"><rect width="200" height="300" fill="#e8e1d5"/><rect x="10" y="10" width="180" height="280" fill="none" stroke="#8a7f6e"/><g font-family="serif" fill="#3b352c">${t}${a}</g></svg>`;
}
