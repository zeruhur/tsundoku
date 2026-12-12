# CLAUDE.md

Guidance for Claude Code when working on this repository.

## What this project is

Tsundoku is a lightweight, local-first tool that tracks readings and generates reading lists ("what should I read now, and over the next months?"). The data is a plain-text, append-only notation in `tsundoku.txt`. The full specification is in `docs/SPEC.md`: read it before writing code, and treat it as the source of truth. When code and spec disagree, stop and ask, or fix the code; do not silently change the behavior.

## Stack

- TypeScript, `strict: true`, ES modules, Node 20 or later.
- pnpm workspaces monorepo.
- Tests: Vitest.
- CLI: Node, minimal dependencies (a small argument parser is fine; no heavy frameworks).
- PWA: Vite, no UI framework required for v0.1 (plain TypeScript or a small library such as Preact is acceptable). Service worker for offline use.
- CSV parsing in core: a small, dependency-free RFC 4180 parser written in the repo, or `papaparse` if a dependency is preferred. It must handle quoted fields with commas, quotes and newlines.

## Repository layout

```
packages/
  core/        # pure TypeScript: parser, state, validator, engine, recipes, stats, import, writer
    src/
    test/
      fixtures/
  ebooks/      # metadata from EPUB, PDF, MOBI/AZW files (bytes in, no fs, no network)
  metadata/    # providers (Open Library, Google Books), lookup, search, enrich, cover URLs; the only package with network access
  cli/         # `tsdku` binary, depends on core, metadata and ebooks
apps/
  pwa/         # installable GUI, depends on core and metadata
docs/
  SPEC.md      # product specification, source of truth
  NOTATION.md  # the tsundoku.txt notation on its own, for anyone writing a reader or editor
  CLI.md       # user manual of tsdku
  PWA.md       # user guide of the web app
  RELEASING.md # releases on GitHub and npm
scripts/
  publish.mjs  # build, test, pack and publish the npm packages
examples/
  tsundoku.txt
  recipes.txt
  moods.txt
```

## Rules for the core package

- No Node or browser APIs in `packages/core`, and no network access: network code goes only in `packages/metadata`. No `fs`, no `fetch`, no `Date.now()` inside logic: the reference date (`asOf`) is always a parameter.
- All public functions are pure and deterministic. Randomness only through a seedable PRNG passed in or seeded from an explicit string.
- Dates are handled as `YYYY-MM-DD` strings and calendar arithmetic on them. Do not use timezone-dependent `Date` parsing for these values.
- Parsing never throws on bad input: it returns diagnostics with line numbers and codes as defined in SPEC 3.5.
- Weight defaults, mood factors, the prefer factor, the default mood pairs, the short/long threshold (250 pages), words per page (300), the default pace (500 pages per month) and the default pace window (6 months) live in one exported config object.

## Conventions

- Code, identifiers, comments, commit messages, CLI output and UI text in English.
- Never use em dashes in docs, CLI output or UI text.
- Keep the notation keywords exactly as in the spec. Do not add aliases unless asked.
- Error and warning codes are stable strings (`E_UNKNOWN_ID`, `W_NOOP`, ...). Tests assert on codes, not on message text.
- When behavior changes, update `docs/SPEC.md`, and also `docs/NOTATION.md` (notation, replay, diagnostics) or `docs/CLI.md` (commands, options, output) when they are affected, plus a note in `CHANGELOG.md`.

## Status

- Milestones 1 to 9 are done and merged into `main` (milestone 9 on 2026-12-03). `CHANGELOG.md` records each one, with the interpretations of the spec made along the way.
- Milestone 10 (moods, SPEC 11) is merged into `main` (2026-12-03). Milestone 11 (PWA, read-only) is merged into `main` (2026-12-03). The owner is using the CLI on real data: expect bug reports and small adjustments to the CLI and to `enrich`. Milestone 12 (ebook folders, generic CSV, formats, Kindle catalog; SPEC 12) is merged into `main` (2026-12-04), after the owner checked it on real folders and a real Kindle catalog. Milestone 13 (PWA writing) is merged into `main` (2026-12-04). Milestones 14 (data maintenance, SPEC 13) and 15 (CI and hosting) are merged into `main` (2026-12-07); the web app is published on GitHub Pages. Version 0.1.0 is the state of `main` at commit `e161ede` (milestones 1 to 15). Milestone 16 (SPEC 14, version 0.2.0) is merged into `main` (2026-12-07); 0.2.0 is on npm. Version 0.2.1 (2026-12-07) fixes issue #14 (series id reuse). Version 0.2.2 (2026-12-08): web app layout for phones, updates that show at once (service worker), covers cached again and their sources remembered. Version 0.3.0 (2026-12-12): export of one list (Markdown, CSV), npm publishing with `npm stage publish` from the Release workflow.
- Out of scope by the owner's decision (2026-12-07): Kindle highlights (`My Clippings.txt`) and a desktop app (Tauri). Do not propose them again.
- The owner's data lives in a separate private repository (`tsundoku-data`), never in this one.

## Milestones

Work in this order. Each milestone ends with passing tests and a short note in `CHANGELOG.md`.

1. **Parser and writer** (SPEC 2, 7.2)
   - Parse every operator form, all tokens, comments and blank lines.
   - Derived ids (SPEC 2.2).
   - Canonical writer; round trip: `parse(formatLine(e))` returns `e`.
   - Done when: the full example in SPEC 2.4 and `examples/tsundoku.txt` parse with zero diagnostics.
2. **State and validator** (SPEC 3)
   - Ordering by date then line number, state machine, pauses relative to `asOf`, readings history, every diagnostic code.
   - Done when: there is at least one test per row of the transition table in SPEC 3.3 and per diagnostic code in SPEC 3.5, and shuffling the lines of the example file gives the same derived state.
3. **Recipes and engine** (SPEC 4)
   - Recipe parser, filters, weights, rereads, mood, the three selection modes, sequence rules with relaxation, capacity.
   - Done when: `weighted` and `ordered` outputs are snapshot-tested on the example files, and `drawn` with a fixed seed gives the same queue on every run.
4. **CLI** (SPEC 7.3)
   - All commands, `--json` output, exit codes.
   - Done when: an end-to-end test runs `add`, `start`, `finish`, `next` and `check` on a temp copy of the example file.
5. **Goodreads import** (SPEC 6)
   - CSV parsing, mapping, exclusive shelves, duplicates, preview and summary.
   - Done when: tests pass on a synthetic fixture that covers every row of the mapping tables in SPEC 6.2 and 6.3 (ISBN as `="..."`, empty `Date Read`, decimal ratings, HTML reviews with `<br/>`, custom exclusive shelves, two editions of the same work, `Read Count` greater than 1).
6. **Thematic lists** (SPEC 8)
   - `&` events in parser, writer and state; `ReadingList` and progress; every list diagnostic; `list:ID` filter and `order: list ID`; `--list` on `next`, `season`, `path`; the built-in `list` recipe; `tsdku list` commands, including `list new --from` and `--from-recipe`.
   - Done when: there is at least one test per row of the tables in SPEC 8.1 and 8.2, a partial `=` keeps every member, the `le-guin` list in `examples/tsundoku.txt` shows the right progress, and `list new --from "#scifi"` on the example file writes the expected two lines.
7. **Statistics v2** (SPEC 5.1)
   - Monthly breakdown, rating distribution, days to finish, pages per day, abandon rate, rereads, top authors, pile age, list progress, year in review; `--month`, `--review` and chart-ready `--json`.
   - Done when: every row of the table in SPEC 5.1 has a test on a synthetic fixture with known values, including a reread, an abandoned book, a reading without start date and a decimal rating.
8. **Metadata** (SPEC 9)
   - New package `packages/metadata` (`@zeruhur/tsundoku-metadata`). Providers Open Library and Google Books, merge by field with provenance, ranked search, MARC to ISO 639-1 language map, cover URL resolver.
   - `cover:URL` token in core (parser, writer, state, `-cover` removal).
   - CLI: `lookup`, `add --isbn`, `add --search`, `enrich` with confirmation, `--yes` for strong matches only, rate limiting and disk cache.
   - Network rules: every function takes an injected `fetch`; unit tests never touch the network and use recorded responses as fixtures. Record the fixtures once from the live APIs, and check the field names against them.
   - Done when: `enrich --dry-run` on a fixture file proposes the expected `@` lines, never overwrites existing values, and lists title-only searches without a strong match as doubtful.
9. **Series, words and works in progress** (SPEC 10)
   - Tokens `series:ID/N`, `Nw`, `url:`, `wip` and their removals in parser, writer and state; effective length everywhere pages are used; `caught-up` on `=` and the `waiting` state; the two new warnings.
   - Engine: series gate, `series: gate|free`, `series:ID` and `series` filters, `order: series`; queued books count as read for the gate.
   - Goodreads import: series suffix to token, `--series-from-volume`. CLI: `series`, `series show`, `series detect`, `finish --caught-up`.
   - Update `docs/NOTATION.md` and `docs/CLI.md`.
   - Done when: there is a test per row of the tables in SPEC 10.1 and 10.3; `next` on a fixture with volumes 1 to 4 of a series, volume 1 read, proposes only volume 2; `season` can queue volumes 2 and 3 in order; a finish after two `caught-up` readings is not a reread; `series detect --dry-run` on a fixture proposes the expected `@` lines.
10. **Moods** (SPEC 11)
   - Free `~word` moods with any number per book, `-~word` suppression, `W_RESERVED_MOOD`; `moods.txt` parser (pairs, implications, presets) and its diagnostics; effective moods with sources; mood scoring with presets; `prefer:` / `avoid:` directives and `--prefer` / `--avoid`; replace `Book.character` with `moods` and `suppressedMoods`.
   - CLI: `moods`, `moods book`, `moods try`, `--moods`; `check` validates `moods.txt`.
   - Update `docs/NOTATION.md` and `docs/CLI.md`.
   - Done when: there is a test per row of the tables in SPEC 11.2, every step of SPEC 11.3 has a test (manual wins, suppression, conflicting implications), the existing example files give the same `next` output as before with no `moods.txt`, and `examples/moods.txt` passes `check`.
11. **PWA, read-only**: load the file from GitHub; show Next, Pile, Reading, Lists, Log, Stats (with charts from the stats JSON). Covers as in SPEC 9.5: lazy loading, at most 2 requests at a time, browser cache, remembered misses, credit line. Offline cache.
12. **Ebook folders, generic CSV and formats** (SPEC 12)
   - `format:` token and `-format` in parser, writer and state; `format:` filter condition; Goodreads `Binding` mapping.
   - New package `packages/ebooks` (`@zeruhur/tsundoku-ebooks`): EPUB (OPF, series from EPUB 3 and Calibre metadata, optional word count), PDF (info dictionary, page count), MOBI/AZW/AZW3 (MOBI and EXTH headers), file name fallback. Bytes in, metadata out; no `fs`, no network.
   - ASIN as a duplicate key in every importer.
   - CLI: `import folder` (confident and doubtful books, `--yes`, `--include-doubtful`, remembered skips), `import csv` with header aliases and `--map`, `import kindle` for the Kindle for PC catalog (SPEC 12.4).
   - Update `docs/NOTATION.md` and `docs/CLI.md`.
   - Done when: synthetic fixtures cover an EPUB 2 and an EPUB 3 with series, a PDF with and without metadata, a MOBI with EXTH, a file name fallback and a `B0XXXXXXXX_EBOK` folder; a second run on the same folder writes nothing; `import csv --format ebook` on the Kindle example in SPEC 12.3 writes the expected line. Before closing, the owner runs `import folder --dry-run` on a real EPUB/PDF folder (done) and `import kindle --dry-run` on a real Kindle for PC catalog.
13. **PWA, writing**: Add (by hand, by ISBN, by search), start, finish, abandon, pause, list edits (including drag to reorder) through the GitHub Contents API with the retry loop in SPEC 7.4, plus the offline queue. Barcode scanning feeding the same lookup as `add --isbn`.
14. **Data maintenance** (SPEC 13)
   - `%` (correct author and title) and `<` (merge) in parser, writer and state, with `E_MERGE_SELF`, `W_MERGE_REPEATED`, identical events counted once and `Book.aliases`; `formats` set replacing `format`; `distinct:ID` and `-distinct:ID`; `findDuplicates`.
   - CLI: `rename`, `dupes`, `merge`, `distinct`, `undo`; write commands resolve merged ids.
   - Web app: edit author and title, possible duplicates with merge and "not the same book", undo after each write and in Settings.
   - Done when: there is a test per row of the tables in SPEC 13.2 and 13.5; a merge gives the same state whatever its date and position; a reading recorded on both records counts once; `undo` refuses when it would create errors; the web app refuses to undo a write that is no longer at the end of the file.
15. **CI and hosting**: GitHub Actions workflow that installs, builds and tests on every push and pull request; a second workflow that publishes the built web app to GitHub Pages on every push to `main`.
16. **Series names, goals, export, setup, releases** (SPEC 14), version 0.2.0
   - `/ DATE series-id Name` and `! DATE YEAR N[p]` in parser, writer and state (`State.seriesNames`, `State.goals`), `W_UNKNOWN_SERIES`; importers and `series detect` write `/` lines for new series.
   - Core: `goalProgress`, `exportJson`, `exportCsv`, `exportGoodreads`, `formatCsv`.
   - CLI: `series name`, `goal`, `goal` lines in `stats`, `export`, `init`, `--version`. Web app: goal in Stats, export in Settings, series names on the book page and in the Log.
   - Release workflow (`release.yml`), one CHANGELOG section per version, all packages share one version.
   - Done when: there is a test per new operator form and diagnostic, goal progress is tested for a current, past and future year with a reread and a caught-up reading, the Goodreads export reads back through the Goodreads import, and `init` writes files that pass `check` with no diagnostics.

## Releases

- Every package has the same version. Raise it in all `package.json` files together.
- Before a release, rename `## Unreleased` in `CHANGELOG.md` to `## X.Y.Z - YYYY-MM-DD`.
- The release itself is made by the `Release` workflow (Actions, Run workflow, with the version and the commit), or by pushing a tag `vX.Y.Z`. It also publishes the four public packages to npm with trusted publishing. This session type cannot create tags or releases: ask the owner to run the workflow.
- Before merging a release, run `pnpm release:check` (dry run of `scripts/publish.mjs`). The full procedure, including the first publication by hand, is in `docs/RELEASING.md`.
- A new public package needs: the same `package.json` fields as the others (repository with `directory`, `files`, `engines`, `publishConfig`), a README, a copy of `LICENSE`, its place in the `PACKAGES` order of `scripts/publish.mjs`, and a first publication by hand before trusted publishing can be set up.

## Test data and privacy

- Fixtures in the repo must be synthetic. Never commit a real Goodreads export or a real `tsundoku.txt`.
- The owner has a real export for manual testing. Keep such files outside the repo, or under a path listed in `.gitignore` (for example `local/`).
- Never log, print or store the GitHub token outside the PWA's own storage.

## Commands

Set these up in milestone 1 and keep them working:

```
pnpm install
pnpm test          # all packages
pnpm build
pnpm --filter @zeruhur/tsundoku dev -- check --file examples/tsundoku.txt
pnpm --filter @zeruhur/tsundoku-pwa dev       # PWA with hot reload (no service worker, no CSP)
pnpm --filter @zeruhur/tsundoku-pwa preview   # built PWA, after pnpm build
```

PWA tests live in `apps/pwa/test` and must not need a DOM: keep logic out of `views/`, `dom.ts` and `main.ts`, and inject `fetch`, storage and clocks.

Package names: `packages/cli` is published as `@zeruhur/tsundoku` (it installs the `tsdku` binary); `packages/core` is `@zeruhur/tsundoku-core`; `packages/metadata` is `@zeruhur/tsundoku-metadata`; `packages/ebooks` is `@zeruhur/tsundoku-ebooks`; `apps/pwa` is `@zeruhur/tsundoku-pwa`, private.

Local install of the CLI (pnpm 12): `pnpm setup` once, then `pnpm add -g "link:<repo>/packages/cli"`; after code changes, `pnpm build` is enough.
