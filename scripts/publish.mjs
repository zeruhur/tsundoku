#!/usr/bin/env node
// Publishes the four public packages to npm, in dependency order (SPEC 14.5).
//
//   node scripts/publish.mjs              build, test, pack and publish
//   node scripts/publish.mjs --dry-run    everything except the upload
//   node scripts/publish.mjs --provenance --stage
//                                         in GitHub Actions: npm stage publish with trusted
//                                         publishing; a maintainer approves on npmjs.com
//
// TSUNDOKU_ROOT, when set, is the repository to publish: the Release workflow runs
// this script from its own commit on the sources of the tagged commit.
//
// A version already on npm is skipped, so the script can be run again after
// a partial failure. Packages are packed with pnpm, which writes the real
// version in place of "workspace:*", and published with npm.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.TSUNDOKU_ROOT || join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PACKAGES = ['core', 'ebooks', 'metadata', 'cli'];
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const provenance = args.has('--provenance');
const skipTests = args.has('--skip-tests');
// Trusted publishing configurations created after 3 September 2026 allow only `npm stage publish` by default.
const stage = args.has('--stage');

// On Windows, npm and pnpm are .cmd scripts, which only start through a shell.
// Node 24 warns (DEP0190) when arguments are passed separately with shell: true,
// so on Windows the command is one quoted string.
const windows = process.platform === 'win32';
const quote = (a) => (/^[\w@./:=\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
function spawn(cmd, cmdArgs, opts) {
  return windows ? spawnSync([cmd, ...cmdArgs].map(quote).join(' '), { ...opts, shell: true }) : spawnSync(cmd, cmdArgs, opts);
}

function run(cmd, cmdArgs, opts = {}, hint = '') {
  const r = spawn(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...opts });
  if (r.status !== 0) {
    console.error(`failed: ${cmd} ${cmdArgs.join(' ')}`);
    if (hint) console.error(hint);
    process.exit(r.status ?? 1);
  }
}

// npm answers 404 (or 403) to an upload it does not accept, whatever the reason.
const PUBLISH_HINT = process.env.GITHUB_ACTIONS
  ? 'npm refused the upload. In GitHub Actions this means that trusted publishing does not accept this workflow for this package: on npmjs.com, the package, Settings, Trusted publishing, GitHub Actions, with user zeruhur, repository tsundoku, workflow release.yml, no environment, and "npm stage publish" allowed. A configuration never used for a successful publish expires 48 hours after it was created. See docs/RELEASING.md.'
  : 'npm refused the upload. Check "npm whoami", and that "npm profile get" shows two-factor auth: auth-and-writes. See docs/RELEASING.md.';

function published(name, version) {
  const r = spawn('npm', ['view', `${name}@${version}`, 'version'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === version;
}

const manifests = PACKAGES.map((dir) => ({ dir, ...JSON.parse(readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8')) }));
const versions = new Set(manifests.map((m) => m.version));
if (versions.size !== 1) {
  console.error(`the packages must share one version, found: ${[...versions].join(', ')}`);
  process.exit(1);
}
const [version] = versions;
const expected = process.env.EXPECTED_VERSION;
if (expected && expected !== version) {
  console.error(`the packages are at ${version}, expected ${expected}`);
  process.exit(1);
}

const todo = manifests.filter((m) => {
  if (published(m.name, version)) {
    console.log(`${m.name}@${version} is already on npm, skipped`);
    return false;
  }
  return true;
});
if (todo.length === 0) {
  console.log('nothing to publish');
  process.exit(0);
}

// A clean build: tsc never removes files that no longer have a source.
for (const dir of PACKAGES) rmSync(join(root, 'packages', dir, 'dist'), { recursive: true, force: true });
run('pnpm', ['-r', 'build']);
if (!skipTests) run('pnpm', ['exec', 'vitest', 'run']);

const out = join(root, '.pack');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const m of todo) {
  const before = new Set(readdirSync(out));
  run('pnpm', ['pack', '--pack-destination', out], { cwd: join(root, 'packages', m.dir) });
  const tarball = readdirSync(out).find((f) => !before.has(f));
  console.log(`\n${dryRun ? 'checking' : stage ? 'staging' : 'publishing'} ${m.name}@${version}`);
  if (stage && !dryRun) {
    // npm stage publish packs the current folder: unpack the pnpm tarball (real versions
    // in place of "workspace:*") and stage from there.
    const dir = mkdtempSync(join(tmpdir(), 'tsundoku-stage-'));
    run('tar', ['-xzf', join(out, tarball), '-C', dir]);
    const stageArgs = ['stage', 'publish', '--access', 'public'];
    if (provenance) stageArgs.push('--provenance');
    run('npm', stageArgs, { cwd: join(dir, 'package') }, PUBLISH_HINT);
    rmSync(dir, { recursive: true, force: true });
    continue;
  }
  const publishArgs = ['publish', join(out, tarball), '--access', 'public'];
  if (provenance) publishArgs.push('--provenance');
  if (dryRun) publishArgs.push('--dry-run');
  run('npm', publishArgs, {}, PUBLISH_HINT);
}
console.log(dryRun ? '\ndry run done, nothing uploaded' : stage ? `\nstaged ${todo.map((m) => m.name).join(', ')} at ${version}.\nApprove them on npmjs.com (Staged Packages), in this order, or with "npm stage list" and "npm stage approve <id>".` : `\nsent ${todo.map((m) => m.name).join(', ')} at ${version} to npm.\nIf npm staged them, approve them on npmjs.com (Staged Packages) or with "npm stage list" and "npm stage approve <id>".`);
