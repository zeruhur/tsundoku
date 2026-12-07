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
4. Merge into `main`.
5. On GitHub: Actions, **Release**, Run workflow, with the version. The workflow creates the tag and the GitHub release with the notes from the changelog, then publishes the four packages to npm from the tagged commit, with provenance.

A version already on npm is skipped, and an existing GitHub release is not created again, so a failed run can simply be run again.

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

The script builds, tests, and publishes `core`, `ebooks`, `metadata` and the CLI in this order. npm asks for the one-time code of your authenticator. If the run stops halfway, run it again: the packages already published are skipped.

Check: `npm view @zeruhur/tsundoku version` prints the version, and `npm install -g @zeruhur/tsundoku` then `tsdku --version` works.

### 2. Trust the workflow

For each of the four packages, on npmjs.com: the package page, **Settings**, **Trusted publishing**, **GitHub Actions**:

| Field | Value |
| --- | --- |
| Organization or user | `zeruhur` |
| Repository | `tsundoku` |
| Workflow filename | `release.yml` |
| Environment | leave empty |

With npm 11.15 or later, the same from the terminal, one line per package:

```powershell
npm trust github @zeruhur/tsundoku-core --repo zeruhur/tsundoku --file release.yml --allow-publish
npm trust github @zeruhur/tsundoku-ebooks --repo zeruhur/tsundoku --file release.yml --allow-publish
npm trust github @zeruhur/tsundoku-metadata --repo zeruhur/tsundoku --file release.yml --allow-publish
npm trust github @zeruhur/tsundoku --repo zeruhur/tsundoku --file release.yml --allow-publish
```

### 3. Close the door to tokens (recommended)

Still in **Settings** of each package, under publishing access, choose to require two-factor authentication and disallow tokens. From then on only the Release workflow and you, with your second factor, can publish. Delete any npm token created for the first publication.

## If something goes wrong

- **The workflow fails at the npm step with an authentication error**: trusted publishing is not set up for one of the packages, or the workflow file name differs from `release.yml`. The packages before it in the order are already published; fix the setting and run the workflow again.
- **A broken version is on npm**: do not unpublish. Run `npm deprecate @zeruhur/tsundoku@X.Y.Z "reason"` for each package and release a fixed version.
