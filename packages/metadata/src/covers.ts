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

/** A small, deterministic illustration for an edition with no cover image. */
const palettes = [
  ['#743944', '#e9bb8c', '#ab6261', '#392534'],
  ['#345045', '#e4c793', '#b69658', '#172f2a'],
  ['#f3d9aa', '#c5432d', '#713627', '#242d2b'],
  ['#24405b', '#e2f1e8', '#94bfd0', '#121e34'],
  ['#a54520', '#ffdd8a', '#df7941', '#272831'],
  ['#004f61', '#ecdbac', '#599da0', '#153442'],
  ['#795c5b', '#ffd2ae', '#c98e73', '#2e3341'],
  ['#473659', '#edbc8c', '#a77698', '#231f3c'],
] as const;

export function placeholderCover(title: string, author: string): string {
  const index = Array.from(title).reduce((sum, c, i) => sum + (i + 1) * c.charCodeAt(0), 0) % palettes.length;
  const [bg, sun, mid, ink] = palettes[index]!;
  const titles = wrap(title, 16, 5);
  const authors = wrap(author, 20, 2);
  const line = (s: string, y: number, size: number) => {
    const fit = s.length * size > 290 ? ' textLength="174" lengthAdjust="spacingAndGlyphs"' : '';
    return `<text x="100" y="${y}" font-size="${size}"${fit}>${escapeXml(s)}</text>`;
  };
  const t = titles
    .map((s, i) => line(s, titles.length === 1 ? 54 : 29 + i * 22, titles.length === 1 ? Math.min(42, Math.max(20, 290 / s.length)) : 20))
    .join('');
  const a = authors.map((s, i) => line(s, authors.length === 1 ? 281 : 269 + i * 18, 14)).join('');
  const shapes = [
    `<path fill="${mid}" d="M0 158Q50 206 112 157T202 149V300H0Z"/><path fill="${ink}" d="M0 182Q64 220 124 176T202 167V300H0Z"/>`,
    `<path fill="${mid}" d="M10 165L100 124L190 165Z"/><path stroke="${mid}" stroke-width="20" d="M33 170V248M66 170V248M99 170V248M132 170V248M165 170V248"/>`,
    `<path fill="${ink}" d="M0 248Q36 225 82 158Q65 190 44 185Q44 212 0 248M57 191Q39 153 13 154Q28 179 57 191M72 172Q137 139 177 160Q122 164 72 172M67 184Q111 163 145 199Q116 203 67 184"/>`,
    `<path fill="${mid}" d="M0 197L50 144L74 184L145 121L200 180V260H0Z"/><path fill="${ink}" d="M0 182L56 213L140 158L200 229V260H0Z"/>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300">
    <rect width="200" height="300" fill="${bg}"/><circle cx="102" cy="158" r="37" fill="${sun}"/>
    ${shapes[index % 4]}<rect y="248" width="200" height="52" fill="${ink}"/>
    <rect width="6" height="300" opacity=".14"/>
    <g font-family="serif" text-anchor="middle" fill="#fff3dc"><g fill="${index === 2 ? ink : '#fff3dc'}">${t}</g>${a}</g></svg>`;
}
