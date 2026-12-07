/**
 * Files written by `tsdku init` (SPEC 14.4). `{DATE}` is replaced with the
 * date of the run. Comments only: an empty data folder has no books.
 */
export const INIT_FILES: Record<string, string> = {
  'tsundoku.txt': `; Tsundoku reading log, created on {DATE}.
; One event per line, ordered by date when read. Lines are only ever appended.
;
;   + DATE [id] Author | Title | tokens | note    add a book
;   @ DATE id tokens                              change its attributes
;   > DATE id                                     start reading
;   = DATE id *4.5 | note                         finish, with a rating
;   x DATE id | reason                            abandon
;   - DATE id pause:3m                            pause (or remove, without pause:)
;   ^ DATE id                                     back in the pile
;   ! DATE 2027 52                                reading goal (books, or 15000p for pages)
;
; Tokens: 320p it year:1969 owned wanted loan:library due:2027-01-15 #tag ~mood
; Full notation: https://github.com/zeruhur/tsundoku/blob/main/docs/NOTATION.md

`,
  'recipes.txt': `; Recipes for reading lists: tsdku next --recipe NAME, tsdku season 3m --recipe NAME.
; Without this file the built-in "default" recipe is used.
; Reference: https://github.com/zeruhur/tsundoku/blob/main/docs/CLI.md

[from-the-pile]
mode: weighted
filter: owned
rereads: exclude
weight: age x2

[short-reads]
mode: weighted
filter: pages<250
`,
  'moods.txt': `; The meaning of mood words (~cozy, ~dense, ...). Any word works as a mood on a book;
; this file adds opposite pairs, implications from tags, and presets for --mood.
; Reference: https://github.com/zeruhur/tsundoku/blob/main/docs/CLI.md

pair: light dense
pair: escape reflective
pair: cozy tense
pair: fast slow

; Implications: tags feed moods. A manual mood on a book always wins.
; #philosophy => ~reflective ~dense
; #fantasy => ~escape

; Presets: named combinations for --mood
[cozy-evening]
prefer: ~light ~cozy short
avoid: ~dense ~tense
`,
  '.gitattributes': `tsundoku.txt merge=union
`,
};
