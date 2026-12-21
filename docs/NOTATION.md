# The Tsundoku notation

Stable for Tsundoku 1.x. Existing reading logs need no migration. See the [compatibility policy](SPEC.md#17-compatibility-and-updates).

The Tsundoku notation is a plain-text, append-only format for a personal reading log: the books you might read (the pile), what you are reading, what you finished or abandoned, and curated reading lists. One file holds everything. Every line is an event; the current state of every book is obtained by replaying the events in date order.

This document describes the notation on its own, independently of any tool. A program that follows it can read and write the same files as the `tsdku` CLI and the Tsundoku app. The full product specification, including recipes and list generation, is in [SPEC.md](SPEC.md).

## Contents

1. [Principles](#1-principles)
2. [The file](#2-the-file)
3. [Line structure](#3-line-structure)
4. [Fields](#4-fields)
5. [Book events](#5-book-events)
6. [Attribute tokens](#6-attribute-tokens)
7. [Thematic lists](#7-thematic-lists)
8. [Series names and goals](#8-series-names-and-goals)
9. [Replay and derived state](#9-replay-and-derived-state)
10. [Diagnostics](#10-diagnostics)
11. [Canonical form](#11-canonical-form)
12. [Grammar](#12-grammar)
13. [Complete example](#13-complete-example)
14. [Notes for implementers](#14-notes-for-implementers)

## 1. Principles

1. **One text file is the source of truth.** No database, no hidden state. Anything a tool shows can be recomputed from the file.
2. **Append-only.** Every action adds one line. Editing an existing line by hand is allowed, but it is not the normal flow.
3. **Dates order events, not positions.** Lines may be out of order (for example after merging two copies); the derived state does not change.
4. **Incomplete data is allowed.** A missing page count, language or date never makes a line invalid.
5. **Human first.** The file is meant to be read and written in any text editor.

## 2. The file

- Name: `tsundoku.txt` by convention.
- Encoding: UTF-8. A byte order mark at the start is ignored.
- Line endings: LF or CRLF.
- Keywords and operators are fixed and in English. Titles, authors, notes and tags may be in any language and script.
- Merging: when the file is kept in git, `.gitattributes` should contain `tsundoku.txt merge=union`, so that lines appended on two machines are both kept. Because events are ordered by date, the order produced by the merge does not matter.

## 3. Line structure

Each line is trimmed of leading and trailing whitespace, then:

- an **empty line** is ignored;
- a line starting with **`;`** is a comment and is ignored (a `;` elsewhere in a line is ordinary text);
- any other line is an **event**: an operator, then the operator's fields.

The operator is the first word of the line, separated from the rest by whitespace.

| Operator | Event |
| --- | --- |
| `+` | add a book to the pile |
| `@` | update a book's attributes |
| `>` | start reading |
| `=` | finish reading |
| `x` | abandon a reading |
| `-` | remove from the pile, for a period (pause) or for good |
| `^` | put a finished or removed book back in the pile |
| `&` | thematic list event |
| `%` | correct author and title |
| `<` | merge two records of the same work |
| `/` | name a series (since 0.2.0) |
| `!` | set a reading goal (since 0.2.0) |
| `;` | comment |

### Segments

A line is divided into **segments** by a vertical bar with a space before it and a space or the end of the line after it: ` | `. A `|` without those spaces is ordinary text (`Kokoro|Il cuore` is one segment). Segments are trimmed; a segment may be empty.

The last segment of a line is always free text: a **note** on most lines, a reason on `x` and `-`. If a note itself contains ` | `, everything after the first note separator belongs to the note.

## 4. Fields

### Date

`YYYY-MM-DD`, a valid date of the Gregorian calendar (`2024-02-29` is valid, `2023-02-29` is not). Dates carry no time and no time zone. A date is required on every event except `+`, where it may be omitted: the book was added on an unknown date.

### Book id

Lowercase ASCII letters, digits and `-`, from 3 to 16 characters, starting with a letter or digit:

```text
^[a-z0-9][a-z0-9-]{2,15}$
```

Ids are unique among books. On `+` the id is written in square brackets (`[citinv]`); on every other line it is written bare (`citinv`).

### Derived id

A `+` line may omit the id. The id is then derived from the author and the title:

1. take the last word of the first author's name;
2. take the first word of the title that is not a stopword. Stopwords: `il lo la i gli le l un uno una di del della the a an of`. Words are split on spaces and apostrophes, so `L'amica` gives `l` (a stopword) and `amica`;
3. fold both words to ASCII lowercase (accents removed, `ß` to `ss`, `æ` to `ae`, `ø` to `o`, `œ` to `oe`, `ł` to `l`), drop every character outside `[a-z0-9]`, join them with `-`, and cut the result to 16 characters (a trailing `-` is dropped).

| Author and title | Derived id |
| --- | --- |
| `Calvino \| Le città invisibili` | `calvino-citta` |
| `Pratchett & Gaiman \| Good Omens` | `pratchett-good` |
| `Elena Ferrante \| L'amica geniale` | `ferrante-amica` |
| `Ursula K. Le Guin \| The Dispossessed` | `guin-dispossesse` |

If the derived id is not a valid id (for example, a title written only in a non-Latin script), the line is an error and the book needs an explicit id. If it collides with another id, the line is an error too; write an explicit id.

### List id

Same pattern as a book id. List ids live in their own namespace: a list and a book may share an id. A list id is always explicit, never derived.

### Author

Free text. Several authors are separated by ` & ` (space, ampersand, space). An author may not contain ` | `.

### Title

Free text, any character except the sequence ` | `.

### Rating

`*` followed by a number from 1 to 5 with at most two decimals:

```text
^\*([1-4](\.\d{1,2})?|5(\.0{1,2})?)$
```

Valid: `*4`, `*3.5`, `*3.25`, `*5.0`. Invalid: `*0`, `*5.5`, `*3.125`.

### Duration

An integer followed by a unit: `d` days, `w` weeks, `m` calendar months, `y` years. Examples: `10d`, `2w`, `3m`, `1y`. Adding months keeps the day of the month when it exists and otherwise uses the last day of the month (`2026-01-31` plus `1m` is `2026-02-28`).

## 5. Book events

### `+` add a book

```text
+ [DATE] [[id]] Author | Title [| tokens] [| note]
```

The first segment holds the operator, the optional date, the optional id and the author. The second segment is the title. The third segment, if present, holds attribute tokens; the fourth and any later ones are the note. To write a note without tokens, leave the third segment empty:

```text
+ 2026-12-02 Calvino | Le città invisibili | | a gift from Anna
```

A new book starts in the state `available` with status `?` (unknown) unless its tokens say otherwise.

### `@` update attributes

```text
@ DATE id tokens... [| note]
```

At least one token. Only the attributes named by the tokens change; everything else is kept. `@` is accepted in any state.

### `>` start reading

```text
> DATE id [| note]
```

### `=` finish reading

```text
= DATE id [caught-up] [*rating] [| note]
```

If the book has an open reading, `=` closes it. Otherwise it records a finished reading with an unknown start date (useful for books read before you kept the log).

With `caught-up`, the reader has reached the last published part of a work in progress and is waiting for more: the open reading closes with outcome `caught-up` and the book goes to the state `waiting` (see [Replay](#8-replay-and-derived-state)). `caught-up` needs an open reading. `caught-up` and the rating may appear in either order; canonical form puts `caught-up` first.

### `x` abandon a reading

```text
x DATE id [| reason]
```

### `-` remove from the pile

```text
- DATE id [pause:DURATION] [| reason]
```

With `pause:DURATION` the book is paused until `DATE + DURATION` and comes back to the pile on that date by itself, without a new line. A book being read can be paused too: its reading stays open, and on the end date it is being read again (see Transitions). Without a duration it is removed until a `^` line. The only token allowed on a `-` line is `pause:`.

### `^` put back

```text
^ DATE id [| reason]
```

Brings back a finished book (a reread you decided on) or a removed one.

### `%` correct author and title

```text
% DATE id Author | Title [| note]
% DATE id | Title
% DATE id Author
```

Replaces the author (several separated by ` & `) and the title. An empty author or title keeps the current one; a note without a new title is written `% DATE id Author | | note`. The id never changes, also when it was derived from the old author and title. Applied in date order with the other events.

### `<` merge two records

```text
< DATE keep drop [| note]
```

`drop` is the same work as `keep`: from then on there is one book, `keep`. A merge does not depend on its date or its position in the file, so the result is the same after lines are reordered by a git merge:

- every line naming `drop`, before or after the merge, counts for `keep`, and new lines may still name `drop`;
- the `+` line of `drop` fills the values `keep` lacks (pages, words, language, year, series, ISBN, ASIN, cover, URL, status when `keep` has `?`) and adds its tags, moods and formats; `keep`'s own values win; the date added is the earlier one;
- two events that become identical (same operator and date, same rating, `caught-up` and pause) count once;
- in lists, `drop` becomes `keep`, without duplicates;
- chains are allowed: `< D a b` and `< D b c` make one book `a`.

## 6. Attribute tokens

Tokens appear in the third segment of `+` lines and after the id on `@` lines, separated by spaces, in any order. The kind of a token is recognized by its shape.

| Token | Example | Meaning |
| --- | --- | --- |
| Pages | `164p` | page count: digits followed by `p` |
| Words | `120000w` | length in words: digits followed by `w` |
| Language | `it`, `en` | ISO 639-1 code: exactly two lowercase letters |
| Year | `year:1969` | year of first publication of the work; may be negative |
| Series | `series:sao/7`, `series:sao/7.5` | volume 7 of series `sao`; the number may have up to two decimals for side volumes. The series id follows the book id pattern |
| Work in progress | `wip` | the work is still being published by its author |
| Status | `owned`, `wanted`, `?` | availability; see below |
| Loan | `loan:library` | the book is on loan; free source after `loan:` |
| Acquisition route | `via:library` | how you plan to get a `wanted` book; free value |
| Due date | `due:2027-01-15` | due date of the current loan; an invalid date makes the line an error |
| ISBN | `isbn:9788804668237` | ISBN-10 or ISBN-13; hyphens and spaces are ignored, `x` becomes `X` |
| ASIN | `asin:B000FBJCJQ` | Amazon identifier, kept as written |
| Source URL | `url:https://archiveofourown.org/works/123` | link to the work on the web; `http` or `https` |
| Format | `format:ebook` | format of your copy: `paper`, `ebook` or `audio`; several on one line form a set |
| Distinct | `distinct:dune2` | this book and `dune2` are different works, even if they look alike |
| Cover | `cover:https://example.org/c.jpg` | manual cover image; `https` only |
| Tag | `#essay` | free tag: `#` followed by letters, digits, `_` or `-` in any script |
| Mood | `~light`, `~cozy`, `~slow-burn` | how the book feels to read: `~` followed by lowercase letters (any script), digits and `-`, starting with a letter or digit |
| Tag removal | `-#essay` | only on `@` |
| Mood removal | `-~dense` | only on `@`; also suppresses the mood (see below) |
| Cover removal | `-cover` | only on `@` |
| Format removal | `-format` | only on `@` |
| Series removal | `-series` | only on `@` |
| URL removal | `-url` | only on `@` |
| WIP removal | `-wip` | only on `@`: the author completed the work |
| Distinct removal | `-distinct:dune2` | only on `@` |

**Status** has exactly one value: `owned`, `wanted`, `loan` (written `loan:SOURCE`) or `?` (unknown). A status token replaces the previous status. Leaving `wanted` clears `via:`; leaving `loan` clears the loan source and `due:`.

**Moods** are free words: a book may have any number of them. They say how a book reads, while tags say what it is. Their meaning lives in an optional `moods.txt` file next to `tsundoku.txt`, which a reader of this notation may ignore:

- **Pairs of opposites** (`pair: cozy tense`): setting one side removes the other. Without `moods.txt` the pairs are `light` / `dense` and `escape` / `reflective`.
- **Implication rules** (`#philosophy => ~reflective ~dense`): books matching the conditions get these moods as well. A mood set on the book by hand always wins over an implied opposite, and two implied opposites cancel out.
- **Presets**: named combinations used when asking for a reading list.

`-~word` on `@` removes a mood set by hand and also **suppresses** it, so that no implication rule can give it back to that book. A later `~word` on the same book lifts the suppression.

`~short`, `~long`, `~familiar` and `~new` are reserved: tools compute them from the book's length and your history. They produce a warning and are ignored.

The format of `moods.txt` is in [SPEC.md, section 11](SPEC.md#11-moods).

**Tags** accumulate: `@ ... #new` adds a tag, `@ ... -#old` removes one.

**Formats** are a set: the `format:` tokens of one line replace the previous set (`@ ... format:paper format:ebook` for a book owned in both), `-format` clears it. Written in the order `paper`, `ebook`, `audio`. Any other value after `format:` makes an unknown token.

**Distinct** marks two books as different works, so that tools looking for duplicates leave them apart. It holds both ways, written on either book. An unknown id after `distinct:` is kept and ignored.

**Series**: a book belongs to at most one series; a new `series:` token replaces the old one. Series ids live in their own namespace, separate from book ids and list ids. Two books with the same series id and number produce a warning on the second `+` or `@`; both are kept. A malformed `series:` token is an unknown token.

**Effective length**: tools that use page counts (for example to estimate reading time) use the pages when given, otherwise `ceil(words / 300)` when the word count is given, otherwise nothing.

**Unknown tokens** (anything that matches no shape above, including removal tokens on a `+` line) produce a warning and are kept on the book as raw text, so that a later version of the notation can interpret them.

## 7. Thematic lists

A thematic list is a curated, ordered set of books with a title and an optional note. It is not a query: you decide which books belong to it and in what order. A book may belong to several lists, and a list may hold books you do not own yet.

The operator is `&`, followed by a date and a list id. The first token after the list id is a sub-operator.

| Form | Meaning |
| --- | --- |
| `& DATE [list-id] Title [\| note]` | create a list |
| `& DATE list-id + id...` | append books at the end, in the given order |
| `& DATE list-id - id...` | remove books |
| `& DATE list-id = id...` | set the order |
| `& DATE list-id @ Title [\| note]` | change the title, and the note if one is given |
| `& DATE list-id x [\| note]` | archive the list |
| `& DATE list-id ^ [\| note]` | reopen an archived list |

Member operations (`+`, `-`, `=`) take one or more book ids separated by spaces, and an optional note.

Semantics:

- `+` appends each id; an id already in the list is skipped with a warning.
- `-` removes each id; an id not in the list is skipped with a warning.
- `=` moves the listed ids to the front, in the given order. Members not listed keep their relative order and follow them, so a partial `=` never drops a book. A listed id that is not a member is skipped with a warning and is not added.
- `@` replaces the title, and replaces the note only when a note is given.
- `x` archives an open list; `^` reopens an archived list. The opposite case is a warning and the line is ignored.
- Member operations on an archived list still apply, with a warning.
- A book that leaves the pile stays in its lists.

Example:

```text
& 2026-12-02 [wolves] Wolves and men | history, ethology, myth
& 2026-12-02 wolves + lupi-tempo lupi-uomini lefthand
& 2026-12-03 wolves - lefthand
& 2026-12-04 wolves = lupi-uomini
& 2026-12-20 wolves x | enough wolves for now
```

## 8. Series names and goals

These two operators were added in version 0.2.0. A reader of version 0.1.0 reports them as `E_SYNTAX`.

### `/` name a series

```text
/ DATE series-id Name [| note]
```

Gives the series `series-id` (the id of `series:ID/N` tokens) a display name. The name is free text up to the first ` | `.

```text
/ 2026-12-07 sao Sword Art Online
/ 2026-12-07 expanse The Expanse | from the Goodreads titles
```

The last `/` line of a series, in replay order, gives its name. A name for a series that no book belongs to at the end of replay is kept, with warning `W_UNKNOWN_SERIES`. Importers write a `/` line for each new series they create.

### `!` set a reading goal

```text
! DATE YEAR N [| note]
! DATE YEAR Np [| note]
```

A goal of `N` books, or `N` pages with the suffix `p`, for the calendar year `YEAR` (four digits). A year has at most one books goal and one pages goal; a later line replaces the goal of the same kind, and `0` removes it.

```text
! 2026-12-07 2027 52
! 2026-12-07 2027 15000p
! 2027-06-01 2027 0p | no pages goal after all
```

Progress counts the finished readings with an end date in the year, rereads included and caught-up readings excluded, and the effective pages of their books.

## 9. Replay and derived state

### Order

1. Read every line and remember its line number.
2. Build the table of book ids from all `+` lines and the table of list ids from all list create lines, before applying anything. An event may therefore refer to a book whose `+` line comes later in the file.
3. Sort the remaining events by date, then by line number.
4. Apply them in that order.

A `+` line without a date counts as earlier than any dated event. The attributes on `+` lines are the starting values of each book; `@` lines are applied over them in date order.

If two `+` lines declare the same id, the first one in the file wins; ids written explicitly are registered before derived ids, so a derived id that collides with an explicit one is the line in error. The same rule (first in the file wins) applies to list create lines.

### Book states

| State | In the pile | Entered by |
| --- | --- | --- |
| `available` | yes | `+`, `^`, `x`, the end of a pause from the pile |
| `reading` | no | `>`, the end of a pause taken while reading |
| `read` | no | `=` |
| `paused` | no, until the end date | `-` with `pause:` |
| `waiting` | no | `=` with `caught-up` |
| `removed` | no | `-` without a duration |

### Transitions

| Event | Allowed from | Effect | Otherwise |
| --- | --- | --- | --- |
| `>` | any state except `reading` | opens a reading; from `read` it is a reread | warning, line ignored |
| `=` | any state | closes the open reading as finished, or records a finished reading with unknown start | |
| `=` with `caught-up` | `reading`, or paused while reading | closes the open reading with outcome `caught-up`; `waiting` | error, line ignored |
| `x` | `reading`, or paused while reading | closes the open reading as abandoned; back to `available` | warning, line ignored |
| `-` with `pause:` | `available`, `paused`, `waiting`, `reading` | `paused` until date plus duration; a new pause replaces the end date; from `reading` the reading stays open | error, line ignored |
| `-` without duration | `available`, `paused`, `waiting`, with no open reading | `removed` | error, line ignored |
| `^` | `read`, `removed` | `available` | warning, line ignored |
| `@` | any state | updates attributes; `-wip` on a `waiting` book makes it `available` | |

Several books may be `reading` at the same time.

A `>` on a `waiting` book is a continuation of the work, not a reread. A caught-up reading is not a finished reading: the first `=` without `caught-up` is the first finished reading of the book.

A **pause while reading** keeps the reading open: when the pause ends the book is `reading` again; a `>` before then resumes the same reading (it is not a new one); `=` and `x` close it. The reading records its pauses, and paused days are not counted as reading time.

A pause ends on its own: when an event is applied, a pause whose end date is on or before that event's date is over; at the end of the replay, a pause whose end date is on or before the **reference date** is over. The reference date is the day the state is computed for, normally today.

### What a book carries

- author (one or more), title, date added (or unknown);
- the attributes from the tokens: pages, words, language, year, series and volume, work in progress, status with loan source, acquisition route and due date, format, ISBN, ASIN, source URL, cover, tags, moods and suppressed moods, unknown tokens;
- the state, and the pause end date when paused;
- the **readings**, each with a start date (unknown for an `=` without `>`), an end date (none while open), an outcome (`open`, `finished`, `abandoned`, `caught-up`), the rating of the `=` line, a note (the note of the closing line, or else the note of the `>` line), and the pauses taken while reading;
- every note, with its date and line;
- the lists it belongs to.

A book is a **reread candidate** when it is `available` and has at least one finished reading.

### List progress

For each list: **done** are members with at least one finished reading, at any date; **reading** are members in state `reading` or `waiting`; **to read** are the others, grouped by status, so you see what you still have to obtain. Progress is written `done / total`.

## 10. Diagnostics

A reader never stops at a bad line: it reports a diagnostic with the line number and continues. An error means the line is ignored; a warning means the line is applied, partly applied, or ignored as described.

| Code | Level | Case |
| --- | --- | --- |
| `E_SYNTAX` | error | the line matches no form: unknown operator, missing title, bad id, unexpected text, unknown list sub-operator, list member operation without ids |
| `E_DATE` | error | invalid date (event date, `+` date or `due:`) |
| `E_RATING` | error | rating malformed or out of range |
| `E_UNKNOWN_ID` | error | the line names a book id with no `+`; on a list line, the whole line is ignored |
| `E_DUPLICATE_ID` | error | second `+` with the same id, or a derived id that collides |
| `E_INVALID_TRANSITION` | error | `-` on a book that is `reading`, `read` or `removed`; `=` with `caught-up` on a book that is not `reading` |
| `E_UNKNOWN_LIST` | error | list event for a list with no create line |
| `E_DUPLICATE_LIST` | error | second create line with the same list id |
| `E_MERGE_SELF` | error | `<` of a book into itself, also through earlier merges (a cycle) |
| `W_ALREADY_READING` | warning | `>` on a book already being read; ignored |
| `W_NO_OPEN_READING` | warning | `x` without an open reading; ignored |
| `W_NOOP` | warning | `^` on a book that is not `read` or `removed`; `x` on an archived list or `^` on an open list; ignored |
| `W_UNKNOWN_TOKEN` | warning | unrecognized token; kept as raw text |
| `W_LOAN_OVERDUE` | warning | the due date of a current loan is before the reference date and the book is not `read`; reported on the line that set the due date |
| `W_LIST_DUPLICATE` | warning | `&... +` with a book already in the list; that id is skipped |
| `W_LIST_NOT_MEMBER` | warning | `&... -` or `&... =` with a book not in the list; that id is skipped |
| `W_LIST_ARCHIVED` | warning | member operation on an archived list; applied |
| `W_SERIES_DUPLICATE` | warning | a second book with the same series id and number; applied |
| `W_CAUGHT_UP_NOT_WIP` | warning | `caught-up` on a book without `wip`; applied |
| `W_MERGE_REPEATED` | warning | `<` whose `drop` was already merged into a book; ignored |
| `W_UNKNOWN_SERIES` | warning | `/` names a series that no book belongs to; the name is kept |
| `W_RESERVED_MOOD` | warning | `~short`, `~long`, `~familiar` or `~new` (and their removals): derived terms, not moods; the token is ignored |

Diagnostics are reported as:

```text
line 42: error E_UNKNOWN_ID: unknown id "citimv" (did you mean "citinv"?)
```

The suggestion names the closest existing id when its edit distance is 2 or less. Codes are stable; messages may change.

## 11. Canonical form

Hand-written lines may use any of the forms above. Tools that write lines use one canonical form, so that files stay uniform:

- `+ DATE [id] Author | Title | tokens | note`, with the id always written, and tokens in this order: pages, words, language, year, `series:`, `wip`, status (or `loan:`), `via:`, `due:`, `format:`, `isbn:`, `asin:`, `url:`, `cover:`, tags, moods, then removals (`-#`, `-~`, `-cover`, `-format`, `-series`, `-wip`, `-url`) and unknown tokens. Empty trailing segments are omitted; an empty token segment before a note is written `| |`.
- `OP DATE id tokens | note` for the other book events; ratings without trailing zeros (`*4`, `*3.5`).
- `% DATE id Author | Title | note`, leaving out what does not change, and `< DATE keep drop | note`.
- `& DATE [list-id] Title | note` and `& DATE list-id SUBOP ids | note` for lists.
- `/ DATE series-id Name | note` and `! DATE YEAR N | note` (`Np` for pages).

Reading a canonical line and writing it again gives the same line.

## 12. Grammar

An informal grammar. `SP` is one or more spaces, `SEP` is the segment separator ` | `, `[ ]` is optional, `{ }` is repetition.

```text
file        = { line NEWLINE } [ line ]
line        = blank | comment | event
comment     = ";" { any }
event       = add | update | start | finish | abandon | remove | back | correct | merge | list | name | goal

add         = "+" [ SP date ] [ SP "[" id "]" ] SP authors SEP title [ SEP [ tokens ] [ SEP note ] ]
update      = "@" SP date SP id SP tokens [ SEP note ]
start       = ">" SP date SP id [ SEP note ]
finish      = "=" SP date SP id [ SP "caught-up" ] [ SP rating ] [ SEP note ]
abandon     = "x" SP date SP id [ SEP note ]
remove      = "-" SP date SP id [ SP "pause:" duration ] [ SEP note ]
back        = "^" SP date SP id [ SEP note ]
correct     = "%" SP date SP id [ SP authors ] [ SEP [ title ] [ SEP note ] ]
merge       = "<" SP date SP id SP id [ SEP note ]
name        = "/" SP date SP id SP text [ SEP note ]
goal        = "!" SP date SP DIGIT DIGIT DIGIT DIGIT SP DIGIT { DIGIT } [ "p" ] [ SEP note ]

list        = "&" SP date SP ( create | members | rename | status )
create      = "[" id "]" SP text [ SEP note ]
members     = id SP ( "+" | "-" | "=" ) SP id { SP id } [ SEP note ]
rename      = id SP "@" SP text [ SEP note ]
status      = id SP ( "x" | "^" ) [ SEP note ]

authors     = author { " & " author }
tokens      = token { SP token }
date        = DIGIT DIGIT DIGIT DIGIT "-" DIGIT DIGIT "-" DIGIT DIGIT
id          = ( LOWER | DIGIT ) 2*15( LOWER | DIGIT | "-" )
rating      = "*" ( "1".."4" [ "." DIGIT [ DIGIT ] ] | "5" [ "." "0" [ "0" ] ] )
duration    = DIGIT { DIGIT } ( "d" | "w" | "m" | "y" )
```

## 13. Complete example

```text
; pile
+ 2025-01-10 [citinv] Calvino | Le città invisibili | 164p it year:1972 owned isbn:9788804668237 #fiction ~light ~reflective
+ 2026-11-02 [braudel] Braudel | Il Mediterraneo | 1200p it wanted via:buy #history ~dense
+ 2026-11-15 [lefthand] Le Guin | The Left Hand of Darkness | 320p en year:1969 wanted via:library #scifi
+ [kokoro] Natsume Soseki | Kokoro | 248p it year:1914 owned #fiction
+ 2026-10-05 Pratchett & Gaiman | Good Omens | 412p en owned #fantasy ~light ~escape | a gift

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

; lists
& 2026-12-01 [le-guin] Le Guin reading path | Earthsea first, then Hainish
& 2026-12-01 le-guin + lefthand
```

Replayed on 2026-12-02:

- `citinv` is `read`, with two finished readings (`*4`, then `*4.5`); the `^` line is out of order in the file but is applied by date.
- `braudel` is `owned` (the `@` cleared `via:buy`), was abandoned once, and is `paused` until 2027-02-26.
- `lefthand` is `available`, on loan from `library`, due 2027-01-15 (the `@` cleared `via:library`).
- `kokoro` was added on an unknown date; `Good Omens` got the derived id `pratchett-good`.
- The list `le-guin` holds `lefthand`; progress `0 / 1`.

## 14. Notes for implementers

- **Never throw on input.** Report diagnostics and keep going; the rest of the file stays usable.
- **Keep what you do not understand.** Unknown tokens are preserved and reported, not dropped.
- **Do not rewrite the file.** Append new lines; a correction is a new `@` line, not an edit.
- **Use calendar dates.** Do the arithmetic on `YYYY-MM-DD` values; do not convert them to timestamps with a time zone.
- **Validate before appending.** A tool should refuse to append a line that would be an error or that would be ignored (for example `>` on a book already being read), and say why.
- **Reference implementation.** `@zeruhur/tsundoku-core` (`parse`, `derive`, `formatLine`) implements this document; its tests cover every operator, token, transition and diagnostic.
