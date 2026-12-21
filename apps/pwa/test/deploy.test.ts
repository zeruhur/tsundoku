import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CSP, netlifyHeadersFile, SECURITY_HEADERS } from '../src/sw-source';
import { THIRD_PARTIES } from '../src/views/privacy';

describe('CSP', () => {
  it('limits connect-src to the hosts the app actually calls, not every https host', () => {
    const connectSrc = CSP.split('; ').find((d) => d.startsWith('connect-src'));
    expect(connectSrc).toBe("connect-src 'self' https://api.github.com https://openlibrary.org https://covers.openlibrary.org https://archive.org https://*.archive.org https://www.googleapis.com");
  });

  it('keeps img-src open, since a manual cover: URL or an uncooperative cover host falls back to a plain <img>', () => {
    expect(CSP).toContain('img-src \'self\' data: blob: https:');
  });

  it('allows exactly the hosts the privacy page discloses, so the two never drift apart', () => {
    const connectSrc = CSP.split('; ').find((d) => d.startsWith('connect-src'))!;
    const allowed = connectSrc.split(' ').slice(2).map((h) => h.replace('https://', ''));
    const disclosed = THIRD_PARTIES.flatMap((tp) => tp.hosts);
    expect(allowed.sort()).toEqual(disclosed.sort());
  });
});

describe('SECURITY_HEADERS', () => {
  it('adds frame-ancestors on top of the CSP used in the meta tag', () => {
    expect(SECURITY_HEADERS['Content-Security-Policy']).toBe(`${CSP}; frame-ancestors 'none'`);
  });
});

describe('netlifyHeadersFile', () => {
  it('writes one path and one indented line per header, as Netlify expects', () => {
    const out = netlifyHeadersFile({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' });
    expect(out).toBe('/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n');
  });
});

describe('vercel.json', () => {
  it('matches SECURITY_HEADERS, so Netlify and Vercel stay in sync', () => {
    const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const headers = Object.fromEntries(vercel.headers[0]!.headers.map((h) => [h.key, h.value]));
    expect(headers).toEqual(SECURITY_HEADERS);
  });
});
