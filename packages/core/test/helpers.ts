import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');

export function readExample(name: string): string {
  return readFileSync(resolve(repoRoot, 'examples', name), 'utf8');
}

export function readFixture(name: string): string {
  return readFileSync(resolve(here, 'fixtures', name), 'utf8');
}

/** The full example from SPEC 2.4. */
export const SPEC_EXAMPLE = `; pile
+ 2025-01-10 [citinv] Calvino | Le città invisibili | 164p it year:1972 owned isbn:9788804668237 #fiction ~light ~reflective
+ 2026-11-02 [braudel] Braudel | Il Mediterraneo | 1200p it wanted via:buy #history ~dense
+ 2026-11-15 [lefthand] Le Guin | The Left Hand of Darkness | 320p en year:1969 wanted via:library #scifi

; log
> 2025-02-01 citinv
= 2025-02-15 citinv *4 | first read, a bit cold
@ 2026-11-20 braudel owned | bought used
@ 2026-11-22 lefthand loan:library due:2027-01-15
> 2026-11-24 braudel
x 2026-11-25 braudel | too dense right now
- 2026-11-26 braudel pause:3m
^ 2026-10-30 citinv | want to go back to it
> 2026-11-03 citinv
= 2026-11-20 citinv *4.5 | now I get it, the thin cities
`;
