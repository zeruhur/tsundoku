# @zeruhur/tsundoku

`tsdku`, the command line of **Tsundoku**: a reading log and a pile of unread books in one plain-text file, and reading lists built from it. What should I read now, and over the next months?

```text
+ 2025-01-10 [citinv] Calvino | Le città invisibili | 164p it year:1972 owned #fiction ~light
> 2025-02-01 citinv
= 2025-02-15 citinv *4 | first read, a bit cold
```

## Install

Node.js 20 or later.

```sh
npm install -g @zeruhur/tsundoku
tsdku --version
```

## Start

```sh
tsdku init my-books          # tsundoku.txt, recipes.txt, moods.txt, .gitattributes
cd my-books
tsdku add "Calvino | Le città invisibili" 164p it owned
tsdku start calvino-citta
tsdku next                   # three candidates for now
tsdku season 3m              # a queue for the next three months
```

Or import what you have: `tsdku import goodreads goodreads_library_export.csv`, `tsdku import kindle`, `tsdku import folder PATH` (EPUB, PDF, MOBI), `tsdku import csv FILE`.

Also: thematic lists, series, moods, recipes, statistics and yearly goals, book metadata from Open Library and Google Books, duplicates and merges, export to JSON, CSV and Goodreads CSV.

## Documentation

- [CLI manual](https://github.com/zeruhur/tsundoku/blob/main/docs/CLI.md)
- [The notation](https://github.com/zeruhur/tsundoku/blob/main/docs/NOTATION.md)
- [Web app](https://zeruhur.github.io/tsundoku/), which reads and writes the same file in a private GitHub repository

MIT license.
