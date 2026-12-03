# Tsundoku web app (PWA)

The web app shows your pile, your reading log and your reading lists from the `tsundoku.txt` in your GitHub data repository. It runs in the browser, can be installed on a phone or a desktop, and works offline with the last copy it read.

This version is read-only: record your reading with `tsdku` (see [CLI.md](CLI.md)) and push it, then reload the app. Writing from the app comes with milestone 12.

## Run it

```powershell
pnpm install
pnpm build
pnpm --filter @zeruhur/tsundoku-pwa preview
```

Open the address it prints (by default `http://localhost:4173`). For development with hot reload, use `pnpm --filter @zeruhur/tsundoku-pwa dev`; the service worker and the Content Security Policy are added only to the built app.

The built files are in `apps/pwa/dist`. They are static: any host that serves files over HTTPS works (GitHub Pages, Netlify, a folder on your own server). The app uses relative paths, so it can live in a subfolder.

## Connect your repository

1. On GitHub, create a fine-grained personal access token: Settings, Developer settings, Personal access tokens, Fine-grained tokens. Under "Repository access" choose only your data repository; under "Repository permissions" give **Contents: Read-only**. (Writing, in milestone 12, will need Read and write.)
2. In the app, open Settings (the gear in the header) and fill in:
   - **Repository**: `owner/name`, or the repository URL.
   - **Branch**: empty for the default branch.
   - **Folder**: the folder that holds `tsundoku.txt`, empty for the root.
   - **Token**: paste the token. It is never shown again.
3. Save. The app reads `tsundoku.txt`, and `recipes.txt` and `moods.txt` when they are in the same folder.

The token stays in this browser's storage and is sent only to `api.github.com`. "Forget" in Settings removes the token and the saved files.

To look around without a repository, choose "Show the example data" on the first screen or in Settings.

## Screens

| Screen | What it shows |
| --- | --- |
| Next | The candidates for now (`next`) or a queue for the coming months (`season`), with the recipe, mood, prefer and avoid of the CLI. Mood presets from `moods.txt` are one tap away. |
| Pile | Every book you can start, with search, a filter line as in a recipe (`#essay, lang:it`, `pages<300`) and sort. |
| Reading | Books being read, and works in progress waiting for new chapters. |
| Lists | Your thematic lists with progress; each list shows its books in order and the ones still to get. |
| Log | Every line of the file as an event, newest first, with search. |
| Stats | The statistics of `tsdku stats`: books and pages per month, ratings, days to finish, abandon rate, top authors, pile age, lists, loans due. Pick a year for its review. |
| Book | Cover, facts, tags, moods (with where each one comes from), readings, lists and notes. |
| Settings | Repository and token, problems found in the files, example data, forget. |

The reference date is today, in your local time.

Problems in the files (the same diagnostics as `tsdku check`) are listed in Settings. Errors also show a badge in the header.

## Offline

- The app itself is kept by a service worker, so it opens without a connection.
- The last copy of your files is kept in the browser. On start the app shows it at once, then reads GitHub again. Offline, or when GitHub cannot be reached, it keeps the copy and says so; the header shows when the copy was read.
- Covers already seen are kept too.

## Covers

Covers come from, in order: a `cover:URL` on the book, Open Library by ISBN, the Google Books thumbnail, and a generated placeholder. They load only when the book is on screen, two at a time, and stay below the Open Library limit. A book without a cover is not asked for again for 30 days. The book page credits the source ("Cover: Open Library").

If a cover is wrong (an ISBN of another edition, for example), set your own with `tsdku set ID cover:https://...`.
