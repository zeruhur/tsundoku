# @zeruhur/tsundoku-core

The core of [Tsundoku](https://github.com/zeruhur/tsundoku): the `tsundoku.txt` notation and everything computed from it. Pure TypeScript with no I/O: no file system, no network, no clock. The reference date is always a parameter, so every function is deterministic.

- Parser, canonical writer, replay and validator, with diagnostics by line and stable codes.
- Reading list engine: recipes (`recipes.txt`) in ordered, weighted and drawn modes, moods (`moods.txt`), series order, pace.
- Statistics, year in review, reading goals.
- Importers (Goodreads, generic CSV, Kindle for PC catalog, ebook folders) that return lines to append.
- Exports to JSON, CSV and Goodreads CSV; duplicate search.

```ts
import { load, formatLine, goalProgress } from '@zeruhur/tsundoku-core';

const state = load(text, '2026-12-07');   // the file's text and the reference date
for (const d of state.diagnostics) console.log(d.line, d.code, d.message);
const book = state.books.find((b) => b.id === 'citinv');
console.log(goalProgress(state, 2026));
console.log(formatLine({ op: '>', line: 0, date: '2026-12-07', id: 'citinv' }));   // "> 2026-12-07 citinv"
```

The notation is described in [NOTATION.md](https://github.com/zeruhur/tsundoku/blob/main/docs/NOTATION.md), the behavior in [SPEC.md](https://github.com/zeruhur/tsundoku/blob/main/docs/SPEC.md). The `tsdku` command line is [@zeruhur/tsundoku](https://www.npmjs.com/package/@zeruhur/tsundoku).

MIT license.
