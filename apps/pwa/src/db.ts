/** A small key-value store on IndexedDB, with a memory fallback (tests, private windows). */
export interface KvStore {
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
  const tx = (store: StoreName, mode: IDBTransactionMode) => db.transaction(store, mode).objectStore(store);
  return {
    async get<T>(store: StoreName, key: string) {
      return (await request(tx(store, 'readonly').get(key))) as T | undefined;
    },
    async set<T>(store: StoreName, key: string, value: T) {
      await request(tx(store, 'readwrite').put(value, key));
    },
    async delete(store: StoreName, key: string) {
      await request(tx(store, 'readwrite').delete(key));
    },
  };
}
