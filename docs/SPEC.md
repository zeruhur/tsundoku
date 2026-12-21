# Tsundoku: Specification v1.0

Compatibility baseline for 1.x. Updated 2026-12-21.

Tsundoku answers one question: **what should I read now, and over the next months?** It keeps a reading log, keeps the pool of candidate books, and generates reading lists from rules declared in recipes.

- Project name: **Tsundoku**
- npm package: `@zeruhur/tsundoku`
- CLI command: `tsdku`

The keywords of the notation are in English. Titles, notes and tags can be in any language.

---

## 1. Principles

1. **The text file is the single source of truth.** One file, `tsundoku.txt`, holds the pool and the reading log. No database, no login.
2. **Append-only.** Every action appends one line. State is derived by replaying the whole file. Hand-editing an existing line is allowed but is not the normal flow.
3. **Two entry points.** Users write to the file with any text editor, or through the GUI. The GUI has no data of its own: it reads the file and appends lines.
4. **Dates order events, not file position.** After a git merge, lines can be out of order; the derived state must not change.
5. **Incomplete data is allowed.** A missing field makes a book neutral with respect to a rule; it never excludes it.
6. **Rereads are a choice.** A finished book leaves the pool and comes back only through an explicit action.

### Files

| File | Content |
| --- | --- |
| `tsundoku.txt` | Pool, reading log, pauses, rereads |
| `recipes.txt` | Recipes for list generation |
| `.gitattributes` | `tsundoku.txt merge=union` |

---

## 2. Notation grammar

Every line is an event: an operator, a date, a book id, then fields. Segments are separated by ` | ` (space, pipe, space). The last optional segment is always a free-text note.

### 2.1 Operators

| Op | Meaning | Form |
| --- | --- | --- |
| `+` | Add a book to the pool | `+ [DATE] [[id]] Author \| Title [\| tokens] [\| note]` |
| `@` | Update a book's attributes | `@ DATE id tokens... [\| note]` |
| `>` | Start a reading | `> DATE id [\| note]` |
| `=` | Finish a reading | `= DATE id [*rating] [\| note]` |
| `x` | Abandon a reading | `x DATE id [\| reason]` |
| `-` | Remove from the pool, for a period or for good | `- DATE id [pause:DURATION] [\| reason]` |
| `^` | Put a read or removed book back in the pool | `^ DATE id [\| reason]` |
| `&` | Thematic list event (see section 8) | `& DATE list-id ...` |
| `%` | Correct author and title (section 13.1) | `% DATE id Author \| Title [\| note]` |
| `<` | Merge two records of the same work (section 13.2) | `< DATE keep drop [\| note]` |
| `/` | Name a series (section 14.1) | `/ DATE series-id Name [\| note]` |
| `!` | Set a reading goal (section 14.2) | `! DATE YEAR N[p] [\| note]` |
| `;` | Comment, ignored by the parser | `; text` |

Blank lines are ignored. Leading and trailing whitespace is trimmed.

On a `+` line, the third segment is always tokens and the fourth is always the note. To write a note without tokens, leave the third segment empty: `+ 2026-12-02 Calvino | Le città invisibili | | a gift from Anna`.

Pause uses `-`, not `~`, so it never collides with character tokens.

### 2.2 Fields

- **DATE**: `YYYY-MM-DD`, a valid calendar date. Required on every event line except `+`. A `+` without a date means "added on an unknown date"; for ordering, unknown dates sort before every known date.
- **id**: lowercase ASCII letters, digits and `-`, 3 to 16 characters, matching `^[a-z0-9][a-z0-9-]{2,15}$`. Unique in the file. Written in square brackets on `+` only, bare on every other line.
- **Derived id**: if a `+` has no id, the system derives one:
  1. take the last word of the first author's name;
  2. take the first word of the title that is not a stopword (stopword list: `il lo la i gli le l un uno una di del della the a an of`);
  3. fold both to ASCII lowercase, strip non `[a-z0-9]` characters, join with `-`, truncate to 16 characters.
  Example: `Calvino | Le città invisibili` gives `calvino-citta`. If the derived id collides with an existing id, the line is an error and the user must give an explicit id.
- **Author**: free text. Several authors are separated by ` & `.
- **Title**: free text, may contain any character except the sequence ` | `.
- **Rating**: `*` followed by a number from 1 to 5 with up to two decimals (`*4`, `*3.5`, `*3.25`). Regex: `^\*([1-4](\.\d{1,2})?|5(\.0{1,2})?)$`. Optional.
- **DURATION**: an integer followed by `d`, `w`, `m` or `y` (days, weeks, calendar months, years). Example: `pause:3m`.

### 2.3 Attribute tokens

On `+` and `@` lines, tokens are separated by spaces, in any order. The token type is recognized by its shape.

| Token | Example | Meaning |
| --- | --- | --- |
| Pages | `164p` | Page count. Regex `^\d+p$` |
| Language | `it`, `en` | ISO 639-1 code. Regex `^[a-z]{2}$` |
| Year | `year:1969` | Year of first publication of the work |
| Status | `owned`, `wanted`, `?` | Availability (see below) |
| Acquisition route | `via:buy`, `via:library`, `via:friend` | Only meaningful with `wanted`. Free value after `via:` |
| Loan | `loan:library` | Book currently on loan, with its source. Free value after `loan:` |
| Due date | `due:2027-01-15` | Due date of the current loan. Only meaningful with `loan:` |
| ISBN | `isbn:9788804668237` | ISBN-10 or ISBN-13, hyphens ignored, stored normalized |
| ASIN | `asin:B000FBJCJQ` | Amazon identifier, stored as is |
| Cover | `cover:https://...` | Manual cover URL, `https` only (section 9.5) |
| Format | `format:ebook` | `paper`, `ebook` or `audio` (section 12.1); several on one line form a set (13.3); removed with `-format` |
| Distinct | `distinct:dune2` | Not the same work as that book (section 13.4); removed with `-distinct:ID` |
| Tag | `#essay` | Free tag. Regex `^#[\p{L}\p{N}_-]+$` |
| Mood | `~light`, `~cozy`, `~melancholic` | Free mood words (section 11) |
| Tag removal | `-#essay` | Only on `@` |
| Mood removal | `-~dense` | Only on `@`. Also suppresses an implied mood (11.1) |
| Cover removal | `-cover` | Only on `@` |

**Status** is a single value. Exactly one of: `owned`, `wanted`, `loan:SOURCE`, `?` (unknown). A new status token replaces the previous one. When the status changes away from `wanted`, `via:` is cleared. When the status changes away from `loan:`, `due:` is cleared.

**Moods** are free words (section 11). When two moods are declared opposites, setting one side removes the other. Default pairs: `light` / `dense` and `escape` / `reflective`.

An `@` updates only the tokens it contains. Unknown tokens produce a warning and are kept as raw strings on the book (`unknownTokens`), so a future version can interpret them.

### 2.4 Full example

```
; pile
+ 2025-01-10 [citinv] Calvino | Le città invisibili | 164p it year:1972 owned isbn:9788804668237 #fiction ~light ~reflective
+ 2026-11-02 [braudel] Braudel | Il Mediterraneo | 1200p it wanted via:buy #history ~dense
+ 2026-11-15 [lefthand] Le Guin | The Left Hand of Darkness | 320p en year:1969 wanted via:library #scifi

; log
> 2025-02-01 citinv
= 2025-02-15 citinv *4 | first read, a bit cold
@ 2026-11-20 braudel owned | bought used
@ 2026-11-22 lefthand loan:library due:2027-01-15
> 2026-11-24 braudel
x 2026-11-25 braudel | too dense right now
- 2026-11-26 braudel pause:3m
^ 2026-10-30 citinv | want to go back to it
> 2026-11-03 citinv
= 2026-11-20 citinv *4.5 | now I get it, the thin cities
```

Note that the `^` line is out of date order in the file. This is valid: events are applied by date.

---

## 3. State derivation

### 3.1 Ordering

1. Parse every line. Keep its line number.
2. Collect the `+` lines first to build the id table (an event may refer to an id whose `+` comes later in the file).
3. Sort all events by `(date, lineNumber)`. Unknown dates (only possible on `+`) sort first.
4. Apply events in that order to each book's state machine.

### 3.2 Book states

| State | In the pool? | Entered by |
| --- | --- | --- |
| `available` | yes | `+`, `^`, `x`, end of a pause from the pile |
| `reading` | no | `>`, end of a pause taken while reading |
| `read` | no | `=` |
| `paused` | no, until the end date | `- ... pause:N` |
| `removed` | no | `-` without duration |
| `waiting` | no | `= ... caught-up` on a work in progress (section 10.3) |

### 3.3 Transition rules

| Event | Allowed from | Effect | Otherwise |
| --- | --- | --- | --- |
| `>` | any state except `reading` | opens a reading; state `reading`. From `read` it is a reread decided on the spot | from `reading`: warning `W_ALREADY_READING`, line ignored |
| `=` | `reading` | closes the open reading as `finished`; state `read` | from any other state: allowed, records a finished reading with unknown start date (used by import and by memory) |
| `x` | `reading`, or `paused` with an open reading | closes the open reading as `abandoned`; state `available` | otherwise: warning `W_NO_OPEN_READING`, line ignored |
| `-` with `pause:` | `available`, `paused`, `waiting`, `reading` | state `paused` until `date + duration`; a second pause replaces the end date. From `reading` the reading stays open (pause while reading, below) | from `read`, `removed`: error `E_INVALID_TRANSITION`, line ignored |
| `-` without duration | `available`, `paused`, `waiting`, without an open reading | state `removed` | from `reading`, `read`, `removed`, or with a paused open reading: error `E_INVALID_TRANSITION`, line ignored |
| `^` | `read`, `removed` | state `available` | from other states: warning `W_NOOP`, line ignored |
| `@` | any state | updates attributes only | |

Rules for `caught-up` and the `waiting` state are in section 10.3.

Several books can be `reading` at the same time.

A pause ends on its own: on and after the end date, the book is `available` with no new line needed. State is always computed relative to a reference date (`asOf`, default: today).

**Pause while reading** (added in milestone 13, on the owner's request): `- DATE id pause:N` on a book being read sets it aside without closing the reading.

- The book is `paused` until `date + N`, out of the pool; its reading stays `open`.
- When the pause ends, the book is `reading` again, not `available`.
- `>` before the end resumes the same reading (no new reading, not a reread); `=` (also with `caught-up`) and `x` close it as usual, without a `>` first.
- A second pause replaces the end date. Removal (`-` without duration) is refused while the reading is open: finish or abandon it first.
- The reading keeps its pauses (`pauses`: from the pause date to the day it ended: the end date, or an earlier `>`, `=`, `x` or new pause). Paused days do not count in days to finish (5.1).

```
> 2026-03-01 abc
- 2026-03-10 abc pause:1m
> 2026-03-20 abc
= 2026-03-31 abc *4
```

Here `abc` was read from 03-01 to 03-31 with a pause from 03-10 to 03-20: one finished reading, 21 days to finish.

### 3.4 Derived data per book

```ts
interface Book {
  id: string;
  author: string[];          // split on " & "
  title: string;
  addedOn: string | null;    // ISO date or null if unknown
  pages?: number;
  language?: string;
  year?: number;
  status: 'owned' | 'wanted' | 'loan' | 'unknown';
  via?: string;              // when status = wanted
  loanSource?: string;       // when status = loan
  due?: string;              // when status = loan
  isbn?: string;
  asin?: string;
  tags: string[];
  moods: string[];          // manual moods, section 11.6
  suppressedMoods: string[];
  unknownTokens: string[];
  state: 'available' | 'reading' | 'read' | 'paused' | 'removed' | 'waiting';
  words?: number;            // section 10
  series?: { id: string; number: number };
  url?: string;
  wip: boolean;
  pausedUntil?: string;
  readings: Reading[];       // in date order
  notes: { date: string | null; line: number; text: string }[];
}

interface Reading {
  start: string | null;      // null when "=" had no preceding ">"
  end: string | null;        // null while open
  outcome: 'open' | 'finished' | 'abandoned' | 'caught-up';
  rating?: number;
  note?: string;
  pauses?: { from: string; until: string }[]; // pauses while reading, 3.3
}
```

Computed helpers: `finishedCount`, `abandonedCount`, `lastFinished` (date), `lastRating`, `isReread` (`available` and `finishedCount >= 1`).

Rereads have no separate structure: they are several `>` / `=` pairs on the same id. Partial rereads are out of scope for v1.0.

### 3.5 Validation

The validator (`tsdku check`) reads the file and reports problems per line. It never modifies the file.

| Code | Level | Case | Effect |
| --- | --- | --- | --- |
| `E_SYNTAX` | error | line does not match any operator form | line ignored |
| `E_DATE` | error | invalid date | line ignored |
| `E_UNKNOWN_ID` | error | event refers to an id with no `+` | line ignored |
| `E_DUPLICATE_ID` | error | second `+` with the same id, or derived id collision | line ignored |
| `E_INVALID_TRANSITION` | error | see 3.3 | line ignored |
| `E_RATING` | error | rating out of range or malformed | line ignored |
| `W_ALREADY_READING` | warning | `>` on a book already `reading` | line ignored |
| `W_NO_OPEN_READING` | warning | `x` with no open reading | line ignored |
| `W_NOOP` | warning | `^` on a book that is not `read` or `removed` | line ignored |
| `W_UNKNOWN_TOKEN` | warning | token not recognized | token kept as raw |
| `W_LOAN_OVERDUE` | warning | `due:` date is before `asOf` and the book is not `read` | none |
| `W_SERIES_DUPLICATE` | warning | two books with the same series id and number (10.1) | none |
| `W_CAUGHT_UP_NOT_WIP` | warning | `caught-up` on a book without `wip` (10.3) | none |
| `W_UNKNOWN_SERIES` | warning | `/` names a series that no book belongs to (14.1) | name kept |

Message format, one per line:

```
line 42: error E_UNKNOWN_ID: unknown id "citimv" (did you mean "citinv"?)
```

"Did you mean" uses the closest existing id by Levenshtein distance, when the distance is 2 or less.

Exit code of `tsdku check`: `0` with no errors, `1` with at least one error. Warnings do not change the exit code.

---

## 4. Engine and recipes

The engine takes the `available` books, filters them, scores each one and builds a queue according to the chosen recipe and the current mood.

### 4.1 Engine steps

1. **Pool**: all books in state `available` at `asOf`.
2. **Filters**: drop books that fail the recipe's filters. Handle rereads according to the `rereads` directive.
   Then the **series gate** (10.4): keep only the lowest unread volume of each series, unless the recipe says `series: free`.
3. **Score**: every book starts at 1. Every active weight multiplies it by a factor.
4. **Mood**: the chosen mood terms multiply the score again.
5. **Selection**: the recipe's mode decides the candidate order.
6. **Sequence**: build the queue one book at a time. At each step, take the first candidate in order that satisfies all sequence rules. If no candidate satisfies them, drop the weakest rule (the last declared one still active) and try again. Report every dropped rule in the output.

### 4.2 Selection modes

| Mode | Order | Typical use |
| --- | --- | --- |
| `ordered` | By a fixed key (`year`, `added`, `pages`) or a manual list of ids. Ties broken by id | Paths, cycles, series |
| `weighted` | By score, descending. Ties broken by `addedOn` ascending, then id | Reasoned, repeatable choices |
| `drawn` | Weighted random sampling without replacement (Efraimidis-Spirakis: key = `u^(1/score)`, sort descending) | Surprise. With `seed:` it is repeatable |

The PRNG must be seedable and deterministic across platforms (for example mulberry32 seeded from a 32-bit hash of the seed string). Without `seed:`, use a random seed and print it, so the user can reproduce the draw.

### 4.3 Weights

A recipe activates a weight with a factor and an optional duration. Defaults:

| Weight | Rule | Default factor | Default duration |
| --- | --- | --- | --- |
| `loan-due` | status `loan` and `due` within the duration from `asOf`, or overdue: multiply by factor | x3 | 1m |
| `age` | multiply by `min(1 + 0.1 * yearsInPool, factor)`. Books with unknown `addedOn` get 1 | x2 (cap) | |
| `recent-author` | any author of the book has a finished reading within the duration: multiply by factor | x0.5 | 6m |
| `recent-abandon` | this book was abandoned within the duration: multiply by factor | x0.3 | 6m |
| `reread` | only for rereads whose last finished reading is older than the duration: multiply by `lastRating / 3` (no rating: 1). Rereads inside the duration: 1 | uses rating | 2y |
| `status` | `owned` x1, `loan` x1.5, `wanted` x0.5, `unknown` x1 | per status | |

A book missing the data a weight needs gets factor 1 for that weight.

The weight defaults are provisional and must live in one config object, so they can be tuned after real use.

### 4.4 Rereads

A book is a reread when it is `available` and has at least one finished reading. The recipe declares how to treat rereads:

- `rereads: exclude` (default)
- `rereads: allow`
- `rereads: quota 1/5`: at most one reread in any five consecutive queue positions

### 4.5 Mood

Mood is chosen at generation time and is never stored in the file. Mood words, pairs, implication rules and presets are defined in section 11. Four derived terms are always available, computed from the data:

| Term | Opposite | Source |
| --- | --- | --- |
| `short` | `long` | effective length (10.2) below 250 pages / 250 or more |
| `familiar` | `new` | familiar = the book has a finished reading, or any of its authors has a finished reading of another book |

Every term multiplies matching books by the mood factor (default x2) and opposite books by its inverse (default x0.5). Neutral books stay at 1. Several terms combine by multiplication. Details in 11.4.

### 4.6 Capacity

For Season, a positive finite `paceOverride` (CLI `--pace-override N`) takes priority over history. With no override use history, then the existing `pace` fallback (CLI `--pace N` or interactive answer), then the default. The source of a forced pace is `override`. A non-negative whole number of reserved pages (`reservePages`, CLI `--reserve N`) reduces the budget for new books to a minimum of zero. It records no reading progress. An override and a fallback may coexist. No interactive question is needed with an override.

- **Pace** = sum of pages of readings finished in the window, divided by the window length in months. Default window: 6 months, changed with `--window` (for example `3m`, `12m`).
- Readings without page count use the median page count of the pool.
- If the window has no finished reading with an effective length and no pace is supplied, the CLI prompts interactively. An empty answer or non-interactive use defaults to 500 pages per month.
- A `season` queue of N months adds books until the cumulative page count reaches or exceeds `max(0, pace * N - reservePages)`. The book that crosses the threshold is included.

#### Editable plans

Journeys uses the same generator and list filters as the CLI. Review edits against the current library and recipe, checking availability, membership, reread policy, duplicates and required series predecessors in order. Sequence preferences can relax with a warning. A missing length uses the same pile median or default as generation. Show word-derived lengths and substitutions as estimates. Remaining capacity can be negative.

A draft starts on the preview date. Its last day is one day before the date obtained by adding the selected calendar months. Pins protect against removal and replacement. Recheck before saving. Submit creation and ordered membership together as ordinary list events (§8). Only an explicitly requested note or summary adds text. Discarding a draft writes nothing.

### 4.7 Three ways to use it

| Command | Result |
| --- | --- |
| `tsdku next [--recipe NAME] [--list ID] [--mood TERM...] [--prefer COND] [--avoid COND]` | 3 candidates to choose from |
| `tsdku season DURATION [--recipe NAME] [--mood TERM...] [--window DURATION]` | A queue sized on the reading pace |
| `tsdku path --recipe NAME` | A list in the declared order, with no capacity limit |

Without `--recipe`, the built-in `default` recipe is used:

```
[default]
mode: weighted
rereads: exclude
weight: loan-due
weight: recent-author
weight: recent-abandon
weight: status
```

The queue is never stored in the file. It is regenerated every time from the current state.

### 4.8 Recipe file format

File `recipes.txt`. One block per recipe, opened by the name in square brackets. One directive per line. `;` starts a comment. Recipe names follow the same pattern as ids.

```
[clear-the-pile]
mode: drawn
filter: owned
rereads: exclude
weight: age x2
weight: recent-author x0.5 12m
sequence: no-consecutive #essay
sequence: alternate language

[slow-winter]
mode: weighted
filter: pages>300
filter: ~reflective, #classic
rereads: quota 1/4
weight: loan-due x3

[le-guin-path]
mode: ordered
filter: author:"Le Guin"
order: year
```

Directives:

| Directive | Values | Notes |
| --- | --- | --- |
| `mode:` | `ordered`, `weighted`, `drawn` | required |
| `filter:` | conditions | several `filter:` lines are combined with AND. Inside one line, conditions separated by `,` are combined with OR. Prefix `!` negates a condition |
| `rereads:` | `exclude`, `allow`, `quota N/M` | default `exclude` |
| `prefer:`, `avoid:` | conditions | soft filters, x2 / x0.5 per matching line, never exclude (11.5) |
| `weight:` | `NAME [xFACTOR] [DURATION]` | omitted values take the defaults in 4.3 |
| `sequence:` | `no-consecutive COND`, `alternate language`, `alternate status`, `every N COND` | `every N COND`: at least one COND book in every N consecutive positions |
| `order:` | `year`, `added`, `pages`, `manual id1 id2 ...`, `list ID`, `series` | only for `ordered` |
| `seed:` | any string | only for `drawn` |
| `series:` | `gate`, `free` | default `gate` (10.4) |

Filter conditions:

| Condition | Example |
| --- | --- |
| tag | `#essay` |
| mood (effective, 11.3) | `~dense` |
| status | `owned`, `wanted`, `loan`, `?` |
| language | `lang:it` |
| author (substring, case-insensitive) | `author:"Le Guin"` |
| pages | `pages<300`, `pages>300` |
| added before / after | `added<2024-01-01`, `added>2024-01-01` |
| reread | `reread` |
| series (10.4) | `series:sao`, `series` |
| work in progress | `wip` |
| member of a thematic list (section 8) | `list:wolves` |

Note: language in filters uses `lang:` to avoid ambiguity with other two-letter words.

Recipe errors (unknown directive, unknown weight, malformed condition) are reported like notation errors, with the line number in `recipes.txt`.

---

## 5. Statistics

Statistics always separate **books** (distinct works) and **readings** (events). A reread counts as a reading, not as a new book.

| Metric | Books | Readings |
| --- | --- | --- |
| Finished per year | works with at least one finished reading in that year | all `=` in that year |
| Pages per year | not computed | sum of pages of every finished reading |
| Average rating | last rating of each work | mean of all ratings |
| Abandoned | works abandoned at least once | all `x` |

Other views:

- Monthly pace (pages finished), the same used for capacity.
- Distribution by language, tag and status.
- Pool health: number of `available` books, mean time in pool, loans due in the next 30 days, pauses ending soon.

`tsdku stats [--year YYYY] [--json]`.

### 5.1 Statistics v2

Added on top of the metrics above. All computed in core, with a `--json` output shaped for charts (arrays of `{ key, value }` or `{ period, ...values }`, sorted by key).

| Metric | Definition |
| --- | --- |
| Monthly breakdown | for each `YYYY-MM`: finished readings, pages finished, abandoned readings |
| Rating distribution | count of ratings per 0.5 bucket from 1 to 5; a rating goes to the bucket at or below it (`3.25` goes to `3`) |
| Days to finish | for readings with both start and end: `end - start + 1` days, less the days of pauses taken while reading (3.3); report median and mean |
| Pages per day | for the same readings: pages divided by days to finish; report median and mean |
| Abandon rate | per year: abandoned / (finished + abandoned) |
| Rereads | per year: finished readings that are not the first finished reading of their book |
| Top authors | top 10 by finished readings, ties broken by pages; each author of a book counts |
| Pile age | `available` books with a known `addedOn`, in buckets: under 6 months, 6 to 12 months, 1 to 2 years, 2 to 5 years, over 5 years; plus the 10 oldest |
| List progress | for each open list: done, reading, to read (8.3) |

**Year in review** (`tsdku stats --review YYYY`): books and readings finished, pages, average rating, the highest rated books (rating 4.5 or more, at most 10), the longest and the shortest book, the first and the last finished reading, number of authors read for the first time that year, languages, lists completed that year (all members done, at any point in the year).

CLI: `tsdku stats [--year YYYY] [--month YYYY-MM] [--review YYYY] [--json]`.

---

## 6. Goodreads import

The importer reads the Goodreads CSV export and produces notation lines. It never modifies existing lines: it appends a block at the end of the file, opened by `; import goodreads YYYY-MM-DD`. Before writing, it shows a preview and a summary. `--dry-run` shows the preview only.

The mapping was checked against a real export (2026-12-02, 1665 rows, 23 columns).

### 6.1 CSV format

- Encoding UTF-8, possibly with BOM. Use a real CSV parser: reviews contain commas, quotes and newlines.
- Columns: `Book Id, Title, Author, Author l-f, Additional Authors, ISBN, ISBN13, My Rating, Publisher, Binding, Number of Pages, Year Published, Original Publication Year, Date Read, Date Added, Bookshelves, Bookshelves with positions, Exclusive Shelf, My Review, Spoiler, Private Notes, Read Count, Owned Copies`.
- Match columns by header name, not by position.

### 6.2 Column mapping

| Goodreads column | Notation | Notes |
| --- | --- | --- |
| `Author` | Author | Main author only |
| `Additional Authors` | ignored | Mostly translators and editors, not co-authors |
| `Title` | Title | A series suffix `(Name, #N)` becomes a `series:` token and is removed from the title (10.5). Replace any ` \| ` with ` / ` |
| `ISBN13`, else `ISBN` | `isbn:` | Values arrive as `="9788822780775"`: strip `=` and quotes. Empty or `=""` means no ISBN |
| `Number of Pages` | `Np` | |
| `Original Publication Year` | `year:` | |
| `Date Added` | date of `+` | Format `YYYY/MM/DD`, convert to `YYYY-MM-DD` |
| `Date Read` | date of `=` | If empty: use `Date Added` and add the note `read date unknown` |
| `My Rating` | `*N` | `0` = no rating. `4.0` becomes `*4`. Decimals are kept (`*3.25`) |
| `Bookshelves` | `#tag` | Excluding the names of exclusive shelves (see 6.3) |
| `Owned Copies` | status | `> 0`: `owned`. `0` and the book is not read: `wanted`. Otherwise `?` |
| `My Review` | note of `=` | HTML: strip tags, replace `<br/>` and block tags with ` / `, decode entities, collapse whitespace |
| `Read Count` | note `previous-reads:N` | Only when greater than 1, with N = Read Count minus 1 |
| `Title`, then `ISBN13` prefix | language | Optional heuristic, on by default. A language marker in the title wins: `(Italian Edition)` gives `it`, `(English Edition)` `en`, likewise Spanish, French, German, Portuguese. Otherwise the ISBN prefix: `97888` gives `it`; `9780` and `9781` give `en`, except Amazon Publishing prefixes (`978-1-503`, `978-1-542`, `978-1-4778`, `978-1-61218`), which are used for books in many languages and give no language; else no language |

`Binding` gives `format:` (12.1).

Unused columns: `Book Id`, `Author l-f`, `Publisher`, `Year Published`, `Bookshelves with positions`, `Spoiler`, `Private Notes`.

### 6.3 Exclusive shelves

Goodreads allows custom exclusive shelves. The mapping is configurable (a JSON or CLI option); these are the defaults.

| Shelf | Rows in test export | Lines produced |
| --- | --- | --- |
| `read` | 1283 | `+` and `=` |
| `to-read`, `tbr` | 163 | `+` |
| `someday` | 91 | `+` with `#someday` |
| `reference` | 49 | skipped: not imported, counted in the summary (not a reading candidate) |
| `bundle` | 46 | skipped: not imported, counted in the summary |
| `gave-up-on`, `not-finished` | 27 | `+`, `>` and `x` (dates: `Date Read` if present, else `Date Added`) |
| `wishlist` | 3 | `+` with `wanted` |
| `currently-reading` | 3 | `+` and `>`, start date = import date |
| any other shelf | | `+`, and a warning in the summary |

### 6.4 Known limits

- Language is not in the export: it only comes from the ISBN heuristic. Books with no ISBN (230 in the test export) have no language.
- ASIN is not in the export, not even for Kindle editions.
- Character axes are not in the export: books stay neutral to mood.
- A current loan cannot be told apart from an owned book: fix by hand with `@`.
- Real co-authors are mixed with translators in `Additional Authors`, so they are lost. Add them by hand.
- For past rereads only the last date is exported. Statistics count only dated readings; `previous-reads` stays as information in the note.

### 6.5 Duplicates

Before writing, the importer looks up each book in the existing file and inside the export itself:

1. same normalized ISBN, then same ASIN (12.2);
2. otherwise same normalized author and title (lowercase, accents and punctuation removed, series in parentheses removed, whitespace collapsed).

A book already in the file produces no new `+`. If Goodreads has readings the file lacks, the importer proposes only the missing `=` lines. If the export contains the same work in two editions (5 cases in the test export), the rows become one id with the readings of both. The final summary lists added, merged, skipped (including rows on skipped shelves) and doubtful rows.

### 6.6 Id generation on import

The importer always writes explicit ids, derived with the rule in 2.2. On collision, append `-2`, `-3` and so on (truncating the base so the total stays within 16 characters).

---

## 7. Architecture

A TypeScript core, two interfaces that use it, a private GitHub repository as storage and sync.

| Component | Role | Environment |
| --- | --- | --- |
| `core` | parser, state, validator, engine, recipes, statistics, Goodreads import, line writer | pure TypeScript, no Node or browser APIs |
| `metadata` | providers, lookup, search, enrich, cover URLs (section 9); the only package that uses the network, through an injected `fetch` | TypeScript, Node and browser |
| `cli` | commands on a local clone of the repository | Node |
| `pwa` | GUI for desktop and phone | browser, installable |
| data repository | `tsundoku.txt`, `recipes.txt`, `.gitattributes` | GitHub, private |

### 7.1 Core API (indicative)

```ts
parse(text: string): ParseResult                 // lines, events, diagnostics
derive(parsed: ParseResult, asOf?: string): State // books, diagnostics
parseRecipes(text: string): RecipeSet
generate(state: State, recipe: Recipe, opts: {
  kind: 'next' | 'season' | 'path';
  mood?: MoodTerm[];
  months?: number;
  window?: Duration;
  seed?: string;
  asOf?: string;
}): GenerateResult                               // queue, scores, dropped rules, seed used
stats(state: State, opts?): Stats
importGoodreads(csv: string, existing: State, opts?): ImportResult // lines to append, summary
formatLine(event: Event): string                 // canonical line writer
progress(list: ReadingList, state: State): ListProgress // section 8.3
```

All functions are pure. `asOf` is always injectable, for tests.

### 7.2 Canonical line writer

Lines written by the CLI or the PWA follow one canonical form:

- `+ DATE [id] Author | Title | tokens | note`, with tokens in this order: pages, words, language, year, series, wip, status, via/loan, due, format, isbn, asin, url, cover, tags, moods.
- Empty trailing segments are omitted.
- Event lines: `OP DATE id tokens | note`.

Hand-written lines do not need to be canonical.

### 7.3 CLI

Core commands (see [CLI.md](CLI.md) for all options)

| Command | Action |
| --- | --- |
| `tsdku check` | validate `tsundoku.txt`, `recipes.txt` and `moods.txt` |
| `tsdku next` | 3 candidates |
| `tsdku season DURATION` | queue for a period |
| `tsdku path --recipe NAME` | ordered list |
| `tsdku add "Author \| Title" [tokens]` | append a `+`, print the id |
| `tsdku start ID` | append `>` |
| `tsdku finish ID [--rating N] [--note TEXT]` | append `=` |
| `tsdku abandon ID [--note TEXT]` | append `x` |
| `tsdku pause ID DURATION` | append `- ... pause:` |
| `tsdku remove ID` | append `-` |
| `tsdku back ID` | append `^` |
| `tsdku set ID tokens...` | append `@` |
| `tsdku stats` | statistics |
| `tsdku list ...` | thematic lists, see 8.7 |
| `tsdku import goodreads FILE [--dry-run]` | Goodreads import |
| `tsdku lookup`, `tsdku add --isbn`, `tsdku add --search`, `tsdku enrich` | metadata, see 9.3 |
| `tsdku series`, `tsdku series show`, `tsdku series detect`, `finish --caught-up` | series and works in progress, see 10.6 |
| `tsdku series name`, `tsdku goal`, `tsdku export`, `tsdku init`, `tsdku --version` | see 14 |
| `tsdku moods`, `tsdku moods book`, `tsdku moods try` | mood vocabulary and rules, see 11.7 |
| `tsdku import folder PATH`, `tsdku import csv FILE`, `tsdku import kindle [FILE]` | ebook folders, generic CSV and the Kindle for PC catalog, see 12.2, 12.3 and 12.4 |

Global options: `--file PATH` (default `./tsundoku.txt`), `--recipes PATH` (default `./recipes.txt`), `--as-of DATE`, `--json`. Write commands default the date to today. Commit and push are left to the user or a script.

### 7.4 PWA

**0.5.0 navigation and presentation.** Recipes remain editable as plain text. The following navigation supersedes the earlier screen arrangement below.

- The five primary routes are Today, Pile, Add, Journeys and Library. At widths up to 960 px the same links form a bottom bar. Preserve hash navigation and browser history. The default route and `#/next` open Today. Keep `#/reading` for the standalone reading list, `#/lists` for Journeys, and `#/more` for the original shortcuts.
- Today combines the existing reading order and Next session. Show the most recently started active book first and link directly to each book. Collapse paused readings and works waiting for chapters separately. With no active reading, lead with suggestions. Preserve Season, the current draw and direct Start. Reserve a 2:3 cover area and generate local illustrated SVG placeholders with escaped title and author until real covers are available.
- Journeys uses thematic lists. In 0.6.0, `#/plan` also previews and edits paths and seasons (§4.6). Library groups Catalogue, Reading log and Stats. Add retains its import shortcut. Keep source, pending changes, offline status, errors, reload, undo and Settings in the header as applicable.
- Settings groups Appearance, Data & Sync, Import & Export, Maintenance and About & Privacy. The status indicator links to connection settings or Maintenance. Preserve the existing storage, import, export, diagnostic, retry and undo semantics.
- Save System (default), Light or Dark and independent Pile and Library layouts in browser storage. Follow live media-query changes in System mode. Default both shelves to a grid. Switching to a detailed list preserves query, order, shelf, selected IDs and pending batch input. Keep these preferences out of the reading log. Forget clears them.


Writing to the repository:

1. Read `tsundoku.txt` and its `sha` through the GitHub Contents API.
2. Append the line and save with the same `sha`.
3. If GitHub answers with a conflict (409 or 422 on `sha`), read the file again, append the line again and retry, up to 3 times.

Offline: new lines wait in a local queue (IndexedDB) and are sent when the connection returns. The last version of the file is cached, so `next` works offline.

Authentication: a GitHub fine-grained personal access token, limited to one repository, with Contents read and write permission. Pasted once in the PWA and kept in browser storage. No intermediate server. A file on this device is a no-login alternative to GitHub; see "Local file, easier onboarding, and version" below.

Reading (milestone 11):

- Settings: repository (`owner/name` or its GitHub URL), branch (empty for the default branch), folder of the data files (empty for the root), token. Contents read permission is enough to only read; saving from the app needs read and write.
- The PWA reads `tsundoku.txt` (required), `recipes.txt` and `moods.txt` (optional, same folder) through the Contents API, and decodes them as UTF-8. Before the files it checks the repository itself, so that "no access" and "no file" give different messages.
- The token goes only to `api.github.com`, in the `Authorization` header. It is never put in a URL, a log or a cache. "Forget" removes the token and the saved files from the browser.
- The last version of the three files is kept in IndexedDB with the time of the read and the `sha` of `tsundoku.txt`. On start the PWA shows that copy at once and reads GitHub again in the background; offline, or when GitHub cannot be reached, it keeps showing the copy and says so.
- The reference date of every screen is today in local time.
- Screens: Next (with recipe, mood, prefer and avoid, and the `season` mode), Pile (search, a filter line as in a recipe, sort), Reading, Lists and one list with progress, Log (every event, newest first), Stats (the statistics of 5.1, with bar charts), a page per book, Settings. Diagnostics of the three files are listed in Settings; errors show a badge in the header.
- The app shell is kept offline by a service worker that caches only the app's own files. Requests to GitHub and to cover hosts never go through it. The page itself comes from the network first (at most 4 seconds), then from the cache, so a new version shows as soon as it is published and the app still opens offline; the other files carry a hash in their name and are served from the cache. A new service worker installs past the browser's HTTP cache, takes over at once, and the open page reloads by itself, unless a form field has the focus: then a notice asks to reload. The app looks for a new version each time it comes back to the front.
- An example mode shows `examples/` without a repository.

Writing (milestone 13), as implemented:

- Every write is built as the CLI builds it (the line is parsed again and written in canonical form) and checked with core's `checkAppend`, the same rule as the CLI: the new lines must not raise an error or a warning that would make them ignored (`W_ALREADY_READING`, `W_NO_OPEN_READING`, `W_NOOP`, `W_LIST_DUPLICATE`, `W_LIST_NOT_MEMBER`, `W_RESERVED_MOOD`). Errors elsewhere in the file do not block a write.
- One user action is one commit, with the message `ACTION TITLE (Tsundoku app)`, for example `Start The Glass Orchard (Tsundoku app)`. "Add and start reading" writes its two lines in one commit. With a branch in the settings, the branch goes in the body of the save request.
- Every write goes through the offline queue, also when online: it is checked first against the local copy plus the lines already queued, then queued in IndexedDB, then sent. The screens show queued lines as if saved. The queue is sent in order, one write at a time, on start, after each new write, when the connection returns and when the app comes back to the front. The first write that fails stops the rest, since a later line may depend on it: a network error or a GitHub server error (5xx) waits for the next attempt; a refusal (GitHub's copy makes the lines invalid) or another GitHub error (401, 403, 404) is listed in Settings with Retry and Discard. "Forget" also empties the queue, after a confirmation when it is not empty.
- Dates default to today in local time; the forms accept an earlier date.
- The book page offers the actions allowed by 3.3 in the book's state: `available` and `paused`: start, mark as read (`=` without `>`), pause (a second pause replaces the end date), remove; `reading`: finish, abandon, pause, and caught up for a `wip` book; `paused` with an open reading: resume, finish, abandon, change the pause, caught up; `read` and `removed`: start again, back to the pile; `waiting`: start the new chapters. Every state: edit tokens (`@`). Finish takes a rating in half points from 1 to 5.
- Add: by hand, or filled from a lookup by ISBN or a search (section 9), with the tokens `tsdku add --isbn` writes (pages, language, year, ISBN). A book with the same ISBN, ASIN, or author and title as a book in the file (the duplicate keys of 6.5) is added only on a second press.
- Lists: a new list gets an id suggested from its title (ASCII words joined by hyphens, at most 16 characters, a number added when taken). A drag changes the order on screen only; "Save the order" writes one `=` line with every member. Renaming writes the note only when it changed. A list from the Pile filter uses the starter rule of 8.6, as `list new --from`.
- Scanning (7.6): only an EAN-13 starting with 978 or 979 with a valid check digit is an ISBN; a 2 or 5 digit add-on is dropped. ZXing is loaded only when the browser has no `BarcodeDetector` with EAN-13.
- Lookups run in the browser against Open Library and Google Books (both answer with CORS), one request at a time, with answers kept while the app is open. A browser cannot set a `User-Agent`. An optional Google Books API key is kept in browser storage, like the token.
- With the example data, writes change only the copy kept in the browser.
- Library screen (added on the owner's request): every book in any state, by default those with at least one finished reading, last read first; shelves: all, read, `available`, `reading`, `paused`, `waiting`, `removed`; search, filter line and sort as the Pile, plus last read and best rated (the last rating).
- Import screen (added on the owner's request), reached from Add: the Kindle for PC catalog (SPEC 12.4) and ebook files (SPEC 12.2), picked as a folder or as files. Files are read in the browser and never uploaded. The catalog is decoded as `tsdku import kindle` does (UTF-8, or UTF-16 with a byte order mark) and gives the same lines. Ebook files are read as `tsdku import folder` reads them: the start and the end of each file first, the whole file when the readers need more; the picked folder's own files and Kindle book folders, or every subfolder; options to count EPUB words and to date each book from its file. The preview lists new books checked and doubtful books unchecked, each with a checkbox; the books chosen are written in one commit, after a `; import kindle DATE` or `; import folder DATE` comment. Skipped files are not remembered: a book added is found as a duplicate next time.
- Batch edit (added on the owner's request): in the Pile and the Library, a selection of books and a set of tokens give one `@` line per book, in one commit. Allowed: tags, moods, status, format, language, `wip`, and their removals; tokens with a value of one book (pages, words, year, ISBN, ASIN, series, cover, URL) and unknown tokens are refused. Tokens that would not change a book are left out of its line, and a book with nothing left gets no line.

Local file, easier onboarding, and version (owner's request, after evaluating alternatives to GitHub and to the Google Books key):

- A file on this device, as a no-login alternative to GitHub: the File System Access API (Chromium browsers only), with the handle kept in IndexedDB so the app does not ask again while permission is granted. "Open a file on this device" picks an existing file; "Start a new, empty file" creates one. Writing calls `checkAppend` and saves straight to the file, with no queue (there is no network to wait for). The browser asks for permission again after a restart (`queryPermission`, then `requestPermission` on a click); the app shows this as "needs permission" with a Reconnect button. Optional files are explicitly selected browser copies as described below. Connecting a GitHub repository while a local file is connected disconnects the file, since the app reads from one source at a time.
- Evaluated and not done, for now: a real GitHub OAuth flow (it needs either a server to hold a client secret, or a GitHub App with PKCE, which is substantial setup for a modest gain over a well-guided token) and Google Drive or Dropbox as further storage backends (each needs its own conflict and versioning handling: a milestone of its own, only worth it if asked for). Done instead: a "Create the token on GitHub" link in Settings, built from GitHub's own template-URL support for fine-grained tokens (`target_name`, `contents=write`, a name and a description already filled in); the user still has to pick the repository on GitHub's page and press Generate, since GitHub's template URLs do not support pre-selecting it.
- The Google Books API key moved out of the GitHub form into its own section, independent of GitHub or a local file, with copy that states plainly that lookups and search already work without one (SPEC 9.1) and that the key only helps with heavy use.
- The welcome screen offers On this device, GitHub, direct file access where supported and demo data.

#### Rediscover on Today (0.8.0)

The pure core function `rediscover(state, options)` returns at most one book per enabled group. Only available books with no recorded readings qualify. For each series, only the lowest volume among books other than read and removed can qualify, regardless of recipe overrides. An excluded or paused volume cannot expose its successor.

1. Unfinished journeys requires a finished reading of a lower volume in the same series. Prefer this group when both match.
2. Forgotten treasures requires owned status and a known addition date whose 36-month anniversary has passed or falls today. Use calendar months with month-end clamping.

Order each pool by the existing unsigned hash of the group and book ID, breaking ties by ID. Advance the starting index by one per Monday relative to 1970-01-05 using the local reference date. Walk circularly past excluded IDs. The PWA excludes the visible queue, Next pins and dismissals. Recompute on queue updates and replay. No saved selection, analytics or changes to generator weights. The master and individual visibility preferences default to on, persist in browser storage and reset on Forget.

#### Browser library and recovery (0.7.0)

- Keep a separate device record in IndexedDB with the original text, optional files, revision and backup reminder. Replay with the current local date. Use the same append and undo checks as other writers. Refuse volatile storage for device saves. Commit text, revision and history together. Report success only after transaction completion. Reject stale device revisions.
- Export UTF-8 text without serializing derived state. Keep comments, line endings and IDs. A device edit or undo sets a reminder. Only explicit backup acknowledgement clears it after export.
- Preview a candidate file using normal parsing and replay. Show counts and block errors. Replacing an existing device library requires confirmation and offers download first. Reset optional files and history on replacement. Preserve previous data on failure. Forget requires confirmation for a stored library.
- Select optional recipes and moods independently for device and direct-file sources. Validate before replacing each copy. No persistent permission is needed for copies. Preserve them on reload of the same source. A disconnected direct file loses its browser cache.
- Bind every queued write to the original repository, branch and folder. Legacy items inherit the cached GitHub source only when identifiable. Check before enqueue, overlay and send. Refuse source changes while pending, except reconnection to the same target. Clear the active undo history on source change.

The PWA's own version (`apps/pwa/package.json`), shown in Settings as "Tsundoku PWA vX.Y.Z", injected at build time.

Public deployment and GDPR (owner's request, after evaluating Netlify and Vercel):

- Content Security Policy (`apps/pwa/src/sw-source.ts`, `CSP`), added to the built `index.html` as a `<meta>` tag: `connect-src` is limited to the hosts the app actually calls, `api.github.com`, `openlibrary.org`, `covers.openlibrary.org`, `archive.org` and `*.archive.org` (the Internet Archive servers where Open Library redirects many covers; without them those covers could be shown but never cached) and `www.googleapis.com`, instead of every https host. A manual `cover:` URL, or a cover host that refuses CORS, still shows as a plain `<img>`, governed by the separate, still open `img-src`.
- `SECURITY_HEADERS`: the same policy plus `frame-ancestors 'none'` (which only works as a response header, never in a `<meta>` tag), `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and `Strict-Transport-Security`. Written into a Netlify `_headers` file at build time (`vite.config.ts`); checked by a test against `apps/pwa/vercel.json`, which Vercel reads from the repository before any build runs and so cannot be generated the same way.
- A Privacy screen (`#/privacy`, no data needed to reach it, linked from the welcome screen and Settings): what stays only in the visitor's own browser, which third parties their browser talks to directly (with the same host list as `connect-src`, checked against it by a test so the two cannot drift apart), and what the hosting provider can see on its own (ordinary request logs). No cookie banner: the only browser storage is strictly necessary for features the visitor asked for, and nothing is tracked.
- `docs/PWA.md`, "Deploying it for the public": Netlify and Vercel setup, and what is left for whoever deploys it (their own contact address for privacy questions, their own data processing agreement with the host, no analytics).

#### Interactive Next sessions (0.4.0)

- A session belongs to one open data source. The PWA persists the last valid recipe name and season duration per source. A GitHub source includes repository, branch and folder. A local connection uses an opaque identifier. Fall back to the default recipe when the saved recipe disappears. Forget clears these preferences.
- Keep the current query, picks, pins, dismissed IDs and generated seed in memory. Revalidate against the current state on each render. Changing libraries or recipes clears session choices. Start uses the ordinary writer. All other selection actions produce zero events.
- An optional `GenerateOptions.session` applies only to Next. Rank candidates as usual, including seeded draws. Apply the series gate against the whole state and exclude dismissed IDs before filling slots. Report counts for eligible titles, remaining titles and titles blocked by the gate. Omit those counts when no session is supplied.
- Slots contain IDs or null. Discard invalid or duplicate reservations. Keep valid reservations in position where capacity permits, closing gaps in a short queue. Try compatible replacements before relaxing sequence rules, taking adjacent reservations and future reread quotas into account. Preserve the hard series gate. Explain invalidated pins and report dropped rules.
- A single dismissal reserves the other visible titles. A new round reserves only pins. A replacement round also dismisses the outgoing unpinned titles. The displayed replacement count is bounded by the number of unseen eligible titles.
- A shorter-book preference uses the effective length or an explicit exclusive page threshold. Each selected tag or effective mood adds a separate preference. A different round adds one avoidance line matching any current author or tag. A surprise round overrides the mode and seed for one draw. Keep the normal seed across navigation and retain any explicit recipe seed outside surprise rounds.
- Keep evidence for each suggestion visible through **Why this?**. Ordered recipes follow the declared order. Only display dates known from the book. Separate a failed Start from a queued offline write. Prevent duplicate writes while Start is pending.

### 7.5 Git and conflicts

- Local clones use `.gitattributes` with `tsundoku.txt merge=union`, so parallel appends never conflict.
- The PWA does not merge: it handles conflicts with the read and retry loop above.
- Line order after a merge does not matter, because state is computed by date.

### 7.6 Metadata, covers and scanning

- Metadata lookup, search, enrich and covers: see section 9.
- **ASIN**: identifier and link only, no autofill.
- **Barcode scanning** with the camera: the `BarcodeDetector` API where available, otherwise a JavaScript library such as ZXing. A scanned ISBN goes through the same lookup as `tsdku add --isbn`.

---

## 8. Thematic lists

A thematic list is a curated, persistent, ordered set of books with a title and a note ("Wolves and men: history, ethology, myth"). The user decides which books are in it and in what order; the list exists also when nothing is being generated. A book can belong to several lists. A list can hold books not yet owned (`wanted` in the pool).

Lists are different from tags and recipes: a recipe with `filter: #wolves` is a dynamic query, a list is a hand-curated selection. A filter or a recipe can be promoted to a list as a starter (8.6), after which the list is curated by hand.

Lists live in `tsundoku.txt`, as events, like everything else. This keeps a single file for the PWA to write, keeps `merge=union` safe, and gives each list a history.

### 8.1 Syntax

Operator `&`, followed by a date and a list id. The sub-operators mirror the book operators.

| Form | Meaning |
| --- | --- |
| `& DATE [list-id] Title [\| note]` | Create a list |
| `& DATE list-id + id...` | Append books at the end, in the given order |
| `& DATE list-id - id...` | Remove books from the list |
| `& DATE list-id = id...` | Set the order (see 8.2) |
| `& DATE list-id @ Title [\| note]` | Change title and, if given, note |
| `& DATE list-id x [\| note]` | Archive the list |
| `& DATE list-id ^ [\| note]` | Reopen an archived list |

The sub-operator is the first token after the list id. Member ops (`+`, `-`, `=`) take one or more book ids separated by spaces, and an optional `| note`.

Example:

```
& 2026-12-02 [wolves] Wolves and men | history, ethology, myth
& 2026-12-02 wolves + lupi-tempo lupi-uomini lefthand
& 2026-12-03 wolves - citinv
& 2026-12-04 wolves = lupi-uomini lupi-tempo lefthand
& 2026-12-20 wolves x | enough wolves for now
```

List ids follow the book id pattern (`^[a-z0-9][a-z0-9-]{2,15}$`) and live in a separate namespace: a list and a book can share an id. The list id is always explicit; it is never derived.

### 8.2 Semantics

List events are replayed with all other events, ordered by `(date, lineNumber)`.

- `+`: appends each id at the end, in the given order. An id already in the list is skipped with warning `W_LIST_DUPLICATE`.
- `-`: removes each id. An id not in the list is skipped with warning `W_LIST_NOT_MEMBER`.
- `=`: the listed ids move to the front, in the given order; members not listed keep their relative order and follow them. So a partial `=` never drops a book by mistake. A listed id that is not a member is skipped with warning `W_LIST_NOT_MEMBER` (it is not added).
- `@`: replaces the title; replaces the note only when a note is given.
- `x`: the list becomes `archived`. `^`: it becomes `open` again. `x` on an archived list or `^` on an open list: warning `W_NOOP`, ignored.
- Member ops on an archived list are applied, with warning `W_LIST_ARCHIVED`.
- A book that leaves the pool (`-` removal) stays in its lists, shown with its state.

Errors (line ignored, as in 3.5):

| Code | Case |
| --- | --- |
| `E_SYNTAX` | malformed `&` line, unknown sub-operator, member op with no ids |
| `E_UNKNOWN_LIST` | list id with no create line |
| `E_DUPLICATE_LIST` | second create with the same list id |
| `E_UNKNOWN_ID` | a member op names a book id with no `+`; the whole line is ignored |

### 8.3 Derived data

```ts
interface ReadingList {
  id: string;
  title: string;
  note?: string;
  createdOn: string;
  status: 'open' | 'archived';
  archivedOn?: string;
  members: string[];          // book ids, in list order
}
```

Progress of a list, computed against the book states:

- **done**: members with at least one finished reading, at any date (also before the list was created);
- **reading**: members in state `reading`;
- **to read**: all other members, split by status (`owned`, `loan`, `wanted`, `unknown`) so the user sees what still has to be obtained.

Progress is shown as `done / total`, for example `3 / 8`.

### 8.4 Engine integration

- Filter condition `list:ID`: the book is a member of list ID. `!list:ID` negates it. Unlike other conditions, membership is never "missing data": a non-member always fails `list:ID`.
- Order key `order: list ID` (mode `ordered`): books in the list order; books that are not members go last, ordered by id.
- `tsdku next --list ID` adds the condition `list:ID` to the chosen recipe. Without `--recipe`, it uses the built-in `list` recipe:

```
[list]
mode: ordered
order: list ID
rereads: exclude
```

  So by default `next --list wolves` proposes the first 3 available, unread members in list order. `season` and `path` accept `--list` the same way.

### 8.5 Writer

Canonical forms (7.2):

- `& DATE [list-id] Title | note`
- `& DATE list-id SUBOP id id id | note`

### 8.6 Promoting a filter or a recipe to a starter

```
tsdku list new ID "Title" [--note TEXT] [--from "CONDITIONS"] [--from-recipe NAME]
```

- `--from` takes filter conditions in recipe syntax, as one `filter:` line (commas for OR, `!` to negate). It matches all books in any state except `removed`, ordered by `year`, then `addedOn`, then id. Missing data is neutral here as in recipes, except `list:` conditions.
- `--from-recipe` applies the recipe's filters (all its `filter:` lines) to all books in any state except `removed`. Order: the recipe's `order:` when its mode is `ordered`, otherwise score descending as in `weighted` (no mood, no sequence rules, no capacity).
- The command writes the create line, then one `+` line with the matching ids in that order. With no match, it writes only the create line and prints a warning.
- The result is a snapshot: later books matching the same filter are not added automatically.

A Goodreads shelf imported as a tag becomes a list with `tsdku list new wolves "Wolves" --from "#wolves"`.

### 8.7 CLI

| Command | Action |
| --- | --- |
| `tsdku list` | open lists with progress; `--all` includes archived ones |
| `tsdku list show ID` | members in order, with state, status and last reading |
| `tsdku list new ID "Title" [options]` | create, optionally from a filter or recipe (8.6) |
| `tsdku list add ID BOOK...` | append `& ... +` |
| `tsdku list remove ID BOOK...` | append `& ... -` |
| `tsdku list order ID BOOK...` | append `& ... =` |
| `tsdku list rename ID "Title" [--note TEXT]` | append `& ... @` |
| `tsdku list archive ID` / `tsdku list reopen ID` | append `& ... x` / `& ... ^` |

Write commands are validated before writing, as the other write commands (no error lines, no ignored lines).

### 8.8 PWA

A Lists screen: open lists with progress; a list view with members in order and their state; drag to reorder writes one `=` line with the full new order; add a book to a list from the book view; create a list from the current Pile filter.

---

## 9. Metadata and covers

Search and import data from public bibliographic databases by ISBN, title or author; fill missing fields of existing books; resolve covers for the GUI.

Network access lives only in a separate package, `packages/metadata`, never in core. Every function takes an injected `fetch`, so the same code runs in the CLI (Node) and in the PWA (browser).

### 9.1 Providers

| Provider | Role | Endpoints | Notes |
| --- | --- | --- | --- |
| Open Library | primary | `https://openlibrary.org/isbn/{isbn}.json` (edition), then the work and author records; `https://openlibrary.org/search.json` with `title`, `author` or `q` | open, no key. Send a descriptive `User-Agent` from the CLI |
| Google Books | secondary | `https://www.googleapis.com/books/v1/volumes?q=isbn:{isbn}`, `q=intitle:...+inauthor:...` | no key needed for light use; optional key in config. Better coverage of Italian editions |

Not included: OPAC SBN (its APIs require a service account and an API key issued by ICCU to libraries) and commercial catalogues.

Verify the field names of both providers against live responses before writing the parsers, and keep recorded responses as test fixtures.

### 9.2 Candidate model

```ts
interface Candidate {
  provider: 'openlibrary' | 'googlebooks';
  title: string;
  authors: string[];
  year?: number;         // year of first publication of the work
  pages?: number;        // of this edition
  language?: string;     // ISO 639-1
  isbn13?: string;
  isbn10?: string;
  coverUrl?: string;
  sourceUrl: string;     // page of the record, for the user to check
}

interface Provider {
  name: string;
  byIsbn(isbn: string, fetch: typeof globalThis.fetch): Promise<Candidate[]>;
  search(q: { title?: string; author?: string; text?: string }, fetch: typeof globalThis.fetch): Promise<Candidate[]>;
}
```

Field rules:

- **Language**: Open Library uses MARC codes (`/languages/ita`); map them to ISO 639-1 (`ita` to `it`, `eng` to `en`, `fre` to `fr`, `ger` to `de`, `spa` to `es`, `jpn` to `ja`, and so on). Unknown codes give no language.
- **Year**: `year:` is the year of the work. Prefer Open Library's work year (`first_publish_year` or the work record). Google Books `publishedDate` is the edition date: use it only when Open Library has no year, and mark it as uncertain in the output.
- **Pages**: from the edition. For search results, Open Library `number_of_pages_median` is acceptable.
- **ISBN**: normalized, ISBN-13 preferred.

**Lookup by ISBN** queries providers in order (Open Library, then Google Books) and merges the results field by field: for each field, the first provider that has a value wins. The output keeps the provider of each field.

**Search** queries both providers, merges candidates with the same ISBN-13, and ranks them: exact normalized title match first, then author surname match, then providers in order.

### 9.3 CLI

| Command | Action |
| --- | --- |
| `tsdku lookup ISBN` | show the merged record and its sources |
| `tsdku lookup "TEXT" [--title T] [--author A]` | show up to 10 ranked candidates |
| `tsdku add --isbn ISBN [tokens]` | look up, then append a `+` line with author, title, pages, language, year and ISBN, plus the given tokens; prints the id |
| `tsdku add --search "TEXT" [tokens]` | search, let the user pick a candidate on a terminal, then as above |
| `tsdku enrich [--filter "CONDITIONS"] [--only isbn,pages,year,lang] [--dry-run] [--yes]` | fill missing fields of existing books (9.4) |

All network commands print the provider of each value. Without network, they fail with a clear message and exit code 3.

### 9.4 Enrich

For each book in scope (all books, or those matching `--filter`, in any state):

1. Skip it if none of the selected fields is missing.
2. If it has an ISBN: lookup by ISBN.
3. Otherwise, or when no provider knows the ISBN: search by title and first author. Search terms drop parts in parentheses (series, "Italian Edition") and search syntax characters. Accept candidates only when they are **strong matches**: same normalized title (series in parentheses removed) and same author surname. Otherwise list the book as doubtful, with the top 3 candidates.
4. Take values from the strong matches in rank order. ISBN, language and pages come together from the first strong match that is an edition (it has an ISBN), so values of different editions are not mixed. Missing pages can come from any strong match; the language only from an edition, never from a work-level search result. The year prefers a work year over an edition date.
5. Propose one `@` line that adds only the missing fields. Never overwrite an existing value.

On a terminal, each proposal is confirmed one by one (yes / no / skip all), and for each doubtful book the user can pick one of its candidates by number (or none, or skip all doubtful books); a picked candidate follows the same rules as a strong match (only missing fields, language only from an edition). `--yes` accepts strong matches only, without asking, and never writes doubtful books. `--dry-run` writes nothing. The summary lists filled, doubtful, not found books, and found books with nothing new for the missing fields. "Not found" names the providers that failed, if any.

Requests run one at a time with a pause between them (default 1 second, configurable). Responses are cached on disk in the CLI (user cache folder, 30 days), so a second run does not query again. Since `enrich` appends `@` lines, an interrupted run can simply be started again.

### 9.5 Covers

Covers are not stored in `tsundoku.txt`. The PWA resolves them when it shows a book:

1. `cover:URL` token on the book, if present (manual override, see below);
2. Open Library by ISBN: `https://covers.openlibrary.org/b/isbn/{isbn}-M.jpg`, asking for a 404 instead of a blank image when there is no cover (`?default=false`);
3. the Google Books thumbnail from a lookup by ISBN;
4. a generated placeholder with title and author.

Rules for the PWA:

- Load covers only when the book is visible on screen, at most 2 requests at a time. Open Library limits requests for covers looked up by ISBN: check the current limit in its documentation and stay below it.
- Keep images in the browser cache (Cache API). Remember misses for 30 days (IndexedDB), so a book without a cover is not requested again on every visit. An image that fails to load in an `<img>` may only be refused for a while (rate limit): remember it for one day. Misses written before 1.0.2 (bare timestamps, which did not tell the two apart) are tried again once. After a 429 from Google Books, pause Google Books lookups for 10 minutes. A placeholder shown because of the rate limit, a pause or being offline is not kept for the page: the next time the book is shown, its cover is tried again. Remember for 30 days, too, which source gave each book its cover (IndexedDB, keyed by book id, `cover:` and ISBN): a later visit shows it at once, from the Cache API, or from its URL in an `<img>` when the host does not allow reading it (Google Books), with no new request to Open Library and no new Google Books lookup, outside the queue of 2 and the rate limit. After 30 days, or when the cached image is gone or the image fails to load, the sources are tried again in order.
- Show a small "Cover: Open Library" or "Cover: Google Books" credit in the book view, as Open Library asks for attribution.

As implemented (milestone 11): the Open Library limit is 100 requests per IP every 5 minutes for covers by ISBN (checked 2026-12-03); the PWA keeps at most 90 in a sliding window that survives reloads, and after a 403 waits a whole window. A 403 is not remembered as a miss; a 404 or 410 is. Images that can be read with CORS are kept in the Cache API; a manual `cover:` URL on a host without CORS is shown directly by the browser, and a failed load is remembered as a miss. A Google Books lookup that finds no thumbnail is remembered as a miss for that ISBN; a temporary failure (429, 5xx) is not. Offline, only cached covers are shown.

**New token** `cover:URL` (section 2.3): a manual cover for books with no ISBN or a wrong cover. Valid on `+` and `@`, removed with `-cover`. Only `https` URLs are accepted.

---

## 10. Series, words and web works

Light novels, long series and fanfiction need no special "kind" of book: tags such as `#light-novel` or `#fanfic` are enough to group them. They need three things the notation did not have: **series order**, **length in words**, and **works still being published**.

### 10.1 New tokens

| Token | Example | Meaning |
| --- | --- | --- |
| Series | `series:sao/7` | The book is volume 7 of series `sao`. Regex `^series:[a-z0-9][a-z0-9-]{2,15}/\d+(\.\d{1,2})?$`. Decimals allowed for side volumes (`/7.5`). One series per book |
| Series removal | `-series` | Only on `@` |
| Words | `120000w` | Length in words. Regex `^\d+w$` |
| Source URL | `url:https://archiveofourown.org/works/123` | Link to the work on the web. `http` or `https` |
| URL removal | `-url` | Only on `@` |
| Work in progress | `wip` | The work is still being published by its author |
| WIP removal | `-wip` | Only on `@`: the author completed the work |

All are valid on `+` and `@`, like the other attribute tokens. A malformed `series:` token is an unknown token (`W_UNKNOWN_TOKEN`), kept as raw text.

Series ids follow the book id pattern and live in their own namespace, separate from book ids and list ids. One book has at most one series token; a new one replaces the old one. Two books with the same series id and number produce warning `W_SERIES_DUPLICATE` on the second `+` or `@`; both are kept.

### 10.2 Effective length

Wherever the spec uses pages (capacity and pace in 4.6, `short` / `long` in 4.5, the `pages<N` and `pages>N` filters, pages in statistics), the engine uses the **effective length** of a book:

- its pages, when it has a page count;
- otherwise `ceil(words / wordsPerPage)`, when it has a word count (`wordsPerPage` default 300, in the config object);
- otherwise unknown, handled as before (median of the pool, or neutral).

Statistics show pages as effective pages. `stats --json` also reports the sum of words for readings of books with a word count.

### 10.3 Caught up

A reader of a work in progress can reach the last published chapter and then wait. The `=` line takes a `caught-up` token for this:

```
+ 2026-12-02 [wolfsong] Some Author | Some Story | 180000w en wip url:https://archiveofourown.org/works/123 #fanfic
> 2026-12-02 wolfsong
= 2026-12-20 wolfsong caught-up | chapter 34
> 2027-02-10 wolfsong | chapters 35 to 41 are out
= 2027-02-15 wolfsong caught-up | chapter 41
@ 2027-06-01 wolfsong -wip | the author finished it
> 2027-06-03 wolfsong
= 2027-06-10 wolfsong *4.5
```

New book state `waiting`:

| State | In the pool? | Entered by |
| --- | --- | --- |
| `waiting` | no | `= ... caught-up` |

Transitions:

| Event | From | Effect |
| --- | --- | --- |
| `= ... caught-up` | `reading`, or `paused` with an open reading (3.3) | closes the open reading with outcome `caught-up`; state `waiting`. A rating, if given, is kept on that reading |
| `= ... caught-up` | any other state | error `E_INVALID_TRANSITION`, line ignored |
| `>` | `waiting` | opens a new reading; this is a **continuation**, not a reread |
| `x` | `waiting` | not allowed: warning `W_NO_OPEN_READING`, line ignored. To drop a waiting work, use `-` |
| `-` (pause or removal) | `waiting` | allowed, as from `available` |
| `@ ... -wip` | `waiting` | the work is complete: state becomes `available`, so the engine proposes finishing it |

`caught-up` on a book without `wip`: warning `W_CAUGHT_UP_NOT_WIP`, applied anyway.

Effect on derived data and statistics:

- `Reading.outcome` gains the value `'caught-up'`.
- A caught-up reading is not a finished reading: it does not count in `finishedCount`, in books or readings finished, in rereads, or in days to finish.
- The final `=` without `caught-up` is the first finished reading of the book, so it is not a reread.
- The list view (8.3) shows a `waiting` member as "reading" for progress.

### 10.4 Series in the engine

**Series gate** (new engine step, between Filters and Score in 4.1): a book with `series:S/N` is dropped from the candidates when another book in the file has `series:S/M` with `M < N` and is not in state `read` or `removed`. So only the lowest unread volume of each series is a candidate. If that volume is `wanted`, it is still proposed: the user learns that the next volume has to be obtained.

- During queue construction (`season`, `path`), a book placed in the queue counts as read for the gate, so the next volume of the same series can follow it.
- Recipe directive `series: gate` (default) or `series: free` (no gate).
- New filter condition `series:ID`: the book belongs to series ID. `series` alone: the book belongs to any series. Membership is never missing data, as for `list:ID`.
- New order key `order: series`: by series id, then volume number; books without a series go last, by id.
- To keep two volumes of the same series apart in a queue, use the existing rule `sequence: no-consecutive series:ID`.

### 10.5 Goodreads import

- A title that ends with `(Series Name, #N)` or `(Series Name #N)` gets a `series:` token. The series part is removed from the title. N keeps its decimals.
- The series id is derived from the series name like a book id (2.2): ASCII lowercase, non `[a-z0-9]` characters as `-`, stopwords removed, joined with `-`, cut at a word boundary within 16 characters. A new volume joins a series already in the file only when that is safe (since 0.2.1, issue #14): (1) a series whose `/` name (14.1) matches the name joins, whatever its id; (2) a series with the derived id and a `/` name joins only if that name matches; (3) a series with the derived id and no name joins only if one of its books shares an author with the new book (authors compared on letters and digits only, so `George R.R. Martin` and `George R. R. Martin` match); (4) otherwise the name gets a new id, `-2`, `-3` after the derived one. Two names that derive the same id are not the same series: `Le Cronache del Ghiaccio e del Fuoco` and another `Cronache...` series both derive `cronache`. Two different series names with the same derived id in one import also get `-2`, `-3`. Names are compared without case, accents, punctuation, apostrophe style and a leading article, so `The Sun Eater` and `Sun Eater`, or `Old Man's War` and `Old Man’s War`, are the same series.
- Titles with `Vol. N`, `Vol N` or `Volume N` and no parentheses (common for light novels) are not tagged automatically. The summary lists them as doubtful, with the proposed series id and number. `--series-from-volume` applies those proposals.
- Duplicate detection (6.5) already removes the series part before comparing titles; this does not change.

### 10.6 CLI

| Command | Action |
| --- | --- |
| `tsdku series` | all series: id, number of volumes in the file, volumes read, next volume to read and its status |
| `tsdku series show ID` | the volumes in order, with state, status and last reading |
| `tsdku series detect [--dry-run] [--yes] [--from-volume]` | for books already in the file: propose `@` lines with `series:` tokens, using the title rules of 10.5 (the parenthesized form; with `--from-volume`, also the `Vol. N` forms). Confirmation one by one on a terminal; `--yes` accepts the parenthesized form only. The title itself is not changed |
| `tsdku finish ID --caught-up` | append `= ... caught-up` |
| `tsdku set ID wip` / `tsdku set ID -wip` | mark a work as in progress or complete |

`series detect` exists because existing files were imported before series support.

### 10.7 Out of scope

- Display names for series: added later with the `/` line (14.1).
- Chapter-level progress inside a reading.
- Metadata lookup from fanfiction sites: AO3 and similar sites have no public API.

---

## 11. Moods

Moods describe how a book feels, not what it is. Tags say what a book is (`#fantasy`, `#japanese`); moods say how it reads (`~cozy`, `~tense`). The two stay separate: tags feed moods only through the implication rules of `moods.txt` (11.3).

### 11.1 Mood tokens

- A mood is a free word after `~`: `~light`, `~cozy`, `~melancholic`. Regex `^~[\p{Ll}\p{N}][\p{Ll}\p{N}-]*$` (lowercase letters, digits, hyphen).
- A book can carry any number of moods. They are valid on `+` and `@`, like the other attribute tokens.
- When two moods are declared as a pair of opposites (11.2), setting one side removes the other.
- On `@`, `-~word` removes a manual mood and also **suppresses** that mood: an implication rule can no longer add it to this book. A later `~word` on the same book lifts the suppression.
- The derived terms `short`, `long`, `familiar` and `new` (4.5) are reserved: `~short` and the others give warning `W_RESERVED_MOOD` and are ignored.

Moods are a vocabulary, not a fixed list. `examples/moods.txt` offers an extensive starting vocabulary; any other word works.

### 11.2 The `moods.txt` file

A separate file next to `tsundoku.txt` and `recipes.txt`, read-only for the PWA in v0.1. It holds the meaning of the mood words: pairs of opposites, implication rules and presets. `;` starts a comment.

```
; opposite pairs
pair: light dense
pair: escape reflective
pair: cozy tense

; implications: tags feed moods
#philosophy => ~reflective ~dense
#light-novel => ~light ~escape
#poetry, #zen => ~reflective ~slow

; presets
[cozy-evening]
prefer: ~light ~cozy short
avoid: ~dense ~tense
```

| Line | Form | Meaning |
| --- | --- | --- |
| Pair | `pair: A B` | `A` and `B` are opposites. A mood belongs to at most one pair |
| Implication | `CONDITIONS => ~m1 ~m2 ...` | Books matching the conditions get these moods (11.3). The left side uses the syntax of one `filter:` line (commas for OR, `!` to negate) |
| Preset header | `[name]` | Starts a preset. Names follow the id pattern |
| Preset line | `prefer: TERMS`, `avoid: TERMS` | Mood terms, with or without `~`, including the derived terms of 4.5 |

Without `moods.txt`, the defaults are the two pairs `light` / `dense` and `escape` / `reflective`, with no implications and no presets.

Diagnostics on `moods.txt`, reported with line numbers by `tsdku check`:

| Code | Level | Case |
| --- | --- | --- |
| `E_MOODS_SYNTAX` | error | a line that is not a comment, pair, implication, preset header or preset line |
| `E_MOODS_PAIR` | error | a mood in two pairs, or a pair of a mood with itself |
| `E_MOODS_CONDITION` | error | malformed condition on the left of `=>` |
| `E_DUPLICATE_PRESET` | error | two presets with the same name |
| `W_IMPLIED_CONFLICT` | warning | two rules (or one) give a book of `tsundoku.txt` both sides of a pair (reported once per pair of rules, on the later rule) |
| `W_PRESET_SHADOWS_MOOD` | warning | a preset has the same name as a mood word in use |

### 11.3 Effective moods of a book

1. Start from the book's manual moods.
2. Add the moods of every implication rule whose conditions match the book. Conditions see the book's attributes (tags, language, series, author, length, status and so on), never its moods: rules do not chain, and a `~word` condition on the left of `=>` is `E_MOODS_CONDITION`. A rule matches when at least one of its conditions is known to be true: missing data does not match.
3. Drop suppressed moods (`-~word`).
4. Drop an implied mood when the book has the opposite mood manually: **a manual mood always wins**.
5. If two implied moods of the same pair remain, drop both: the book is neutral on that pair.

Every place that reads moods uses the effective moods: mood scoring, the `~word` filter condition, `prefer:` and `avoid:`.

The `~word` condition is true when the book has the mood. For a mood in a pair, it is false when the book has the opposite and missing data (neutral) when it has neither, as before. A mood without a pair is plain membership, like `list:ID`: a book without it fails.

### 11.4 Mood at generation time

`--mood TERM` (repeatable) on `next`, `season` and `path`. A term is resolved in this order: a preset name, then a derived term (`short`, `long`, `familiar`, `new`), then a mood word.

- **Mood word or derived term**: books with that mood are multiplied by the mood factor (default x2); books with its declared opposite by its inverse (default x0.5). A mood without a pair raises matching books and lowers nothing.
- **Preset**: every `prefer` term multiplies matching books by the mood factor; every `avoid` term multiplies books that have it by the inverse. Opposites are not applied for presets: the preset says exactly what it wants.
- Books with no data for a term stay at 1. Several terms combine by multiplication.

### 11.5 Prefer and avoid

Soft versions of `filter:`, for any condition, not only moods:

- Recipe directives `prefer: CONDITIONS` and `avoid: CONDITIONS`, with the syntax of a `filter:` line. Each matching line multiplies the book by the prefer factor (default x2) or its inverse (default x0.5). They never exclude a book. A line matches as an implication rule does (11.3): missing data does not match.
- CLI options `--prefer "CONDITIONS"` and `--avoid "CONDITIONS"`, repeatable, on `next`, `season` and `path`.

So the three tools have one job each:

| Tool | Effect | Accepts |
| --- | --- | --- |
| `filter:`, `--filter` | excludes | any condition |
| `prefer:` / `avoid:`, `--prefer` / `--avoid` | raises or lowers, never excludes | any condition |
| `--mood` | raises the chosen moods and lowers their opposites | mood words, derived terms, presets |

`--prefer "#japanese"` is the way to ask for "something Japanese, but do not exclude the rest". `--mood` does not accept tags.

### 11.6 Data model

`Book.character` is replaced by:

```ts
moods: string[];            // manual moods, without "~"
suppressedMoods: string[];  // from "-~word"
```

and a derived `effectiveMoods(book, moodConfig)` with the source of each mood (`manual` or the line number of the implying rule). The notation is backward compatible: `~light`, `~dense`, `~escape` and `~reflective` keep working with the default pairs.

The mood factor, the prefer factor and the default pairs live in the config object.

### 11.7 CLI

| Command | Action |
| --- | --- |
| `tsdku moods` | the vocabulary in use: every mood with the number of books that have it manually and by implication, the pairs, the presets |
| `tsdku moods book ID` | the effective moods of one book, each with its source (manual, implied by rule at line N, suppressed) |
| `tsdku moods try "CONDITIONS => ~m1 ..."` | dry run of a new implication rule: how many books it would touch and which moods it would add |
| global option `--moods PATH` | default `./moods.txt` |

`tsdku check` also validates `moods.txt` when present.

---

## 12. Ebook folders, generic CSV and formats

Two more ways to add books, both local, plus a token for the format of a copy.

- **Ebook folder import** reads metadata from files where they are. Nothing is copied or moved, and no library is created: the folder stays the archive, `tsundoku.txt` only records the books.
- **Generic CSV import** accepts a simple table produced by any tool.
- **Kindle catalog import** reads the library list that Kindle for PC caches locally (12.4). It was added on the owner's request: the Kindle library is the catalog of the account, not the downloaded files.

### 12.1 Format token

| Token | Example | Meaning |
| --- | --- | --- |
| Format | `format:ebook` | Format of the copy: `paper`, `ebook` or `audio`. The format tokens of one line form a set that replaces the old one (13.3) |
| Format removal | `-format` | Only on `@` |

Valid on `+` and `@`. New filter condition `format:ebook` (also usable in `prefer:` / `avoid:`, so `--prefer "format:ebook"` works when traveling). A book with no format is neutral, as with other missing data.

Goodreads import (6.2) now maps `Binding`: `Kindle Edition`, `ebook`, `Nook` and other names containing `edition` with `kindle` or `ebook` give `format:ebook`; names containing `audio` (`Audio CD`, `Audiobook`, `Audio Cassette`) give `format:audio`; `Paperback`, `Hardcover`, `Mass Market Paperback`, `Brossura` and other print bindings give `format:paper`; empty or `Unknown Binding` gives no format.

### 12.2 Folder import

```
tsdku import folder PATH [--recursive] [--dry-run] [--yes] [--include-doubtful] [--count-words] [--status owned] [--date-from-mtime]
```

Supported files and what is read from each:

| Type | Source of metadata | Fields |
| --- | --- | --- |
| EPUB (`.epub`) | the OPF package document inside the ZIP | title, creators, language, identifiers (ISBN when present), date, series (EPUB 3 `belongs-to-collection` with `group-position`, or Calibre `calibre:series` and `calibre:series_index`) |
| PDF (`.pdf`) | the document information dictionary and the page tree | title, author, page count (exact, from the page tree) |
| MOBI, AZW, AZW3 (`.mobi`, `.azw`, `.azw3`) | the MOBI and EXTH headers, which are not encrypted | title, author, ISBN, ASIN, language |
| Any of the above | the file name, when metadata is missing | `Author - Title.ext`, also `Title - Author.ext` when the first part looks like a title |

Kindle for PC: point the command at its content folder ("My Kindle Content"). A subfolder named like `B0XXXXXXXX_EBOK` gives the ASIN even when the header cannot be read. Newer Kindle files in the KFX format may not expose readable headers: they fall back to the folder name and the file name and are listed as doubtful. To import the Kindle library rather than its downloaded files, use the catalog import (12.4).

DRM is never touched: only unencrypted headers and metadata are read.

Rules:

- Every imported book gets `format:ebook` and, by default, `owned` (change with `--status`).
- Date of the `+`: the import date; with `--date-from-mtime`, the file's modification date.
- Language: normalized to ISO 639-1 (`it-IT` and `ita` give `it`).
- Series: from EPUB metadata when present, otherwise from the title rules of 10.5.
- Words: with `--count-words`, EPUB text is counted (spine documents, tags stripped, words segmented with a Unicode-aware word segmenter so Japanese and Chinese text count correctly) and written as `Nw`. PDFs get the exact page count instead, always.
- A book is **confident** when it has a title and an author from metadata (not from the file name). Otherwise it is **doubtful**.
- On a terminal, each book is confirmed one by one. `--yes` writes confident books without asking. Doubtful books are listed in the summary and written only with `--include-doubtful`.
- Duplicates: as in 6.5, now also by **ASIN**. Order of keys: ISBN, then ASIN, then normalized author and title. A file already imported produces nothing, so the command can be run again on the same folder.
- The CLI remembers, in its cache folder, the files the user skipped, so a second run does not ask again (reset with `--forget-skipped`).

### 12.3 Generic CSV import

```
tsdku import csv FILE [--map JSON] [--format ebook] [--status owned] [--dry-run] [--yes]
```

Columns are matched by header name, case-insensitive, with these aliases:

| Field | Header aliases |
| --- | --- |
| Title (required) | `title` |
| Author (required) | `author`, `authors` (several authors separated by `;` or ` & `) |
| ISBN | `isbn`, `isbn13`, `isbn10` |
| ASIN | `asin` |
| Date added | `date`, `added`, `date added`, `purchase date`, `purchasedate`, `acquired` (formats `YYYY-MM-DD`, `YYYY/MM/DD`, and ISO date-times) |
| Pages | `pages`, `page count` |
| Language | `language`, `lang` |
| Format | `format`, `binding` (mapped as in 12.1) |
| Status | `status` (`owned`, `wanted`, `?`) |
| Tags | `tags`, `shelves` (separated by `,` or `;`) |

`--map` takes a JSON object from custom header names to these fields, for example `{"Nome": "title", "Autore": "author"}`. `--format` and `--status` set the value for rows that have none (defaults: no format, `owned`).

A minimal Kindle CSV, as produced by common export scripts, imports with `--format ebook`:

```
ASIN,Title,Authors,PurchaseDate
B000FBJCJQ,The Left Hand of Darkness,Ursula K. Le Guin,2021-03-14
```

Duplicates, ids, preview and summary work as in the Goodreads import (6.5, 6.6), with ASIN as an extra duplicate key. Rows without title or author are skipped and listed.

### 12.4 Kindle catalog import

`tsdku import kindle [FILE]` reads the library catalog that Kindle for PC keeps: `KindleSyncMetadataCache.xml`, by default in `%LOCALAPPDATA%\Amazon\Kindle\Cache\` (installer from Amazon) or in `%LOCALAPPDATA%\Packages\AMZNKindle.*\LocalState\Classic\Data\Cache\` (Microsoft Store app), whichever exists. It lists every item of the Amazon account, downloaded or not, so it is the Kindle library itself rather than its files. On another computer, copy the file and give its path.

| Catalog | Becomes |
| --- | --- |
| `<meta_data>` with `cde_contenttype` `EBOK` | one `+` line with `format:ebook` |
| `ASIN` | `asin:`, also a duplicate key |
| `title` | the title, without Amazon's `(English Edition)`, `(Edizione italiana)` and similar groups, edition notes (`(Illustrated)`, `(Expanded, Annotated)`, `(Italian Translation)`), groups that name a publisher, an imprint or a publisher's series (`(Fanucci Editore)`, `(eNewton Classici)`, `(Oscar scrittori moderni Vol. 752)`), and groups with a number of 100 or more (catalog numbers, not volumes); then `(Series Book N)`, `(Series, Libro N)`, `(Series - Libro N)`, `Title - Series vol. N` and the `(Series, #N)` rule of 10.5 give `series:` |
| `authors/author` | the authors; `Last, First` is turned around |
| `purchase_date` | the date of the `+` (YYYY-MM-DD) |
| `origins/origin/type` `Purchase` (or no origin) | `owned` (or `--status`) |
| other origins only (Kindle Unlimited, Prime Reading, loans) | `?`, listed as doubtful: the book is not owned |
| `EBSP` samples, `PDOC` personal documents, other types, origin `KindleDictionary` | skipped and counted |

The lines start with `; import kindle DATE`. Preview, confirmation, `--dry-run`, `--yes`, `--json`, duplicates and ids work as in the CSV import (12.3); a second import of the same catalog adds nothing.

### 12.5 Where the code lives

File parsing (ZIP, OPF, PDF trailer and page tree, MOBI and EXTH headers) goes in a new package `packages/ebooks` (`@zeruhur/tsundoku-ebooks`). It works on bytes (`Uint8Array`) and file names, with no `fs` and no network, so it can also run in the PWA later. The CLI reads the files and passes the bytes. Small, well-known dependencies are acceptable here (for example a ZIP reader); avoid a full PDF renderer.

### 12.6 As implemented (milestone 12)

- `format:` is written after `due:` and before `isbn:` (7.2); `-format` after `-cover`. A `format:` value other than `paper`, `ebook`, `audio` is an unknown token.
- Binding names: Kindle, ebook, e-book, Nook and EPUB names give `ebook` (checked first, so "Kindle Edition with Audio/Video" is an ebook); other names containing `audio` give `audio`; print names in English, Italian, French, German and Spanish give `paper`; anything else (`Box`, `Unknown Binding`) gives no format. The CSV `format` column also takes the bare values.
- Duplicates in every importer use one index: ISBN-10 and ISBN-13 are compared as ISBN-13 (before, an ISBN-10 did not match the ISBN-13 of the same book), then ASIN, then normalized author and title; a title from which a series suffix was removed is compared in both forms.
- Languages are normalized with one table in core (ISO 639-2, bibliographic and terminological codes), also used by the metadata providers.
- Folder import: without `--recursive`, the files in PATH and in its `B0XXXXXXXX_EBOK` subfolders are read. Files are read in name order and written in that order.
- A book is confident when title and author come from the file's metadata. A title from the metadata with the author from the file name is doubtful. A PDF title that producers write as a placeholder ("Untitled", "Microsoft Word - x.docx", a file name) is ignored.
- A file with no title or no author anywhere (for example a KFX book) is listed as not readable, with its ASIN when known; it cannot be written. A file whose ISBN or ASIN is already in the file counts as already imported even without a title.
- The same book in two files of one run (an EPUB and a PDF) gives one `+`; the second file is listed as already known.
- Remembered skips are absolute file paths in `import-skipped.json` in the CLI cache folder. They apply to `--yes` runs too.
- The terminal asks `[y]es, [n]o, [q]uit` for each book; `q` writes what was accepted and stops asking.
- EPUB word counts are skipped for books with `META-INF/rights.xml` or with encrypted spine documents. PDF objects inside compressed object streams are read; encrypted PDFs give only the page count. MOBI files with DRM still give their header metadata.
- `--map` takes inline JSON or the path of a JSON file; column names match exactly first, then without case. When two columns give one field, the first is used and a warning says so. The CSV import applies the `(Series, #N)` title rule of 10.5; a `Vol. N` title is only listed as doubtful.
- Besides bytes, the readers accept a `ByteSource` (a size and a positioned read, provided by the caller): an EPUB is then read through its ZIP central directory and only the entries it needs (container, OPF, rights and encryption files, the spine only with `--count-words`), and a MOBI up to the end of record 0. PDFs are read whole. This keeps folders on cloud drives usable; the CLI also reads 8 files at a time. An EPUB without a central directory (cut short) is read from its local headers, with a note. File names follow the rules listed in `docs/CLI.md` (leading `(Series N)`, dropped year and tag groups, `_` for a colon or initials dots, Anna's Archive and z-library patterns, `Unknown` as no author). `import folder` shows a progress line on a terminal, and a file that cannot be read is listed as not readable with the reason instead of stopping the run.

### 12.7 Out of scope

- Calibre libraries as a source (the folder import covers the files without creating a second archive).
- Amazon's personal data export: to be specified only after a real export has been inspected.
- Word counts for PDFs.

---

## 13. Data maintenance

Data arrives from several sources (Goodreads, ebook folders, the Kindle catalog, CSV, the web app on a phone), so it needs ways to be corrected without hand-editing the file: correct a book's author and title, merge two records of the same work, say that two similar records are different works, undo the last write. The file stays append-only: corrections and merges are new lines, and only undo removes lines, and only the last ones.

### 13.1 Correcting author and title

```
% DATE id Author | Title [| note]
```

- Replaces the author (several authors separated by ` & `, as on `+`) and the title of the book.
- An empty author keeps the current author: `% 2026-12-07 citinv | Le città invisibili`. An empty title keeps the current title: `% 2026-12-07 citinv Italo Calvino`. Both empty: `E_SYNTAX`.
- Applied in date order with the other events. The id never changes, also when it was derived from the old author and title.
- Duplicate detection in importers and in `dupes` uses the current author and title.

### 13.2 Merging two records

```
< DATE keep drop [| note]
```

`drop` and `keep` are the same work: from now on there is one book, `keep`.

- A merge does not depend on its date or its position in the file: it applies to every line of `drop`, before and after it. This keeps the result the same after a git merge that reorders lines.
- Every event of `drop` (`@`, `%`, `>`, `=`, `x`, `-`, `^`, list lines) counts as an event of `keep`, replayed with the others by `(date, line)`.
- Attributes: `keep` starts from its own `+` line; then the `+` line of `drop` fills the values `keep` lacks (pages, words, language, year, series, ISBN, ASIN, cover, URL, status when `keep` has `?`), and adds its tags, moods and formats. Later `@` lines of either id apply in date order as usual. `addedOn` is the earlier of the two. Notes of both are kept.
- Two events that become identical after the merge (same operator and date, and same rating, `caught-up` and pause) count once, so a reading recorded on both records is not doubled.
- Lists: `drop` is replaced by `keep`, without duplicates and without warnings.
- Chains are allowed: `< D a b` and `< D b c` make `c` and `b` part of `a`.
- New lines may still name `drop`: they apply to `keep`. The CLI and the web app write `keep`.
- The book keeps the list of merged ids in `Book.aliases`.

Diagnostics:

| Code | Level | Case | Effect |
| --- | --- | --- | --- |
| `E_UNKNOWN_ID` | error | `keep` or `drop` has no `+` | line ignored |
| `E_MERGE_SELF` | error | `keep` and `drop` are the same book, also through earlier merges (a cycle) | line ignored |
| `W_MERGE_REPEATED` | warning | `drop` was already merged into another book | line ignored |

### 13.3 Several formats

A book can be owned in more than one format (a paperback and its ebook).

- The format tokens of one `+` or `@` line form a **set** that replaces the previous set: `@ 2026-12-07 dune format:paper format:ebook`. `-format` clears the set.
- `Book.formats: Format[]` replaces `Book.format`, in the canonical order `paper`, `ebook`, `audio`.
- The filter condition `format:ebook` matches a book whose set contains `ebook`; a book with an empty set is neutral, as before.
- A merge (13.2) adds the formats of `drop` to `keep`.

### 13.4 Different works with similar records

```
@ DATE id distinct:other
```

- New token `distinct:ID`, valid on `+` and `@`: the two books are different works, and `dupes` never pairs them. It is symmetric: written on one book, it holds for both.
- `-distinct:ID` on `@` removes it.
- An unknown id in `distinct:` is kept and ignored, with no diagnostic: it does no harm.

### 13.5 Finding duplicates

`findDuplicates(state)` in core returns groups of books that are probably the same work. Every pair has a reason:

| Reason | Rule | Confidence |
| --- | --- | --- |
| `isbn` | same ISBN (ISBN-10 compared as ISBN-13; placeholder ISBNs ignored) | exact |
| `asin` | same ASIN | exact |
| `work` | same normalized author and title, as in 6.5 | exact |
| `similar` | same normalized surname of the first author, and either the same main title (the title before a subtitle introduced by `:` or ` - `, without groups in brackets: `Dune` and `Dune: Deluxe Edition`) or a similarity of 0.85 or more (Levenshtein on normalized titles of at least 6 characters). Titles with different numbers in them (`Vol. 1` and `Vol. 2`), or different volumes of the same series, are never similar | likely |

Pairs marked `distinct` are left out. Pairs are joined into groups (a book can be in only one group); a group's confidence is the lowest of its pairs. Groups are sorted with exact ones first, then by the id of their first book.

### 13.6 Undo

Undo removes the **last** lines of the file. It is the only operation that removes lines, and it never touches anything but the end of the file.

- CLI: `tsdku undo [N] [--yes] [--force]` shows the last N lines that are not blank (default 1, comment lines included, so an import block with its `; import` header can be undone with the right N), asks for confirmation and removes them. It refuses when the remaining file would have errors it did not have before (for example an earlier line that names a book added in a removed line), unless `--force`.
- Web app: after every write, an **Undo** button appears for 10 seconds; Settings shows the last writes with **Undo** on the most recent. A write still in the queue is simply removed from it. A write already saved is undone with one commit (`Undo: ...`) only if its lines are still the exact last lines of the file on GitHub; otherwise the app refuses and says that the file changed after that write. The app keeps the last 20 writes (lines and date) in IndexedDB.
- `tsdku` never commits: after `undo`, commit as usual.

### 13.7 CLI

| Command | Action |
| --- | --- |
| `tsdku rename ID [--author TEXT] [--title TEXT] [--note TEXT]` | append `%` (at least one of author and title) |
| `tsdku dupes [--json] [--likely]` | groups of probable duplicates with reasons; `--likely` shows only `similar` pairs |
| `tsdku merge KEEP DROP [--yes]` | shows both books and what `DROP` brings, then appends `<` |
| `tsdku distinct A B` | appends `@ DATE A distinct:B` |
| `tsdku undo [N] [--yes] [--force]` | 13.6 |

Every write command resolves a merged id to its `keep` before writing.

### 13.8 Web app

- Book page: **Edit author and title** writes `%`.
- Book page: **Possible duplicates**, from `findDuplicates`, with **Merge into this book** (writes `< DATE this other`) and **Not the same book** (writes `distinct:`).
- A page for a merged id opens the `keep` book.
- Undo as in 13.6.

---

## 14. Series names, goals, export and setup

Added in version 0.2.0 of the notation and the tools. A file that uses `/` or `!` cannot be read by version 0.1.0, which reports those lines as `E_SYNTAX`.

### 14.1 Series names

A series id (`sao`) is short and stable; a display name (`Sword Art Online`) is for people. A `/` line gives a series its name:

```
/ 2026-12-07 sao Sword Art Online
/ 2026-12-07 expanse The Expanse | from the Goodreads titles
```

- The series id follows the book id pattern. The name is the rest of the head segment: free text, without ` | `. The optional note follows ` | `.
- Names are replayed with the other events, by `(date, line)`: the last one wins. To rename, append a new `/` line.
- A `/` line for a series id that no book belongs to at the end of replay gives warning `W_UNKNOWN_SERIES`, with a "did you mean" suggestion. The name is kept, so a name written before the books is fine once they arrive.
- Derived data: `State.seriesNames`, a map from series id to name. Wherever a series is shown (CLI `series`, `series show`, the book screen of the web app, exports), the name is used when there is one, else the id.
- Importers write names. Goodreads, generic CSV, Kindle and folder imports already know the series name when they assign a series id (10.5, 12): they write one `/` line for each series of the import that has no name yet in the file, after the `; import` comment and before the books. The name is the first spelling met in the import (`The Expanse`, also when later rows say `Expanse`). A series that already has a name is never renamed by an import. `series detect` does the same for the series it creates.
- CLI: `tsdku series name ID "Name"` appends a `/` line; refused when no book belongs to the series.

### 14.2 Reading goals

A goal is a number of books or of pages to finish in a calendar year:

```
! 2026-12-07 2027 52
! 2026-12-07 2027 15000p
! 2027-03-01 2027 40 | too ambitious
! 2027-06-01 2027 0p | no pages goal after all
```

- Form: `! DATE YEAR TARGET [| note]`. YEAR has four digits. TARGET is a whole number: books, or pages with the suffix `p`. Anything else is `E_SYNTAX`.
- A year has at most one books goal and one pages goal. Lines are replayed by `(date, line)`: a later line replaces the goal of the same kind; target `0` removes it.
- Derived data: `State.goals`, a list of `{ year, books?, pages? }` sorted by year, without empty entries.

Progress (`goalProgress(state, year)` in core), on the reference date `asOf`:

| Value | Definition |
| --- | --- |
| books done | finished readings with an end date in the year, rereads included (as the Goodreads challenge counts them); caught-up readings (10.3) do not count |
| pages done | the effective length (10.2) of the book of each of those readings |
| elapsed days | from 1 January to `asOf` included, for the current year; all the days of a past year; 0 for a future year |
| expected | `round(target * elapsed / days in the year)`: where a steady pace would be |
| delta | `done - expected`: ahead of the pace when positive, behind when negative |
| per week | `(target - done) / remaining weeks`, rounded up to 0.1 book or to a whole page; 0 when reached or when the year is over |

Shown in:

- `tsdku goal`: every goal with its progress. `tsdku goal YYYY`: one year. `tsdku goal YYYY N` or `YYYY Np`: append a `!` line; `0` removes.
- `tsdku stats`: the goal of `--year`, or of the current year, on the first lines; `stats --json` gains a `goal` field (null without a goal). `stats --review YYYY` shows the goal of that year.
- Web app, Stats screen: the goal of the selected year (of the current year for "All years"), with a progress bar per kind, the pace, and a form to set or change it.

### 14.3 Export

Three exports, all computed from the derived state; `tsundoku.txt` stays the source of truth and is never changed.

| Format | Content |
| --- | --- |
| `json` | `{ format: "tsundoku-export", version: 1, asOf, books, lists, seriesNames, goals }`: every derived field of every book, with readings and notes. Diagnostics and the mood configuration are left out. `version` is raised when a field changes meaning or goes away |
| `csv` | one row per book: id, title, author (` & ` between authors), state, status, pages, words, language, year, isbn, asin, formats, series, volume, series name, tags, moods, lists, added, times read, last read, rating. List values are separated by `, `. Column names match the header aliases of `import csv` where they exist |
| `goodreads` | the columns of a Goodreads library export, which Goodreads and StoryGraph import |

Goodreads mapping:

- Exclusive shelf: `currently-reading` for books `reading`, `waiting`, or paused with an open reading; else `read` when the book has a finished reading (also when it is back in the pile for a reread); else `to-read`. Removed books never finished are left out and listed.
- Title: with the series suffix `(Name, #N)` when the book has a series, so that importers recover the series.
- My Rating: the last rating, rounded to whole stars (`4.5` gives `5`); `0` without a rating.
- Author: the first author; `Author l-f` puts the last word first; `Additional Authors` holds the others.
- ISBN and ISBN13 in the `="..."` form of the Goodreads export.
- Date Read: the last finished reading; Date Added: `addedOn`; dates as `YYYY/MM/DD`. Read Count: finished readings. Bookshelves: the tags. Binding: `Paperback`, `Kindle Edition` or `Audiobook` from the formats. Owned Copies: 1 for status `owned`, else 0.
- Lost on the way: notes, moods, lists, decimal ratings, the dates of earlier readings, pauses and abandons. The JSON export keeps them all.

CSV is written as RFC 4180 with CRLF line ends.

CLI: `tsdku export [--format json|csv|goodreads] [--out FILE]`, JSON to standard output by default. Web app: three buttons in Settings, which build the file in the browser and download it.

One thematic list can be exported on its own (`exportList`, `exportListMarkdown`, `exportListCsv` in core):

- **Markdown**: `# Title`, the note, `N / M read.` (with `archived on DATE` for an archived list), then one line per member in list order, as a task list: `- [x]` when the book has a finished reading, `- [ ]` otherwise, then the position, the title in bold, the authors, the year and the series (`Name #N`), and the status. Text written by the user is escaped (`\`, `` ` ``, `*`, `_`, `[`, `]`, `<`, `>`). The last line says when it was exported. An empty list says "No books yet."
- **CSV**: position, id, title, author, year, series, volume, series name, list status, state, status, last read, rating, pages; one row per member in list order.
- The status of a member (`listMemberStatus`): `read DATE, rated R/5` (with `, reading again` during a reread), `reading`, `paused`, `removed`, `to read, owned`, `to read, on loan from SOURCE`, `to get` (wanted), `to read`.
- CLI: `tsdku list export ID [--format markdown|csv] [--out FILE]` (`md` is accepted for `markdown`), Markdown to standard output by default. Web app: Markdown and CSV buttons on the list page; the file is named after the list id (`le-guin.md`, `le-guin.csv`).

### 14.4 Setup

`tsdku init [DIR]` prepares a data folder (default: the current folder, created when missing):

- `tsundoku.txt` with a commented header (a reminder of the operators and a link to the notation);
- `recipes.txt` with two small recipes;
- `moods.txt` with four pairs, commented examples of implications and one preset;
- `.gitattributes` with `tsundoku.txt merge=union`.

An existing file is never overwritten. An existing `.gitattributes` without the `merge=union` line gets it appended. The files it writes pass `tsdku check` with no diagnostics. `init` never runs git: it prints the next steps instead.

### 14.5 Releases

- Versions follow semantic versioning; while the major version is 0, a minor version may change the notation (as 0.2.0 does with `/` and `!`). All packages of the monorepo share one version.
- `CHANGELOG.md` has one section per release, `## X.Y.Z - YYYY-MM-DD`, newest first, and an `## Unreleased` section on top while work is in progress.
- The `Release` workflow creates the tag `vX.Y.Z` and the GitHub release, with the notes from the matching section of `CHANGELOG.md`. It runs by hand (version, and the commit to tag), or on the push of a tag.
- `tsdku --version` prints the version of the CLI.
- npm: `@zeruhur/tsundoku` (the CLI), `@zeruhur/tsundoku-core`, `@zeruhur/tsundoku-metadata` and `@zeruhur/tsundoku-ebooks` are public; the web app is not published there. Each package holds `dist`, `src` (for the source maps), a README and the license. Dependencies between them are pinned to the same version. `scripts/publish.mjs` builds from scratch, tests, packs with pnpm and publishes with npm in dependency order, skipping versions already published. The Release workflow runs it with `--stage` (`npm stage publish`, approved by a maintainer on npmjs.com), npm trusted publishing and provenance; the first version of each package is published by hand (`docs/RELEASING.md`).

---

## 15. Out of scope

- Partial rereads and consultations.
- Import from sources other than Goodreads (StoryGraph, Colophon, hand-made lists).
- Social features or public sharing.
- Kindle highlights and notes (`My Clippings.txt`): excluded from the project scope (2026-12-07).
- A desktop app (for example with Tauri): excluded from the project scope (2026-12-07); the CLI and the web app are the two interfaces.

## 16. Portable backup (0.9.0)

The UTF-8 JSON object has exactly five fields. `format` is `tsundoku-backup`, `version` is 1, `tsundoku` is the complete log string, and `recipes` and `moods` are strings or null. Preserve original text, including comments, IDs, newlines and empty files. Null means absent. Never serialize credentials, connection settings, queue metadata, session history or covers. The PWA includes pending lines visible in the current log. This is separate from the derived JSON export in §14.3.

Validate the envelope and replay all supplied files before restoration. Report counts and file-specific diagnostics. Errors block restoration. A new incompatible schema requires a new version. Reject unsupported versions and unknown fields. The PWA accepts either a log or a bundle, requires confirmation before replacing device data and commits the files together. CLI backup creates an exclusive new file. CLI restore validates without writing with `--dry-run` and otherwise creates only a new output directory with fixed file names. Neither command overwrites existing data.

## 17. Compatibility and updates

- Keep the existing notation, event meanings and replay order defined in [NOTATION.md](NOTATION.md) throughout 1.x. Preserve legacy undated additions, merge aliases, date ordering and line order for ties. Never rewrite a log on startup.
- Keep diagnostic codes and their meanings stable. New diagnostics may be added. Consumers should use codes and levels instead of matching human-readable explanations.
- Retain the built-in weighted default with rereads excluded and the loan-due, recent-author, recent-abandon and status weights (§4.7). Keep the 0.9 defaults for 1.0. There is insufficient field evidence for tuning. Compare candidate changes with fixed dates, files and seeds before considering them for a later release.
- Incompatible changes require a major release, documented migration and an opportunity to back up the original data. Keep portable backup v1 readable in 1.x. Exported reports and backups have separate schema identities.
- Show the running package version in the PWA header. Remember the highest stable version opened per browser profile, separately from library data. Compare numeric components. Announce a higher version with a dismiss action and a changelog link. Keep the notice until it is dismissed, so the automatic reload after a service worker update does not lose it. Forget removes the remembered version and any pending notice. Remain silent on a fresh install, a repeat visit, a rollback or unavailable preference storage. On migration, a cached snapshot or file handle establishes a previous visit without inferring the old version.
- Service worker readiness is distinct from an installed version change. An active form or journey draft defers automatic reload. Update the notice without rebuilding the form.


## 18. Recipe creation in the PWA

The visual recipe creator exposes the existing recipe language (§4.8) without adding directives or changing the generator. Five stages cover purpose and name, required conditions and eligibility, soft priorities, mode and sequence, and a live preview using Next and Season. The source remains editable and exportable. Existing recipes use source editing so hand-written rules and comments remain available.

The built-in default is always available when no custom default exists. It can be duplicated but not deleted. All stored recipes can be edited, renamed, duplicated or deleted. A save validates the replacement and the resulting companion file. GitHub edits read the current file, preserve unrelated blocks and use its current blob SHA; concurrent unrelated changes may be retried, while changes to the target block are refused. A missing companion can be created. Device edits use the existing atomic revision check and backup reminder. Local-file companions remain browser copies. Drafts do not change the authoritative file until explicitly saved and are scoped to the current source for the open session.
