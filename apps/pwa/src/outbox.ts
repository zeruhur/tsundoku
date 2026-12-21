import type { KvStore } from './db';
import { GitHubError } from './github';
import { RefusedError } from './writer';

/** Lines waiting to be saved on GitHub, as one commit (SPEC 7.4, offline queue). */
export interface PendingWrite {
  key: string;
  destination?: string;
  lines: string[];
  /** What the user did, for the screen and the commit message ("Start The Glass Orchard"). */
  label: string;
  /** ISO timestamp of the action. */
  createdAt: string;
  /** Why the last attempt failed, when it is not just a missing connection. */
  error?: string;
  /** True when GitHub's copy of the file makes the lines invalid: retrying will not help. */
  refused?: boolean;
}

export interface FlushResult {
  sent: PendingWrite[];
  /** Why sending stopped before the end of the queue. */
  stopped?: 'offline' | 'blocked';
}

const QUEUE_KEY = 'pending';

/**
 * The queue of writes, kept in IndexedDB so that it survives a reload. Writes
 * go out in order, one at a time; the first one that fails stops the rest,
 * because a later line may depend on an earlier one (a book added, then
 * started).
 */
export class Outbox {
  items: PendingWrite[] = [];
  sending = false;
  private counter = 0;

  private constructor(private store: KvStore) {}

  static async open(store: KvStore, legacyDestination?: string | null): Promise<Outbox> {
    const box = new Outbox(store);
    box.items = (await store.get<PendingWrite[]>('queue', QUEUE_KEY)) ?? [];
    if (legacyDestination !== undefined && box.items.some((i) => !i.destination)) {
      for (const item of box.items) {
        if (item.destination) continue;
        item.destination = legacyDestination ?? 'unknown';
        if (!legacyDestination) item.error = 'Original repository unknown. Copy these lines before discarding this change.';
      }
      await box.save();
    }
    return box;
  }

  /** All lines still to send, in order: the screens show them as if they were saved. */
  lines(): string[] {
    return this.items.flatMap((i) => i.lines);
  }

  /** The first write that needs the user: refused, or failed for a reason other than the connection. */
  blocked(): PendingWrite | undefined {
    return this.items.find((i) => i.error !== undefined);
  }

  async add(lines: string[], label: string, now = new Date(), destination?: string): Promise<PendingWrite> {
    const item: PendingWrite = { key: `${now.getTime()}-${this.counter++}`, lines, label, createdAt: now.toISOString() };
    if (destination) item.destination = destination;
    this.items.push(item);
    try {
      await this.save();
    } catch (e) {
      this.items = this.items.filter((i) => i !== item);
      throw e;
    }
    return item;
  }

  async discard(key: string): Promise<void> {
    this.items = this.items.filter((i) => i.key !== key);
    await this.save();
  }

  async clear(): Promise<void> {
    this.items = [];
    await this.save();
  }

  /**
   * Sends the queue in order with `send`. A network failure stops quietly
   * (the lines wait for the connection); a refusal or an access problem marks
   * the write and stops until the user retries or discards it. `retry` clears
   * the marks first.
   */
  async flush(send: (item: PendingWrite) => Promise<void>, opts: { retry?: boolean } = {}): Promise<FlushResult> {
    if (this.sending) return { sent: [] };
    this.sending = true;
    const sent: PendingWrite[] = [];
    try {
      if (opts.retry) {
        for (const i of this.items) {
          delete i.error;
          delete i.refused;
        }
      }
      while (this.items.length > 0) {
        const item = this.items[0]!;
        if (item.error !== undefined) return { sent, stopped: 'blocked' };
        try {
          await send(item);
        } catch (e) {
          if (e instanceof RefusedError) {
            item.error = e.message;
            item.refused = true;
          } else if (e instanceof GitHubError && e.status < 500) {
            item.error = e.message;
          } else {
            return { sent, stopped: 'offline' };
          }
          await this.save();
          return { sent, stopped: 'blocked' };
        }
        this.items.shift();
        sent.push(item);
        await this.save();
      }
      return { sent };
    } finally {
      this.sending = false;
    }
  }

  private async save(): Promise<void> {
    await this.store.set('queue', QUEUE_KEY, this.items);
  }
}
