import type { State } from '../types.js';
import { formatLine } from '../writer.js';
import { seriesIdsOf, seriesNameEvents } from '../series.js';
import { planRecords, type CsvField, type ImportRecord, type ImportStatus } from './csvgeneric.js';
import type { ImportResult, ImportSummary } from './goodreads.js';

/**
 * The Kindle library as Kindle for PC caches it (SPEC 12.4):
 * `KindleSyncMetadataCache.xml`, one `<meta_data>` per item of the account,
 * downloaded or not. Books (`EBOK`) become `+` lines with `format:ebook` and
 * `asin:`; samples, personal documents, dictionaries and other items are
 * counted and skipped.
 */

export interface KindleItem {
  asin?: string;
  title?: string;
  authors: string[];
  /** YYYY-MM-DD, from `purchase_date`. */
  purchased?: string;
  /** `EBOK` (book), `EBSP` (sample), `PDOC` (personal document), ... */
  contentType?: string;
  /** Origin types, such as `Purchase`; others mean the book is not owned (a loan, a subscription). */
  origins: string[];
}

export interface KindleImportOptions {
  /** Date of the import, for the `; import kindle DATE` comment. */
  importDate: string;
  /** Status of purchased books (default `owned`). */
  status?: ImportStatus;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text of every `<tag ...>text</tag>` in `xml`, in order. Tags are matched without case. */
function texts(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  return [...xml.matchAll(re)].map((m) => decode(m[1]!)).filter((t) => t !== '');
}

/** `Le Guin, Ursula K.` to `Ursula K. Le Guin`; other names as they are. */
function invertName(name: string): string {
  const m = /^([^,]+),\s*([^,]+)$/.exec(name);
  return m ? `${m[2]!.trim()} ${m[1]!.trim()}` : name;
}

/** The items of a `KindleSyncMetadataCache.xml`. Never throws: an unreadable file gives no items. */
export function parseKindleCatalog(xml: string): KindleItem[] {
  return [...xml.matchAll(/<meta_data(?:\s[^>]*)?>([\s\S]*?)<\/meta_data>/gi)].map((m) => {
    const block = m[1]!;
    const authorsBlock = /<authors(?:\s[^>]*)?>([\s\S]*?)<\/authors>/i.exec(block)?.[1] ?? block;
    const authors = [...new Set(texts(authorsBlock, 'author').map(invertName))];
    const item: KindleItem = { authors, origins: texts(/<origins(?:\s[^>]*)?>([\s\S]*?)<\/origins>/i.exec(block)?.[1] ?? '', 'type') };
    const asin = texts(block, 'ASIN')[0];
    if (asin) item.asin = asin.toUpperCase();
    const title = texts(block, 'title')[0];
    if (title) item.title = title;
    const purchased = /^(\d{4}-\d{2}-\d{2})/.exec(texts(block, 'purchase_date')[0] ?? '')?.[1];
    if (purchased) item.purchased = purchased;
    const type = texts(block, 'cde_contenttype')[0];
    if (type) item.contentType = type.toUpperCase();
    return item;
  });
}

const SKIPPED_TYPES: Record<string, string> = { EBSP: 'samples', PDOC: 'personal documents' };

/** `(English Edition)`, `(Italian Edition)`, `(Edizione italiana)`: Amazon's edition suffix, not part of the title. */
export function stripEditionSuffix(title: string): string {
  // Anywhere in the title: Amazon may put it before a series group, `Title (Edizione italiana) (Series Book 1)`.
  return title
    .replace(/\s*\((?:[\p{L}-]+ Edition|Edizione [\p{L}]+|Édition [\p{L}]+|Edición [\p{L}]+|[\p{L}]+ Ausgabe)\)/giu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Words that mark a publisher, an imprint or a publisher's series in a title
 * group: `(Fanucci Editore)`, `(eNewton Classici)`, `(Oscar scrittori moderni Vol. 752)`.
 */
const PUBLISHER_WORDS =
  /\b(?:edit(?:ore|ori|rice)|edizioni|editions|e?newton|fanucci|leggereditore|adelphi|einaudi|mondadori|oscar|feltrinelli|garzanti|rizzoli|bur|giunti|mulino|gollancz|universale|tascabili|economica|supercoralli|classici|classics|narrativa|saggi|saggistica|masterworks|urania|pocket|smashwords|j-pop|delphi|gaja scienza|intersezioni|ingrandimenti|stile libero|il sapere|manuali|zeroquarantanove|bigsur|collezione sur|crescita personale|farsi un['’]idea)\b/iu;

/** `(Illustrated)`, `(Expanded, Annotated)`, `(Italian Translation)`: notes on the edition. */
const EDITION_NOTE = /^(?:(?:illustrated|annotated|expanded|unabridged|[\p{L}]+ translation)(?:,\s*|\s+|$))+$/iu;

/** A number this high in a group is a publisher's catalog number, not a volume of a series. */
const CATALOG_NUMBER = /(?:#|\b(?:Book|Libro|Vol\.?|Volume|Volumen|Tome|Tomo|Band|n\.)\s*)(\d{3,})\s*$/i;

/**
 * The title without the groups Amazon adds that are not part of it: the
 * edition, notes on the edition, the publisher or its series, and catalog
 * numbers (SPEC 12.4).
 */
export function cleanKindleTitle(title: string): string {
  return stripEditionSuffix(title)
    .replace(/\s*\(([^()]*)\)/g, (group: string, inner: string) => (PUBLISHER_WORDS.test(inner) || EDITION_NOTE.test(inner.trim()) || CATALOG_NUMBER.test(inner) ? '' : group))
    .replace(/\s+/g, ' ')
    .trim();
}

/** `Title (Series Book 2)`, `Title (Series, Libro 2)`: the series as Amazon writes it in titles. */
export function kindleTitleSeries(title: string): { base: string; name: string; number: number } | undefined {
  const VOLUME = String.raw`(?:Book|Libro|Vol\.?|Volume|Volumen|Tome|Tomo|Band)\s*(\d+(?:\.\d+)?)`;
  // `Title (Series Book 2)`, `Title (Series, Libro 2)`, `Title (Series - Libro 2)`.
  const paren = new RegExp(String.raw`\s*\(([^()]+?)\s*(?:,|[-–—])?\s*${VOLUME}\)\s*$`, 'i').exec(title);
  // `Title - Series vol. 2`, as some Italian publishers write it.
  const dashed = paren ? null : new RegExp(String.raw`\s+[-–—]\s+([^-–—()]+?)\s+${VOLUME}\s*$`, 'i').exec(title);
  const m = paren ?? dashed;
  if (!m) return undefined;
  const base = title.slice(0, m.index).trim();
  const name = m[1]!.trim();
  return base === '' || name === '' ? undefined : { base, name, number: Number(m[2]) };
}

/**
 * Converts a Kindle for PC catalog into `+` lines (SPEC 12.4). Pure: it reads
 * `existing` but never changes it. Books bought have `owned`; books with
 * other origins only (Kindle Unlimited, Prime Reading, loans) get `?` and are
 * listed as doubtful.
 */
export function importKindleCatalog(xml: string, existing: State, opts: KindleImportOptions): ImportResult {
  const items = parseKindleCatalog(xml);
  const summary: ImportSummary = { rows: items.length, added: 0, merged: 0, skipped: 0, skippedByShelf: {}, doubtful: [], warnings: [], lines: 0 };
  if (items.length === 0) {
    summary.warnings.push('no <meta_data> items: is this a KindleSyncMetadataCache.xml file?');
    return { lines: [], summary };
  }
  const records: ImportRecord[] = [];
  items.forEach((it, i) => {
    const type = it.contentType ?? 'EBOK';
    if (type !== 'EBOK') {
      const kind = SKIPPED_TYPES[type] ?? `other items (${type})`;
      summary.skippedByShelf[kind] = (summary.skippedByShelf[kind] ?? 0) + 1;
      summary.skipped++;
      return;
    }
    if (it.origins.some((o) => /dictionary/i.test(o))) {
      summary.skippedByShelf['dictionaries'] = (summary.skippedByShelf['dictionaries'] ?? 0) + 1;
      summary.skipped++;
      return;
    }
    const bought = it.origins.length === 0 || it.origins.some((o) => /purchase/i.test(o));
    const notes = bought ? [] : [`origin ${it.origins.join(', ')}: status ? (not bought)`];
    const values: Partial<Record<CsvField, string>> = {
      title: cleanKindleTitle(it.title ?? ''),
      author: it.authors.join('; '),
      asin: it.asin ?? '',
      date: it.purchased ?? '',
      status: bought ? (opts.status === 'unknown' ? '?' : (opts.status ?? 'owned')) : '?',
    };
    records.push({ row: i + 1, cell: (f) => values[f] ?? '', notes });
  });
  const names = new Map<string, string>();
  const out = planRecords(records, existing, { format: 'ebook', titleSeries: kindleTitleSeries }, summary, names);
  // Names of the new series (SPEC 14.1), before the books that use them.
  const named = seriesNameEvents(existing, seriesIdsOf(out), names, opts.importDate);
  summary.lines = named.length + out.length;
  const lines = out.length === 0 ? [] : [`; import kindle ${opts.importDate}`, ...named.map(formatLine), ...out.map(formatLine)];
  return { lines, summary };
}
