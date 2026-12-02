import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Settings kept in the user config folder, outside any repository. */
export interface UserConfig {
  googleBooksApiKey?: string;
}

/** Keys accepted by `tsdku config set|unset`, and the field each one maps to. */
export const CONFIG_KEYS: Record<string, keyof UserConfig> = {
  'google-books-key': 'googleBooksApiKey',
};

/** %APPDATA%\tsundoku, ~/Library/Application Support/tsundoku or $XDG_CONFIG_HOME/tsundoku. */
export function defaultConfigPath(env: Record<string, string | undefined> = process.env): string {
  if (process.platform === 'win32') return join(env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming'), 'tsundoku', 'config.json');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'tsundoku', 'config.json');
  return join(env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'tsundoku', 'config.json');
}

/** Reads the config file; a missing or unreadable file gives an empty config. */
export function readConfig(path: string): UserConfig {
  if (!existsSync(path)) return {};
  try {
    const data = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
    const out: UserConfig = {};
    const key = (data as Record<string, unknown>)['googleBooksApiKey'];
    if (typeof key === 'string' && key.trim() !== '') out.googleBooksApiKey = key.trim();
    return out;
  } catch {
    return {};
  }
}

/** Writes the config file, readable by the owner only where the system supports it. */
export function writeConfig(path: string, config: UserConfig): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    // Not supported on every file system (Windows ignores POSIX modes).
  }
}

/** "set (39 characters, ends with ...x7Qk)": enough to recognize a key, never the key itself. */
export function describeSecret(value: string | undefined): string {
  if (!value) return 'not set';
  return `set (${value.length} characters, ends with ...${value.slice(-4)})`;
}
