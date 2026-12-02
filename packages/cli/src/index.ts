#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { main, todayLocal } from './cli.js';
import { defaultConfigPath } from './config.js';

// Under `pnpm --filter ... dev`, scripts run in the package folder: resolve
// relative paths against the folder the command was typed in.
const cwd = process.env.npm_lifecycle_event === 'dev' && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

main(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  cwd,
  today: todayLocal(),
  fetch: (url, init) => globalThis.fetch(url, init),
  env: process.env,
  configPath: process.env['TSDKU_CONFIG'] ?? defaultConfigPath(),
  ...(process.env['TSDKU_CACHE_DIR'] ? { cacheDir: process.env['TSDKU_CACHE_DIR'] } : {}),
  ...(interactive
    ? {
        prompt: async (q: string) => {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            return await rl.question(q);
          } finally {
            rl.close();
          }
        },
      }
    : {}),
}).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    process.stderr.write(`internal error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    process.exitCode = 3;
  },
);
