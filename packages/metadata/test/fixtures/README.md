# Metadata fixtures

- `openlibrary/`: responses recorded from the live Open Library API on 2026-12-02 (edition, work, author, search and search by ISBN records). They are kept as returned. `test/mock.ts` serves each search file only for the exact query it was recorded with (title and author, or free text), and throws on any other request.
- `googlebooks/recorded/`: responses recorded from the live Google Books API on 2026-12-02 with `scripts/record-fixtures.mjs` (an API key is needed; it is not stored in the files). `test/mock.ts` serves them for the exact query they were recorded with.
- `googlebooks/*.synthetic.json`: hand-written answers in the same `books#volumes` shape, only for queries that were not recorded (an empty result, and the free-text search used by the `add --search` test). Volume ids start with `SYNTHETIC`.
- `enrich.txt`: a synthetic `tsundoku.txt` for the `enrich` tests.
