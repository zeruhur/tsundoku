import type { KvStore } from './db';

/** A write done in this browser, kept so that the last one can be undone (SPEC 13.6). */
export interface WriteRecord {
  /** The key of the queued write (see Outbox). */
  key: string;
  lines: string[];
  label: string;
  createdAt: string;
  /** True once the lines are on GitHub (or in the example copy). */
  saved: boolean;
}

const HISTORY_KEY = 'history';
export const HISTORY_LIMIT = 20;

/** The last 20 writes, newest last, in IndexedDB next to the queue. */
export class WriteHistory {
  items: WriteRecord[] = [];

  private constructor(private store: KvStore) {}

  static async open(store: KvStore): Promise<WriteHistory> {
    const h = new WriteHistory(store);
    h.items = (await store.get<WriteRecord[]>('queue', HISTORY_KEY)) ?? [];
    return h;
  }

  async record(r: Omit<WriteRecord, 'saved'>, saved = false): Promise<void> {
    this.items.push({ ...r, saved });
    if (this.items.length > HISTORY_LIMIT) this.items = this.items.slice(this.items.length - HISTORY_LIMIT);
    await this.save();
  }

  async markSaved(key: string): Promise<void> {
    const r = this.items.find((i) => i.key === key);
    if (!r || r.saved) return;
    r.saved = true;
    await this.save();
  }

  async remove(key: string): Promise<void> {
    this.items = this.items.filter((i) => i.key !== key);
    await this.save();
  }

  async clear(): Promise<void> {
    this.items = [];
    await this.save();
  }

  /** The most recent write: the only one that can be undone. */
  last(): WriteRecord | undefined {
    return this.items[this.items.length - 1];
  }

  private async save(): Promise<void> {
    await this.store.set('queue', HISTORY_KEY, this.items);
  }
}
