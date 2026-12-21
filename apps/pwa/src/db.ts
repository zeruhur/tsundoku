/** A small key-value store on IndexedDB, with a memory fallback (tests, private windows). */
export type Change = [StoreName, string, unknown?];
export interface KvStore {
  persistent: boolean;
  commit(changes: Change[], guard?: [string, string | undefined]): Promise<void>;
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  set<T>(store: StoreName, key: string, value: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
}

/** `files`: the last version of the data files; `misses`: cover URLs without an image; `queue`: writes waiting for GitHub; `covers`: the cover source found for each book. */
export type StoreName = 'files' | 'misses' | 'queue' | 'covers';

const DB_NAME = 'tsundoku';
const STORES: StoreName[] = ['files', 'misses', 'queue', 'covers'];

export function memoryStore(): KvStore {
  const maps = new Map<StoreName, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
  return {
    persistent: false,
    async commit(changes, guard) {
      if (guard && maps.get('files')!.get(guard[0]) !== guard[1]) throw stale();
      for (const [s, k, v] of changes) {
        if (v === undefined) maps.get(s)!.delete(k);
        else maps.get(s)!.set(k, v);
      }
    },
    async get<T>(store: StoreName, key: string) {
      return maps.get(store)!.get(key) as T | undefined;
    },
    async set<T>(store: StoreName, key: string, value: T) {
      maps.get(store)!.set(key, value);
    },
    async delete(store: StoreName, key: string) {
      maps.get(store)!.delete(key);
    },
  };
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function openStore(): Promise<KvStore> {
  if (typeof indexedDB === 'undefined') return memoryStore();
  let db: IDBDatabase;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 3);
      open.onupgradeneeded = () => {
        for (const s of STORES) if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  } catch {
    return memoryStore();
  }
  // A request may succeed and the enclosing transaction still abort (quota, I/O).
  const commit: KvStore['commit'] = (changes, guard) =>
    new Promise((resolve, reject) => {
      const stores = new Set(changes.map(([s]) => s));
      if (guard) stores.add('files');
      const tx = db.transaction([...stores], 'readwrite');
      let reason: unknown;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(reason ?? tx.error ?? Error('Storage interrupted.'));
      function write() {
        try {
          for (const [s, k, v] of changes) {
            const bucket = tx.objectStore(s);
            if (v === undefined) bucket.delete(k);
            else bucket.put(v, k);
          }
        } catch (e) {
          reason = e;
          try {
            tx.abort();
          } catch {
            /* Already aborted. */
          }
        }
      }
      if (!guard) return write();
      const read = tx.objectStore('files').get(guard[0]);
      read.onsuccess = () => {
        if (read.result !== guard[1]) {
          reason = stale();
          tx.abort();
        } else write();
      };
    });
  return {
    persistent: true,
    commit,
    async get<T>(store: StoreName, key: string) {
      return (await request(db.transaction(store).objectStore(store).get(key))) as T | undefined;
    },
    set: (s, k, v) => commit([[s, k, v]]),
    delete: (s, k) => commit([[s, k]]),
  };
}
function stale() {
  return Error('The library changed in another tab. Reload before trying again.');
}
