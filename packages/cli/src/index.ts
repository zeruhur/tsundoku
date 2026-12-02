#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatDiagnostic, hasErrors, load } from '@zeruhur/tsundoku-core';

// Minimal entry point until milestone 4: `check` reports diagnostics.
const args = process.argv.slice(2).filter((a) => a !== '--');
const fileIdx = args.indexOf('--file');
const base = process.env.INIT_CWD ?? process.cwd();
const file = resolve(base, fileIdx >= 0 ? args[fileIdx + 1]! : 'tsundoku.txt');
if (args[0] !== 'check') {
  process.stderr.write('usage: tsdku check [--file PATH]\n');
  process.exit(2);
}
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const r = load(readFileSync(file, 'utf8'), today);
for (const d of r.diagnostics) process.stdout.write(formatDiagnostic(d) + '\n');
process.exit(hasErrors(r.diagnostics) ? 1 : 0);
