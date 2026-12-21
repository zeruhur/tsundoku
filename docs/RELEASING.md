# Releasing

How a version of Tsundoku is released on GitHub and published to npm. The rules are in SPEC 14.5.

Four packages are public on npm, always with the same version:

| Package | Content |
| --- | --- |
| `@zeruhur/tsundoku` | the `tsdku` command line |
| `@zeruhur/tsundoku-core` | notation, replay, engine, statistics, importers, exports |
| `@zeruhur/tsundoku-metadata` | Open Library and Google Books |
| `@zeruhur/tsundoku-ebooks` | metadata from EPUB, PDF, MOBI files |

The web app (`apps/pwa`) is private: it is published on GitHub Pages, not on npm.

## Every release

1. Raise the version in the `package.json` of every package (the four above and `apps/pwa`), all to the same value.
2. In `CHANGELOG.md`, rename `## Unreleased` to `## X.Y.Z - YYYY-MM-DD`.
3. Check the packages without uploading anything: `pnpm release:check`. It builds from scratch, runs the tests, packs the four packages and runs `npm publish --dry-run` on each.
4. Before merging, open the production build with a clean profile and with a library created under the previous version. Verify the header, one-time upgrade notice, dismissal and offline reload. Confirm that a focused form retains its contents when a worker update arrives. Merge into `main` after review.
5. On GitHub: Actions, **Release**, Run workflow, with the version. The workflow creates the tag and the GitHub release with the notes from the changelog, then stages the four packages on npm from the tagged commit (`npm stage publish`), with provenance.

6. Approve the packages on npm (see below), when npm stages them.

A version already on npm is skipped, and an existing GitHub release is not created again, so a failed run can simply be run again.

## Approving staged packages

npm may not publish a version right away: with staged publishing it puts the package in a queue, and a maintainer approves it with two-factor authentication before anyone can install it. This applies to the script on your computer and to the Release workflow alike. Until then `npm view @zeruhur/tsundoku version` still shows the previous version.

- On npmjs.com: the **Staged Packages** tab, **Approve** on each package.
- Or from the terminal: `npm stage list` shows each staged package with its id (a UUID); `npm stage approve <id>` publishes it and asks for the 2FA code. The command wants the id, not the package name.

Approve in dependency order: `tsundoku-core`, `tsundoku-ebooks`, `tsundoku-metadata`, then `tsundoku`. Do not run the script again while packages are waiting: npm refuses a version that is already staged. To drop a staged version, `npm stage reject <id>`.

## First publication (once)

npm accepts trusted publishing only for packages that already exist. So the first version goes up from your computer, then npm is told to trust the workflow.

### 1. Publish from your computer

Requirements: an npm account with two-factor authentication, and the `@zeruhur` scope (your user name).

```powershell
cd C:\path\to\tsundoku
git pull
pnpm install
npm login
node scripts/publish.mjs
```

The script builds, tests, and sends `core`, `ebooks`, `metadata` and the CLI to npm in this order. npm asks for the one-time code of your authenticator; publishing needs two-factor authentication on the account, for writes too (`npm profile get` must show `auth-and-writes`). If the run stops halfway, run it again: the packages already published are skipped. If npm staged the packages, approve them as described above.

Check: `npm view @zeruhur/tsundoku version` prints the version, and `npm install -g @zeruhur/tsundoku` then `tsdku --version` works.

### 2. Trust the workflow

For each of the four packages, on npmjs.com: the package page, **Settings**, **Trusted publishing**, **GitHub Actions**:

| Field | Value |
| --- | --- |
| Organization or user | `zeruhur` |
| Repository | `tsundoku` |
| Workflow filename | `release.yml` |
| Environment | leave empty |
| Allowed actions | `npm stage publish` (always allowed; direct `npm publish` is not needed) |

The Release workflow uses `npm stage publish`: since 3 September 2026 a new trusted publishing configuration allows only staging unless direct publishing is chosen, and every version then waits for your approval with 2FA. A configuration that has never been used for a successful publish expires 48 hours after it was created: if the workflow runs later than that, create it again.

With npm 11.15 or later, the same from the terminal, one line per package:

```powershell
npm trust github @zeruhur/tsundoku-core --repo zeruhur/tsundoku --file release.yml --allow-stage-publish
npm trust github @zeruhur/tsundoku-ebooks --repo zeruhur/tsundoku --file release.yml --allow-stage-publish
npm trust github @zeruhur/tsundoku-metadata --repo zeruhur/tsundoku --file release.yml --allow-stage-publish
npm trust github @zeruhur/tsundoku --repo zeruhur/tsundoku --file release.yml --allow-stage-publish
```

### 3. Close the door to tokens (recommended)

Still in **Settings** of each package, under publishing access, choose to require two-factor authentication and disallow tokens. From then on only the Release workflow and you, with your second factor, can publish. Delete any npm token created for the first publication.

## If something goes wrong

- **"Release.target_commitish is invalid"**: fixed after 0.2.2; until then the target had to be a branch or a full 40-character SHA.
- **The npm step fails with `E404 Not Found - PUT https://registry.npmjs.org/@zeruhur%2f...`**: npm says 404 when it does not accept the upload. From the workflow, trusted publishing is missing or does not match for that package (user `zeruhur`, repository `tsundoku`, workflow `release.yml`, no environment). The GitHub release is created anyway; set up trusted publishing and run the workflow again with the same version: the release is skipped and only npm runs.
- **The workflow fails at the npm step with an authentication error**: trusted publishing is not set up for one of the packages, or the workflow file name differs from `release.yml`. The packages before it in the order are already published; fix the setting and run the workflow again.
- **A broken version is on npm**: do not unpublish. Run `npm deprecate @zeruhur/tsundoku@X.Y.Z "reason"` for each package and release a fixed version.
