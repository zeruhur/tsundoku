# @zeruhur/tsundoku-metadata

Book metadata for [Tsundoku](https://github.com/zeruhur/tsundoku): lookup by ISBN and ranked search on Open Library and Google Books, field-by-field merge with the source of each field, strong-match checks, cover URLs, and `enrich`, which proposes `@` lines for books that lack data.

Every function takes an injected `fetch`, so it runs in Node 20 or later and in the browser, and tests can use recorded responses.

```ts
import { lookupIsbn, searchBooks } from '@zeruhur/tsundoku-metadata';

const found = await lookupIsbn('9788804668237', { fetch });
const results = await searchBooks({ title: 'Le città invisibili', author: 'Calvino' }, { fetch });
```

Google Books works without a key, with a low quota; pass a key with `defaultProviders(key)`. See the [specification](https://github.com/zeruhur/tsundoku/blob/main/docs/SPEC.md), section 9.

MIT license.
