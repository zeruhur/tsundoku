#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { main, todayLocal } from './cli.js';
import { defaultConfigPath } from './config.js';

// Under `pnpm --filter ... dev`, scripts run in the package folder: resolve
// relative paths against the folder the command was typed in.
const cwd = process.env.npm_lifecycle_event === 'dev' && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

// `import folder` reads several files at a time; the default pool of 4 threads would cap it.
process.env['UV_THREADPOOL_SIZE'] ??= '16';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

main(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  cwd,
  today: todayLocal(),
  version,
  fetch: (url, init) => globalThis.fetch(url, init),
  env: process.env,
  configPath: process.env['TSDKU_CONFIG'] ?? defaultConfigPath(),
  ...(process.env['TSDKU_CACHE_DIR'] ? { cacheDir: process.env['TSDKU_CACHE_DIR'] } : {}),
  ...(process.stderr.isTTY ? { progress: (text: string) => process.stderr.write(`\r${text.slice(0, Math.max(10, (process.stderr.columns ?? 80) - 1))}\x1b[K`) } : {}),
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
    process.exitCode = 4;
  },
);
