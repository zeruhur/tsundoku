import { ascii, cp1252, splitAuthorField, tidy, u16, u32, utf8, validAsin, validIsbn } from './bytes.js';
import type { EbookMetadata } from './types.js';

/**
 * MOBI, AZW and AZW3 (SPEC 12.2): the Palm database header, the MOBI header
 * of record 0 and its EXTH block. These headers are not encrypted, also in
 * books with DRM; the text is never read. KFX files have none of them: they
 * are reported as unreadable, and the caller falls back to the names.
 */

/** EXTH record types used here. */
export const EXTH = { author: 100, isbn: 104, asin: 113, cdeType: 501, title: 503, asin2: 504, language: 524 } as const;

/** Windows primary language ids of the MOBI locale field. */
const LOCALE_LANG: Record<number, string> = {
  0x04: 'zh',
  0x05: 'cs',
  0x06: 'da',
  0x07: 'de',
  0x08: 'el',
  0x09: 'en',
  0x0a: 'es',
  0x0b: 'fi',
  0x0c: 'fr',
  0x0e: 'hu',
  0x10: 'it',
  0x11: 'ja',
  0x12: 'ko',
  0x13: 'nl',
  0x14: 'no',
  0x15: 'pl',
  0x16: 'pt',
  0x19: 'ru',
  0x1d: 'sv',
  0x1f: 'tr',
};

export function readMobi(bytes: Uint8Array): EbookMetadata {
  const meta: EbookMetadata = { kind: 'mobi', authors: [], notes: [] };
  const type = ascii(bytes, 60, 8);
  if (bytes.length < 86 || (type !== 'BOOKMOBI' && type !== 'TEXtREAd')) {
    const magic = ascii(bytes, 0, 8);
    meta.notes.push(magic.startsWith('CONT') || magic.startsWith('êDRMION') || magic.startsWith('PK') ? 'KFX format: headers not readable' : 'no MOBI header');
    return meta;
  }
  const rec0 = u32(bytes, 78);
  const pdbName = tidy(ascii(bytes, 0, 32).split('\0')[0]!.replace(/_/g, ' '));
  if (rec0 + 16 > bytes.length || ascii(bytes, rec0 + 16, 4) !== 'MOBI') {
    if (pdbName) meta.title = pdbName;
    meta.notes.push('no MOBI header in record 0');
    return meta;
  }
  if (u16(bytes, rec0 + 12) !== 0) meta.notes.push('encrypted text (metadata read from the headers)');
  const headerLength = u32(bytes, rec0 + 20);
  const decode = u32(bytes, rec0 + 28) === 65001 ? utf8 : cp1252;
  const nameOffset = u32(bytes, rec0 + 84);
  const nameLength = u32(bytes, rec0 + 88);
  const fullName = nameLength > 0 && nameLength < 4096 && rec0 + nameOffset + nameLength <= bytes.length ? tidy(decode(bytes.subarray(rec0 + nameOffset, rec0 + nameOffset + nameLength))) : undefined;
  const locale = u32(bytes, rec0 + 92);

  const exth = new Map<number, string[]>();
  if (headerLength >= 116 && (u32(bytes, rec0 + 128) & 0x40) !== 0) {
    const at = rec0 + 16 + headerLength;
    if (ascii(bytes, at, 4) === 'EXTH') {
      const count = u32(bytes, at + 8);
      let p = at + 12;
      for (let i = 0; i < count && p + 8 <= bytes.length; i++) {
        const t = u32(bytes, p);
        const len = u32(bytes, p + 4);
        if (len < 8 || p + len > bytes.length) break;
        const v = tidy(decode(bytes.subarray(p + 8, p + len)));
        if (v !== undefined) exth.set(t, [...(exth.get(t) ?? []), v]);
        p += len;
      }
    }
  }
  const one = (t: number) => exth.get(t)?.[0];

  const title = one(EXTH.title) ?? fullName ?? pdbName;
  if (title) meta.title = title;
  meta.authors = [...new Set((exth.get(EXTH.author) ?? []).flatMap((a) => splitAuthorField(a)))];
  const isbn = (exth.get(EXTH.isbn) ?? []).map(validIsbn).find((x) => x !== undefined);
  if (isbn) meta.isbn = isbn;
  const asin = [...(exth.get(EXTH.asin) ?? []), ...(exth.get(EXTH.asin2) ?? [])].map(validAsin).find((x) => x !== undefined);
  if (asin) meta.asin = asin;
  const lang = one(EXTH.language) ?? LOCALE_LANG[locale & 0xff];
  if (lang) meta.language = lang;
  if (!one(EXTH.title) && !fullName) meta.notes.push('title from the database name');
  return meta;
}
