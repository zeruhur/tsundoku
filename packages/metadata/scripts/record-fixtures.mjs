// Records the Google Books responses used by the metadata tests.
//
//   GOOGLE_BOOKS_API_KEY=... node packages/metadata/scripts/record-fixtures.mjs
//
// Writes packages/metadata/test/fixtures/googlebooks/recorded/*.json. The tests
// parse every recorded file, to check the field names against the parser. The
// key is sent to Google only; it is not written to disk.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const key = process.env.GOOGLE_BOOKS_API_KEY;
const out = join(dirname(fileURLToPath(import.meta.url)), '../test/fixtures/googlebooks/recorded');
mkdirSync(out, { recursive: true });
const base = 'https://www.googleapis.com/books/v1/volumes';
const q = (s) => `${base}?q=${encodeURIComponent(s)}&maxResults=10${key ? `&key=${encodeURIComponent(key)}` : ''}`;

const requests = [
  ['isbn-9788804668237.json', q('isbn:9788804668237')],
  ['isbn-9780441013593.json', q('isbn:9780441013593')],
  ['search-lefthand.json', q('intitle:The Left Hand of Darkness inauthor:Ursula K. Le Guin')],
];

for (const [file, url] of requests) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const body = await res.text();
  if (!res.ok) {
    console.error(`${file}: HTTP ${res.status}; not written`);
    continue;
  }
  writeFileSync(join(out, file), body);
  console.log(`${file}: recorded`);
  await new Promise((r) => setTimeout(r, 1000));
}
