# Changelog

## Unreleased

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
