import { deriveId, deriveSeriesId, uniqueId } from '../ids.js';
import { normalizeLanguage } from '../languages.js';
import { createSeriesIdAssigner, detectParenSeries, detectVolumeSeries, seriesNameEvents } from '../series.js';
import { normalizeIsbn } from '../tokens.js';
import type { AddEvent, State, Token } from '../types.js';
import { formatLine } from '../writer.js';
import { DuplicateIndex, normalizeAsin } from './common.js';
import type { ImportStatus } from './csvgeneric.js';

/**
 * Metadata of one local file, as read by `@zeruhur/tsundoku-ebooks` (SPEC
 * 12.2). Core never reads files: the caller passes what it found.
 */
export interface LocalBook {
  /** Path of the file, for messages and remembered skips. */
  source: string;
  title?: string;
  authors: string[];
  /** As found in the file (`it-IT`, `ita`); normalized here. */
  language?: string;
  isbn?: string;
  asin?: string;
  series?: { name: string; number: number };
  pages?: number;
  words?: number;
  /** Date of the `+` (file date with `--date-from-mtime`); default: the import date. */
  date?: string;
  /** Where title and author came from. Only `metadata` can be confident. */
  origin: 'metadata' | 'file-name' | 'none';
  /** Why the metadata is incomplete, in a few words (for the summary). */
  notes?: string[];
}

export interface LocalImportOptions {
  importDate: string;
  /** Status of every new book (default `owned`, SPEC 12.2). */
  status?: ImportStatus;
}

export type LocalProposal =
  | { kind: 'new'; source: string; confident: boolean; reasons: string[]; event: AddEvent; line: string; seriesName?: string }
  /** Already in the file, or the same book as an earlier file of this run. */
  | { kind: 'duplicate'; source: string; id: string; earlierSource?: string }
  /** Nothing usable to write (no title or no author). */
  | { kind: 'unusable'; source: string; reasons: string[]; asin?: string };

/**
 * Turns the metadata of local files into proposals (SPEC 12.2): `+` lines with
 * `format:ebook` and the status, duplicates found by ISBN, ASIN, then author
 * and title, and the reasons a book is doubtful. Pure and deterministic.
 */
export function planLocalImport(books: LocalBook[], existing: State, opts: LocalImportOptions): LocalProposal[] {
  const seriesId = createSeriesIdAssigner(existing.books.map((b) => b.series?.id).filter((id): id is string => id !== undefined));
  const taken = new Set(existing.books.map((b) => b.id));
  const index = DuplicateIndex.of<{ id: string; source?: string }>(existing, (b) => ({ id: b.id }));
  const out: LocalProposal[] = [];

  for (const b of books) {
    const title = (b.title ?? '').trim().replace(/ \| /g, ' / ').replace(/\s+/g, ' ');
    const authors = b.authors.map((a) => a.trim().replace(/ \| /g, ' / ').replace(/\s+/g, ' ')).filter((a) => a !== '');
    const isbn = b.isbn ? (normalizeIsbn(b.isbn) ?? undefined) : undefined;
    const asin = normalizeAsin(b.asin);
    const reasons = [...(b.notes ?? [])];

    // Already known: by ISBN or ASIN even without a title.
    const keys = { isbn, asin, author: authors[0] ?? '', titles: title ? [title] : [] };
    const match = index.find(keys);
    if (match) {
      index.add(keys, match);
      out.push({ kind: 'duplicate', source: b.source, id: match.id, ...(match.source !== undefined ? { earlierSource: match.source } : {}) });
      continue;
    }
    if (title === '' || authors.length === 0) {
      reasons.push(title === '' ? 'no title' : 'no author');
      out.push({ kind: 'unusable', source: b.source, reasons, ...(asin ? { asin } : {}) });
      continue;
    }

    const confident = b.origin === 'metadata';
    if (b.origin === 'file-name') reasons.push('title and author from the file name');

    const tokens: Token[] = [];
    if (b.pages !== undefined && b.pages > 0) tokens.push({ kind: 'pages', value: b.pages });
    if (b.words !== undefined && b.words > 0) tokens.push({ kind: 'words', value: b.words });
    const lang = normalizeLanguage(b.language);
    if (lang) tokens.push({ kind: 'language', value: lang });
    else if (b.language) reasons.push(`unknown language "${b.language}"`);

    // Series: from the metadata, else from the title rules of SPEC 10.5.
    let bookTitle = title;
    if (b.series && b.series.name.trim() !== '' && Number.isFinite(b.series.number) && b.series.number >= 0) {
      tokens.push({ kind: 'series', id: seriesId(b.series.name), number: b.series.number });
      const paren = detectParenSeries(title);
      if (paren) bookTitle = paren.base;
    } else {
      const paren = detectParenSeries(title);
      if (paren) {
        bookTitle = paren.base;
        tokens.push({ kind: 'series', id: seriesId(paren.name), number: paren.number });
      } else {
        const vol = detectVolumeSeries(title);
        if (vol) reasons.push(`title suggests series "${deriveSeriesId(vol.name) ?? vol.name}" volume ${vol.number}`);
      }
    }

    tokens.push({ kind: 'status', value: opts.status ?? 'owned' });
    tokens.push({ kind: 'format', value: 'ebook' });
    if (isbn) tokens.push({ kind: 'isbn', value: isbn });
    if (asin) tokens.push({ kind: 'asin', value: asin });

    const base = deriveId(authors, bookTitle) ?? 'ebook';
    const id = uniqueId(base.length >= 3 ? base : `${base}-eb`, (x) => taken.has(x));
    taken.add(id);
    const event: AddEvent = { op: '+', line: 0, date: b.date ?? opts.importDate, id, authors, title: bookTitle, tokens };
    index.add({ ...keys, titles: bookTitle === title ? [title] : [bookTitle, title] }, { id, source: b.source });
    const series = tokens.find((t) => t.kind === 'series');
    const seriesName = series?.kind === 'series' ? seriesId.names.get(series.id) : undefined;
    out.push({ kind: 'new', source: b.source, confident, reasons, event, line: formatLine(event), ...(seriesName !== undefined ? { seriesName } : {}) });
  }
  return out;
}

/**
 * The lines to append for the accepted proposals, with the `; import folder DATE`
 * comment. With `existing`, a `/` line names each new series (SPEC 14.1).
 */
export function localImportLines(accepted: { line: string; event?: AddEvent; seriesName?: string }[], importDate: string, existing?: State): string[] {
  if (accepted.length === 0) return [];
  const names = new Map<string, string>();
  const ids: string[] = [];
  for (const p of accepted) {
    const t = p.event?.tokens.find((x) => x.kind === 'series');
    if (t?.kind !== 'series' || p.seriesName === undefined) continue;
    ids.push(t.id);
    if (!names.has(t.id)) names.set(t.id, p.seriesName);
  }
  const named = existing ? seriesNameEvents(existing, ids, names, importDate).map(formatLine) : [];
  return [`; import folder ${importDate}`, ...named, ...accepted.map((p) => p.line)];
}
