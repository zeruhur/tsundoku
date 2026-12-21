# Changelog

## Unreleased

## 1.1.0 - 2026-12-21

- Journeys → Reading recipes offers eight starting templates and a blank recipe, with five steps for purpose, filters, priorities, order and preview.
- Preview Next 3 and a three-month season against the current library; see eligible counts, relaxed rules and ranking factors. Edit or export the real recipe source, duplicate or delete a recipe, and use it in Today.
- GitHub saves only the affected recipe block, creates the optional companion file if needed, and preserves concurrent changes to other recipes. A changed target is refused. Device libraries include recipe changes in backups; directly connected files keep companions in browser storage.
- The existing recipe notation, defaults, ranking engine, log and CLI remain unchanged.

- Journeys: a Sort menu orders the lists oldest or newest first, or by title A to Z or Z to A. The choice is remembered in this browser and cleared by Forget with the other display choices.
- Fixed: covers stayed placeholders after 1.0.1. Up to 1.0.0, covers loaded on every visit could exceed the Open Library rate limit; each refused image was then remembered as missing for 30 days. Misses from earlier versions are tried again once, a refused image now waits one day instead of 30, and a placeholder caused by the rate limit or by being offline is tried again the next time the book is shown.
- After a 429 from Google Books (shared quota without an API key), Google Books lookups pause for 10 minutes instead of one request per visible book.

## 1.0.1 - 2026-12-21

- The upgrade notice stays until dismissed: the automatic reload that installs an update no longer hides it. Forget in Settings also removes the remembered app version.
- Fixed: Open Library covers were shown but never cached, and loaded again on every visit. Open Library now redirects covers to `archive.org` before the `*.archive.org` servers, and `connect-src` allowed only the latter. The CSP (also in `vercel.json` and on the Privacy page) now allows `https://archive.org`; sources remembered as plain images under the old policy are tried again once.
- The favicon and the installed app icons now show the Pile mark of the header logo on its accent color.

## 1.0.0 - 2026-12-21

- The version appears under Tsundoku on every screen. Returning readers see a dismissible update notice with a link to the changelog once per newer version.
- When a service worker update arrives during typing or with an open journey draft, a separate reminder leaves the active form intact.
- Document the 1.x compatibility policy for reading logs, recipe defaults, diagnostics and portable backups. Existing libraries need no migration.

## 0.9.0 - 2026-12-21

- Download a portable backup of the reading log, recipes and moods together. Restore it on the welcome screen or in Data & Sync. Plain text remains available.
- The CLI adds `backup` and `restore`, including a preview with `--dry-run`. Each command requires a new destination for writes.
- Browser and CLI share replay and validation. A synthetic reference library checks source text, reading state, undo and seeded suggestions across interfaces.
- Reading notation and existing report formats are unchanged. Browser undo history, credentials and settings stay out of the backup.

## 0.8.0 - 2026-12-21

- Today shows up to two weekly suggestions below the regular picks. Forgotten treasures finds unread books long on the pile. Unfinished journeys highlights the next volume after an earlier finish.
- Each suggestion explains its selection and opens the book. Rediscover skips current picks, dismissed books, abandoned readings, rereads and blocked volumes. Empty groups stay hidden.
- Settings → Appearance can hide either group or all of Rediscover. No new reading events, tracking, recipe weights or CLI changes.

## 0.7.0 - 2026-12-21

- **On this device** starts an offline library in browser storage, including on phones without direct file access. It replays the original text on startup.
- Download `tsundoku.txt`, confirm backups and preview a restore before replacing the browser copy. Device edits and undo commit together with their history. Failed transactions and stale revisions keep the previous data.
- Choose, remove and export optional local copies of `recipes.txt` and `moods.txt` independently. Direct file editing checks for external changes.
- Settings shows the source and pending count. Queued writes stay bound to the original GitHub repository, branch and folder. Resolve them before switching.
- Existing text notation and CLI commands are unchanged.

## 0.6.0 - 2026-12-20

- Journeys builds paths and seasons from the pile or a list. Read next from a list follows the same eligibility and order as the CLI.
- Edit the order, pin, remove or replace books and see series conflicts and page estimates before saving a named list.
- Plan with a custom pace and reserve pages for current reads. The CLI adds `season --pace-override N` and `--reserve N`. Existing `--pace` still supplies a fallback.
- Saved plans use ordinary list events and the existing offline queue. No migration is required.

## 0.5.0 - 2026-12-20

- Today brings ongoing reads, paused books, serials and Next suggestions together. The same five destinations appear on desktop and mobile.
- Journeys opens thematic lists. Library includes Catalogue, Reading log and Stats. Old links including More still work.
- Pile and Library remember separate grid or detailed list layouts. Switching keeps filters, ordering and selected books.
- The web app follows the device theme by default and offers Light and Dark overrides. New local SVG covers fill in missing artwork.
- Settings groups appearance, connections, import and export, maintenance and privacy. The header links pending writes and errors to Maintenance.
- No changes to the text notation, CLI commands or sync protocol.

## 0.4.0 - 2026-12-20

- Next in the web app supports keeping a book, dismissing one, refreshing the open slots and resetting a session. Try a shorter book, a shared tag or mood, a different author or a surprise draw.
- **Why this?** shows the recipe, score, factors, seed when present and any relaxed rules. **Fine-tune suggestions** holds the full controls. The app remembers the recipe and season duration per library.
- Draws stay stable when opening a book and going back. Next distinguishes an empty pile, filters, blocked series and exhausted choices.
- Start reports errors inline and guards against repeated taps. The header labels offline writes as queued.
- Core supports optional Next session constraints and counts. CLI behaviour, Season, Path and the file format stay unchanged.

## 0.3.0 - 2026-12-12

On npm this is the first version after 0.2.0: it also brings the changes of 0.2.1 (series ids, issue #14) and 0.2.2 (web app).

### Exporting a list

- One thematic list can be exported on its own, as Markdown (title, note, progress, then the books in list order as a checklist, `- [x]` for read) or as CSV (one row per book in list order, with its status in the list). SPEC 14.3.
- Core: `exportList`, `exportListMarkdown`, `exportListCsv`, `listMemberStatus`.
- CLI: `tsdku list export ID [--format markdown|csv] [--out FILE]`, Markdown to standard output by default.
- Web app: Markdown and CSV buttons at the bottom of the list page; `download` moved to `dom.ts`, shared with the exports in Settings.

### Releases

- Fixed: the Release workflow could not create a release on an older commit given as a short SHA (`7d52a31`): GitHub wants a branch or a full SHA ("Release.target_commitish is invalid"). The workflow now resolves the target to the full SHA first.
- Fixed: the npm step of the Release workflow was refused (`E404` on `PUT`) because trusted publishing configurations created after 3 September 2026 allow only `npm stage publish` by default, and the workflow used `npm publish`. `scripts/publish.mjs --stage` unpacks each pnpm tarball and runs `npm stage publish --provenance` in it; the workflow uses it, and takes the script from its own commit (`TSUNDOKU_ROOT` points at the tagged sources), so the fix applies to the existing tag `v0.2.2` too. Publishing from a computer still uses `npm publish`.
- `scripts/publish.mjs` explains a refused upload: from GitHub Actions, npm's `E404` on `PUT` means that trusted publishing is missing or does not match. `docs/RELEASING.md` lists both errors.

## 0.2.2 - 2026-12-08

Web app only: the npm packages change only in their version number.

### Web app on phones

- Below 640 px the web app has its own layout instead of the desktop one: a tab bar at the bottom (Next, Pile, Add, Reading, More) replaces the menu in the header, which keeps only the name, the status and the buttons; a More screen (`#/more`) leads to Library, Lists, Log, Stats, Import, Settings and Privacy. Touch targets of at least 44 px, 16 px text in fields (no zoom on focus in iOS), search and sort controls one per line, three book covers per row, room for the phone's own bottom bar (`safe-area-inset`). The desktop layout does not change.
- `apps/pwa/src/tabs.ts` (which tab a screen belongs to) with tests; icons are inline SVG.

### Covers in the web app

- Fixed: many Open Library covers were never cached. Open Library redirects them to the Internet Archive (`ia…us.archive.org`), which the CSP of 2026-12-05 did not allow, so the app showed them as plain images and requested them again on every visit, using up the Open Library rate limit (90 per 5 minutes): in a large library, covers turned into placeholders. `connect-src` now allows `https://*.archive.org` (also in `vercel.json` and on the Privacy page).
- The source that gave each book its cover is remembered for 30 days (IndexedDB store `covers`, database version 3): a later visit shows the cover at once, without the queue of 2, without the rate limit, and without a new Google Books lookup for covers that Google does not let the page read (shown from their URL). The sources are tried again after 30 days, when the cached image is gone, or when the image fails to load.
- Checked on the live site: an Open Library cover redirected to `ia800505.us.archive.org` was blocked by `connect-src`; that server allows reading the image (CORS), so with the new rule it is cached. Google Books images do not allow it and stay plain images.

### Web app updates

- Fixed: after a new version was published, the web app could keep showing the old one, also after reloading, above all when installed on a phone. The service worker served the page cache-first, and could store an old page from the browser's HTTP cache (10 minutes on GitHub Pages) when installing a new version. Now the page comes from the network first (4 seconds at most), then from the cache when offline; installing bypasses the HTTP cache; a new service worker reloads the open page once, or shows a notice when a field has the focus; the app looks for a new version when it comes back to the front.
- Checked in Chrome on a simulated GitHub Pages (10-minute HTTP cache): from the previous version, the new one shows on the second reload, once; from then on every new version shows with one automatic reload, also with the app left open; offline the page still opens; text being typed is not lost.

## 0.2.1 - 2026-12-07

### Fixed

- `series detect` and the importers no longer put a book into an existing series of another work only because the two series names derive the same id (issue #14). Before, "Le Cronache del Ghiaccio e del Fuoco" by George R.R. Martin joined the unnamed `cronache` series of Brandon Sanderson's books, and the `/` line written for it renamed that series. Now a book joins an existing series only when the name matches that series' `/` name (whatever the id), or, for a series without a name, when one of its books has the same author; otherwise it gets a new id (`cronache-2`). SPEC 10.5.
- Core: `createSeriesIdAssigner` takes the existing series with their names and authors (`existingSeries(state)`), and the assigner takes the book's authors; new `authorKey`. Bare ids are still accepted, and are reserved, never joined.
- `series detect` says in its preview when a book joins an existing series: `joins existing series cronache, 2 volumes`.
- `scripts/publish.mjs` no longer triggers Node's `DEP0190` warning on Windows, and reminds to approve staged packages. `docs/RELEASING.md` describes npm staged publishing: packages sent by the script or by the Release workflow may wait in Staged Packages until a maintainer approves them with 2FA.

### PWA: local file, easier onboarding, version (owner's request)

- Evaluated alternatives to GitHub for the PWA (OAuth instead of a token, Google Drive and Dropbox as further storage backends) and to the Google Books key friction; see SPEC 7.4 for what was done and why the rest was set aside for now.
- A file on this device, as a no-login alternative to GitHub (`apps/pwa/src/localfile.ts`, File System Access API, Chrome and Edge): "Open a file on this device" or "Start a new, empty file" in Settings, or from the welcome screen. The handle is kept in IndexedDB; writes go straight to the file, with no queue. The browser's permission can lapse after a restart; Settings then offers Reconnect. Recipes and moods are not read from a local file yet. Connecting a GitHub repository disconnects a local file, and the other way around.
- "Create the token on GitHub" in Settings, a link built from GitHub's template-URL support for fine-grained tokens, with the name, the owner and Contents: Read and write already filled in; the user still picks the repository and presses Generate on GitHub's page.
- The Google Books API key moved into its own section in Settings, independent of GitHub and the local file, with copy that states lookups and search already work without a key.
- The welcome screen offers GitHub, a local file and the example data as three equal starting points.
- The PWA's own version (`apps/pwa/package.json`, injected at build time), shown in Settings as "Tsundoku PWA vX.Y.Z".
- Tests: `localfile.test.ts` (permission checks and reads and writes on a fake file handle, the snapshot and handle-persistence helpers), and a test for the generated token URL.

### PWA: ready for a public deployment, GDPR (owner's request)

- Tightened the Content Security Policy's `connect-src` from every https host to the four the app actually calls: `api.github.com`, `openlibrary.org`, `covers.openlibrary.org`, `www.googleapis.com`. A manual `cover:` URL, or a cover host that refuses CORS, still works as a plain `<img>`, unaffected since `img-src` stays open.
- `SECURITY_HEADERS` (`apps/pwa/src/sw-source.ts`): the CSP plus `frame-ancestors 'none'` and the usual hardening headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`), which only work as response headers. Written into a generated `_headers` file for Netlify at build time; `apps/pwa/vercel.json` carries the same headers plus the build command and output directory for Vercel, checked against `SECURITY_HEADERS` by a test so the two hosts cannot drift apart.
- A Privacy screen (`#/privacy`, reachable with no data loaded, linked from the welcome screen and Settings): what stays only on the visitor's device, the third parties their browser talks to directly (GitHub, Open Library, Google Books, with links to each one's own policy), and what the hosting provider's own server logs can see. States plainly that there is no tracking and no cookie banner, since the only browser storage used is strictly necessary for features the visitor asked for. The disclosed hosts are checked against the CSP's `connect-src` by a test.
- `docs/PWA.md`, "Deploying it for the public": Netlify and Vercel setup (base/root directory, build command, output directory), and what is left for whoever deploys it: their own contact address, accepting the host's GDPR data processing addendum, and not adding analytics (which would undo the point of a tight `connect-src`).
- Tests: `deploy.test.ts` (the tightened CSP, `SECURITY_HEADERS`, the generated `_headers` file, and `vercel.json` kept in sync with `SECURITY_HEADERS` and with the Privacy screen's disclosed hosts).

### npm packaging

- The four public packages are ready for npm: description, keywords, repository, homepage, `engines`, `publishConfig`, a README and the license in each; `src` is published with `dist` so that the source maps work.
- `scripts/publish.mjs` (`pnpm release:check` for a dry run): clean build, tests, `pnpm pack` (real versions in place of `workspace:*`), `npm publish` in dependency order; versions already on npm are skipped.
- The Release workflow publishes to npm with trusted publishing and provenance after creating the GitHub release, and skips a release that already exists. `docs/RELEASING.md` describes every release and the first publication by hand.
- `CLI.md` and the README install `tsdku` from npm; installing from the source code stays documented.
- Version 0.2.0 goes to npm from this commit, after the tag `v0.2.0`: the code is the same, only the package metadata differs.

## 0.2.0 - 2026-12-07

Notation change: two new operators, `/` and `!`. Version 0.1.0 reports these lines as `E_SYNTAX`.

### Milestone 16: series names, goals, export, setup, releases

- Notation and core: `/ DATE series-id Name` names a series; the last name in replay order wins; `W_UNKNOWN_SERIES` when no book belongs to the series (SPEC 14.1). `State.seriesNames`, `seriesName(state, id)`.
- Imports (Goodreads, generic CSV, Kindle, folder) write one `/` line for each new series without a name, after the `; import` comment, with the first spelling met; a series that has a name is never renamed. `series detect` does the same. `createSeriesIdAssigner` keeps the names it saw (`.names`).
- Notation and core: `! DATE YEAR N` and `! DATE YEAR Np` set the books and pages goals of a year; `0` removes (SPEC 14.2). `State.goals`, `goalProgress(state, year)`: done, expected on a steady pace, delta, ratio, needed per week. Finished readings count, rereads included, caught-up readings not; pages are effective pages.
- Core: `exportJson`, `exportCsv`, `exportGoodreads` and `formatCsv` (SPEC 14.3). The Goodreads CSV reads back through the Goodreads import.
- CLI: `series name ID "Name"`; series names in `series` and `series show`; `goal [YYYY [N | Np]]`; the goal of the year on the first lines of `stats` and in `stats --review`, and `goal` in `stats --json`; `export [--format json|csv|goodreads] [--out FILE]`; `init [DIR]`; `--version`.
- Web app: the goal of the year in Stats, with progress bars, the pace and a form to set it; export buttons in Settings (JSON, CSV, Goodreads CSV); series names on the book page; `/` and `!` lines in the Log.
- Releases: `.github/workflows/release.yml` creates the tag and the GitHub release from the matching section of this file, by hand or on a tag push. All packages share one version, now 0.2.0.
- Scope: Kindle highlights and a desktop app are out of scope (SPEC 15); the open question on series names is closed.
- Interpretations: a goal counts readings, as the Goodreads challenge does, not distinct books; the Goodreads export puts a book on `read` as soon as it has a finished reading, also when it is back in the pile, and rounds ratings to whole stars; removed books never finished are left out of it.

## 0.1.0 - 2026-12-07

First release: milestones 1 to 15, at commit `e161ede`.

### Milestone 1: parser and writer

- pnpm monorepo with `@zeruhur/tsundoku-core` and `@zeruhur/tsundoku` (`tsdku`), TypeScript strict, Vitest.
- Parser for every operator form, all attribute tokens, comments and blank lines. Never throws; returns diagnostics with line numbers (`E_SYNTAX`, `E_DATE`, `E_RATING`, `W_UNKNOWN_TOKEN`).
- Derived ids (SPEC 2.2), including ASCII folding and the stopword list.
- Canonical line writer (SPEC 7.2), with round trip `parse(formatLine(e))` equal to `e`.
- Calendar arithmetic on `YYYY-MM-DD` strings, without time zones.
- One config object (`CONFIG`) for weights, mood factors, thresholds and pace defaults.
- Interpretations: removal tokens (`-#tag`, `-~axis`) on a `+` line are unknown tokens (warning); an invalid `due:` date is `E_DATE`; a token other than `pause:DURATION` on a `-` line is `E_SYNTAX`.

### Milestone 2: state and validator

- `derive(parsed, asOf)` replays events by `(date, line)`, with unknown dates first, after building the id table from every `+` line.
- State machine for `>`, `=`, `x`, `-` (pause and removal), `^` and `@` as in SPEC 3.3. Pauses end on their own, relative to the event date during replay and to `asOf` at the end.
- Status changes clear `via:` and `due:`; character axes replace their opposite; unknown tokens and notes are kept on the book.
- Every diagnostic code of SPEC 3.5, with "did you mean" suggestions (Levenshtein distance 2 or less) and the `line N: level CODE: message` format.
- Helpers: `finishedCount`, `abandonedCount`, `lastFinished`, `lastRating`, `isReread`; `load(text, asOf)` parses and derives in one step.
- Interpretations: explicit ids are registered before derived ones, so a derived id that collides with an explicit id is the line reported as `E_DUPLICATE_ID`; `W_LOAN_OVERDUE` is reported on the line that set the current `due:`; `lastRating` is the rating of the most recent rated finished reading.

### Milestone 3: recipes and engine

- `parseRecipes(text)`: every directive of SPEC 4.8, filter conditions with `!`, OR inside a line and AND across lines, recipe diagnostics with line numbers (`E_RECIPE_SYNTAX`, `E_RECIPE_DIRECTIVE`, `E_RECIPE_MODE`, `E_RECIPE_WEIGHT`, `E_RECIPE_CONDITION`, `E_RECIPE_SEQUENCE`, `E_RECIPE_ORDER`, `E_RECIPE_REREADS`, `E_DUPLICATE_RECIPE`, `W_RECIPE_IGNORED`). Built-in `default` recipe.
- `generate(state, recipe, opts)`: pool, filters, rereads (`exclude`, `allow`, `quota N/M`), the six weights, mood terms, the three selection modes, sequence rules with relaxation of the last declared active rule, and capacity for `season`.
- `drawn` uses Efraimidis-Spirakis keys with mulberry32 seeded by an FNV-1a hash of the seed string.
- `computePace(state, window, asOf)` returns null when there is no history.
- Snapshot tests for `weighted` and `ordered` on the example files; `drawn` with a fixed seed is stable.
- Interpretations:
  - Missing data is neutral in filters too: a book with no value for a condition is never excluded by it (`~reflective` keeps books with no tone axis; `owned` keeps books with status `?`).
  - The mood accepts both sides of each pair (`dense`, `reflective`, `long`, `new` as well).
  - `recent-author` counts finished readings of any book by that author, including the book itself.
  - `rereads: quota` takes part in relaxation as the strongest rule, so it is dropped last.
  - A dropped rule stays dropped for the rest of the queue.
  - `ordered` without `order:` uses `added`; `order: manual` keeps only the listed ids; missing sort keys go last.
  - Books without pages count as the median of the pool (or 250 if the pool has no page counts) for pace and season capacity.

### Milestone 4: CLI

- `tsdku` commands of SPEC 7.3: `check`, `next`, `season`, `path`, `add`, `start`, `finish`, `abandon`, `pause`, `remove`, `back`, `set`, `stats`. Global options `--file`, `--recipes`, `--as-of`, `--json`, plus `--date` for the date of written lines.
- Write commands append one canonical line. The line is validated against the whole file first and refused (exit 1) if it would be an error or an ignored line (`W_ALREADY_READING`, `W_NO_OPEN_READING`, `W_NOOP`). The file's line endings are kept.
- `check` validates `tsundoku.txt` and, when present, `recipes.txt`; exit code 0 without errors, 1 with errors. Usage errors exit with 2.
- `season` asks for the pace on an interactive terminal when there is no history; otherwise 500 pages per month. `drawn` recipes without a seed get a random one, printed so the draw can be repeated with `--seed`.
- `stats(state, opts)` in core (SPEC 5): per-year books and readings, pages, abandoned, average ratings, pace, distributions, pool health.
- End-to-end test with the built binary on a temp copy of the example file.

### Milestone 5: Goodreads import

- Dependency-free RFC 4180 CSV parser in core (`parseCsv`, `parseCsvRecords`): quoted fields with commas, doubled quotes and line breaks, CRLF, BOM.
- `importGoodreads(csv, state, opts)`: column mapping of SPEC 6.2 by header name, exclusive shelves of SPEC 6.3 with a configurable map, HTML review cleanup, ISBN language heuristic, duplicates by ISBN or normalized author and title (in the file and inside the export), explicit ids with `-2`, `-3` suffixes. Returns the lines to append, opened by `; import goodreads DATE`, and a summary (added, merged, skipped by shelf, doubtful rows, warnings).
- `tsdku import goodreads FILE [--dry-run] [--yes] [--shelves FILE]`: preview and summary, confirmation on a terminal, `--yes` otherwise. `--shelves` takes a JSON object such as `{"on-hold": "to-read"}`.
- Synthetic fixture `packages/core/test/fixtures/goodreads.csv` covering every mapping row.
- Interpretations:
  - Books already in the file, and second editions inside the export, contribute only `=` lines for readings not yet recorded (same date). A `read` row without `Date Read` counts as recorded when the book already has a finished reading.
  - `Read Count` and the review go together in the `=` note: `previous-reads:N / review`. For abandoned books the review becomes the note of `x`.
  - When the id cannot be derived (for example, a title in a non-Latin script), the id is `gr-BOOKID`.
  - Shelf names that are not valid tags have invalid characters replaced with `-` (`book club` becomes `#book-club`).
  - A rating that does not fit `*1` to `*5` with two decimals is dropped and the row is listed as doubtful.
  - Without a terminal, writing needs `--yes`.

### Milestone 6: thematic lists

- `&` events (SPEC 8.1) in the parser and the canonical writer: create, `+`, `-`, `=`, `@`, `x`, `^`, with notes. List ids have their own namespace.
- State: `state.lists` (`ReadingList`), replayed with every other event by `(date, line)`. Partial `=` moves the listed ids to the front and keeps every member. New diagnostics `E_UNKNOWN_LIST`, `E_DUPLICATE_LIST`, `W_LIST_DUPLICATE`, `W_LIST_NOT_MEMBER`, `W_LIST_ARCHIVED`; `E_UNKNOWN_ID` and `W_NOOP` also apply to list lines.
- `progress(list, state)`: done, reading, and to read by status, with a `done / total` label.
- Engine: filter condition `list:ID` (membership is never missing data), `order: list ID`, the built-in `list` recipe, `withListFilter` for `--list`.
- Starters: `starterFromConditions` (`--from`) and `starterFromRecipe` (`--from-recipe`), over every book except removed ones.
- CLI: `--list ID` on `next`, `season` and `path` (`path --list ID` needs no `--recipe`); `tsdku list`, `list show`, `list new` (with `--from` or `--from-recipe`), `list add`, `remove`, `order`, `rename`, `archive`, `reopen`. List lines are validated before writing like other write commands. `check` now also counts lists.
- Interpretations:
  - Each book carries `lists`, the sorted ids of the lists it belongs to (derived field, not in SPEC 3.4), used by the `list:` filter.
  - A second create line is the duplicate in file order, as for book ids.
  - Write commands refuse lines that would be partly ignored (`W_LIST_DUPLICATE`, `W_LIST_NOT_MEMBER`), and allow member ops on archived lists with the `W_LIST_ARCHIVED` warning.
  - `--from` ordering: missing years go last; unknown `addedOn` sorts first, as in event ordering.
  - `list new --from-recipe` ignores the recipe's `rereads:` directive, since SPEC 8.6 only mentions its filters.
  - Mid-line `" | "` is refused in list titles and in `--note` for list commands.

### Milestone 7: statistics v2

- `statsV2(state, inRange)` in core, included in `stats()` as `v2` (SPEC 5.1): monthly breakdown, rating distribution in 0.5 buckets (at or below), days to finish and pages per day (median and mean), abandon rate and rereads per year, top 10 authors, pile age buckets with the 10 oldest books, progress of open lists. Arrays are chart-ready (`{ key, value }` or `{ period, ... }`).
- `yearInReview(state, year)`: books and readings, pages, average rating, highest rated (4.5 or more), longest and shortest, first and last, authors read for the first time, languages, lists completed.
- CLI: `tsdku stats --month YYYY-MM` and `--review YYYY`, with `--json`.
- Synthetic fixture `packages/core/test/fixtures/stats.txt` with hand-computed values, including a reread, an abandoned book, a reading without start date and decimal ratings.
- Interpretations:
  - `--month` and `--year` limit the reading-based metrics; pile age, lists, distributions and pool health always describe the state at `asOf`. `--month` wins over `--year`.
  - Days to finish and pages per day use finished readings only; pages per day skips books without a page count.
  - Pile age buckets count whole calendar months since `addedOn`.
  - Average rating in the year in review is the mean of every rating given that year.
  - A list is completed in the year when its last current member reached its first finished reading in that year; membership history is not considered.

### Milestone 8: metadata

- New package `@zeruhur/tsundoku-metadata` (`packages/metadata`), the only package with network access. Every function takes an injected `fetch`.
  - Providers: Open Library (edition, author records, work year from `search.json?isbn=`, falling back to the work record; search) and Google Books (`volumes` by ISBN and by `intitle:`/`inauthor:`, optional API key).
  - `lookupIsbn`: providers in order, merged field by field with the provider of each value. Google Books `publishedDate` is used for the year only when Open Library has none, and is marked uncertain.
  - `searchBooks`: both providers, candidates with the same ISBN-13 merged, ranked by exact normalized title, then author surname, then provider order.
  - MARC to ISO 639-1 language map, `isStrongMatch`, `enrich`/`planEnrich` (one `@` line per book with only the missing fields), `throttle`, `withCache` (200 and 404 answers, 30 days), `withHeaders`, cover resolver (`coverSources`, `coverCreditLine`, `placeholderCover`).
- Core: `cover:URL` token (https only) on `+` and `@`, `-cover` removal on `@`, `Book.cover`. Canonical position: after `asin`, before tags.
- CLI: `tsdku lookup ISBN`, `lookup "TEXT" [--title] [--author]`, `add --isbn ISBN [tokens]`, `add --search "TEXT" [tokens]` (pick on a terminal), `enrich [--filter] [--only] [--dry-run] [--yes]` with one-by-one confirmation (yes, no, skip all). Requests run one at a time with a pause (`--delay SECONDS`, default 1), responses are cached on disk in the user cache folder for 30 days (`--no-cache`, `TSDKU_CACHE_DIR`), a descriptive User-Agent is sent, `GOOGLE_BOOKS_API_KEY` is used when set. Without network: a clear message and exit code 3.
- Fixtures: Open Library responses recorded from the live API. Google Books refused keyless requests from the recording machine (HTTP 429, daily quota 0), so its fixtures are synthetic, in the documented shape, and marked as such; `packages/metadata/scripts/record-fixtures.mjs` records real ones with a key, and a test parses any recorded file.
- Interpretations:
  - Open Library search results give no ISBN (a work lists many editions) and a language only when the work has exactly one.
  - ISBN lookups count as strong matches for `enrich --yes`; title searches need the same normalized title and an author with the same surname. Name order matters: "Sōseki Natsume" does not match "Natsume Soseki".
  - `add --isbn`: tokens given on the command line win over looked-up values of the same kind. `add --search` needs a terminal.
  - `enrich` appends each accepted line immediately, so an interrupted run can be started again. Without a terminal it needs `--yes` or `--dry-run`.
- Google Books fixtures recorded from the live API (with a key) and used by the tests for the exact queries they were recorded with; the parser read every recorded volume unchanged. Synthetic files remain only for queries that were not recorded.
- Metadata requests are retried after network errors and server errors (3 retries, after 2, 5 and 10 seconds), since connections to Open Library can take longer than Node's 10-second connect timeout. A 429 is not retried; when `GOOGLE_BOOKS_API_KEY` is not set, the message says so.
- `enrich` fixes after a run on a real library (SPEC 9.4 updated):
  - Search terms drop parts in parentheses (Goodreads series, "Italian Edition") and search syntax characters: Open Library returned nothing, or failed, for titles such as "The Laran Gambit (Darkover)".
  - When no provider knows a book's ISBN, `enrich` falls back to a title search, which still needs a strong match.
  - Values come from all strong matches: ISBN, language and pages together from the first one that is an edition; the language never from a work-level search result; the year preferably from a work year.
  - "Not found" names the providers that failed; a book found without values for its missing fields is reported as "nothing new".
- `tsdku config`: settings in the user config folder (`%APPDATA%\tsundoku\config.json` on Windows), outside any repository. `config set google-books-key` asks for the key when it is not given, so it stays out of the shell history; `config` shows whether it is set without printing it; `config unset` removes it. `GOOGLE_BOOKS_API_KEY`, when set, wins over the file. `TSDKU_CONFIG` overrides the file path.
- `enrich` on a terminal offers each doubtful book's candidates, numbered with their record links: pick one to write its `@` line (only missing fields, language only from an edition), `n` for none, `s` to skip all doubtful books. Never with `--yes` or `--dry-run`. SPEC 9.4 updated.
- Goodreads import language heuristic (SPEC 6.2 updated): a language marker in the title, such as "(Italian Edition)", wins over the ISBN prefix; Amazon Publishing prefixes (978-1-503, 978-1-542, 978-1-4778, 978-1-61218) give no language instead of `en`, since they are used for books in many languages.

### Milestone 9: series, words and works in progress

- Core tokens `series:ID/N` (decimals up to two places), `Nw`, `url:` (http or https), `wip`, and the removals `-series`, `-url`, `-wip` on `@`. Canonical order: pages, words, language, year, series, wip, status, via, due, isbn, asin, url, cover, tags, character, removals. `W_SERIES_DUPLICATE` on the second book with the same series id and number.
- `= ... caught-up` (in either order with the rating), the `waiting` state and the `caught-up` reading outcome; `W_CAUGHT_UP_NOT_WIP`. `@ ... -wip` on a waiting book makes it `available`.
- Effective length (`pages`, else `ceil(words / 300)`, `CONFIG.wordsPerPage`) in pace, season capacity, the median of the pool, mood `short`/`long`, `pages<N`/`pages>N`, `order: pages` and statistics. `stats` reports the words of finished readings (`words` in the per-year totals).
- Engine: series gate after the filters, recipe directive `series: gate|free` (new code `E_RECIPE_SERIES` for other values), filters `series` and `series:ID`, `order: series`. The built-in `default` and `list` recipes use the gate.
- Goodreads import: `(Name, #N)` and `(Name #N)` become `series:` tokens and leave the title; `Vol. N` forms are doubtful unless `--series-from-volume`. Series ids from `deriveSeriesId`, with `-2`, `-3` for different names with the same id.
- CLI: `tsdku series`, `series show ID`, `series detect [--dry-run] [--yes] [--from-volume]`, `finish --caught-up`, `import goodreads --series-from-volume`.
- Fix: removal tokens given to `tsdku set` (`-#tag`, `-~dense`, `-cover`, and the new `-series`, `-url`, `-wip`) were rejected as unknown options; they are now accepted as they are.
- Interpretations:
  - A volume placed in the queue counts as read for the gate in `season` and `path`, not in `next`: `next` proposes at most one volume per series.
  - A series gate is a hard filter, like the recipe filters: it is never relaxed. If the lowest unread volume is filtered out by the recipe, the later volumes stay blocked.
  - Duplicate detection and derived ids in the Goodreads import still use the full title with the series part.
  - A derived series id that already exists in the file is reused (import and `series detect`), so later volumes join the series already there. Only two different names in the same run get `-2`, `-3`. `series detect` never changes titles.
  - List progress counts `waiting` members as reading.

### Milestone 10: moods

- Core: free `~word` moods (lowercase letters in any script, digits, `-`), any number per book; `Book.character` replaced by `moods` and `suppressedMoods`, plus `effectiveMoods` with sources, set by `derive`. `-~word` removes and suppresses a mood; a later `~word` lifts the suppression. `~short`, `~long`, `~familiar`, `~new` give `W_RESERVED_MOOD` and are ignored.
- `parseMoods` for `moods.txt`: pairs, implication rules, presets, and `E_MOODS_SYNTAX`, `E_MOODS_PAIR`, `E_MOODS_CONDITION`, `E_DUPLICATE_PRESET`. `checkMoods` adds `W_IMPLIED_CONFLICT` and `W_PRESET_SHADOWS_MOOD`. `derive` and `load` take the parsed configuration; without it, the built-in pairs `light`/`dense` and `escape`/`reflective` (`CONFIG.defaultMoodPairs`).
- `explainMoods` and `effectiveMoods` (SPEC 11.3), `resolveMoodTerm` (preset, derived term, mood word), `moodUsage`, `tryMoodRule`.
- Engine: `--mood` takes presets and any mood word; recipe directives `prefer:` and `avoid:` and the options `prefer` / `avoid` of `generate` (`CONFIG.prefer`). Factors are labelled `mood:WORD`, `mood:PRESET:TERM` (`-TERM` for avoid), `prefer:CONDITIONS`, `avoid:CONDITIONS`.
- CLI: `tsdku moods`, `moods book ID`, `moods try "CONDITIONS => ~mood..."`, global `--moods PATH`, `--prefer` and `--avoid` on `next`, `season` and `path`; `check` validates `moods.txt`; `set` refuses a line with a reserved mood.
- The computed book helpers (`finishedCount`, `effectiveLength`, `isReread` and the others) moved to `book.ts`, still exported as before, so that recipes do not import the state module.
- The example files give the same `next` output as before (snapshot tests unchanged), and `examples/moods.txt` passes `check` on `examples/tsundoku.txt`.
- Interpretations (SPEC 11 updated where noted):
  - An implication rule, `prefer:` and `avoid:` match when at least one condition is known to be true: missing data never matches (SPEC 11.3, 11.5).
  - The `~word` filter condition: paired moods keep the old neutral behavior; a mood without a pair is plain membership (SPEC 11.3).
  - `W_IMPLIED_CONFLICT` is computed on the books of the file, not on the rules alone, and one rule that gives both sides counts too (SPEC 11.2).
  - A `~word` condition on the left of `=>` is `E_MOODS_CONDITION` (SPEC 11.3).
  - With `moods.txt`, only its pairs apply: the built-in pairs are not added.
  - Pair words and preset terms may be written with or without `~`; `~short` in a preset is an error, `short` is the derived term.
  - `--mood ~word` is always a mood word, even when a preset has the same name.
  - An implied mood that the book also has by hand is reported as manual.

### Milestone 11: PWA, read-only

- New private package `apps/pwa` (`@zeruhur/tsundoku-pwa`): Vite, plain TypeScript, no UI framework, hash routing. Depends on core and metadata; core stays free of browser APIs.
- Reads `tsundoku.txt`, `recipes.txt` and `moods.txt` from a GitHub repository (branch and folder configurable) through the Contents API, with UTF-8 decoding and the raw media type for files over 1 MB. The token is sent only to `api.github.com`, in the header.
- Screens: Next (`next` and `season`, recipe, mood with preset chips, prefer, avoid), Pile, Reading, Lists and one list, Log, Stats with SVG bar charts from `stats`, a book page, Settings with the diagnostics of the three files. Example mode with `examples/`.
- Offline: the last snapshot of the files in IndexedDB, shown at once on start and refreshed in the background; a build-time service worker that precaches the app shell and never touches GitHub or cover hosts; a Content Security Policy in the built `index.html`.
- Covers as in SPEC 9.5: lazy loading with `IntersectionObserver`, a queue of 2, the Cache API, misses in IndexedDB for 30 days, a persisted limiter for Open Library, credit line on the book page.
- Installable: web manifest, SVG and PNG icons (generated by `apps/pwa/scripts/make-icons.mjs`).
- `docs/PWA.md`: user guide (run, connect a repository, screens, offline, covers). SPEC 7.4 and 9.5 describe the implemented behavior.
- Tests for GitHub reading, settings, snapshots, covers (sources, cache, misses, 403, limiter, queue), the model, the Log, the Pile and Reading queries, and the service worker source. The root Vitest config includes `apps/*/test`.
- Interpretations (SPEC updated where noted):
  - The reference date of the screens is today in local time (SPEC 7.4).
  - The repository is checked before the files, so that a wrong token and a missing `tsundoku.txt` give different messages (SPEC 7.4).
  - The Open Library limit is 100 per 5 minutes; the PWA keeps 90, and after a 403 waits a whole window without recording a miss (SPEC 9.5).
  - A cover URL that cannot be read with CORS is shown by an `<img>` directly and not cached by the app; a failed load counts as a miss (SPEC 9.5).
  - The Pile filter keeps books with no data for a condition, as recipe filters do.
  - A `+` line without a date is listed at the end of the Log.

### Milestone 12: ebook folders, generic CSV and formats

- Core: `format:paper|ebook|audio` token and `-format` in parser, writer (after `due:`) and state; `Book.format`; `format:` filter condition, neutral for books without a format, usable in `prefer:` and `avoid:`.
- Core: `import/common.ts` with `formatFromBinding`, `importDate`, `normalizeAsin`, `workKey` and `DuplicateIndex` (ISBN, then ASIN, then author and title), used by every importer. `languages.ts` with `normalizeLanguage` and the ISO 639-2 table, now shared with the metadata providers.
- Goodreads import maps `Binding` to `format:`. Fix: an ISBN-10 now matches the ISBN-13 of the same book when looking for duplicates.
- Core: `importCsv` (SPEC 12.3) with header aliases, `map`, default format and status, several authors, series suffix, and the Goodreads summary; `planLocalImport` and `localImportLines` (SPEC 12.2) turn file metadata into confident, doubtful, duplicate and unusable proposals.
- New package `packages/ebooks` (`@zeruhur/tsundoku-ebooks`), bytes in and metadata out, no `fs` and no network, one dependency (`fflate`, for ZIP and deflate): EPUB 2 and 3 (OPF, roles, ISBN with check digit, EPUB 3 and Calibre series, word count with `Intl.Segmenter`), PDF (info dictionary, XMP, UTF-16 strings, object streams, page tree count), MOBI/AZW/AZW3 (PDB, MOBI and EXTH headers, locale), file name fallback (`Author - Title`, `Title - Author`, `Last, First`) and Kindle `B0XXXXXXXX_EBOK` names.
- CLI: `import folder PATH` with `--recursive`, `--dry-run`, `--yes`, `--include-doubtful`, `--count-words`, `--status`, `--date-from-mtime`, `--forget-skipped`, a per-book prompt and remembered skips; `import csv FILE` with `--map`, `--format`, `--status`; `-format` as a removal token on `set`. The web app shows the format on the book page.
- Tests build synthetic EPUB 2 and 3, PDF (with and without metadata, XMP, object streams, encrypted), MOBI with EXTH, KFX and Kindle folders in code; `import folder` twice on the same folder writes nothing the second time; `import csv --format ebook` on the Kindle example writes the expected line.
- After the first real run (a folder of about 1,100 EPUB files on Google Drive, silent for minutes): the ebooks readers take a `ByteSource` (size and positioned reads) besides bytes, so an EPUB is read through its ZIP central directory and only the entries it needs, and a MOBI only up to the end of record 0; `import folder` reads files that way, shows a progress line on a terminal (`Io.progress`), and lists a file that cannot be read as not readable instead of stopping. It reads 8 files at a time, with the first and last 64 KB of each fetched ahead (about 6 times faster on Google Drive in a measurement).
- Also from that run: EPUBs cut short by an interrupted download (no central directory) are read by walking the local headers from the start, with the note "damaged file (cut short)". File names: a leading `(Series N)` gives the series, trailing `(2008)`, `(publisher - 2008)` and `[TAG]` are dropped, `_ ` stands for a colon and `N_K_` for `N.K.`, Anna's Archive names (`Title -- Author -- ... -- isbn13 N -- ...`) and z-library names (`Title (Author) (z-lib.org)`) are understood, and `Unknown` and its equivalents in a few languages mean no author. A leading `[tag]` is dropped too. Files with only zero bytes or mangled by a text conversion say so. Placeholder ISBNs made of one repeated digit (`0000000000000`) are ignored, both when read from a file and as duplicate keys in every importer.
- Kindle catalog import (SPEC 12.4, added on the owner's request: the Kindle library, not its files): `tsdku import kindle [FILE]` reads `KindleSyncMetadataCache.xml` (default under `%LOCALAPPDATA%\Amazon\Kindle\Cache`). Books become `+` lines with the purchase date, `format:ebook` and `asin:`; Amazon edition suffixes are dropped and `(Series Book N)` gives the series; books with only non-purchase origins get `?` and are listed as doubtful; samples and personal documents are skipped and counted. Core: `parseKindleCatalog`, `importKindleCatalog`, and `planRecords`, the record-to-line step now shared with `importCsv`. Synthetic fixture `packages/core/test/fixtures/kindle-catalog.xml`. Checked on the owner's real catalog (Microsoft Store app, 1,334 items): the structure matched; the default path now also covers the Store app folder, Kindle dictionaries are skipped, and an edition group is removed anywhere in the title, not only at the end. On the owner's request, publisher groups (`(Fanucci Editore)`, `(eNewton Classici)`), edition notes and catalog numbers of 100 or more are removed from Kindle titles, so publisher series no longer become `series:` tokens (before: `series:gaja-scienza/1052`); `Title - Series vol. N` gives the series.
- Series ids (SPEC 10.5, every importer): names are compared without case, accents, punctuation, apostrophe style and a leading article, so `The Sun Eater` and `Sun Eater` share one id instead of getting `sun-eater` and `sun-eater-2`. The test that treated `Expanse` and `The Expanse` as two series now uses `Expanse of`.
- Checked by the owner on real ebook folders and on a real Kindle catalog; merged on 2026-12-04.
- Interpretations: see SPEC 12.6. The main ones: `format:` goes after `due:`; Kindle names win over audio in a binding; without `--recursive` the Kindle book folders are still read; a title from the metadata with the author from the file name is doubtful; a file with no title or no author is listed as not readable and never written; skipped files are remembered by absolute path, also for `--yes` runs.

### Milestone 13: PWA, writing

- Core: `checkAppend(existing, lines, asOf, moods?)` and `appendText`, with `REFUSED_WARNINGS`: the check that the CLI ran before writing (new lines must not raise errors or warnings that would make them ignored) now lives in core and is shared by the CLI and the web app. No change in the CLI's behavior.
- The web app writes to `tsundoku.txt` through the GitHub Contents API (SPEC 7.4): it reads the file and its sha, checks the new lines against it, saves with the same sha and, on a conflict (409 or 422), reads again and retries up to 3 times. Lines that GitHub's copy makes invalid (a book started meanwhile with `tsdku`) are refused, not written.
- Offline queue: every write goes first into a queue in IndexedDB and is shown at once on every screen; the queue is sent in order, one commit per action, when the connection is there, on start, when the connection returns and when the app comes back to the front. A refused or failed write stops the queue and is listed in Settings with Retry and Discard. The header shows "N to save", "saving..." or "not saved".
- Add screen: by hand (author, title, status, format, tokens, note, optional id and date), by ISBN and by search through Open Library and Google Books (the same lookup as `tsdku add --isbn` and `--search`), "Add to the pile" or "Add and start reading". A book with the same ISBN, ASIN, or author and title as one in the file needs a second press.
- Barcode scanning: the camera with `BarcodeDetector` where the browser has it, otherwise ZXing (`@zxing/library`, loaded only then); only EAN-13 codes starting with 978 or 979 with a valid check digit are taken as ISBNs, a price add-on is dropped.
- Book page: Start (or Read again, Start the new chapters), Finish with rating and note, Caught up for works in progress, Abandon, Pause, Remove, Back to the pile, Edit tokens (`@`), each with a date (default today); add the book to an open list. Next: a Start button on each candidate.
- Lists: new list (id suggested from the title), remove a book, drag to reorder with the pointer or the arrow keys on the handle, saved as one `=` line with the full order; rename, change the note, archive, reopen. Pile: make a list from the current filter, as `tsdku list new --from`.
- Settings: the token needs Contents read and write to save; an optional Google Books API key; the queue of writes not saved yet. With the example data, writes change only the copy in the browser.
- Pause while reading (SPEC 3.3, on the owner's request after trying the app): `- DATE id pause:N` is now allowed on a book being read. The reading stays open, the book is `paused` and is `reading` again when the pause ends; `>` resumes it early (not a new reading), `=` and `x` close it while paused; removal stays refused while a reading is open. `Reading.pauses` records the pauses, and paused days are not counted in days to finish. `tsdku pause` accepts a book being read; the web app offers Pause and Resume and lists paused readings on the Reading screen.
- Library screen (owner's request): the catalog of every book, by default the books read, last read first with date and rating; other shelves by state, search, filter, and sort by last read or rating.
- Batch edit (owner's request): "Select" in the Pile and the Library, then tokens such as `#fantasy ~cozy` or `-#todo` applied to every selected book: one `@` line per book in one commit, skipping books the tokens would not change; per-book tokens (ISBN, series, pages...) are refused.
- Import screen (owner's request), linked from Add: the Kindle for PC catalog and ebook files (a folder, or files on a phone) read in the browser with the same core code as `tsdku import kindle` and `tsdku import folder`; a preview with a checkbox per book (doubtful ones unchecked) and one commit. The ebook readers load on demand in their own chunk (about 11 KB gzip). Skipped files are not remembered, unlike the CLI.
- Interpretations: see SPEC 7.4, "Writing (milestone 13)".

### Milestone 14: data maintenance

- Core: `%` corrects author and title (an empty one keeps the current value; the id never changes) and `<` merges two records of the same work (SPEC 13.1, 13.2). A merge is applied before replay and does not depend on its date or position: every line of the merged id counts for the kept book, its `+` line fills what the kept book lacks and adds tags, moods and formats, identical events of the two records count once, list members are replaced without warnings, chains are followed. New diagnostics `E_MERGE_SELF` (self or cycle) and `W_MERGE_REPEATED`. `Book.aliases`; `findBook` and the new `resolveId` follow merged ids.
- Core: `Book.formats` (a set) replaces `Book.format`: the `format:` tokens of one line replace the set, `-format` clears it, canonical order paper, ebook, audio (SPEC 13.3). The `format:` filter matches any format in the set.
- Core: `distinct:ID` and `-distinct:ID` (SPEC 13.4), `Book.distinct`.
- Core: `findDuplicates` and `duplicatesOf` (SPEC 13.5): pairs by ISBN, ASIN, normalized author and title (exact) and similar titles by authors with the same surname (likely: same main title before a subtitle, or similarity 0.85 or more; titles with different numbers and different volumes of one series are never similar), joined into groups, pairs marked `distinct` left out.
- Core: `checkUndo` and `endsWithLines` (SPEC 13.6).
- CLI: `rename`, `dupes [--likely]`, `merge KEEP DROP [--yes]` with a preview of what the dropped record brings, `distinct A B`, `undo [N] [--yes] [--force]`. `start`, `finish`, `set` and the other book commands, and `list add|remove|order`, write the kept id for a merged id.
- Web app: Edit author and title on the book page; Possible duplicates with Merge into this book and Not the same book; a merged id opens its book; Undo in the header for 10 seconds after each change and in Settings (last 20 changes kept in IndexedDB): a queued change is dropped, a saved one is removed with one commit only while its lines are still the last lines of the file on GitHub. `distinct:` is refused in batch edits, like other per-book tokens.
- Docs: `NOTATION.md` (`%`, `<`, formats as a set, `distinct:`, diagnostics, grammar, canonical form), `CLI.md` (new section 14), `PWA.md` (correcting mistakes).
- Interpretations: the note of a merge line is kept as a note of the kept book; a list `+` of a book that is already a member through a merged id is skipped without warning; in the web app, undoing the example data works on the copy in the browser.

### Milestone 15: CI and hosting

- `.github/workflows/ci.yml`: install with the lockfile, typecheck, build and test on every push and pull request (Node 22, pnpm from `packageManager`).
- `.github/workflows/pages.yml`: build and test, then publish `apps/pwa/dist` to GitHub Pages on every push to `main` (and by hand). Pages must be enabled once with "GitHub Actions" as the source.

### Documentation and status

- `docs/NOTATION.md`: the `tsundoku.txt` notation on its own (line structure, fields, events, tokens, lists, replay, diagnostics, canonical form, grammar, a verified complete example), for readers and for anyone writing a tool.
- `docs/CLI.md`: user manual of `tsdku` (install, every command with real output, recipes, lists, statistics, Goodreads import, metadata and enrich, settings, exit codes, troubleshooting).
- `README.md` with an overview and the project status; `CLAUDE.md` gains a Status section and the rule to keep the docs in step with behavior.
- An internal error now exits with code 4, so that code 3 means only "no network".
