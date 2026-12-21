# Tsundoku

**What should I read now, and over the next months?**

Tsundoku keeps your reading log and your pile of unread books in one plain-text file, and builds reading lists from it: three candidates for tonight, a queue sized on your pace for the next season, a path through a theme. Start without an account. Keep the text in your browser, in a file or in your own GitHub repository. You can download it and edit it in any text editor.

```text
+ 2025-01-10 [citinv] Calvino | Le città invisibili | 164p it year:1972 owned #fiction ~light
> 2025-02-01 citinv
= 2025-02-15 citinv *4 | first read, a bit cold
```

```text
$ tsdku next
recipe: default (weighted)
1. lefthand  Le Guin | The Left Hand of Darkness, 320p  score 1.5 (status x1.5)
2. kokoro  Natsume Soseki | Kokoro, 248p  score 1
3. meditations  Marcus Aurelius | Meditations, 254p  score 1
```

Open [Today](docs/PWA.md#navigation-and-appearance) in the web app to return to a current book or choose what to read next. You can keep a suggestion, set another aside or ask for something shorter. Open **Why this?** to see how a book made the list. Only **Start** writes a reading event.

## Status

Version 1.1.0. The web app shows the running version under its name and announces upgrades on your next visit. Releases and their notes are on the [releases page](https://github.com/zeruhur/tsundoku/releases).

| Part | State |
| --- | --- |
| Notation, parser, validator | done |
| Recipes and list generation (`next`, `season`, `path`); guided recipe creation in the PWA | done |
| Thematic lists | done |
| Statistics and year in review | done |
| Goodreads import | done |
| Import from ebook folders (EPUB, PDF, MOBI), the Kindle for PC catalog and any CSV, `format:` token | done |
| Metadata from Open Library and Google Books (`lookup`, `enrich`) | done |
| CLI `tsdku` | done, being tested on real data |
| Moods (`~word`, `moods.txt`, prefer and avoid) | done |
| [Portable backups](docs/CLI.md#portable-backups) shared by the web app and CLI | done (0.9.0) |
| [Rediscover](docs/PWA.md#rediscover), weekly suggestions on Today | done (0.8.0) |
| [On this device](docs/PWA.md#on-this-device), text backups, restore preview and optional local files | done (0.7.0) |
| [Journeys](docs/PWA.md#planning-in-journeys), editable paths and seasonal page budgets | done (0.6.0) |
| Today, light and dark themes, grid and detailed list layouts | done (0.5.0) |
| Web app (PWA), offline reading and interactive Next sessions | done (0.4.0) |
| Web app, writing, barcode scanning | done, being tried on real data |
| Corrections, merging duplicates, undo | done |
| CI and web app on GitHub Pages | done |
| Series names, yearly goals, export (JSON, CSV, Goodreads), `tsdku init` | done (0.2.0) |

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Documentation

- [Reading roadmap](docs/ROADMAP.md): proposed milestones, dependencies and acceptance checks from 0.4.0 to 1.0.0.
- [CLI manual](docs/CLI.md): install, every command, recipes, import, metadata, troubleshooting.
- [Web app](docs/PWA.md): run it, connect your data repository, screens, offline use.
- [The notation](docs/NOTATION.md): the `tsundoku.txt` format on its own, for readers and for anyone writing a tool.
- [Specification](docs/SPEC.md): the full product specification.
- [Releasing](docs/RELEASING.md): how a version goes to GitHub and npm.

## Quick start

```powershell
npm install -g @zeruhur/tsundoku
```

To work on the code instead, see [Install from the source code](docs/CLI.md#from-the-source-code).

Then, in a folder of your own (ideally a private git repository):

```powershell
tsdku init
tsdku add "Calvino | Le città invisibili" 164p it owned
tsdku start calvino-citta
tsdku next
```

Or import your Goodreads library: `tsdku import goodreads goodreads_library_export.csv`.

## Repository

| Package | Role |
| --- | --- |
| `packages/core` (`@zeruhur/tsundoku-core`) | parser, state, validator, engine, recipes, statistics, import, writer; pure TypeScript, no I/O |
| `packages/ebooks` (`@zeruhur/tsundoku-ebooks`) | metadata from EPUB, PDF and MOBI/AZW files; bytes in, no file system, no network |
| `packages/metadata` (`@zeruhur/tsundoku-metadata`) | Open Library and Google Books; the only package that uses the network |
| `packages/cli` (`@zeruhur/tsundoku`) | the `tsdku` command |
| `apps/pwa` (private) | the web app, installable and offline |

Development: `pnpm install`, `pnpm build`, `pnpm test`. TypeScript, Vitest, Node 20 or later.

## License

MIT, see [LICENSE](LICENSE).
