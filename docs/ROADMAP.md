# Tsundoku reading roadmap

Proposed on 2026-12-20 against the [0.3.0 changelog](../CHANGELOG.md). Version numbers indicate a suggested order. [SPEC.md](SPEC.md) remains authoritative for current behaviour.

**What could I read tonight that I already have and might have forgotten?** A reader should be able to answer that question on a phone, understand each suggestion and change their mind without editing their library. The same tools should help them plan a season or follow a subject across several books.

## Delivery order

| Target | Reader outcome | Depends on | Relative effort |
| --- | --- | --- | --- |
| 0.4.0 | Choose among three books and ask for alternatives | Existing generator and PWA | Medium |
| 0.5.0 | Resume a book or choose a new one from Today | 0.4 selection session | Medium to large |
| 0.6.0 | Build and save a reading path or season | 0.4 selection controls, existing lists | Large |
| 0.7.0 | Begin on a phone without a repository or file picker | Existing storage, writer and replay | Large |
| 0.8.0 | Rediscover books and tune suggestions | 0.4 explanations, 0.5 Today, field notes | Medium |
| 0.9.0 | Restore the same source files in the browser or CLI | Device storage, replay and export | Medium |
| 1.0.0 | Move a library between interfaces with confidence | Compatibility and recovery checks across all milestones | Large |
| 1.1.0 | Build and test a reusable reading recipe visually | Existing generator, device and GitHub storage | Medium |
| 1.2.0 | Keep the library in a cloud folder the reader already has, with no repository or token | A feasibility spike, existing writer, outbox and undo | Large |

Start the storage feasibility check alongside 0.4. Collect voluntary field notes from the first working selection session. Neither task needs to wait for the visual redesign.

## Design constraints

- Keep the plain text authoritative. A choice becomes a reading event only when the reader explicitly records it. Use existing list events for saved plans.
- Keep ranking, eligibility and calculations in the pure TypeScript core. Supply dates and seeds from the caller. Keep browser storage, rendering and network access outside the core.
- Preserve the CLI, existing recipes and reproducibility. Keep advanced controls accessible. Avoid a second recipe language.
- Let readers use the app offline with missing covers or metadata. Keep personal reading histories on the reader's chosen storage. Use synthetic fixtures in the repository.
- Leave social feeds, streaks, automated pressure to finish books, hosted recommendation services and desktop packaging outside this plan.

## 0.4.0 · Choose a book

Before 0.4.0 [Next](../apps/pwa/src/views/next.ts) showed scores and factors. The [engine](../packages/core/src/engine.ts) breaks weighted ties by acquisition date and ID. Repeating the same weighted query can keep returning the same books. An unseeded draw could change on a view refresh.

### Part 1 · Make the current result reliable

- [x] Keep a generated seed for the active draw. Reuse it across view refreshes and visits to book details. Respect a recipe's explicit seed. Clear session state on source change and invalidate stale candidates after writes.
- [x] Show Start failures next to the button in an accessible alert. Keep the candidate available for retry. Prevent duplicate writes while a request is pending and distinguish queued offline changes from failed writes.
- [x] Distinguish an empty pile, no eligible matches and exhausted session choices. Offer Add, review filters or reset session as appropriate. Surface relevant series constraints and warnings.
- [x] Remember the last valid recipe and season duration per source. Fall back to the default if a recipe disappears. Keep transient preferences separate from these defaults.

**Verify** with a seeded draw, a failed write, a queued write and a change of library. Opening a book and going back preserves the draw. Starting it removes it from subsequent eligible picks. A failed Start is readable without hover.

### Part 2 · Allow a change of mind

- [x] Model a session with the active query, seed, pinned IDs, dismissed IDs and current results. Reset it explicitly or when the source changes. Keep dismissals in memory.
- [x] Apply eligibility before ranking. Exclude dismissed IDs before filling slots. Revalidate pins and account for them when evaluating sequence rules and series order. Explain any invalidated pin. Preserve the existing generator output when session options are absent.
- [x] Implement the following actions in order. Ship the first three together. Add the remaining refinements once the basic flow works.

| Action | Behaviour |
| --- | --- |
| Not now | Replace just this book. Keep other valid candidates in place. |
| Keep this one | Pin or unpin a slot for the next refresh. |
| Give me another three | Dismiss unpinned suggestions and refill open slots. Show the actual replacement count when pins are present. |
| Something shorter | Prefer known lengths below the selected book's length. Offer a manual threshold if unknown. |
| More like this | Offer shared tags and effective moods as visible, removable preferences. |
| Something different | Downweight the current authors and shared tags for one round. Show what changed. |
| Surprise me | Run a one-off weighted draw with a fresh seed and the active eligibility filters. Keep the saved recipe intact. |

**Verify** with five eligible books. Show A, B and C. Pin B, dismiss A and replace it with D. Request another round. Only B and E remain. Reset restores the original weighted result. The entire exercise produces zero log lines. Repeat with a series, a reread quota, a fixed seed and fewer than three eligible books.

### Part 3 · Explain the choices

- [x] Put the books and mood shortcuts first. Move recipe, mood text, Prefer and Avoid into **Fine-tune suggestions**. Show active constraints even when collapsed.
- [x] Derive one short explanation from known facts and active factors. For example, “On your shelf since 2023” requires a known acquisition date and ownership. Use a neutral fallback for ties or missing data.
- [x] Keep score, factors, seed, dropped rules and warnings under **Why this?** Identify a random draw as such. Avoid attributing a result to an inactive factor.

**Verify** with missing dates, no mood presets, conflicting preferences and an ordered recipe. Compare the explanation with the actual core result. Confirm that advanced controls remain usable by keyboard.

## 0.5.0 · Today and navigation

- [x] Combine the active books from [Reading](../apps/pwa/src/views/reading.ts) and the three suggestions on Today. Put the current read first when present. Collapse paused and waiting titles separately. With no active book, lead with suggestions.
- [x] Use five mobile destinations. Today opens the reading dashboard, Pile browses candidates, Add captures books, Journeys initially opens lists, and Library groups the catalogue, log and stats. Keep Import, Settings, Privacy and pending changes reachable. Preserve old hash links and browser Back.
- [x] Prototype one candidate card and one compact row before changing every screen. Use warm paper, dark ink, a restrained green or oxide accent, serif book titles, sans-serif controls and monospace technical details. Provide light and dark themes with a saved preference and a system default.
- [x] Reserve cover space, supply a title fallback, keep controls at least 44 px high and preserve visible focus. Use locally available fonts or bundled assets.

- [x] Remember separate grid and detailed list layouts for Pile and Library. Preserve the active filters, sort and batch selection.

**Verify** at 320, 390, 640 and 1024 px, with large text, long titles, missing artwork and both themes. Check an empty library, a single ongoing book and several paused series. A reader can start a suggestion directly from Today and reach a current book in one tap.

## 0.6.0 · Journeys

### PR 1 · Paths and lists

- [x] Expose the core path mode and list scope in the PWA. Add **Read next from this list** and preserve the CLI's default list order and eligibility rules.
- [x] Offer publication order, length and manual order. Use recipe sequence rules for alternation where supported. Preview missing values, skipped volumes and relaxed rules. Keep manual order available when metadata is incomplete.
- [x] Save the preview as a named list with an optional note. Reuse [list editing and export](../apps/pwa/src/views/lists.ts). Keep the saved order stable when recipes change.

**Verify** on a synthetic “Wolves and winter” list containing a finished title, a paused book, a missing year and two series volumes. Compare CLI and PWA IDs and order on the same date. Export the saved list as Markdown and CSV.

### PR 2 · Season capacity

- [x] Keep the existing pace fallback for callers that supply no override. Add a distinct explicit override for a planned season, since historical pace currently takes precedence over the supplied fallback. Document precedence in SPEC and CLI before implementation.
- [x] Show the date range, monthly pace and source, page budget, known pages, estimated pages and remaining capacity. Mark each median substitution. Flag overshoot and offer to remove the final book. Never silently remove a pinned title.
- [x] Keep the initial plan scoped to new candidates. Let readers reserve pages for ongoing books manually, without inventing reading progress.

**Verify** a three-month plan at 600 pages per month. A 1,768-page selection leaves 32 pages. Replacing a 240-page title with a 300-page one puts the plan 28 pages over budget. Test zero history, missing lengths, invalid overrides and a first book longer than the budget.

### PR 3 · Edit and save

- [x] Pin titles, replace one, reorder with touch or keyboard and recalculate totals after each edit. Recheck series constraints. Preserve the draft during navigation and warn before discarding it.
- [x] Save the ordered IDs through existing list events in one write. Explain that the saved list captures the books and order. Keep temporary pins and capacity settings out of the notation. Offer a summary in the list note.
- [x] Retain the draft on failure. Revalidate against the latest library before retrying and avoid duplicate memberships.

**Verify** by saving offline, reconnecting, reopening the list in the CLI and checking its order and progress. Cancelled drafts leave the log unchanged.

## 0.7.0 · Start on any device

See [device storage and recovery](PWA.md#on-this-device). The mobile results below use browser profiles. Physical Android and iOS checks remain outstanding.

- [x] **Feasibility check.** Test browser storage, download and ordinary file input on Android, iOS and desktop, including browsers without a native file handle. Record what works offline and after restart.
- [x] **On this device.** Store canonical text in IndexedDB using the existing storage layer. Keep it separate from demo data and remote caches. Rebuild derived state on load. Explain that clearing browser data can remove the library.
- [x] **Local files.** Allow explicit selection of optional recipes.txt and moods.txt alongside tsundoku.txt. Handle permission loss, missing companions and malformed files independently. Preserve single-file use.
- [x] **GitHub sync.** Keep the current writer and outbox. Show the active source and pending changes before switching. Prevent pending writes from being redirected to a different source.
- [x] **Recovery.** Provide plain-text export, a backup reminder after unsaved-to-backup changes, and import preview with validation and counts. Require an explicit choice before replacing a library. Offer export first. Keep the previous data intact after a failed import.

**Verify** by creating a library offline, recording a book, restarting, exporting and importing into a fresh browser. Compare original text, comments, IDs and replayed state. Simulate storage failure, revoked access, an interrupted save and a source switch with a pending write. Confirm a failed write never displays a success state.

### Verification on 2026-12-21

| Environment | Create and edit offline | Restart with server unreachable | Download and restore |
| --- | --- | --- | --- |
| Desktop Chromium 158 | Pass | Pass | Pass |
| Chromium 158, emulated Pixel 5 | Pass | Pass | Pass |
| WebKit 26.5, emulated iPhone 13 | Pass | Pass | Pass |

The production build ran on localhost. Tests used a synthetic book, an open reading and a fresh browser context with direct file selection disabled. Closing and reopening each persistent browser profile retained the library and backup reminder. The downloaded text matched the imported UTF-8 bytes including a comment, CRLF and an accented author. Invalid text and an aborted IndexedDB transaction preserved the previous copy. An invalid mood file left recipes in place. A Chromium sandbox file handle simulated revoked permissions. A mocked GitHub endpoint received one write at the original destination after blocked switches to demo, device and another repository.

## 0.8.0 · Rediscover

Shipped the first two optional groups on Today. See [Rediscover](PWA.md#rediscover). Introduce the others after reviewing results on varied libraries. Hide empty groups and allow the entire section to be disabled.

| Group | Proposed selection rule |
| --- | --- |
| Forgotten treasures | Owned, unread, known pile addition date at least three years ago |
| Unfinished journeys | Next eligible volume in a series the reader started |
| Old intentions | Books acquired in this month in earlier years |
| A second chance | Previously abandoned titles, opt-in only, with an explicit return to the pile |
| Beyond your habits | Tags present in the pile but rare among recent finishes |
| Back to an old friend | Highly rated past reads eligible under the reread policy |

- [x] Respect pauses, removals and series order. Suppress duplicates across groups and tonight's picks. Keep previously abandoned titles separate from ordinary candidates.
- [x] Rotate equal candidates with a reproducible weekly seed. Show the reason for each selection. Handle sparse history by omitting unsupported claims.
- [ ] For several weeks, keep optional private notes on repeated suggestions, useful surprises, misleading explanations and rounds needed to choose. Collect no automatic analytics.
- [ ] Compare proposed [weight defaults](../packages/core/src/config.ts) against the current ones using the same synthetic libraries, dates and seeds. Change one factor at a time. Record the tradeoff and keep current defaults when evidence is weak.

**Verify** with a new library, a large same-day import, a library with no tags and a reader who excludes rereads. Check stable results within a week and eligibility after a midweek write.

## 0.9.0 · Portable backup

- [x] Preserve source text and optional files in a versioned backup shared by both interfaces.
- [x] Validate before restoring, reject unsupported versions and keep existing data safe.
- [x] Compare source files, replay and seeded Next results with the [synthetic reference library](../packages/cli/test/portable) and exercise undo against its last edit.

## 1.0.0 · Compatibility and release

- [x] Display the running version and notify returning readers once after an upgrade. Preserve focused forms while an update waits.
- [x] Document stable notation, error codes, replay semantics, recipe defaults and the policy for future incompatible changes. Resolve outstanding decisions in SPEC.
- [x] Maintain synthetic reference files covering older notation, corrections, merges, undo, lists, goals, series, moods and mixed formats. Compare replay and generated queues across CLI and PWA with fixed inputs.
- [x] Exercise local backup and restore, offline editing, remote conflicts, source switching and recovery after an interrupted update. Verify that every supported storage mode has an exit to plain text.
- [x] Check the welcome flow and manuals from a clean installation. Align README, package versions, changelog, examples and [release instructions](RELEASING.md).

**Release criterion:** a reader can create, edit, export, restore and continue the same library across supported interfaces without losing events or silently changing their meaning.

## Working agreement for implementation

For each change, update [SPEC.md](SPEC.md) with the intended behaviour, add regression tests, then update [PWA.md](PWA.md), [CLI.md](CLI.md), [NOTATION.md](NOTATION.md) and the changelog as applicable. Run `pnpm build` and `pnpm test`. Record manual browser checks and any untested platforms in the PR. Keep release numbers provisional until the scope is confirmed.


## 1.1.0 · Create reading recipes

- [x] Provide eight templates plus a blank recipe and a five-stage guided creation flow.
- [x] Use the existing parser and generator to validate and preview Next and Season.
- [x] Manage saved recipes, including source editing and duplication; preserve unrelated blocks when saving.
- [x] Save through the active library source without migrating existing data; keep GitHub changes safe from conflicting writes.

## 1.2.0 · Sync without GitHub (proposed)

**Reader outcome:** a reader with no technical background keeps the same library on a phone and a computer by signing in to a storage service they already use. They never see a repository, a branch or a token. GitHub stays available as an advanced option with its current behaviour.

**Principles:** no Tsundoku backend, no central database and no Tsundoku account. The files stay `tsundoku.txt`, `recipes.txt` and `moods.txt` in plain text, in a folder the reader owns. The CLI keeps working on the same files through the provider's desktop sync. Each provider gets the narrowest access it offers.

### Feasibility findings (checked 2026-12-21, to confirm in the spike)

| | Dropbox | Google Drive | OneDrive |
| --- | --- | --- | --- |
| Browser-only sign-in | Code flow with PKCE, no secret | Google Identity Services token model, no secret | Code flow with PKCE (MSAL), no secret |
| Staying signed in | Unclear: the OAuth guide lists single-page apps as "short-lived access tokens with PKCE (no refresh tokens)", while Dropbox staff on the forum say a PKCE refresh token (`token_access_type=offline`) is refreshed with the app key only | No refresh token in the browser. Each new access token (about one hour) needs a user gesture such as a button press | Refresh token fixed at 24 hours, not sliding: an interactive sign-in about once a day |
| Narrow access | App folder (`Apps/Tsundoku` only) | `drive.file` (files the app created or opened), non-sensitive scope | `Files.ReadWrite.AppFolder` |
| Safe append (write only if unchanged) | Documented: upload with mode `update` and the last `rev`; a mismatch fails with a conflict when `autorename` is false | Not documented for `files.update`; `If-Match` reportedly answers 412, to be tested | Documented: `If-Match` with the eTag answers 412 on a mismatch |
| Publishing the app | Development status allows up to 500 users; after 50 linked users, two weeks to obtain production approval or linking freezes | Verification not mandatory with non-sensitive scopes only | Microsoft Entra app registration |

**Risk for every provider: installed web apps on iPhone.** A home screen app does not share storage with Safari, and sign-in redirects have often come back to Safari instead of the installed app. The reports are several years old. Test the sign-in on the current iOS, installed and in the browser, before choosing.

**Provisional choice:** Dropbox first, if the spike confirms that a PKCE refresh token works from the browser without the secret. Otherwise compare how often each provider makes the reader sign in again, since that is the barrier this release removes. Google Drive, with a new consent about every hour, should come only with a clear "Reconnect" button and a queue that waits for it.

### Scope

- [ ] Spike, one or two days, in a throwaway app outside this repository: Dropbox PKCE with `offline` refresh and no secret, the real token lifetimes, sign-in in an installed PWA on iPhone and Android, and a conditional write on each provider.
- [ ] A storage interface in the web app: read the three files with a version, append lines only if the version is unchanged (else report a conflict and let the existing retry loop read again), sign in, sign out and report the connection state.
- [ ] Move GitHub, the device library and the local file behind the interface with no change in behaviour. This is the test that the interface holds.
- [ ] Rework the parts written around GitHub: undo (today one more commit), the check that the lines to undo are still the last ones, error messages and the connection indicator.
- [ ] One cloud provider, chosen by the spike. On first connection it creates the three files with the content of `init`.
- [ ] A start screen, **Where do you want to keep your library?**: this device (default), the cloud provider, GitHub (advanced). Switching source keeps pending changes or exports them first.
- [ ] CSP `connect-src`, the Privacy page and the privacy notice list the new hosts. Update SPEC 7.4, PWA.md and the changelog.

**Not in 1.2.0:** a second cloud provider (after the interface has carried one), a Tsundoku server, a GitHub App.

**Release criterion:** a reader installs the app on a phone and a computer, connects the same cloud account on both, and adds, finishes and undoes readings on either device, also offline, with no lost or duplicated line and without seeing a token or a repository.
