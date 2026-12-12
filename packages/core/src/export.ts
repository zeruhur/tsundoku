import { finishedReadings, lastFinished, lastRating } from './book.js';
import { formatCsv } from './csv.js';
import type { Book, ReadingList, State } from './types.js';

/**
 * Exports (SPEC 14.3): a full JSON snapshot of the derived state, a flat CSV
 * with one row per book, and a CSV in the shape of a Goodreads export, which
 * Goodreads and StoryGraph can import. All three are derived from the state:
 * `tsundoku.txt` stays the source of truth.
 */

export type ExportFormat = 'json' | 'csv' | 'goodreads';

export const EXPORT_FORMATS: readonly ExportFormat[] = ['json', 'csv', 'goodreads'];

/** Version of the JSON shape; raised when a field changes meaning or goes away. */
export const EXPORT_JSON_VERSION = 1;

/** Full snapshot: books with readings and notes, lists, series names, goals. Diagnostics and the mood config are left out. */
export function exportJson(state: State): string {
  const data = {
    format: 'tsundoku-export',
    version: EXPORT_JSON_VERSION,
    asOf: state.asOf,
    books: state.books,
    lists: state.lists,
    seriesNames: state.seriesNames,
    goals: state.goals,
  };
  return JSON.stringify(data, null, 2) + '\n';
}

export const CSV_COLUMNS = [
  'id',
  'title',
  'author',
  'state',
  'status',
  'pages',
  'words',
  'language',
  'year',
  'isbn',
  'asin',
  'formats',
  'series',
  'volume',
  'series name',
  'tags',
  'moods',
  'lists',
  'added',
  'times read',
  'last read',
  'rating',
] as const;

const str = (x: string | number | undefined | null): string => (x === undefined || x === null ? '' : String(x));

/**
 * One row per book. Column names follow the header aliases of `import csv`
 * where they exist (title, author, isbn, asin, added, pages, language, status,
 * tags), so the file can be read back.
 */
export function exportCsv(state: State): string {
  const rows: string[][] = [[...CSV_COLUMNS]];
  for (const b of state.books) {
    rows.push([
      b.id,
      b.title,
      b.author.join(' & '),
      b.state,
      b.status === 'loan' ? `loan:${b.loanSource ?? ''}` : b.status,
      str(b.pages),
      str(b.words),
      str(b.language),
      str(b.year),
      str(b.isbn),
      str(b.asin),
      b.formats.join(', '),
      str(b.series?.id),
      str(b.series?.number),
      b.series ? str(state.seriesNames[b.series.id]) : '',
      b.tags.join(', '),
      b.moods.join(', '),
      b.lists.join(', '),
      str(b.addedOn),
      String(finishedReadings(b).length),
      str(lastFinished(b)),
      str(lastRating(b)),
    ]);
  }
  return formatCsv(rows);
}

/** Columns of a Goodreads library export, in its order. */
export const GOODREADS_COLUMNS = [
  'Book Id',
  'Title',
  'Author',
  'Author l-f',
  'Additional Authors',
  'ISBN',
  'ISBN13',
  'My Rating',
  'Average Rating',
  'Publisher',
  'Binding',
  'Number of Pages',
  'Year Published',
  'Original Publication Year',
  'Date Read',
  'Date Added',
  'Bookshelves',
  'Bookshelves with positions',
  'Exclusive Shelf',
  'My Review',
  'Spoiler',
  'Private Notes',
  'Read Count',
  'Owned Copies',
] as const;

/** Last word first, as Goodreads writes most names: `Italo Calvino` -> `Calvino, Italo`. */
function lastFirst(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name.trim();
  return `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`;
}

const gDate = (d: string | undefined | null): string => (d ? d.replace(/-/g, '/') : '');

/** Currently reading, read (at least one finished reading) or to read; removed books never finished have no shelf. */
function exclusiveShelf(b: Book): 'read' | 'currently-reading' | 'to-read' | undefined {
  if (b.state === 'reading' || b.state === 'waiting' || (b.state === 'paused' && b.readings.some((r) => r.outcome === 'open'))) return 'currently-reading';
  if (finishedReadings(b).length > 0) return 'read';
  if (b.state === 'removed') return undefined;
  return 'to-read';
}

export interface GoodreadsExport {
  csv: string;
  /** Books written. */
  books: number;
  /** Removed books never finished: Goodreads has no shelf for them, so they are left out. */
  left: string[];
}

/**
 * A CSV with the columns of a Goodreads export (SPEC 14.3). Ratings are
 * rounded to whole stars, as Goodreads stores them; shelves are the tags;
 * a book with a finished reading is on `read`, with its `Read Count` and last
 * read date, also when it is back in the pile for a reread.
 */
export function exportGoodreads(state: State): GoodreadsExport {
  const rows: string[][] = [[...GOODREADS_COLUMNS]];
  const left: string[] = [];
  for (const b of state.books) {
    const shelf = exclusiveShelf(b);
    if (shelf === undefined) {
      left.push(b.id);
      continue;
    }
    const rating = lastRating(b);
    const isbn13 = b.isbn !== undefined && b.isbn.length === 13 ? b.isbn : '';
    const isbn10 = b.isbn !== undefined && b.isbn.length === 10 ? b.isbn : '';
    const binding = b.formats.includes('paper') ? 'Paperback' : b.formats.includes('ebook') ? 'Kindle Edition' : b.formats.includes('audio') ? 'Audiobook' : '';
    const series = b.series ? ` (${state.seriesNames[b.series.id] ?? b.series.id}, #${b.series.number})` : '';
    rows.push([
      '',
      `${b.title}${series}`,
      b.author[0] ?? '',
      lastFirst(b.author[0] ?? ''),
      b.author.slice(1).join(', '),
      isbn10 === '' ? '' : `="${isbn10}"`,
      isbn13 === '' ? '' : `="${isbn13}"`,
      rating === undefined ? '0' : String(Math.round(rating)),
      '',
      '',
      binding,
      str(b.pages),
      '',
      str(b.year),
      gDate(lastFinished(b)),
      gDate(b.addedOn),
      b.tags.join(', '),
      b.tags.map((t, i) => `${t} (#${i + 1})`).join(', '),
      shelf,
      '',
      '',
      '',
      String(finishedReadings(b).length),
      b.status === 'owned' ? '1' : '0',
    ]);
  }
  return { csv: formatCsv(rows), books: rows.length - 1, left };
}

// ---------------------------------------------------------------------------
// One thematic list (SPEC 14.3): Markdown to read or share, CSV for a spreadsheet
// ---------------------------------------------------------------------------

export type ListExportFormat = 'markdown' | 'csv';

export const LIST_EXPORT_FORMATS: readonly ListExportFormat[] = ['markdown', 'csv'];

/** Where a member of a list stands, in a few words. */
export function listMemberStatus(b: Book): string {
  if (finishedReadings(b).length > 0) {
    const when = lastFinished(b);
    const rating = lastRating(b);
    const again = b.state === 'reading' || b.state === 'waiting' ? ', reading again' : '';
    return `read${when ? ` ${when}` : ''}${rating !== undefined ? `, rated ${rating}/5` : ''}${again}`;
  }
  if (b.state === 'reading' || b.state === 'waiting') return 'reading';
  if (b.state === 'paused') return 'paused';
  if (b.state === 'removed') return 'removed';
  if (b.status === 'owned') return 'to read, owned';
  if (b.status === 'loan') return `to read, on loan${b.loanSource ? ` from ${b.loanSource}` : ''}`;
  if (b.status === 'wanted') return 'to get';
  return 'to read';
}

function listBooks(state: State, list: ReadingList): Book[] {
  return list.members.map((id) => state.books.find((b) => b.id === id)).filter((b): b is Book => b !== undefined);
}

/** Markdown-escapes text written by the user (titles, names, notes); `#` matters only at the start of a line, where user text never is. */
function md(s: string): string {
  return s.replace(/([\\`*_[\]<>])/g, '\\$1');
}

function seriesLabel(state: State, b: Book): string | undefined {
  return b.series ? `${state.seriesNames[b.series.id] ?? b.series.id} #${b.series.number}` : undefined;
}

/**
 * A list as Markdown: title, note, progress, then the books in list order as
 * a task list (`- [x]` read, `- [ ]` not yet). Undefined for an unknown list.
 */
export function exportListMarkdown(state: State, listId: string): string | undefined {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) return undefined;
  const books = listBooks(state, list);
  const done = books.filter((b) => finishedReadings(b).length > 0).length;
  const out: string[] = [`# ${md(list.title)}`, ''];
  if (list.note) out.push(md(list.note), '');
  out.push(`${done} / ${books.length} read${list.status === 'archived' ? `, archived${list.archivedOn ? ` on ${list.archivedOn}` : ''}` : ''}.`, '');
  books.forEach((b, i) => {
    const mark = finishedReadings(b).length > 0 ? 'x' : ' ';
    const series = seriesLabel(state, b);
    const about = [b.author.length > 0 ? md(b.author.join(' & ')) : undefined, b.year !== undefined ? String(b.year) : undefined, series ? md(series) : undefined].filter(Boolean).join(', ');
    out.push(`- [${mark}] ${i + 1}. **${md(b.title)}**${about ? `, ${about}` : ''}: ${md(listMemberStatus(b))}`);
  });
  if (books.length === 0) out.push('No books yet.');
  out.push('', `_Exported from Tsundoku on ${state.asOf}._`, '');
  return out.join('\n');
}

export const LIST_CSV_COLUMNS = ['position', 'id', 'title', 'author', 'year', 'series', 'volume', 'series name', 'list status', 'state', 'status', 'last read', 'rating', 'pages'] as const;

/** A list as CSV: one row per book, in list order. Undefined for an unknown list. */
export function exportListCsv(state: State, listId: string): string | undefined {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) return undefined;
  const rows: string[][] = [[...LIST_CSV_COLUMNS]];
  listBooks(state, list).forEach((b, i) => {
    rows.push([
      String(i + 1),
      b.id,
      b.title,
      b.author.join(' & '),
      str(b.year),
      str(b.series?.id),
      str(b.series?.number),
      b.series ? str(state.seriesNames[b.series.id]) : '',
      listMemberStatus(b),
      b.state,
      b.status,
      str(lastFinished(b)),
      str(lastRating(b)),
      str(b.pages),
    ]);
  });
  return formatCsv(rows);
}

/** A list in the given format, with a file name for it. Undefined for an unknown list. */
export function exportList(state: State, listId: string, format: ListExportFormat): { text: string; fileName: string } | undefined {
  const text = format === 'csv' ? exportListCsv(state, listId) : exportListMarkdown(state, listId);
  if (text === undefined) return undefined;
  return { text, fileName: `${listId}.${format === 'csv' ? 'csv' : 'md'}` };
}
