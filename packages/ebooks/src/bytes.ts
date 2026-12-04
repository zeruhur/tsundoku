/** Byte helpers. Everything works on `Uint8Array`: no Node or browser file APIs. */

export function u16(b: Uint8Array, at: number): number {
  return ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
}

export function u32(b: Uint8Array, at: number): number {
  return (((b[at] ?? 0) << 24) >>> 0) + ((b[at + 1] ?? 0) << 16) + ((b[at + 2] ?? 0) << 8) + (b[at + 3] ?? 0);
}

/** One character per byte (ISO 8859-1), so string offsets are byte offsets. */
export function latin1(b: Uint8Array, start = 0, end = b.length): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = start; i < end; i += CHUNK) s += String.fromCharCode(...b.subarray(i, Math.min(end, i + CHUNK)));
  return s;
}

export function ascii(b: Uint8Array, start: number, length: number): string {
  return latin1(b, start, Math.min(b.length, start + length));
}

export function utf8(b: Uint8Array): string {
  return new TextDecoder('utf-8').decode(b);
}

/** Windows-1252, the other encoding of MOBI headers. */
export function cp1252(b: Uint8Array): string {
  return new TextDecoder('windows-1252').decode(b);
}

/** A string of byte-characters (from `latin1`) back to bytes. */
export function bytesOf(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Collapses whitespace and trims; undefined when nothing is left. */
export function tidy(s: string | undefined): string | undefined {
  const t = (s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
}

/** Checks the check digit of an ISBN-10 or ISBN-13 (hyphens and spaces ignored). */
export function validIsbn(raw: string): string | undefined {
  const s = raw.replace(/[-\s]/g, '').toUpperCase();
  // A placeholder some producers write, such as 0000000000000.
  if (/^(\d)\1+$/.test(s)) return undefined;
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(s[12]) ? s : undefined;
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i);
    return sum % 11 === 0 ? s : undefined;
  }
  return undefined;
}

/** An Amazon ASIN: 10 uppercase letters and digits, Kindle books start with `B`. */
export function validAsin(raw: string | undefined): string | undefined {
  const s = (raw ?? '').trim().toUpperCase();
  return /^B[0-9A-Z]{9}$/.test(s) ? s : undefined;
}

/** Several authors in one field: `;` and ` & ` separate them. */
export function splitAuthorField(s: string | undefined): string[] {
  return (s ?? '')
    .split(/\s*;\s*|\s+&\s+/)
    .map((a) => tidy(a))
    .filter((a): a is string => a !== undefined);
}

/** `Le Guin, Ursula K.` to `Ursula K. Le Guin`; other forms unchanged. */
export function invertName(name: string): string {
  const m = /^([^,]+),\s*([^,]+)$/.exec(name.trim());
  if (!m) return name.trim();
  const last = m[1]!.trim();
  const first = m[2]!.trim();
  // "Smith, Jr." or a list "A, B" is not an inverted name.
  if (/^(jr|sr|ii|iii|iv)\.?$/i.test(first) || first.split(/\s+/).length > 3 || last.split(/\s+/).length > 3) return name.trim();
  return `${first} ${last}`;
}
