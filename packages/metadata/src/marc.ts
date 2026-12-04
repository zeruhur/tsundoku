import { ISO639_2_TO_1 } from '@zeruhur/tsundoku-core';

/**
 * MARC language codes (as used by Open Library, `/languages/ita`) to ISO 639-1.
 * Unknown codes give no language (SPEC 9.2). The table lives in core, shared
 * with the importers.
 */
export const MARC_TO_ISO: Record<string, string> = ISO639_2_TO_1;

/** `/languages/ita` or `ita` to `it`; undefined when unknown. */
export function marcToIso(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const c = code.replace(/^\/languages\//, '').toLowerCase();
  return MARC_TO_ISO[c];
}
