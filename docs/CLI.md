# tsdku: user manual

`tsdku` is the command-line tool of Tsundoku. It keeps your reading log in a plain-text file, `tsundoku.txt`, and answers one question: **what should I read now, and over the next months?**

The source files remain plain text when you make a [portable backup](#portable-backups). You can always open the file in a text editor, read it, and fix it by hand. The format is described in [NOTATION.md](NOTATION.md).

## Contents

1. [Install](#1-install)
2. [Your data folder](#2-your-data-folder)
3. [Basics](#3-basics)
4. [Adding and updating books](#4-adding-and-updating-books)
5. [Recording your reading](#5-recording-your-reading)
6. [What to read next](#6-what-to-read-next)
7. [Recipes](#7-recipes)
8. [Thematic lists](#8-thematic-lists)
9. [Statistics](#9-statistics)
10. [Checking the file](#10-checking-the-file)
11. [Importing books](#11-importing-books)
12. [Book metadata: lookup, add by ISBN, enrich](#12-book-metadata-lookup-add-by-isbn-enrich)
13. [Settings](#13-settings)
14. [Correcting and cleaning up](#14-correcting-and-cleaning-up)
15. [Exporting](#15-exporting)
16. [Reference](#16-reference)
17. [Troubleshooting](#17-troubleshooting)

## 1. Install

Requirements: Node.js 20 or later.

```powershell
npm install -g @zeruhur/tsundoku
tsdku --version
```

To update: `npm install -g @zeruhur/tsundoku@latest`. Your data is not touched: it lives in your own folder (section 2).

### From the source code

To try changes before they are released. Requirements: Node.js 20 or later, pnpm, git.

```powershell
git clone https://github.com/zeruhur/tsundoku.git
cd tsundoku
pnpm install
pnpm build
```

Make `tsdku` available everywhere. The first time only, let pnpm create its folder for global commands, then open a new terminal (in VS Code, restart the whole application):

```powershell
pnpm setup
```

Then link the CLI from the repository (uninstall the npm version first, `npm uninstall -g @zeruhur/tsundoku`, so that only one `tsdku` is on the path):

```powershell
pnpm add -g "link:C:\path\to\tsundoku\packages\cli"
tsdku --help
```

The link points to the repository. To update: `git pull`, `pnpm install`, `pnpm build`. Nothing needs to be reinstalled.

Without the global link, you can always run `node C:\path\to\tsundoku\packages\cli\dist\index.js` in place of `tsdku`.

## 2. Your data folder

Keep your data in its own folder, ideally a **private** git repository:

```text
tsundoku-data/
  tsundoku.txt     your books and your reading log
  recipes.txt      optional: your recipes for reading lists
  moods.txt        optional: the meaning of your mood words
  .gitattributes   contains: tsundoku.txt merge=union
```

To start one, `tsdku init` creates the files that are missing in the current folder (or `tsdku init PATH`): a commented `tsundoku.txt`, small `recipes.txt` and `moods.txt` to edit, and `.gitattributes`. It never overwrites a file, adds the `merge=union` line to a `.gitattributes` that lacks it, and never runs git.

```powershell
tsdku init tsundoku-data
cd tsundoku-data
git init
```

Run `tsdku` from inside that folder: it reads `./tsundoku.txt`, `./recipes.txt` and `./moods.txt` by default. From elsewhere, use `--file`, `--recipes` and `--moods`.

`tsdku` never commits or pushes. Commit when you like:

```powershell
git add tsundoku.txt
git commit -m "reading log"
git push
```

With `merge=union`, lines appended on two machines are both kept when you merge; their order in the file does not matter, because events are ordered by date.

## 3. Basics

- **Ids.** Every book has a short id, such as `citinv` or `pratchett-good`. You use it in every command after `add`. If you do not choose one, it is derived from the author and the title (see [NOTATION.md](NOTATION.md#derived-id)).
- **Dates.** Commands that write a line use today's date. `--date YYYY-MM-DD` writes another date; `--as-of YYYY-MM-DD` changes the reference date for the whole command (and is also the default date of written lines).
- **One line per action.** Every write command prints the line it appended. Before appending, `tsdku` checks the whole file with the new line: if the line would be an error or would be ignored, nothing is written and the command explains why.
- **JSON.** Add `--json` to any command for machine-readable output.

```text
$ tsdku start dune
error: not written: W_ALREADY_READING: "dune" is already being read
```

## 4. Adding and updating books

### add

```powershell
tsdku add "Author | Title" [tokens...] [--id ID] [--note TEXT]
```

```text
$ tsdku add "Ursula K. Le Guin | The Dispossessed" 387p en owned "#scifi"
+ 2026-12-02 [guin-dispossesse] Ursula K. Le Guin | The Dispossessed | 387p en owned #scifi
```

Several authors: `"Pratchett & Gaiman | Good Omens"`. Use `--id` to choose the id, for example when the derived id is already taken.

Tokens describe the book. The most common:

| Token | Meaning |
| --- | --- |
| `320p` | pages |
| `120000w` | length in words, for web works without pages; counted as 300 words a page |
| `it`, `en` | language (ISO 639-1) |
| `year:1969` | year of first publication |
| `owned`, `wanted`, `?` | you have it, you want it, unknown |
| `loan:library` `due:2027-01-15` | on loan, with its due date |
| `via:library` | how you plan to get a wanted book |
| `isbn:9788804668237` | ISBN |
| `#essay` | tag |
| `~light` `~cozy` `~melancholic` | moods: how it feels to read; any lowercase word, as many as you like |
| `cover:https://...` | a cover image of your choice |
| `series:sao/7` | volume 7 of the series `sao` (decimals for side volumes: `sao/7.5`) |
| `wip` | a work still being published |
| `url:https://...` | where to read it on the web |

In PowerShell, quote tokens that start with `#` or `@` (`"#scifi"`), or they are read as comments or special syntax.

To fill in the details from Open Library and Google Books instead of typing them, see [`add --isbn` and `add --search`](#add---isbn-and-add---search).

### set

Changes attributes. Only the tokens you give change:

```text
$ tsdku set meditations "#stoicism" "~light"
@ 2026-12-02 meditations #stoicism ~light
```

Removals: `-#tag`, `-~dense`, `-cover`, `-format`, `-series`, `-url`, `-wip`. `-~dense` also stops the rules of `moods.txt` from giving that mood back to the book; `~dense` later undoes it. They can be written as they are, without `--`: `tsdku set wolfsong -wip`. A new status replaces the old one: `tsdku set lefthand owned` ends a loan and clears its due date.

## 5. Recording your reading

| Command | Line written | When |
| --- | --- | --- |
| `tsdku start ID` | `> DATE ID` | you start a book (also a reread of a finished one) |
| `tsdku finish ID [--rating N] [--note TEXT]` | `= DATE ID *N \| note` | you finish it; rating from 1 to 5, up to two decimals |
| `tsdku finish ID --caught-up` | `= DATE ID caught-up` | you reached the last published chapter of a work in progress |
| `tsdku abandon ID [--note TEXT]` | `x DATE ID \| note` | you give up; the book goes back to the pile |
| `tsdku pause ID DURATION` | `- DATE ID pause:DURATION` | not now: out of the pile for `10d`, `2w`, `3m`, `1y`, then back by itself. On a book you are reading, the reading stays open and the book is being read again at the end; `start` resumes it earlier |
| `tsdku remove ID` | `- DATE ID` | out of the pile until you bring it back |
| `tsdku back ID` | `^ DATE ID` | back to the pile: a finished book you want to reread, or a removed one |

```text
$ tsdku finish guin-dispossesse --rating 4.5 --note "Anarres"
= 2026-12-02 guin-dispossesse *4.5 | Anarres
```

All of them accept `--note TEXT` and `--date YYYY-MM-DD`. `finish` also works for a book you never started in the log: it records a finished reading with an unknown start.

### Works in progress

A fanfiction or a web novel that is still being published carries `wip`. When you reach the last published chapter, `finish --caught-up` closes the reading and the book waits: it is out of the pile, and lists count it as being read.

```text
$ tsdku finish wolfsong --caught-up --note "chapter 34"
= 2026-12-20 wolfsong caught-up | chapter 34
$ tsdku start wolfsong --note "chapters 35 to 41 are out"
> 2027-02-10 wolfsong | chapters 35 to 41 are out
```

Starting it again is a continuation, not a reread. When the author completes the work, `tsdku set wolfsong -wip` puts a waiting book back in the pile, so it can be proposed; the next plain `finish` is its first finished reading. To drop a waiting work, use `remove` or `pause`. `--caught-up` on a book without `wip` is written with a warning.

## 6. What to read next

Three ways to ask:

| Command | Result |
| --- | --- |
| `tsdku next` | three candidates to choose from |
| `tsdku season 3m` | a queue sized on your reading pace, for the next three months |
| `tsdku path --recipe NAME` | a whole list in the order of a recipe, without a size limit |

```text
$ tsdku next
recipe: default (weighted)
1. lefthand  Le Guin | The Left Hand of Darkness, 320p  score 1.5 (status x1.5)
2. kokoro  Natsume Soseki | Kokoro, 248p  score 1
3. meditations  Marcus Aurelius | Meditations, 254p  score 1
```

Only books in the pile are proposed: not those you are reading, have finished, paused or removed. Finished books come back only after `tsdku back`.

### Mood

The mood is chosen each time and never stored. A term is one of:

- a **preset** from `moods.txt`, such as `cozy-evening` (see [Moods](#moods));
- a **derived term**, computed from the book and your history:

  | Term | Opposite | Based on |
  | --- | --- | --- |
  | `short` | `long` | under 250 pages / 250 or more |
  | `familiar` | `new` | you have read the book, or another book by the same author |

- any **mood word**, such as `light`, `cozy` or `~cozy`.

A mood word or derived term doubles the score of matching books and halves the score of books with its opposite; books without that information, and books with a mood that has no opposite, are not lowered. A preset doubles the score of books that have each of its `prefer` terms and halves the score of books that have each of its `avoid` terms. Moods are the book's own plus those given by the rules of `moods.txt`.

```text
$ tsdku next --mood short --mood escape
recipe: default (weighted)
1. lefthand  Le Guin | The Left Hand of Darkness, 320p  score 1.5 (status x1.5, mood:short x0.5, mood:escape x2)
2. kokoro  Natsume Soseki | Kokoro, 248p  score 1 (mood:short x2, mood:escape x0.5)
3. pratchett-good  Pratchett & Gaiman | Good Omens, 412p  score 1 (mood:short x0.5, mood:escape x2)
```

`lefthand` has no mood of its own: it gets `~escape` from the rule `#science-fiction, #scifi => ~escape` of the example `moods.txt`.

You can also write `--mood "short escape"` or `--mood short,escape`. Tags are not moods: `--mood "#japanese"` is refused; use `--prefer "#japanese"`.

### Prefer and avoid

`--prefer "CONDITIONS"` doubles the score of books that match, `--avoid "CONDITIONS"` halves it. They take the conditions of a recipe `filter:` line (see [Filter conditions](#filter-conditions)) and never exclude a book, unlike filters. Both are repeatable; each matching option counts once.

```powershell
tsdku next --prefer "#japanese"                # something Japanese, but keep the rest
tsdku season 3m --avoid "pages>600, ~dense"    # fewer doorstops this season
```

A book without the data a condition needs (for example no language for `lang:it`) is neither raised nor lowered.

### Season

`season DURATION` fills a queue up to your pace times the duration. The pace is the number of pages of the readings you finished in the last 6 months, per month (`--window 3m` or `--window 12m` to change the period). Books without a page count count as the median of the pile. The book that crosses the target is included.

```text
$ tsdku season 3m
recipe: default (weighted)
season 3m: pace 27 pages/month (from history), target 82 pages, queue 320 pages
1. lefthand  Le Guin | The Left Hand of Darkness, 320p  score 1.5 (status x1.5)
```

With no history or supplied pace, `tsdku` prompts on a terminal and defaults to 500 pages a month. `--pace N` supplies a fallback only when history is missing. To set a pace even with history, use `--pace-override N`. The order is override, history, fallback, default. Both pace values must be finite and positive. The JSON pace source for an override is `override`.

`tsdku season 3m --pace-override 600 --reserve 200` allows 1,600 pages for new books. The reserve is a whole number of pages set aside once for the entire season, for example to finish current books. A reserve that consumes the entire budget returns an empty queue. Both new options are specific to Season.

### Options

| Option | Effect |
| --- | --- |
| `--recipe NAME` | use a recipe from `recipes.txt` (default: the built-in `default`) |
| `--list ID` | only members of a thematic list; without `--recipe`, in list order |
| `--mood TERM` | see above; repeatable |
| `--prefer "CONDITIONS"`, `--avoid "CONDITIONS"` | raise or lower matching books; repeatable |
| `--seed TEXT` | repeat a random draw (recipes with `mode: drawn`) |
| `--pace N`, `--pace-override N` | seasonal fallback and explicit monthly pace, respectively |
| `--reserve N` | pages set aside for the whole season |

### Series

Books with `series:ID/N` are proposed in order: only the lowest volume of each series that you have not read (or removed) is a candidate, even when you still have to get it. In `season` and `path`, a volume placed in the queue lets the next one follow, so a season can hold volumes 2 and 3 in a row. `next` proposes one volume per series.

```powershell
tsdku series                       # every series: volumes, read, next volume and its status
tsdku series show sao              # the volumes in order, with state and last reading
tsdku series detect --dry-run      # series: tokens proposed from titles such as "(Sword Art Online, #7)"
tsdku series name sao "Sword Art Online"   # display name, written as "/ DATE sao Sword Art Online"
```

```text
$ tsdku series
sao (Sword Art Online)  4 volumes, 1 read, next: sao-2 (volume 2, available, owned)
```

A series id is short; its name is what you see. Imports write the name of each new series for you (`/` lines, before the books), and so does `series detect`. To change a name, run `series name` again: the last one wins.

`series detect` proposes one `@` line for each book without a series whose title ends with `(Series Name, #N)` or `(Series Name #N)`, and asks before writing each one (`y`, `n`, or `s` to skip the rest). `--from-volume` also uses titles with `Vol. N`, `Vol N` or `Volume N`. `--yes` writes without asking, but only the parenthesized form. The title is not changed. The series id is derived from the name like a book id. A book joins a series already in your file only if the name matches that series' name, or, when that series has no name, if the author is the same; otherwise it gets a new id such as `cronache-2`, so two different series that start with the same word stay apart. When a book joins an existing series, the preview says so: `joins existing series cronache, 2 volumes`.

A recipe with `series: free` ignores the order. Filters `series` (any series) and `series:ID`, and `order: series` (by series, then volume) are in [Recipes](#7-recipes).

### Moods

Moods say how a book reads (`~cozy`, `~tense`, `~melancholic`); tags say what it is. Any lowercase word works, and a book can have as many as you like. `moods.txt`, next to `tsundoku.txt`, gives them meaning:

```text
; opposites: setting one side removes the other
pair: light dense
pair: cozy tense

; implications: tags (or any filter conditions) give moods
#philosophy => ~reflective ~dense
#poetry, #zen => ~reflective ~slow

; presets for --mood
[cozy-evening]
prefer: ~light ~cozy short
avoid: ~dense ~tense
```

The left side of `=>` is one `filter:` line: commas mean OR, `!` negates. A rule never looks at moods, only at tags, language, length, status and the other attributes; a book without the data a condition needs does not match. A mood you set on a book always wins over an implied opposite; when two rules imply both sides of a pair, the book stays neutral on it. `-~mood` on a book removes the mood and keeps the rules from giving it back.

Without `moods.txt`, the opposites are `light` / `dense` and `escape` / `reflective`, with no rules and no presets. [`examples/moods.txt`](../examples/moods.txt) is a large starting vocabulary to copy and adapt.

```powershell
tsdku moods                                   # every mood: books with it by hand and by rule; pairs; presets
tsdku moods book lefthand                     # the moods of one book and where each comes from
tsdku moods try "#fantasy => ~escape ~cozy"   # which books a new rule would change, without writing
```

```text
$ tsdku moods book mine
mine  D | Mine
~tense  manual
~immersive  implied by rule at line 3 (#fantasy)
~cozy  dropped: the manual ~tense wins (rule at line 3 (#fantasy))
```

`check` validates `moods.txt` too: lines of no known form, a mood in two pairs, malformed conditions and duplicate presets are errors; two rules that give a book in your file both sides of a pair, and a preset named like a mood, are warnings.

## 7. Recipes

A recipe says which books to consider and how to order them. Recipes live in `recipes.txt`, one block per recipe:

```text
[clear-the-pile]
mode: drawn
filter: owned
rereads: exclude
weight: age x2
weight: recent-author x0.5 12m
sequence: no-consecutive #history
sequence: alternate language

[le-guin-path]
mode: ordered
filter: author:"Le Guin"
order: year
```

`;` starts a comment. Names follow the id pattern (lowercase, digits, `-`, 3 to 16 characters).

### Directives

| Directive | Values |
| --- | --- |
| `mode:` | `weighted` (by score), `ordered` (by a fixed key), `drawn` (random, weighted by score). Required |
| `filter:` | conditions; several `filter:` lines must all match (AND); inside one line, conditions separated by `,` are alternatives (OR); `!` negates a condition |
| `rereads:` | `exclude` (default), `allow`, `quota N/M`: at most N rereads in any M consecutive positions |
| `weight:` | `NAME [xFACTOR] [DURATION]` |
| `sequence:` | `no-consecutive COND`, `alternate language`, `alternate status`, `every N COND` (at least one COND book in every N positions) |
| `order:` | `year`, `added`, `pages`, `series`, `manual id1 id2 ...`, `list ID` (only with `mode: ordered`) |
| `seed:` | a fixed seed for `mode: drawn` |
| `prefer:`, `avoid:` | conditions, like `filter:`: matching books are raised (x2) or lowered (x0.5), never excluded. Each line counts once |
| `series:` | `gate` (default: volumes in order, see [Series](#series)) or `free` |

### Filter conditions

| Condition | Example |
| --- | --- |
| tag | `#essay` |
| mood | `~dense`, `~cozy` |
| status | `owned`, `wanted`, `loan`, `?` |
| language | `lang:it` |
| format of your copy | `format:ebook`, `format:paper`, `format:audio` |
| author (part of the name, any case) | `author:"Le Guin"`, `author:Calvino` |
| pages | `pages<300`, `pages>300` |
| date added | `added<2024-01-01`, `added>2024-01-01` |
| reread | `reread` |
| list member | `list:wolves` |
| series | `series` (any series), `series:sao` |

A book without the information a condition needs is **not excluded** by it: `pages<300` keeps books without a page count, `~light` keeps books that are neither light nor dense. List and series membership are the exception: a book that is not in the list never matches `list:ID`. So is a mood without an opposite in `moods.txt`: `~cozy` without a pair keeps only books that have it. `pages<N` and `pages>N` use the word count (300 words a page) when a book has no page count.

### Weights

Every book starts with a score of 1; each weight multiplies it.

| Weight | Rule | Default |
| --- | --- | --- |
| `loan-due` | on loan and due within the duration, or overdue | x3, 1m |
| `age` | time in the pile: `1 + 0.1` per year, up to the factor | up to x2 |
| `recent-author` | you finished a book by the same author within the duration | x0.5, 6m |
| `recent-abandon` | you abandoned this book within the duration | x0.3, 6m |
| `reread` | a reread whose last finished reading is older than the duration: last rating divided by 3 | 2y |
| `status` | `owned` x1, `loan` x1.5, `wanted` x0.5, `?` x1 | |

### Sequence rules

The queue is built one book at a time, taking the best candidate that satisfies every rule. When no candidate does, the last declared rule is dropped for the rest of the queue, and the output says so:

```text
$ tsdku next --recipe clear-the-pile --seed demo
recipe: clear-the-pile (drawn), seed: demo
1. kokoro  Natsume Soseki | Kokoro, 248p  score 1
2. meditations  Marcus Aurelius | Meditations, 254p  score 1.3474 (age x1.3474)
3. pratchett-good  Pratchett & Gaiman | Good Omens, 412p  score 1.0159 (age x1.0159)
dropped at position 3: sequence: alternate language
```

### Random draws

`mode: drawn` proposes a different queue each time, favoring higher scores. The seed is printed; pass it back with `--seed` to get the same draw again.

### Built-in recipes

- `default`: `mode: weighted`, `rereads: exclude`, weights `loan-due`, `recent-author`, `recent-abandon`, `status`. Used when you give no `--recipe`.
- `list`: `mode: ordered`, `order: list ID`, used by `--list ID` without `--recipe`.

## 8. Thematic lists

A thematic list is a hand-picked, ordered set of books with a title, for example "Wolves and men: history, ethology, myth". Unlike a tag or a recipe, it is curated: it changes only when you change it.

```powershell
tsdku list new wolves "Wolves and men" --note "history, ethology, myth"
tsdku list add wolves lupi-tempo lupi-uomini lefthand
tsdku list order wolves lupi-uomini      # moves it to the front; the others keep their order
tsdku list remove wolves lefthand
tsdku list rename wolves "Wolves"
tsdku list archive wolves
tsdku list reopen wolves
```

Start a list from a filter or a recipe, then curate it by hand. The result is a snapshot: books added later are not included automatically.

```text
$ tsdku list new scifi "Science fiction" --from "#scifi"
& 2026-12-02 [scifi] Science fiction
& 2026-12-02 scifi + dune lefthand guin-dispossesse
```

`--from` takes conditions as in a `filter:` line and orders the matches by year, then date added. `--from-recipe NAME` uses a recipe's filters and its order. Goodreads shelves imported as tags become lists this way.

See your lists and their progress:

```text
$ tsdku list
le-guin  Le Guin reading path  1 / 2

$ tsdku list show le-guin
le-guin: Le Guin reading path (open), 1 / 2 done
Earthsea first, then Hainish
1. earthsea  Le Guin | A Wizard of Earthsea  read, owned  finished 2024-04-20 *4.5
2. lefthand  Le Guin | The Left Hand of Darkness  available, loan  -
```

`tsdku list --all` includes archived lists. `list show` ends with the members you still have to obtain.

To share a list, or keep it in your notes, export it:

```powershell
tsdku list export le-guin                           # Markdown to the screen
tsdku list export le-guin --out le-guin.md          # to a file
tsdku list export le-guin --format csv --out le-guin.csv
```

```text
# Le Guin reading path

Earthsea first, then Hainish

1 / 2 read.

- [x] 1. **A Wizard of Earthsea**, Le Guin, 1968: read 2024-04-20, rated 4.5/5
- [ ] 2. **The Left Hand of Darkness**, Le Guin, 1969: to read, on loan from library
```

The Markdown is a checklist: it shows ticks on GitHub, in Obsidian and in most notes apps. The CSV has one row per book in list order, for a spreadsheet. Your file is not changed.

Read through a list with `tsdku next --list le-guin`: the first available, unread members in list order.

## 9. Statistics

```powershell
tsdku stats                  # everything
tsdku stats --year 2026      # one year
tsdku stats --month 2026-05  # one month
tsdku stats --review 2026    # year in review
```

Statistics always separate **books** (distinct works) from **readings** (a reread is a new reading, not a new book).

`tsdku stats` shows, per year, books and readings finished, pages, abandoned, average rating; then your monthly pace, the pile (how many books, how long they have waited, loans due and pauses ending in the next 30 days), the distribution by state, status, language and tag; then a monthly breakdown, the rating distribution, days to finish and pages per day, abandon rate and rereads per year, top authors, the age of the pile with its 10 oldest books, and the progress of your open lists.

`--year` and `--month` limit everything that depends on readings; the pile, lists and distributions always describe today.

`--review YYYY` gives the year in review: books and readings, pages, average rating, the first and last book, the longest and shortest, authors read for the first time, languages, the highest rated books (4.5 or more) and the lists you completed.

Pages are effective pages: a book with only a word count counts 300 words a page. When some finished books have a word count, `stats` also prints the words read.

`--json` returns chart-ready data.

### Goals

A goal is a number of books, or of pages, to finish in a year:

```powershell
tsdku goal 2027 52        # 52 books in 2027: writes "! DATE 2027 52"
tsdku goal 2027 15000p    # and 15000 pages
tsdku goal                # every goal with its progress
tsdku goal 2027           # one year
tsdku goal 2027 0         # no books goal any more (0p for pages)
```

```text
$ tsdku goal
goal 2026: 41 / 50 books (82%), 6 books behind pace, 2.3 books a week to reach it
```

Books are finished readings, so a reread counts (as in the Goodreads challenge); a caught-up reading of a work in progress does not. Pages are the effective pages of those books. The pace compares what you have done with a steady pace from 1 January to today. `tsdku stats` shows the goal of the year on its first lines (of `--year` when given), `stats --review` shows it too, and `stats --json` has it in `goal`.

## 10. Checking the file

```text
$ tsdku check
8 books, 1 list, 0 errors, 0 warnings
```

`check` reads `tsundoku.txt`, `recipes.txt` and `moods.txt` and lists every problem with its line number:

```text
line 42: error E_UNKNOWN_ID: unknown id "citimv" (did you mean "citinv"?)
recipes.txt: line 3: error E_RECIPE_DIRECTIVE: unknown directive "color:"
```

Errors mean the line is ignored; warnings are informational (for example, a loan past its due date). Exit code 0 without errors, 1 with at least one. Run it after editing the file by hand. The meaning of every code is in [NOTATION.md](NOTATION.md#10-diagnostics).

## 11. Importing books

Three importers add books in bulk: a Goodreads export, any CSV table, and a folder of ebook files. All of them append a block that starts with a `; import ... DATE` comment, never change existing lines, and skip books already in the file: same ISBN, then same ASIN, then same author and title. Running one twice adds nothing the second time. Without a terminal, writing needs `--yes`; `--dry-run` only previews.

### From Goodreads

Export your library from Goodreads (My Books, Import and export, Export library), then:

```powershell
tsdku import goodreads goodreads_library_export.csv --dry-run   # preview only
tsdku import goodreads goodreads_library_export.csv             # asks before writing
```

The import appends a block that starts with `; import goodreads DATE`. It never changes existing lines, and books already in the file (same ISBN, or same author and title) are not added again: only readings the file does not have yet are added. Running it twice adds nothing the second time.

What it does with each exclusive shelf:

| Shelf | Result |
| --- | --- |
| `read` | the book and a finished reading (with your rating and review) |
| `to-read`, `tbr` | the book |
| `someday` | the book, with `#someday` |
| `currently-reading` | the book, started today |
| `gave-up-on`, `not-finished` | the book, started and abandoned |
| `wishlist` | the book, `wanted` |
| `reference`, `bundle` | skipped |
| any other | the book, with a warning |

Map your own shelves with a JSON file:

```powershell
tsdku import goodreads export.csv --shelves shelves.json
```

```json
{ "on-hold": "to-read", "dnf": "abandoned", "manuals": "skip" }
```

Actions: `read`, `to-read`, `someday`, `skip`, `abandoned`, `wishlist`, `currently-reading`.

Good to know:

- Other shelves become tags.
- The language comes from the title ("(Italian Edition)") or from the ISBN prefix (`97888` Italian, `9780` and `9781` English); books without either have no language. Fill it later with `enrich`.
- Goodreads does not export loans, characters or co-authors; set them with `tsdku set`.
- `Binding` gives the format: Kindle and other ebook editions `format:ebook`, audio editions `format:audio`, paperbacks and hardcovers `format:paper`; an empty or unknown binding gives none.
- Without a terminal, writing needs `--yes`.
- A title that ends with `(Series Name, #N)` or `(Series Name #N)` becomes a `series:` token, and the series part is removed from the title. Titles with `Vol. N` or `Volume N` are listed as doubtful with the proposed series; `--series-from-volume` applies them. For books imported before, use `tsdku series detect`.

### From a CSV table

Any table with a header row works, for example a Kindle library exported by a script, or a list kept in a spreadsheet:

```text
ASIN,Title,Authors,PurchaseDate
B000FBJCJQ,The Left Hand of Darkness,Ursula K. Le Guin,2021-03-14
```

```text
$ tsdku import csv kindle.csv --format ebook --dry-run
Preview:
  ; import csv 2026-12-03
  + 2021-03-14 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned format:ebook asin:B000FBJCJQ

rows: 1, added: 1, merged: 0, skipped: 0, doubtful: 0, lines: 1
```

Columns are found by their header, in any case and any order:

| Field | Headers |
| --- | --- |
| title (required) | `title` |
| author (required) | `author`, `authors`; several authors separated by `;` or ` & ` |
| ISBN | `isbn`, `isbn13`, `isbn10` |
| ASIN | `asin` |
| date added | `date`, `added`, `date added`, `purchase date`, `purchasedate`, `acquired`; `2021-03-14`, `2021/03/14` or a date and time |
| pages | `pages`, `page count` |
| language | `language`, `lang`; `it`, `it-IT` and `ita` all give `it` |
| format | `format`, `binding`; read as the Goodreads binding |
| status | `status`: `owned`, `wanted` or `?` |
| tags | `tags`, `shelves`; separated by `,` or `;` |

Other columns are ignored and listed in a warning. For headers with other names, give a map, inline or in a file:

```powershell
tsdku import csv mylist.csv --map '{"Nome": "title", "Autore": "author", "Pagine": "pages"}'
tsdku import csv mylist.csv --map map.json
```

`--format` and `--status` set the value for rows that have none: by default no format, and `owned`. Rows without a title or an author are skipped and listed; values that cannot be read (a bad ISBN, an unknown language) are left out and listed as doubtful. A title ending with `(Series, #N)` becomes a `series:` token.

### From an ebook folder

`import folder` reads the metadata inside your ebook files where they are. Nothing is copied, moved or changed: the folder stays your archive, and `tsundoku.txt` only records the books.

```text
$ tsdku import folder Ebooks --dry-run
new: + 2026-12-03 [vale-glass] Mira Vale | The Glass Orchard | it series:orchard-cycle/2 owned format:ebook
     from Mira Vale - The Glass Orchard.epub
new: + 2026-12-03 [ott-field] Ben Ott | Field Notes | 48p owned format:ebook
     from field-notes.pdf
new: + 2026-12-03 [stone-heavy] Rex Stone | Heavy Going | en owned format:ebook asin:B0ABCDEFGH
     from heavy.azw3
doubtful: + 2026-12-03 [moro-unfinished] Lia Moro | Unfinished Song | 230p owned format:ebook (title and author from the file name)
     from Lia Moro - Unfinished Song.pdf
not readable: B0ZZZZZZZZ_EBOK\B0ZZZZZZZZ_EBOK.azw (KFX format: headers not readable; no title); add it by hand with asin:B0ZZZZZZZZ
files: 5, new: 3, doubtful: 1, already in the file: 0, not readable: 1
doubtful books are not written: check them, then use --include-doubtful
```

What is read:

| Files | From |
| --- | --- |
| `.epub` | the package metadata: title, authors, language, ISBN, series (EPUB 3 collections and Calibre series) |
| `.pdf` | the document properties (or its XMP metadata): title, author, language; and the exact page count |
| `.mobi`, `.azw`, `.azw3` | the MOBI and EXTH headers: title, author, ISBN, ASIN, language |
| any of these | the file name, when the metadata has no title: `Author - Title.pdf`, or `Title - Author.pdf` (see below) |

File names are read with a few common habits in mind:

- a leading group such as `(Dragon Saga 2) Author - Title.epub` gives the series `dragon-saga/2`; a group without a number, like `(Ebook - Ita)`, is dropped;
- trailing groups with a year, `(2008)` or `(publisher - 2008)`, and trailing tags in square brackets, `[XYZ]`, are dropped;
- in names with spaces, `_` followed by a space stands for a colon (`Title_ Subtitle`), and runs of initials like `N_K_` become `N.K.`;
- names like `Title -- Author -- Year -- Publisher -- isbn13 ... -- ... .epub` give title, author and ISBN; `Title (Author) (z-lib.org).epub` gives title and author;
- an author written as `Unknown` (or its Italian, French, Spanish, German or Russian equivalent) counts as no author.

A leading tag in square brackets, `[ebook - ita] Author - Title.epub`, is dropped as well.

An EPUB cut short (for example by an interrupted download) has no ZIP directory at its end; its first entries, where the metadata usually is, are still read, and the book carries the note "damaged file (cut short)". Files that hold only zero bytes, or that a text conversion has mangled, are reported as damaged too. You may want to download them again. An ISBN made of one repeated digit, such as `0000000000000`, is a placeholder and is ignored.

DRM is never touched: only headers and metadata that are not encrypted are read.

Only the parts of a file that hold the metadata are read: the directory and package document of an EPUB, the first record of a MOBI. A folder on a cloud drive (Google Drive, OneDrive) is not downloaded whole, and up to 8 files are read at a time, since most of the time goes into waiting for each file; PDFs are read whole. On a terminal a status line shows which file is being read. A file that cannot be read at all (a cloud placeholder that fails to download, a missing permission) is listed as not readable with the reason, and the run goes on.

A book is **new** when its title and author come from the file's own metadata, and **doubtful** when they come from the file name. Without `--yes`, the command asks book by book (`y`, `n`, or `q` to stop); `--yes` writes the new books without asking. Doubtful books are written only with `--include-doubtful`. Files you answer `n` to are remembered in the cache folder, and later runs do not ask about them again: `--forget-skipped` clears that list.

Every book gets `format:ebook` and `owned`, and the import date as its date. Options:

| Option | Effect |
| --- | --- |
| `--recursive` | also read every subfolder |
| `--status wanted` | another status: `owned`, `wanted` or `?` |
| `--date-from-mtime` | date each book with the file's modification date |
| `--count-words` | count the words of EPUB books and write them as `Nw` (Japanese and Chinese text count too); PDFs always get their page count |
| `--include-doubtful` | write doubtful books too |
| `--forget-skipped` | ask again about the files skipped before |

**Kindle for PC**: point the command at its content folder ("My Kindle Content"). The `B0XXXXXXXX_EBOK` folders inside it are always read, also without `--recursive`, and their name gives the ASIN. Newer Kindle downloads in the KFX format have no headers to read: they are listed as not readable, with the ASIN, so you can add them by hand (`tsdku add "Author | Title" format:ebook owned asin:B0...`). To import your whole Kindle library, downloaded or not, use the catalog instead (next section).

### From the Kindle library

Kindle for PC keeps a list of every book in your Amazon account, downloaded or not, in `KindleSyncMetadataCache.xml`. `import kindle` reads it:

```powershell
tsdku import kindle --dry-run
```

Without a path it looks where Kindle for PC keeps it: `%LOCALAPPDATA%\Amazon\Kindle\Cache\` for the version installed from Amazon's site, or `%LOCALAPPDATA%\Packages\AMZNKindle.AmazonKindleReadingApp_...\LocalState\Classic\Data\Cache\` for the Microsoft Store app. Kindle for PC refreshes the file when it syncs, so open it once first. If Kindle for PC is on another computer, copy the file and give its path:

```powershell
tsdku import kindle "D:\KindleSyncMetadataCache.xml" --dry-run
```

```text
Preview:
  ; import kindle 2026-12-04
  + 2021-03-14 [vale-glass] Mira Vale | The Glass Orchard | series:orchard-cycle/2 owned format:ebook asin:B0AAAAAAA1
  + 2022-07-01 [hale-sale] Owen Hale & Tess Gray | Sale & ferro | owned format:ebook asin:B0AAAAAAA2
  + 2025-01-05 [moss-quiet] R.T. Moss | Quiet Water | ? format:ebook asin:B0AAAAAAA3
  + 2015-02-02 [guin-left] Ursula K. Le Guin | The Left Hand of Darkness | owned format:ebook asin:B000FBJCJQ

rows: 6, added: 4, merged: 0, skipped: 2, doubtful: 1, lines: 4
skipped: samples 1, personal documents 1
doubtful, record 3 (Quiet Water): origin KindleUnlimited: status ? (not bought)
```

- Each book gets its purchase date, `format:ebook` and its ASIN.
- Amazon's `(English Edition)` and `(Edizione italiana)` are removed from titles, and so are notes like `(Illustrated)`, publisher groups like `(Fanucci Editore)` or `(eNewton Classici)`, and publisher catalog numbers like `(La Gaja scienza Vol. 1052)` (any number of 100 or more).
- `(Series Book 2)`, `(Series, Libro 2)` and `Title - Series vol. 2` become a `series:` token. The same series written in slightly different ways (`The Sun Eater`, `Sun Eater`) gets one id.
- Books you bought are `owned` (`--status` changes that). Books you only have through Kindle Unlimited, Prime Reading or a loan get `?` and are listed as doubtful.
- Samples, personal documents and Kindle dictionaries are skipped.
- Books already in the file (same ASIN or ISBN, or same author and title) are not added again, so you can run the import again after buying more books.

## 12. Book metadata: lookup, add by ISBN, enrich

These commands ask Open Library and Google Books. They are the only ones that use the network, and every value they show says where it comes from.

### lookup

```powershell
tsdku lookup 9780441013593
tsdku lookup --title "The Left Hand of Darkness" --author "Ursula K. Le Guin"
tsdku lookup "Le città invisibili Calvino"
```

With an ISBN you get one record, merged from both sources, with the source of each field. With text you get up to 10 candidates, best first, with a link to each record.

### add --isbn and add --search

```powershell
tsdku add --isbn 9780441013593 owned
tsdku add --search "The Left Hand of Darkness" wanted
```

`--isbn` looks the book up and adds it with author, title, pages, language, year and ISBN, plus the tokens you give (yours win over the looked-up values). `--search` shows candidates and lets you pick one on a terminal.

### enrich

Fills in what is missing (ISBN, pages, year, language) for the books already in your file. It never changes a value you already have: it appends `@` lines with the missing fields only.

```powershell
tsdku enrich --dry-run                     # show what it would do
tsdku enrich --yes                         # write the safe matches, without questions
tsdku enrich                               # ask book by book
```

For each book with something missing:

1. with an ISBN, it looks the ISBN up;
2. without one, or when no source knows the ISBN, it searches by title and first author;
3. it accepts a search result only when it is a **strong match**: same title (ignoring series in parentheses, accents and punctuation) and same author surname;
4. it proposes one `@` line.

The outcome of each book:

| Outcome | Meaning |
| --- | --- |
| a proposal | an `@` line to write |
| `doubtful` | results, but no strong match; the top 3 are shown |
| `not found` | no results (the message says if a source failed) |
| `nothing new` | found, but without values for the missing fields |

On a terminal, `enrich` asks for each proposal (`y` yes, `n` no, `s` skip all proposals), and for each doubtful book lets you pick a candidate by number (`n` none, `s` skip all doubtful books). `--yes` writes strong matches only and never writes doubtful books.

A practical sequence:

```powershell
tsdku enrich --dry-run > enrich-preview.txt   # read it calmly
tsdku enrich --yes                            # write the safe ones
tsdku enrich                                  # answer s to the first proposal, then choose the doubtful ones
```

Rules worth knowing:

- The language is a property of the edition you own, so it is taken only from a record with an ISBN, never from a generic record of the work.
- ISBN, language and pages come together from the same edition.
- The year is the year of the work. When only an edition date is available, the output marks it as uncertain.

Limit the work:

```powershell
tsdku enrich --filter "author:Calvino" --only year,lang
```

`--filter` takes conditions as in a recipe `filter:` line; `--only` takes `isbn`, `pages`, `year`, `lang`.

### Network behavior

- Requests go one at a time, with a pause of 1 second between them (`--delay SECONDS`).
- Failed connections and server errors are retried 3 times, after 2, 5 and 10 seconds. Open Library can be slow; a line such as `retry 1/3 for openlibrary.org (UND_ERR_CONNECT_TIMEOUT)` is normal.
- Answers are cached on disk for 30 days, so a second run is fast and an interrupted `enrich` can simply be started again. `--no-cache` skips the cache. The cache is in `%LOCALAPPDATA%\tsundoku\cache` on Windows, `~/Library/Caches/tsundoku` on macOS, `~/.cache/tsundoku` on Linux.
- Without any working source, the command stops with a clear message and exit code 3.

Google Books needs an API key in practice: without one it usually answers `HTTP 429`. See [Settings](#13-settings).

## 13. Settings

```powershell
tsdku config                              # show settings and the file path
tsdku config set google-books-key         # asks for the key
tsdku config unset google-books-key
```

Settings are stored in `%APPDATA%\tsundoku\config.json` on Windows (`~/Library/Application Support/tsundoku` on macOS, `~/.config/tsundoku` on Linux), outside any repository. `config` shows whether the key is set without printing it.

To get a Google Books key: in the Google Cloud console, create a project, enable the **Books API**, create an **API key** and restrict it to the Books API. The free quota is enough for personal use.

The environment variable `GOOGLE_BOOKS_API_KEY`, when set, wins over the file.

## 14. Correcting and cleaning up

Books come from many places (Goodreads, Kindle, ebook folders, the phone), so the file collects typos and duplicates. These commands fix them with new lines: nothing written earlier is changed, except by `undo`, which removes the last lines.

### rename

```powershell
tsdku rename calvino-citta --title "Le città invisibili"
tsdku rename calvino-citta --author "Italo Calvino" --note "typo in the import"
```

Writes `% DATE id Author | Title`. Give `--author`, `--title` or both; what you leave out stays as it is. The id does not change.

### dupes

```powershell
tsdku dupes
tsdku dupes --likely
tsdku dupes --json
```

Lists groups of books that are probably the same work, with the reason: same ISBN, same ASIN, same author and title (exact), or a similar title by an author with the same surname (likely, for example `Dune` and `Dune: Deluxe Edition`). Titles with different numbers (`Vol. 1`, `Vol. 2`) are never similar. Each group ends with the commands to merge it or to mark it as different works. `--likely` shows only the groups with similar titles.

### merge

```powershell
tsdku merge dune dune-k
```

Shows both books and what the second brings (format, ASIN, tags, readings, lists), asks, then writes `< DATE dune dune-k`. From then on there is one book, `dune`: the readings of both count once, the lists hold `dune`, and `dune-k` still works in commands (they write `dune`). `--yes` skips the question. Which one to keep: the record with the better author and title; the other fills what it lacks.

A paperback and its ebook are the same work: merge them, and the book gets both formats.

### distinct

```powershell
tsdku distinct dune dune-messiah
```

Writes `@ DATE dune distinct:dune-messiah`: the two are different works, and `dupes` stops pairing them. `tsdku set dune -distinct:dune-messiah` takes it back.

### undo

```powershell
tsdku undo
tsdku undo 3
```

Shows the last line (or the last N lines that are not blank, comments included), asks, and removes them. To undo an import, count its lines and the `; import` line above them. `undo` refuses when the rest of the file would have errors it did not have (for example an earlier line naming a book added in a removed line); `--force` removes the lines anyway. `--yes` skips the question.

`tsdku` never commits: commit after `undo` as after any other change. A line already pushed is still in the history of your data repository.

## 15. Exporting

### Portable backups

From the data folder, create a new backup file. To move to the web app, use **On this device → Restore a backup**. To restore from either interface in the CLI, preview first and then choose a new folder.

```sh
tsdku backup --out winter-backup.json
tsdku restore winter-backup.json --dry-run
tsdku restore winter-backup.json --out restored
cd restored
tsdku check
```

The backup includes the exact UTF-8 text of `tsundoku.txt` and any `recipes.txt` and `moods.txt` present. Comments and original IDs survive. Use `--file`, `--recipes` and `--moods` for custom locations. Defaults are relative to the working directory. Explicitly named inputs must exist. Errors block writing. Both commands support `--json` for diagnostic counts and `--dry-run` for validation. Restore creates its destination under an existing parent and refuses any existing destination.

Keep the backup private. It contains readable notes and history. Connection details and browser preferences stay behind. The restored folder is independent of any GitHub repository.

### Reports

Use the portable backup above to restore a library. The following formats describe its derived state.

```powershell
tsdku export                                   # JSON to the screen
tsdku export --out tsundoku.json               # JSON to a file
tsdku export --format csv --out books.csv      # one row per book
tsdku export --format goodreads --out gr.csv   # for Goodreads or StoryGraph
```

The export is a copy; `tsundoku.txt` stays the source and is not changed.

- **json** holds everything the tools know about each book: readings with dates, ratings and notes, pauses, lists, moods, series names and goals.
- **csv** is a flat table, one row per book, for a spreadsheet: state, status, length, identifiers, series, tags, moods, lists, times read, last read and last rating.
- **goodreads** has the columns of a Goodreads export. Goodreads and StoryGraph both import it. A book you have finished at least once is on `read`, one you are reading on `currently-reading`, the others on `to-read`; removed books never finished are left out and listed. Ratings become whole stars, the series goes back into the title as `(Name, #N)`, tags become shelves. Notes, moods, lists and earlier readings are lost on the way: keep the JSON export for those.

## 16. Reference

### Commands

| Command | Section |
| --- | --- |
| `check` | [10](#10-checking-the-file) |
| `next`, `season DURATION`, `path` | [6](#6-what-to-read-next) |
| `add`, `set` | [4](#4-adding-and-updating-books) |
| `start`, `finish`, `abandon`, `pause`, `remove`, `back` | [5](#5-recording-your-reading) |
| `init [DIR]` | [2](#2-your-data-folder) |
| `series`, `series show ID`, `series detect`, `series name` | [6](#series) |
| `moods`, `moods book ID`, `moods try` | [6](#moods) |
| `list ...` | [8](#8-thematic-lists) |
| `stats`, `goal` | [9](#9-statistics) |
| `import goodreads FILE`, `import csv FILE`, `import folder PATH`, `import kindle [FILE]` | [11](#11-importing-books) |
| `lookup`, `add --isbn`, `add --search`, `enrich` | [12](#12-book-metadata-lookup-add-by-isbn-enrich) |
| `config` | [13](#13-settings) |
| `rename`, `dupes`, `merge`, `distinct`, `undo` | [14](#14-correcting-and-cleaning-up) |
| `export` | [15](#15-exporting) |

`tsdku --help` prints the full syntax.

### Global options

| Option | Default | Meaning |
| --- | --- | --- |
| `--file PATH` | `./tsundoku.txt` | the log |
| `--recipes PATH` | `./recipes.txt` | the recipes |
| `--moods PATH` | `./moods.txt` | the meaning of the mood words |
| `--as-of DATE` | today | reference date; also the date of written lines |
| `--date DATE` | `--as-of` | date of the written line only |
| `--json` | | machine-readable output |
| `--help` | | usage |
| `--version` | | the version of `tsdku` |

### Exit codes

| Code | Meaning |
| --- | --- |
| 0 | success |
| 1 | errors in the file (`check`), a line refused, something not found |
| 2 | wrong usage: unknown command or option, invalid value |
| 3 | no network: no metadata source could be reached |
| 4 | internal error (please report it) |

### Environment variables

| Variable | Effect |
| --- | --- |
| `GOOGLE_BOOKS_API_KEY` | Google Books key; wins over the config file |
| `TSDKU_CONFIG` | path of the config file |
| `TSDKU_CACHE_DIR` | folder of the metadata cache |

## 17. Troubleshooting

**`tsdku` is not recognized.** Run `pnpm setup` once and open a new terminal (restart VS Code if you use its terminal), then `pnpm add -g "link:..."` again. Meanwhile, `node path\to\tsundoku\packages\cli\dist\index.js` works.

**A filter with spaces is split into pieces** (`error: unexpected arguments: Bradley, author:Chatwin`). Windows PowerShell 5.1 drops double quotes inside single-quoted arguments. Use part of the name without spaces (`author:Bradley`), escape the inner quotes (`'author:\"Zimmer Bradley\"'`), or use PowerShell 7 (`pwsh`).

**`googlebooks: HTTP 429`.** No Google Books key in use: run `tsdku config set google-books-key`. If you set the environment variable, open a new terminal.

**`retry 1/3 for openlibrary.org`.** Open Library is slow to answer; the request is repeated. If every source fails, the command stops with exit code 3 and can be started again later.

**`file not found: ...\tsundoku.txt`.** Run the command inside your data folder, or pass `--file`.

**A line was refused** (`error: not written: ...`). The message names the problem: an unknown id (`did you mean ...?`), a book already being read, a book that is not in the list. Nothing was written.

**`check` reports errors after a hand edit.** Every message has a line number and a code; [NOTATION.md](NOTATION.md#10-diagnostics) explains each code. The rest of the file keeps working meanwhile.

**Something looks wrong in the derived state.** Remember that events are applied by date, not by position in the file, and that a pause ends by itself on its end date. `tsdku list show`, `tsdku stats` and `--json` outputs show what `tsdku` computed.
