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
