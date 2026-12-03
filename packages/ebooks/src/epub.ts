import { splitAuthorField, tidy, utf8, validAsin, validIsbn } from './bytes.js';
import { fromBytes, isByteSource, openZip, type ByteSource, type ZipReader } from './source.js';
import type { EbookMetadata, ReadOptions } from './types.js';
import { attr, decodeXmlEntities, findAll, parseXml, type XmlElement } from './xml.js';

/**
 * EPUB 2 and 3 (SPEC 12.2): the OPF package document named by
 * `META-INF/container.xml`. Title, creators with role `aut` (or no role),
 * language, ISBN and ASIN identifiers, series from EPUB 3
 * `belongs-to-collection` or Calibre `calibre:series`, and optionally the
 * number of words of the spine documents.
 */

/** Resolves `href` against the folder of the OPF, as a ZIP entry name. */
function resolveHref(opfPath: string, href: string): string {
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const parts = (base + decodeURIComponentSafe(href.split('#')[0]!)).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function refinesOf(metas: XmlElement[], id: string | undefined, property: string): string | undefined {
  if (!id) return undefined;
  return tidy(metas.find((m) => attr(m, 'refines') === `#${id}` && attr(m, 'property') === property)?.text);
}

function seriesNumber(raw: string | undefined): number | undefined {
  const n = Number((raw ?? '').trim());
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

/** Visible text of an XHTML document. */
export function xhtmlText(html: string): string {
  return decodeXmlEntities(
    html
      .replace(/<head[\s\S]*?<\/head>/gi, ' ')
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  );
}

let segmenter: Intl.Segmenter | undefined;

/** Words in a text, with a Unicode word segmenter so that Japanese and Chinese count too (SPEC 12.2). */
export function countWords(text: string): number {
  segmenter ??= new Intl.Segmenter('und', { granularity: 'word' });
  let n = 0;
  for (const s of segmenter.segment(text)) if (s.isWordLike) n++;
  return n;
}

export function readEpub(input: Uint8Array | ByteSource, opts: ReadOptions = {}): EbookMetadata {
  const meta: EbookMetadata = { kind: 'epub', authors: [], notes: [] };
  const src = isByteSource(input) ? input : fromBytes(input);
  let zip: ZipReader;
  const files: Record<string, Uint8Array> = {};
  try {
    zip = openZip(src);
    for (const n of zip.names) {
      if (n === 'META-INF/container.xml' || n === 'META-INF/encryption.xml' || n === 'META-INF/rights.xml' || /\.opf$/i.test(n)) {
        const data = zip.get(n);
        if (data) files[n] = data;
      }
    }
  } catch {
    const head = src.read(0, 64);
    if (head.length > 0 && head.every((b) => b === 0)) meta.notes.push('damaged file: only zero bytes');
    else if (head[0] === 0x50 && head[1] === 0x4b && head.some((b, i) => b === 0xef && head[i + 1] === 0xbf && head[i + 2] === 0xbd)) meta.notes.push('damaged file: changed by a text conversion');
    else meta.notes.push('not a readable EPUB (ZIP)');
    return meta;
  }
  if (zip.damaged) meta.notes.push('damaged file (cut short): read from its first entries');
  const container = files['META-INF/container.xml'];
  const rootfile = container ? findAll(parseXml(utf8(container)), 'rootfile')[0] : undefined;
  let opfPath = rootfile ? attr(rootfile, 'full-path') : undefined;
  if (!opfPath || !files[opfPath]) opfPath = Object.keys(files).find((n) => /\.opf$/i.test(n));
  if (!opfPath || !files[opfPath]) {
    meta.notes.push('no OPF package document');
    return meta;
  }
  const opf = parseXml(utf8(files[opfPath]!));
  const metadata = findAll(opf, 'metadata')[0] ?? opf;
  const metas = findAll(metadata, 'meta');

  // Title: EPUB 3 may mark the main title with title-type; otherwise the first.
  const titles = findAll(metadata, 'title').filter((t) => t.name.toLowerCase().startsWith('dc:') || t.name === 'title');
  const main = titles.find((t) => refinesOf(metas, t.attrs['id'], 'title-type') === 'main') ?? titles[0];
  const title = tidy(main?.text);
  if (title) meta.title = title;

  // Creators: role `aut` from opf:role (EPUB 2) or a refining meta (EPUB 3); no role counts as author.
  const creators = findAll(metadata, 'creator').map((c) => ({ name: tidy(c.text), role: (attr(c, 'role') ?? refinesOf(metas, c.attrs['id'], 'role'))?.toLowerCase() }));
  const authors = creators.filter((c) => c.role === undefined || c.role === 'aut').flatMap((c) => splitAuthorField(c.name));
  meta.authors = [...new Set(authors)];

  const lang = tidy(findAll(metadata, 'language')[0]?.text);
  if (lang) meta.language = lang;

  for (const id of findAll(metadata, 'identifier')) {
    const value = tidy(id.text) ?? '';
    const scheme = (attr(id, 'scheme') ?? refinesOf(metas, id.attrs['id'], 'identifier-type') ?? '').toLowerCase();
    if (!meta.isbn) {
      const raw = value.replace(/^urn:isbn:|^isbn:?/i, '');
      const isbn = scheme === 'isbn' || /^urn:isbn:|^isbn/i.test(value) || /^[\d-]{10,17}X?$/i.test(value) ? validIsbn(raw) : undefined;
      if (isbn) meta.isbn = isbn;
    }
    if (!meta.asin && (/asin|amazon|mobi/.test(scheme) || /^urn:asin:/i.test(value))) {
      const asin = validAsin(value.replace(/^urn:asin:/i, ''));
      if (asin) meta.asin = asin;
    }
  }

  // Series: EPUB 3 collection, else Calibre.
  const collection = metas.find((m) => attr(m, 'property') === 'belongs-to-collection' && (refinesOf(metas, m.attrs['id'], 'collection-type') ?? 'series') === 'series');
  if (collection) {
    const name = tidy(collection.text);
    const number = seriesNumber(refinesOf(metas, collection.attrs['id'], 'group-position'));
    if (name && number !== undefined) meta.series = { name, number };
    else if (name) meta.notes.push(`series "${name}" without a position`);
  }
  if (!meta.series) {
    const calibre = (key: string) => tidy(metas.find((m) => attr(m, 'name') === key)?.attrs['content']);
    const name = calibre('calibre:series');
    const number = seriesNumber(calibre('calibre:series_index') ?? '1');
    if (name && number !== undefined) meta.series = { name, number };
  }

  if (opts.countWords) {
    const encrypted = files['META-INF/rights.xml'] !== undefined;
    const encryption = files['META-INF/encryption.xml'] ? utf8(files['META-INF/encryption.xml']) : '';
    const manifest = new Map(findAll(opf, 'item').map((it) => [it.attrs['id'] ?? '', it]));
    const spine = findAll(opf, 'itemref')
      .map((r) => manifest.get(r.attrs['idref'] ?? ''))
      .filter((it): it is XmlElement => it !== undefined && /html/i.test(it.attrs['media-type'] ?? 'xhtml'))
      .map((it) => resolveHref(opfPath!, it.attrs['href'] ?? ''));
    const spineEncrypted = spine.some((p) => encryption.includes(p.split('/').pop()!));
    if (encrypted || spineEncrypted) meta.notes.push('encrypted text: words not counted');
    else if (spine.length > 0) {
      let words = 0;
      for (const p of spine) {
        const doc = zip.get(p);
        if (doc) words += countWords(xhtmlText(utf8(doc)));
      }
      if (words > 0) meta.words = words;
    }
  }
  return meta;
}
