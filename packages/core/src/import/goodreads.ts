import { parseCsvRecords } from '../csv.js';
import { isValidDate } from '../dates.js';
import { deriveId, deriveSeriesId, ID_MAX, uniqueId } from '../ids.js';
import { RATING_RE } from '../parser.js';
import { createSeriesIdAssigner, detectParenSeries, detectVolumeSeries } from '../series.js';
import { finishedReadings } from '../state.js';
import { isTag, normalizeIsbn } from '../tokens.js';
import type { Event, State, Token } from '../types.js';
import { formatLine } from '../writer.js';

/** What an exclusive shelf produces (SPEC 6.3). */
export type ShelfAction = 'read' | 'to-read' | 'someday' | 'skip' | 'abandoned' | 'wishlist' | 'currently-reading';

export const DEFAULT_SHELVES: Record<string, ShelfAction> = {
  read: 'read',
  'to-read': 'to-read',
  tbr: 'to-read',
  someday: 'someday',
  reference: 'skip',
  bundle: 'skip',
  'gave-up-on': 'abandoned',
  'not-finished': 'abandoned',
  wishlist: 'wishlist',
  'currently-reading': 'currently-reading',
};

export const SHELF_ACTIONS: readonly ShelfAction[] = ['read', 'to-read', 'someday', 'skip', 'abandoned', 'wishlist', 'currently-reading'];

export interface GoodreadsOptions {
  /** Date of the import: block header and start date of `currently-reading`. */
  importDate: string;
  /** Extra or replacement shelf mappings, merged over the defaults. */
  shelves?: Record<string, ShelfAction>;
  /** Language from the ISBN prefix (default true). */
  languageFromIsbn?: boolean;
  /** Apply series detection from "Vol. N" / "Volume N" titles too (SPEC 10.5). Off by default. */
  seriesFromVolume?: boolean;
}

export interface ImportRowNote {
  /** 1-based row of the CSV file, header included. */
  row: number;
  title: string;
  reason: string;
}

export interface ImportSummary {
  rows: number;
  /** New books, one `+` each. */
  added: number;
  /** Rows matched to a book already in the file or earlier in the export. */
  merged: number;
  /** Rows on skipped shelves, or unusable rows. */
  skipped: number;
  skippedByShelf: Record<string, number>;
  /** Rows imported with something to check by hand. */
  doubtful: ImportRowNote[];
  warnings: string[];
  /** Event lines produced (comments excluded). */
  lines: number;
}

export interface ImportResult {
  /** Lines to append, starting with the `; import goodreads DATE` comment. Empty when there is nothing to add. */
  lines: string[];
  summary: ImportSummary;
}

const REQUIRED_COLUMNS = ['Title', 'Author', 'Exclusive Shelf'];

/** `="9788822780775"` -> `9788822780775`; empty and `=""` -> undefined. */
export function cleanIsbn(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim().replace(/^=/, '').replace(/^"+|"+$/g, '').trim();
  return s === '' ? undefined : (normalizeIsbn(s) ?? undefined);
}

/** `2024/03/05` -> `2024-03-05`. Returns undefined for empty or invalid dates. */
export function convertDate(raw: string | undefined): string | undefined {
  const s = raw?.trim() ?? '';
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s);
  if (!m) return undefined;
  const d = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return isValidDate(d) ? d : undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', laquo: '\u00ab', raquo: '\u00bb', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Review HTML to one line of text (SPEC 6.2): tags stripped, line breaks and blocks become " / ", entities decoded, whitespace collapsed. */
export function reviewToText(html: string): string {
  const SEP = '\u0000';
  const s = html
    .replace(/<br\s*\/?>/gi, SEP)
    .replace(/<\/?(p|div|li|ul|ol|blockquote|h[1-6]|tr|table|pre)\b[^>]*>/gi, SEP)
    .replace(/<[^>]*>/g, '');
  return decodeEntities(s)
    .split(SEP)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part !== '')
    .join(' / ')
    .replace(/ \| /g, ' / ');
}

/** Normalized author + title for duplicate detection (SPEC 6.5). */
export function workKey(author: string, title: string): string {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(author)}|${norm(title)}`;
}

function isbnTo13(isbn: string): string {
  return isbn.length === 13 ? isbn : `978${isbn.slice(0, 9)}`;
}

/**
 * Amazon Publishing prefixes (978-1-503, 978-1-542, 978-1-4778, 978-1-61218):
 * English-area ISBNs used for books in many languages, so they give no language.
 */
export const MULTILINGUAL_ISBN_PREFIXES = ['9781503', '9781542', '97814778', '978161218'];

export function languageFromIsbn(isbn: string | undefined): string | undefined {
  if (!isbn) return undefined;
  const i13 = isbnTo13(isbn);
  if (i13.startsWith('97888')) return 'it';
  if (MULTILINGUAL_ISBN_PREFIXES.some((p) => i13.startsWith(p))) return undefined;
  if (i13.startsWith('9780') || i13.startsWith('9781')) return 'en';
  return undefined;
}

/** Edition markers that Goodreads (from Amazon) keeps in titles. */
const TITLE_LANGUAGE_MARKERS: [RegExp, string][] = [
  [/\((italian edition|edizione italiana)\)/i, 'it'],
  [/\(english edition\)/i, 'en'],
  [/\((spanish edition|edición en español|edicion en espanol)\)/i, 'es'],
  [/\((french edition|édition française|edition francaise)\)/i, 'fr'],
  [/\((german edition|deutsche ausgabe)\)/i, 'de'],
  [/\(portuguese edition\)/i, 'pt'],
];

/** Language stated in the title, such as "(Italian Edition)". */
export function languageFromTitle(title: string): string | undefined {
  return TITLE_LANGUAGE_MARKERS.find(([re]) => re.test(title))?.[1];
}

/** Import heuristic (SPEC 6.2): a language marker in the title wins over the ISBN prefix. */
export function guessLanguage(title: string, isbn: string | undefined): string | undefined {
  return languageFromTitle(title) ?? languageFromIsbn(isbn);
}

function toTag(shelf: string): string | undefined {
  const t = shelf.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return t !== '' && isTag(`#${t}`) ? t : undefined;
}

function positiveInt(raw: string | undefined): number | undefined {
  const s = raw?.trim() ?? '';
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n > 0 ? n : undefined;
}

interface Target {
  id: string;
  /** Dates of finished readings already known (file or earlier in this import). */
  finishedDates: Set<string>;
  hasUndatedFinish: boolean;
}

/**
 * Converts a Goodreads CSV export into notation lines to append (SPEC 6).
 * Pure: it reads `existing` but never changes it.
 */
export function importGoodreads(csv: string, existing: State, opts: GoodreadsOptions): ImportResult {
  const shelves: Record<string, ShelfAction> = { ...DEFAULT_SHELVES, ...(opts.shelves ?? {}) };
  const useLanguage = opts.languageFromIsbn ?? true;
  const applyVolumeSeries = opts.seriesFromVolume ?? false;
  const seriesId = createSeriesIdAssigner(existing.books.map((b) => b.series?.id).filter((id): id is string => id !== undefined));
  const { header, records } = parseCsvRecords(csv);
  const summary: ImportSummary = { rows: records.length, added: 0, merged: 0, skipped: 0, skippedByShelf: {}, doubtful: [], warnings: [], lines: 0 };

  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) {
    summary.warnings.push(`missing columns: ${missing.join(', ')}; is this a Goodreads export?`);
    return { lines: [], summary };
  }

  const taken = new Set(existing.books.map((b) => b.id));
  const byIsbn = new Map<string, Target>();
  const byWork = new Map<string, Target>();
  for (const b of existing.books) {
    const fin = finishedReadings(b);
    const t: Target = {
      id: b.id,
      finishedDates: new Set(fin.map((r) => r.end!).filter(Boolean)),
      hasUndatedFinish: fin.length > 0,
    };
    if (b.isbn) byIsbn.set(isbnTo13(b.isbn), t);
    byWork.set(workKey(b.author[0] ?? '', b.title), t);
  }

  const out: Event[] = [];
  const unknownShelves = new Set<string>();

  records.forEach((rec, idx) => {
    const row = idx + 2;
    const title = (rec['Title'] ?? '').trim().replace(/ \| /g, ' / ').replace(/\s+/g, ' ');
    const author = (rec['Author'] ?? '').trim().replace(/ \| /g, ' / ').replace(/\s+/g, ' ');
    const shelf = (rec['Exclusive Shelf'] ?? '').trim();
    const doubt = (reason: string) => summary.doubtful.push({ row, title: title || '(no title)', reason });

    if (title === '' || author === '') {
      summary.skipped++;
      doubt('missing title or author: skipped');
      return;
    }
    let action = shelves[shelf];
    if (action === undefined) {
      action = 'to-read';
      if (!unknownShelves.has(shelf)) {
        unknownShelves.add(shelf);
        summary.warnings.push(`unknown exclusive shelf "${shelf}": imported as to-read; map it with a shelves option`);
      }
    }
    if (action === 'skip') {
      summary.skipped++;
      summary.skippedByShelf[shelf] = (summary.skippedByShelf[shelf] ?? 0) + 1;
      return;
    }

    const isbn = cleanIsbn(rec['ISBN13']) ?? cleanIsbn(rec['ISBN']);
    const added = convertDate(rec['Date Added']);
    if ((rec['Date Added'] ?? '').trim() !== '' && added === undefined) doubt(`invalid Date Added "${rec['Date Added']}"`);
    const readDate = convertDate(rec['Date Read']);
    if ((rec['Date Read'] ?? '').trim() !== '' && readDate === undefined) doubt(`invalid Date Read "${rec['Date Read']}"`);

    let rating: number | undefined;
    const ratingRaw = (rec['My Rating'] ?? '').trim();
    if (ratingRaw !== '' && Number(ratingRaw) !== 0) {
      const n = Number(ratingRaw);
      if (Number.isFinite(n) && RATING_RE.test(`*${n}`)) rating = n;
      else doubt(`invalid rating "${ratingRaw}": not imported`);
    }

    const review = reviewToText(rec['My Review'] ?? '');
    const readCount = positiveInt(rec['Read Count']);
    const finishNote = [readCount !== undefined && readCount > 1 ? `previous-reads:${readCount - 1}` : '', review].filter(Boolean).join(' / ');

    // Readings this row brings.
    const finishes: { date: string; rating?: number; note?: string }[] = [];
    if (action === 'read') {
      const date = readDate ?? added ?? opts.importDate;
      const note = readDate ? finishNote : ['read date unknown', finishNote].filter(Boolean).join(' / ');
      finishes.push({ date, ...(rating !== undefined ? { rating } : {}), ...(note ? { note } : {}) });
    }

    // Duplicates: same ISBN, else same author and title.
    const key = workKey(author, title);
    const match = (isbn ? byIsbn.get(isbnTo13(isbn)) : undefined) ?? byWork.get(key);
    if (match) {
      summary.merged++;
      if (isbn && !byIsbn.has(isbnTo13(isbn))) byIsbn.set(isbnTo13(isbn), match);
      for (const f of finishes) {
        const known = readDate ? match.finishedDates.has(f.date) : match.hasUndatedFinish || match.finishedDates.size > 0;
        if (known) continue;
        out.push({ op: '=', line: 0, date: f.date, id: match.id, ...(f.rating !== undefined ? { rating: f.rating } : {}), ...(f.note ? { note: f.note } : {}) });
        match.finishedDates.add(f.date);
        match.hasUndatedFinish = true;
      }
      return;
    }

    // New book.
    const base = deriveId([author], title) ?? `gr-${(rec['Book Id'] ?? '').replace(/[^0-9]/g, '') || 'book'}`.slice(0, ID_MAX);
    const id = uniqueId(base.length >= 3 ? base : `${base}-gr`, (x) => taken.has(x));
    taken.add(id);

    const tokens: Token[] = [];
    const pages = positiveInt(rec['Number of Pages']);
    if (pages !== undefined) tokens.push({ kind: 'pages', value: pages });
    const lang = useLanguage ? guessLanguage(title, isbn) : undefined;
    if (lang) tokens.push({ kind: 'language', value: lang });
    const yearRaw = (rec['Original Publication Year'] ?? '').trim();
    if (/^-?\d{1,4}$/.test(yearRaw)) tokens.push({ kind: 'year', value: Number(yearRaw) });
    const owned = positiveInt(rec['Owned Copies']);
    const ownedRaw = (rec['Owned Copies'] ?? '').trim();
    if (action === 'wishlist') tokens.push({ kind: 'status', value: 'wanted' });
    else if (owned !== undefined) tokens.push({ kind: 'status', value: 'owned' });
    else if (ownedRaw === '0' && action !== 'read') tokens.push({ kind: 'status', value: 'wanted' });
    else tokens.push({ kind: 'status', value: 'unknown' });
    if (isbn) tokens.push({ kind: 'isbn', value: isbn });
    const exclusiveNames = new Set([...Object.keys(shelves), shelf]);
    const tags = new Set<string>();
    if (action === 'someday') tags.add('someday');
    for (const s of (rec['Bookshelves'] ?? '').split(',')) {
      const name = s.trim();
      if (name === '' || exclusiveNames.has(name)) continue;
      const tag = toTag(name);
      if (tag) tags.add(tag);
      else doubt(`shelf "${name}" is not a valid tag: dropped`);
    }
    for (const t of tags) tokens.push({ kind: 'tag', value: t });

    // Series from the title (SPEC 10.5): the parenthesized form is always applied;
    // "Vol. N" / "Volume N" is only proposed, unless seriesFromVolume is set.
    let bookTitle = title;
    const paren = detectParenSeries(title);
    if (paren) {
      bookTitle = paren.base;
      tokens.push({ kind: 'series', id: seriesId(paren.name), number: paren.number });
    } else {
      const vol = detectVolumeSeries(title);
      if (vol) {
        if (applyVolumeSeries) {
          bookTitle = vol.base;
          tokens.push({ kind: 'series', id: seriesId(vol.name), number: vol.number });
        } else {
          doubt(`title suggests series "${deriveSeriesId(vol.name) ?? vol.name}" volume ${vol.number} (Vol. N form); use --series-from-volume to apply`);
        }
      }
    }

    out.push({ op: '+', line: 0, date: added ?? null, id, authors: [author], title: bookTitle, tokens });
    summary.added++;

    const target: Target = { id, finishedDates: new Set(), hasUndatedFinish: false };
    if (isbn) byIsbn.set(isbnTo13(isbn), target);
    byWork.set(key, target);

    for (const f of finishes) {
      out.push({ op: '=', line: 0, date: f.date, id, ...(f.rating !== undefined ? { rating: f.rating } : {}), ...(f.note ? { note: f.note } : {}) });
      target.finishedDates.add(f.date);
      target.hasUndatedFinish = true;
    }
    if (action === 'abandoned') {
      const date = readDate ?? added ?? opts.importDate;
      out.push({ op: '>', line: 0, date, id });
      out.push({ op: 'x', line: 0, date, id, ...(review ? { note: review } : {}) });
    }
    if (action === 'currently-reading') out.push({ op: '>', line: 0, date: opts.importDate, id });
  });

  summary.lines = out.length;
  const lines = out.length === 0 ? [] : [`; import goodreads ${opts.importDate}`, ...out.map(formatLine)];
  return { lines, summary };
}
