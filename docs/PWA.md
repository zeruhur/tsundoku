# Tsundoku web app (PWA)

The web app shows your pile, your reading log and your reading lists from a `tsundoku.txt`, and writes to it: add books (by hand, by ISBN, by search or with the camera), start, finish, abandon, pause, and edit your lists. It runs in the browser, can be installed on a phone or a desktop, and works offline with the last copy it read.

Start on this device without an account, open a local file, or explore the examples. GitHub can sync a library between devices.

The app and `tsdku` (see [CLI.md](CLI.md)) write to the same file. Pull before using the CLI after writing from the app, and push after using the CLI. This applies when the file lives in a GitHub repository; a local file is only on the device you picked it on.

## Run it

```powershell
pnpm install
pnpm build
pnpm --filter @zeruhur/tsundoku-pwa preview
```

Open the address it prints (by default `http://localhost:4173`). For development with hot reload, use `pnpm --filter @zeruhur/tsundoku-pwa dev`; the service worker and the Content Security Policy are added only to the built app.

The built files are in `apps/pwa/dist`. They are static: any host that serves files over HTTPS works (GitHub Pages, Netlify, a folder on your own server). The app uses relative paths, so it can live in a subfolder. Routing is by URL hash (`#/next`), so no rewrite rule is needed for a host to serve the app correctly on every path.

## Deploying it for the public

There is no server of its own (SPEC 7.4): each visitor's GitHub token, repository, Google Books key, and cached files stay in their own browser, never on the host. This makes the app a reasonable thing to put on a public URL, with a few things to set up first.

**Netlify**: base directory the repository root, build command `pnpm install && pnpm build`, publish directory `apps/pwa/dist`. The build writes a `_headers` file into that directory with the security headers below; Netlify reads it from there automatically.

**Vercel**: set the project's Root Directory to `apps/pwa`. `apps/pwa/vercel.json` is checked in with the build command, the output directory, and the same security headers; Vercel reads it from the repository.

**Security headers**: both are generated from one policy (`apps/pwa/src/sw-source.ts`, `CSP` and `SECURITY_HEADERS`), kept in sync with `apps/pwa/vercel.json` by a test. `connect-src` is limited to the hosts the app actually calls (`api.github.com`, `openlibrary.org`, `covers.openlibrary.org`, `archive.org` and `*.archive.org` where Open Library serves many covers, `www.googleapis.com`): a compromised dependency could not exfiltrate a token to an arbitrary host. `frame-ancestors` and the other headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) only work as response headers, not in the `<meta>` tag the built `index.html` also carries, which is why Netlify and Vercel get them on top of that.

**GDPR and privacy**: the in-app Privacy screen (`#/privacy`, linked from the welcome screen and from Settings) states what stays on the visitor's device, which third parties their browser talks to directly, and what the hosting provider can see (ordinary server logs: IP address and the files requested). Before publishing:

- Accept Netlify's or Vercel's own GDPR data processing addendum, since their request logs are personal data you are responsible for as the one offering the service.
- Add a way for visitors to reach you with privacy questions (an email address, a contact page): the app has no account system to attach one to, so this is on whoever deploys it.
- Do not add analytics or tracking scripts: the Privacy page states there are none, and `connect-src` would have to be loosened to add any, undoing the point of tightening it.

The repository publishes the app on GitHub Pages at every push to `main` (`.github/workflows/pages.yml`), once Pages is enabled with "GitHub Actions" as its source in the repository settings: https://zeruhur.github.io/tsundoku/.

## On this device

Choose **Start on this device** on the welcome screen or in **Settings → Data & Sync**. A first online visit lets the service worker cache the app. After that you can open it offline and record books and readings. The text lives in IndexedDB for this site and browser profile. Clearing site data, losing the device or ending a private browsing session can erase it. A different browser or installed app may have separate storage.

### Back up and restore

1. In **Settings → Import & Export**, choose **Download full backup** for the active library. The browser builds `tsundoku-backup.json` with the original log, including visible queued edits, and any recipes and moods. Keep this readable file private. It contains notes and reading history. No tokens, source connections, browser preferences or undo history are transferred.
2. Check Downloads or Files before choosing **I saved the backup**. The app cannot verify the download. **Download tsundoku.txt** still saves just the log. When optional files are present, use the full backup to acknowledge the reminder.
3. On the welcome screen or in **Settings → Data & Sync**, open **On this device → Restore a backup**. Select a full backup from the app or [CLI](CLI.md#portable-backups), or a UTF-8 log. Review included files, book, list, event, warning and error counts. Correct errors outside the app and select the file again.
4. Choose **Import on this device**. If a browser library exists, download it first and explicitly confirm **Replace device library**. Replacement clears undo history and replaces optional files with the supplied copies. Absent files are removed. The selected file and GitHub remain untouched.

Switching sources keeps the device library. To return to it, choose **Open device library**. Switching resets undo history. If the app reports another tab changed your library, reload before reapplying your edit. **Forget** erases the browser copy after confirmation.

### Optional files

For a browser library or a directly connected file, use **Settings → Data & Sync → Optional files**. Choose `recipes.txt` and `moods.txt` independently. The app stores validated copies. An invalid selection leaves the previous copy in place. Select again after external edits. Disconnecting a direct file or switching away from it clears its optional copies. GitHub reads companions from the configured folder.

## Connect your repository

1. In the app, open **Settings → Data & Sync** using the sliders in the header and write the **Data repository** (`owner/name`, or the repository URL), the **Branch** (empty for the default) and the **Folder** (empty for the root).
2. Press **Create the token on GitHub**: it opens GitHub's own "new fine-grained token" page with the name and **Contents: Read and write** already filled in. Under "Repository access" choose only your data repository, then press **Generate token** at the bottom of that page. (With a read-only token the app shows everything but cannot save.) If you would rather create the token yourself: Settings, Developer settings, Personal access tokens, Fine-grained tokens.
3. Paste the token in the app and press **Save and load**. The app reads `tsundoku.txt`, and `recipes.txt` and `moods.txt` when they are in the same folder.

Settings shows the current source and queued changes. Each queued edit belongs to one repository, branch and folder. Finish syncing or review failed changes in **Maintenance** before switching. Reconnecting the same destination with a corrected token is allowed. A pre-upgrade item with no identifiable source must be recovered manually from its displayed lines.

The token stays in this browser's storage and is sent only to `api.github.com`. "Forget" in Settings removes the token and the saved files.

## Local file, no account

Where the browser supports direct file access, use **Settings → Data & Sync → Local file** to open or create a file. Edits write directly to that file. If it changed outside the app, reload before editing. A browser may ask for permission again after restarting. Choose **Reconnect** or disconnect the file and select it again. Without direct access, use **On this device** and download backups.

To look around without any of this, choose "Show the example data" on the first screen or in **Settings → Data & Sync**. Changes to the example data stay in this browser.

## Searching for books

Looking up a book by ISBN, or by title and author, works out of the box through Open Library and Google Books: no key needed, and this is independent of whether you use GitHub or a local file. In **Settings → Data & Sync**, under "Searching for books", an optional Google Books API key only helps with heavy use, when Google Books starts refusing requests.

## Screens

| Screen | What it shows |
| --- | --- |
| Today | Open your current book. Next offers candidates for now (`next`) or a queue for the coming months (`season`), with the recipe, mood, prefer and avoid of the CLI. Mood presets from `moods.txt` are one tap away. Start a candidate from here. |
| Add | Add a book by hand, or look it up by ISBN, by title and author, or by scanning its barcode. From there, import many books from Kindle for PC or ebook files. |
| Pile | Every book you can start, with search, a filter line as in a recipe (`#essay, lang:it`, `pages<300`) and sort. Make a list from the filter. |
| Reading (also on Today) | Books being read, paused while reading, and works in progress waiting for new chapters. |
| Library | Every book, in any state: by default the books you have read, last read first, with date and rating. Choose another shelf (all books, in the pile, reading, paused, waiting, removed), search, filter and sort as in the Pile. |
| Journeys | Build a path or season. Read next from a list. Your thematic lists with progress, sorted oldest or newest first, or by title A to Z or Z to A (the choice is remembered in this browser); each list shows its books in order and the ones still to get. Create, reorder, rename, archive, export (Markdown or CSV). |
| Journeys → Reading recipes | Create a recipe with a guided wizard, preview suggestions, edit the source, duplicate, delete, export, or use in Today. |
| Library → Reading log | Every line of the file as an event, newest first, with search. |
| Library → Stats | The goal of the year with its progress and pace, then the statistics of `tsdku stats`: books and pages per month, ratings, days to finish, abandon rate, top authors, pile age, lists, loans due. Pick a year for its review and its goal. |
| Book | Cover, facts, tags, moods (with where each one comes from), readings, lists and notes. The actions for the book, and add it to a list. |
| Settings | GitHub repository and token, a local file, the Google Books key, changes not saved yet, problems found in the files, export (JSON, CSV, Goodreads CSV), example data, forget, the app's version. |
| Privacy | What is kept on this device, which services the browser talks to directly, and what the host of the page can see. Reachable with no data loaded. |

### Navigation and appearance

Use **Today**, **Pile**, **Add**, **Journeys** and **Library** at the top on desktop or at the bottom on screens up to 960 px wide. Today puts the most recently started book first, with compact links for other ongoing reads. Expand **Paused** or **Waiting for chapters** to find those titles. When nothing is in progress, suggestions come first.

Use the two icons beside the result count in Pile and Library to switch between **Grid** and **Detailed list**. Each section remembers its own choice. Search, filters, order and batch selection survive a switch. The list shows publication year, length, language, formats, tags and moods where known. Pile adds ownership or loan details and the date added. Library shows reading status, last finish and rating.

The theme button cycles between System, Light and Dark. System follows device changes immediately. These three preferences are saved in this browser and cleared by Forget. They do not change your text files.

| Settings group | What you can do |
| --- | --- |
| Appearance | Choose the theme and each shelf layout directly. |
| Data & Sync | Connect GitHub or a local file, configure Google Books, load example data or forget stored data. |
| Import & Export | Import Kindle or ebook files and export the library. You can also import from Add. |
| Maintenance | Review diagnostics, undo a recent change, inspect queued writes, retry or discard failed writes. |
| About & Privacy | Check the version, read the privacy notice or open All shortcuts, the former More screen. |

The header shows the data source, offline or pending state and errors. Select the indicator to open connection settings or review a problem in Maintenance. Reload and the temporary Undo button remain available when applicable.

### Version and updates

The version below **Tsundoku** and in **Settings → About & Privacy** identifies the code currently running, even offline. On the first visit after an upgrade, a banner shows the previous and current versions. **What’s new** opens the changelog on GitHub in a new tab. **Dismiss** closes the notice; until then it stays, also across the automatic reload that installs the update. **Forget** in Settings removes the remembered version. This works without push permissions or an account.

Earlier versions did not record their number. A browser with an existing library gets a one-time notice showing only the new version. A fresh profile starts quietly. Private browsing or clearing site data can remove the version history.

When the service worker installs an update, the page normally reloads automatically. If you have a journey draft or are typing in a field, save your work and reload when ready. The version in the header changes only after the new code loads.

The reference date is today, in your local time.

Problems in the files (the same diagnostics as `tsdku check`) are listed in Settings. Errors also show a badge in the header.

## Rediscover

Below the main suggestions on Today, Rediscover can show one extra book in each of two groups. Tap a title to open its book page. Opening a suggestion leaves your log untouched.

- **Forgotten treasures** finds owned books added at least three years ago with no reading recorded. The displayed date comes from the addition to your pile. Undated books are skipped.
- **Unfinished journeys** finds the next available volume in a series where you finished an earlier book. A paused earlier volume still blocks later ones. A wanted title is labelled. A book meeting both rules goes here first.

The rotation advances on Mondays. Rediscover uses the whole library independently of the active recipe and skips books already proposed in Next or Season, pinned or set aside. A change to your library can affect eligibility during the week. Empty groups disappear. Use **Settings → Appearance → Rediscover** to hide the section or either group. Preferences stay in this browser.

## Choosing your next book

Open **Today** and choose a mood shortcut or use **Fine-tune suggestions** for recipe, Mood, Prefer and Avoid. You can combine shortcuts. Books with an unknown page count can still match your recipe. **Why this?** shows the mode, score, active multipliers, draw seed when applicable and any rules relaxed to fill the queue.

Try keeping the second book and pressing **Not now** on the first. The app keeps the other choices in place if there are enough books. When a slot cannot be filled, it closes the gap. These decisions stay in memory. You can leave Today, read a book description and return to the same picks.

| Control | Effect |
| --- | --- |
| Keep this one / Unpin | Hold or release a place through the next round. Unpin a book before dismissing it. |
| Not now | Set aside just that title for this session. Earlier volumes still block later ones. |
| Give me another three / Show N more | Set aside all unpinned books and fill the remaining places. A small pile can yield fewer suggestions. |
| More like this | Pick a tag or effective mood to prefer. Choose **Something shorter** to favour books below this book's length. Enter a page limit if its length is unknown. |
| Something different | For one round, lower the weight of books sharing an author or tag with the current picks. |
| Surprise me | Use a fresh weighted draw for one round, even for an ordered recipe. Keep the recipe filters and pins. |
| Reset session | Clear pins, dismissals and quick refinements. Keep the selected recipe and typed preferences. |

Remove a quick preference with its × button. One-round changes end when you remove them or request a new round. Soft preferences change weights, so a title may appear again. Ordered recipes keep their own order. Use **Not now** to exclude a specific title.

The app remembers the last recipe and season duration for each library. Reloading the page, switching libraries or changing recipes clears temporary picks. **Forget** clears the saved preferences too. Season ignores session pins and dismissals.

**Start** records the reading. If a change fails, check the message beside the book. When offline with a GitHub library, the header shows how many writes are queued. Check Settings if the app later reports a blocked write.

## Planning in Journeys

Use **Build a path** to start with the whole pile or a thematic list. Choose a recipe, filter (such as `#fiction`) and optional book count. The default for a list follows its order and excludes rereads. For a quick suggestion, open the list and choose **Read next from this list**.

Choose **Plan a season** for one to twelve months, or edit the season proposed on Today. Leave the pace blank for automatic capacity. At 600 pages per month for three months, reserving 200 pages for ongoing reads leaves 1,600 for new books. **Adjust budget** keeps your selection intact. Check estimated lengths and any overshoot before saving.

Use the arrows by touch or keyboard. Pin protects a book from removal and replacement. Replace appears when there are other candidates. Fix any series conflicts before saving. Use **Resume draft** after visiting another screen. Drafts live in memory per library during this tab session. Save before closing or reloading the app.

**Save as list** captures the order. Include the optional summary for a record of the budget. A rejected edit leaves the draft open. Once accepted offline, the pending write appears in Maintenance and syncs on reconnection. Open the saved list to export Markdown or CSV.

## Writing

Every change is one line appended to `tsundoku.txt`, the same line `tsdku` would write. With a GitHub repository, each change is one commit ("Start The Glass Orchard (Tsundoku app)"); with a local file, the app writes the file directly, with no commit.

| Where | What you can do | Line |
| --- | --- | --- |
| Add | Add to the pile; add and start reading | `+`, and `>` |
| Book | Start, Read again, Start the new chapters | `>` |
| Book | Finish (with rating and note), Mark as read | `=` |
| Book | Caught up, for a work in progress | `= ... caught-up` |
| Book | Pause a book you are reading, Resume it early | `- ... pause:N`, `>` |
| Book | Abandon | `x` |
| Book | Pause for 2 weeks to 1 year; Remove from the pile | `- ... pause:N`, `-` |
| Book | Back to the pile | `^` |
| Book | Edit tokens (`~light -#essay 320p`) | `@` |
| Book | Edit author and title | `%` |
| Book | Possible duplicates: Merge into this book; Not the same book | `<`, `@ ... distinct:` |
| Book | Add to a list | `& ... +` |
| Pile, Library | Select several books, then apply tokens to all of them | one `@` per book |
| Import | Kindle for PC catalog, a folder of ebook files | `+` per new book, `/` per new series |
| Stats | Set or change the goal of a year: books, pages, or both; an empty field removes it | `!` |
| Lists | New list; make a list from the Pile filter | `& [id] Title`, `& ... +` |
| List | Remove a book; drag to reorder, then "Save the order" | `& ... -`, `& ... =` |
| List | Rename, archive, reopen | `& ... @`, `x`, `^` |

The book page shows only the actions that make sense in the book's state. Each form has a date, today by default: set an earlier one to record something you did before.

### Adding a book

Type an ISBN and press "Look up", or press "Scan" and aim the camera at the barcode on the back cover: the app fills author, title, pages, language, year and ISBN from Open Library and Google Books. Type a title and author instead to get a list of matches, and pick one. Check the fields, choose the status and the format, add more tokens if you like, and press "Add to the pile" or "Add and start reading".

The id is derived from author and title, as in the file. If it is taken, open "Id and date" and give one. If the book looks like one already in the file (same ISBN, or same author and title), the app says so with a link; press the button again to add it anyway.

Scanning needs a camera and the browser's permission. Only book barcodes (978 or 979) are read.

### Editing many books at once

In the Pile or the Library, press "Select", tap the books (or filter them and press "Select all shown"), type the tokens and press "Apply": for example `#fantasy ~cozy`, `-#todo`, `format:ebook`, `owned`, `it`. Each book gets one `@` line with the tokens that change it; a book that already has them gets no line. All the lines go in one commit. Tokens that belong to one book (pages, year, ISBN, ASIN, series, cover, URL) are refused here: set them on the book's page.

### Importing many books

From Add, follow "import from Kindle for PC or ebook files". Choose the status the new books get, then:

- **Kindle for PC**: choose `KindleSyncMetadataCache.xml` (on Windows, in `%LOCALAPPDATA%AmazonKindleCache`). The app shows how many books are new, already in the file or skipped (samples, personal documents, dictionaries), and the books to check after the import (Kindle Unlimited, Prime Reading and loans get `?`). Press "Add N books". These are the lines of `tsdku import kindle`.
- **Ebook files**: choose a folder of EPUB, PDF, MOBI or AZW files, or the files themselves (on a phone, where a folder cannot be picked). The app reads title, author, language, ISBN, series and pages from each file, as `tsdku import folder` does. New books are checked; doubtful ones (title and author from the file name, or missing) are unchecked: check them before adding. Press "Add N books".

The files are read in the browser and never uploaded. All the books go in one commit. Picking the same files again finds the books already added.

### Correcting mistakes

- **Undo**: after each change the header shows **Undo** for 10 seconds. **Settings → Maintenance** lists the last changes made from this browser, with Undo on the most recent. A change not yet sent is simply dropped. A change already saved is undone with one more commit, only if its lines are still the last lines of `tsundoku.txt` on GitHub: if something was written after it (from another device or `tsdku`), the app says so and does nothing.
- **Edit author and title** on the book page fixes a typo without touching the rest; the id stays the same.
- **Possible duplicates** on the book page lists books that look like the same work (same ISBN or ASIN, same author and title, or a similar title). **Merge into this book** makes them one book with the readings, formats and tags of both; **Not the same book** stops pairing them. A link to a merged book opens the book it was merged into.

### Exporting

A single list has its own export, at the bottom of the list page: **Markdown** (a checklist to read, share or keep in your notes) and **CSV** (one row per book in list order). The file is named after the list, such as `le-guin.md`.


**Settings → Import & Export** also offers three reports: **JSON** (derived library state), **CSV** (one row per book, for a spreadsheet) and **Goodreads CSV** (for Goodreads or StoryGraph). The file is built in the browser from the data on screen and downloaded; nothing is sent anywhere. The formats are described in [CLI.md](CLI.md#15-exporting).

### How saving works

The app checks each change against the file, so a change that the file would ignore (starting a book you are already reading) is refused with the reason, as in `tsdku`.

With a GitHub repository: it reads `tsundoku.txt` from GitHub, appends the line and saves it. If the file changed on GitHub in the meantime, it reads it again and retries. Changes are saved in order, and the header shows how many are waiting ("2 to save", "saving..."). If GitHub's copy makes a change invalid, for example because you started the same book with `tsdku` and pushed, the header shows "not saved": open Settings to discard the change or retry it.

With a local file: the app writes it right away, since there is no connection to wait for. If the browser needs permission again (after it restarts, for example), the write is refused until you press Reconnect in Settings.

## Offline

- The app itself is kept by a service worker, so it opens without a connection.
- With a GitHub repository, the last copy of your files is kept in the browser. On start the app shows it at once, then reads GitHub again. Offline, or when GitHub cannot be reached, it keeps the copy and says so; the header shows when the copy was read. A local file needs no connection at all.
- Covers already seen are kept too.
- With a GitHub repository, changes made offline are kept in the browser, shown at once, and saved when the connection returns. Looking up books needs a connection either way; adding by hand does not.

## Covers

Covers come from, in order: a `cover:URL` on the book, Open Library by ISBN, the Google Books thumbnail, and a generated placeholder. They load only when the book is on screen, two at a time, and stay below the Open Library limit. A book without a cover is not asked for again for 30 days; an image refused for a while, for one day. Without a Google Books API key (Settings), Google Books often refuses lookups (shared quota): books that Open Library has no cover for then keep the generated placeholder. The book page credits the source ("Cover: Open Library").

If a cover is wrong (an ISBN of another edition, for example), set your own with "Edit tokens" on the book page: `cover:https://...`.


## Create reading recipes

Open **Journeys → Manage recipes** or **Today → Fine-tune suggestions → Create or manage recipes**. Choose **Create recipe**, select a starting template (or start from scratch), and name it. Choose required conditions, reread and series policy, soft preferences and automatic priorities, then selection and sequence order. A rule is required as a whole; alternatives within one rule use OR. Unknown metadata remains neutral.

Preview three Next suggestions and a three-month season. A drawn recipe uses its fixed seed if set, otherwise a stable draft seed; a new Next session may draw differently. Preview changes no books or lists. Open **Recipe source** for full notation, custom weights, quotas and sequence rules. Editing the source switches the draft to text mode; existing recipes open directly in source mode to preserve custom notation and comments. Duplicate any recipe (including the built-in default) and choose a unique name. Use **Use in Today** after saving.

GitHub saves to the configured branch and folder using Contents write permission. Saving requires an online connection and never queues whole-file replacements. Other recipe blocks and surrounding comments stay untouched. If another client edits the same recipe, copy or export the draft and reopen the latest source. Device libraries save offline and mark backups due; local-file and demo companions stay in browser storage, so export a copy. Drafts remain available while navigating within the app but are not persisted across browser reloads.
