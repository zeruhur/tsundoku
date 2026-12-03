/**
 * ISO 639-2 language codes, bibliographic (MARC) and terminological forms, to
 * ISO 639-1. Used by the metadata providers (Open Library gives MARC codes)
 * and by the importers (EPUB and MOBI give `it-IT`, `ita`, `fre`, `fra`).
 */
export const ISO639_2_TO_1: Record<string, string> = {
  afr: 'af',
  alb: 'sq',
  sqi: 'sq',
  ara: 'ar',
  arm: 'hy',
  hye: 'hy',
  baq: 'eu',
  eus: 'eu',
  bel: 'be',
  ben: 'bn',
  bos: 'bs',
  bre: 'br',
  bul: 'bg',
  cat: 'ca',
  chi: 'zh',
  zho: 'zh',
  cze: 'cs',
  ces: 'cs',
  dan: 'da',
  dut: 'nl',
  nld: 'nl',
  eng: 'en',
  epo: 'eo',
  est: 'et',
  fin: 'fi',
  fre: 'fr',
  fra: 'fr',
  geo: 'ka',
  kat: 'ka',
  ger: 'de',
  deu: 'de',
  gle: 'ga',
  glg: 'gl',
  gre: 'el',
  ell: 'el',
  heb: 'he',
  hin: 'hi',
  hrv: 'hr',
  hun: 'hu',
  ice: 'is',
  isl: 'is',
  ind: 'id',
  ita: 'it',
  jpn: 'ja',
  kor: 'ko',
  lat: 'la',
  lav: 'lv',
  lit: 'lt',
  mac: 'mk',
  mkd: 'mk',
  may: 'ms',
  msa: 'ms',
  nor: 'no',
  nob: 'nb',
  nno: 'nn',
  per: 'fa',
  fas: 'fa',
  pol: 'pl',
  por: 'pt',
  rum: 'ro',
  ron: 'ro',
  rus: 'ru',
  slo: 'sk',
  slk: 'sk',
  slv: 'sl',
  spa: 'es',
  srp: 'sr',
  swe: 'sv',
  tha: 'th',
  tur: 'tr',
  ukr: 'uk',
  urd: 'ur',
  vie: 'vi',
  wel: 'cy',
  cym: 'cy',
  yid: 'yi',
};

/**
 * A language tag or code to ISO 639-1 (SPEC 12.2): `it`, `it-IT`, `IT_it`,
 * `ita`, `/languages/ita` all give `it`. Undefined when unknown, including
 * `und` and `mul`.
 */
export function normalizeLanguage(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const primary = raw.trim().replace(/^\/languages\//, '').toLowerCase().split(/[-_]/)[0] ?? '';
  if (/^[a-z]{2}$/.test(primary)) return primary;
  if (/^[a-z]{3}$/.test(primary)) return ISO639_2_TO_1[primary];
  return undefined;
}
