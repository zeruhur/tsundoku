import { parseCsv } from '../csv.js';
import { deriveId, deriveSeriesId, ID_MAX, uniqueId } from '../ids.js';
import { normalizeLanguage } from '../languages.js';
import { createSeriesIdAssigner, detectParenSeries, detectVolumeSeries, seriesIdsOf, seriesNameEvents } from '../series.js';
import { isTag } from '../tokens.js';
import type { AddEvent, Format, State, Token } from '../types.js';
import { formatLine } from '../writer.js';
import { DuplicateIndex, formatFromBinding, importDate, normalizeAsin } from './common.js';
import { cleanIsbn, type ImportResult, type ImportSummary } from './goodreads.js';

/** The fields a generic CSV can fill (SPEC 12.3). */
export type CsvField = 'title' | 'author' | 'isbn' | 'asin' | 'date' | 'pages' | 'language' | 'format' | 'status' | 'tags';

export const CSV_FIELDS: readonly CsvField[] = ['title', 'author', 'isbn', 'asin', 'date', 'pages', 'language', 'format', 'status', 'tags'];

/** Header aliases, lowercase (SPEC 12.3). */
export const CSV_HEADER_ALIASES: Record<string, CsvField> = {
  title: 'title',
  author: 'author',
  authors: 'author',
  isbn: 'isbn',
  isbn13: 'isbn',
  isbn10: 'isbn',
  asin: 'asin',
  date: 'date',
  added: 'date',
  'date added': 'date',
  'purchase date': 'date',
  purchasedate: 'date',
  acquired: 'date',
  pages: 'pages',
  'page count': 'pages',
  language: 'language',
  lang: 'language',
  format: 'format',
  binding: 'format',
  status: 'status',
  tags: 'tags',
  shelves: 'tags',
};

export type ImportStatus = 'owned' | 'wanted' | 'unknown';

export interface CsvImportOptions {
  /** Date of the import, for the `; import csv DATE` comment. */
  importDate: string;
  /** Custom header names to fields, for example `{"Nome": "title"}`. Wins over the aliases. */
  map?: Record<string, CsvField>;
  /** Format for rows that have none (default: no format). */
  format?: Format;
  /** Status for rows that have none (default `owned`). */
  status?: ImportStatus;
}

function clean(s: string | undefined): string {
  return (s ?? '').trim().replace(/ \| /g, ' / ').replace(/\s+/g, ' ');
}

/** Several authors separated by `;` or ` & ` (SPEC 12.3). */
export function splitCsvAuthors(s: string): string[] {
  return s
    .split(/\s*;\s*|\s+&\s+/)
    .map((a) => clean(a))
    .filter((a) => a !== '');
}

function statusOf(raw: string): ImportStatus | undefined {
  const s = raw.trim().toLowerCase();
  if (s === 'owned') return 'owned';
  if (s === 'wanted') return 'wanted';
  if (s === '?' || s === 'unknown') return 'unknown';
  return undefined;
}

function toTag(name: string): string | undefined {
  const t = name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return t !== '' && isTag(`#${t}`) ? t : undefined;
}

/**
 * Columns to fields: `map` first (exact header, then case-insensitive), then
 * the aliases. When two columns give the same field, the first one wins.
 */
export function resolveCsvColumns(header: string[], map: Record<string, CsvField> = {}): { columns: Map<CsvField, number>; ignored: string[]; warnings: string[] } {
  const lowerMap = new Map(Object.entries(map).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const columns = new Map<CsvField, number>();
  const ignored: string[] = [];
  const warnings: string[] = [];
  header.forEach((raw, i) => {
    const h = raw.trim();
    const field = map[h] ?? lowerMap.get(h.toLowerCase()) ?? CSV_HEADER_ALIASES[h.toLowerCase()];
    if (field === undefined) {
      if (h !== '') ignored.push(h);
      return;
    }
    if (columns.has(field)) {
      warnings.push(`columns "${header[columns.get(field)!]!.trim()}" and "${h}" both give ${field}: the first is used`);
      return;
    }
    columns.set(field, i);
  });
  return { columns, ignored, warnings };
}

/**
 * Converts a simple CSV table into `+` lines (SPEC 12.3). Pure: it reads
 * `existing` but never changes it. Duplicates, ids and the summary work as in
 * the Goodreads import.
 */
export function importCsv(csv: string, existing: State, opts: CsvImportOptions): ImportResult {
  const rows = parseCsv(csv);
  const header = rows[0] ?? [];
  const records = rows.slice(1);
  const summary: ImportSummary = { rows: records.length, added: 0, merged: 0, skipped: 0, skippedByShelf: {}, doubtful: [], warnings: [], lines: 0 };
  const { columns, ignored, warnings } = resolveCsvColumns(header, opts.map);
  summary.warnings.push(...warnings);
  const missing = (['title', 'author'] as const).filter((f) => !columns.has(f));
  if (missing.length > 0) {
    summary.warnings.push(`missing columns for ${missing.join(' and ')}; give them with --map, for example {"Name": "title"}`);
    return { lines: [], summary };
  }
  if (ignored.length > 0) summary.warnings.push(`columns not used: ${ignored.join(', ')}`);

  const rowsIn: ImportRecord[] = records.map((r, idx) => ({
    row: idx + 2,
    cell: (f: CsvField) => {
      const i = columns.get(f);
      return i === undefined ? '' : (r[i] ?? '').trim();
    },
  }));
  const names = new Map<string, string>();
  const out = planRecords(rowsIn, existing, opts, summary, names);
  // Names of the new series (SPEC 14.1), before the books that use them.
  const named = seriesNameEvents(existing, seriesIdsOf(out), names, opts.importDate);
  summary.lines = named.length + out.length;
  const lines = out.length === 0 ? [] : [`; import csv ${opts.importDate}`, ...named.map(formatLine), ...out.map(formatLine)];
  return { lines, summary };
}

/** One record of a table-like source: its number (for messages) and its values by field. */
export interface ImportRecord {
  row: number;
  cell: (f: CsvField) => string;
  /** Notes to list as doubtful for this record. */
  notes?: string[];
}

export interface RecordOptions {
  format?: Format;
  status?: ImportStatus;
  /** A series written in the title in a source-specific way, tried before the `(Series, #N)` rule. */
  titleSeries?: (title: string) => { base: string; name: string; number: number } | undefined;
}

/**
 * Turns records into `+` events, as `import csv` does (SPEC 12.3): skips
 * records without title or author, merges duplicates (ISBN, ASIN, author and
 * title), reads the series from the title, derives unique ids. Fills `summary`.
 */
export function planRecords(records: ImportRecord[], existing: State, opts: RecordOptions, summary: ImportSummary, seriesNames?: Map<string, string>): AddEvent[] {
  const seriesId = createSeriesIdAssigner(existing.books.map((b) => b.series?.id).filter((id): id is string => id !== undefined));
  const taken = new Set(existing.books.map((b) => b.id));
  const index = DuplicateIndex.of(existing, (b) => b.id);
  const out: AddEvent[] = [];

  records.forEach(({ row, cell, notes }) => {
    const title = clean(cell('title'));
    const authors = splitCsvAuthors(cell('author'));
    const doubt = (reason: string) => summary.doubtful.push({ row, title: title || '(no title)', reason });
    if (title === '' || authors.length === 0) {
      summary.skipped++;
      doubt('missing title or author: skipped');
      return;
    }

    const isbnRaw = cell('isbn');
    const isbn = cleanIsbn(isbnRaw);
    if (isbnRaw.replace(/[="\s]/g, '') !== '' && isbn === undefined) doubt(`invalid ISBN "${isbnRaw}": not imported`);
    const asinRaw = cell('asin');
    const asin = normalizeAsin(asinRaw);
    if (asinRaw !== '' && asin === undefined) doubt(`invalid ASIN "${asinRaw}": not imported`);

    const keys = { isbn, asin, author: authors[0]!, titles: [title] };
    const match = index.find(keys);
    if (match !== undefined) {
      summary.merged++;
      index.add(keys, match);
      return;
    }

    const dateRaw = cell('date');
    const date = importDate(dateRaw);
    if (dateRaw !== '' && date === undefined) doubt(`invalid date "${dateRaw}": added without a date`);

    const tokens: Token[] = [];
    const pagesRaw = cell('pages');
    if (/^\d+$/.test(pagesRaw) && Number(pagesRaw) > 0) tokens.push({ kind: 'pages', value: Number(pagesRaw) });
    else if (pagesRaw !== '') doubt(`invalid pages "${pagesRaw}": not imported`);
    const langRaw = cell('language');
    const lang = normalizeLanguage(langRaw);
    if (lang) tokens.push({ kind: 'language', value: lang });
    else if (langRaw !== '') doubt(`unknown language "${langRaw}": not imported`);

    for (const n of notes ?? []) doubt(n);

    let bookTitle = title;
    const paren = opts.titleSeries?.(title) ?? detectParenSeries(title);
    if (paren) {
      bookTitle = paren.base;
      tokens.push({ kind: 'series', id: seriesId(paren.name), number: paren.number });
    } else {
      const vol = detectVolumeSeries(title);
      if (vol) doubt(`title suggests series "${deriveSeriesId(vol.name) ?? vol.name}" volume ${vol.number}; set it with series:ID/N`);
    }

    const statusRaw = cell('status');
    const status = statusOf(statusRaw) ?? opts.status ?? 'owned';
    if (statusRaw !== '' && statusOf(statusRaw) === undefined) doubt(`unknown status "${statusRaw}": ${status === 'unknown' ? '?' : status} used`);
    tokens.push({ kind: 'status', value: status });

    const formatRaw = cell('format');
    const format = formatFromBinding(formatRaw) ?? opts.format;
    if (formatRaw !== '' && formatFromBinding(formatRaw) === undefined && !/unknown/i.test(formatRaw)) doubt(`unknown format "${formatRaw}"${opts.format ? `: format:${opts.format} used` : ''}`);
    if (format) tokens.push({ kind: 'format', value: format });

    if (isbn) tokens.push({ kind: 'isbn', value: isbn });
    if (asin) tokens.push({ kind: 'asin', value: asin });
    const tags = new Set<string>();
    for (const name of cell('tags').split(/[,;]/)) {
      if (name.trim() === '') continue;
      const tag = toTag(name);
      if (tag) tags.add(tag);
      else doubt(`tag "${name.trim()}" is not valid: dropped`);
    }
    for (const t of tags) tokens.push({ kind: 'tag', value: t });

    const base = deriveId(authors, bookTitle) ?? `csv-${row}`.slice(0, ID_MAX);
    const id = uniqueId(base.length >= 3 ? base : `${base}-csv`, (x) => taken.has(x));
    taken.add(id);
    out.push({ op: '+', line: 0, date: date ?? null, id, authors, title: bookTitle, tokens });
    index.add({ ...keys, titles: bookTitle === title ? [title] : [bookTitle, title] }, id);
    summary.added++;
  });
  if (seriesNames) for (const [id, name] of seriesId.names) if (!seriesNames.has(id)) seriesNames.set(id, name);
  return out;
}
