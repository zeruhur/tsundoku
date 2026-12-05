import type { Diagnostic } from '@zeruhur/tsundoku-core';
import type { MetadataOptions } from '@zeruhur/tsundoku-metadata';
import type { CoverLoader } from './covers';
import type { KvStore } from './db';
import type { Model } from './model';
import type { Outbox } from './outbox';
import type { KeyValueStorage } from './settings';

/** The outcome of a write: queued (and shown at once), or refused with the reason. */
export type WriteResult = { ok: true; warnings: Diagnostic[] } | { ok: false; error: string; codes: string[] };

/** What every screen can read and do. */
export interface AppContext {
  model: Model | null;
  covers: CoverLoader;
  storage: KeyValueStorage;
  store: KvStore;
  outbox: Outbox;
  /** True while a GitHub read is in progress. */
  loading: boolean;
  /** Reads the files from GitHub again. */
  reload(): Promise<void>;
  /** Loads the synthetic example files bundled with the app. */
  loadDemo(): void;
  /** Forgets the cached files and shows the settings. */
  forgetData(): Promise<void>;
  /** True when this browser supports a local file (the File System Access API). */
  localFileSupported: boolean;
  /** 'none': not connected; 'connected': ready; 'needs-permission': picked before, but this browser needs to ask again. */
  localFileStatus: 'none' | 'connected' | 'needs-permission';
  /** The connected file's name, for Settings. */
  localFileName?: string;
  /** Opens the picker and reads the file (`open`), or creates a new empty one (`new`). */
  connectLocalFile(mode: 'open' | 'new'): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Asks the browser for permission again on the file picked before (needs a user gesture). */
  reconnectLocalFile(): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Disconnects the local file; the file on disk is not touched. */
  disconnectLocalFile(): Promise<void>;
  /** Renders the current screen again. */
  refresh(): void;
  /**
   * Checks lines against the file as the screens see it, queues them and
   * starts sending them to GitHub (SPEC 7.4). With the example data, the
   * lines change only the copy in this browser.
   */
  write(lines: string[], label: string): Promise<WriteResult>;
  /** Drops a queued write that was refused or failed, and sends the rest. */
  discard(key: string): Promise<void>;
  /** Sends the queued writes; `retry` also retries the ones that failed. */
  flush(retry?: boolean): Promise<void>;
  /** Network access for lookups by ISBN and searches (SPEC 9). */
  metadata(): MetadataOptions;
}
