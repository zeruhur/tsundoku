import type { CoverLoader } from './covers';
import type { KvStore } from './db';
import type { Model } from './model';
import type { KeyValueStorage } from './settings';

/** What every screen can read and do. */
export interface AppContext {
  model: Model | null;
  covers: CoverLoader;
  storage: KeyValueStorage;
  store: KvStore;
  /** True while a GitHub read is in progress. */
  loading: boolean;
  /** Reads the files from GitHub again. */
  reload(): Promise<void>;
  /** Loads the synthetic example files bundled with the app. */
  loadDemo(): void;
  /** Forgets the cached files and shows the settings. */
  forgetData(): Promise<void>;
  /** Renders the current screen again. */
  refresh(): void;
}
