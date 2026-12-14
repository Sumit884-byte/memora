// Local-only persistence in IndexedDB. Nothing leaves the device.
// Falls back to memory if IndexedDB is unavailable (e.g. some private modes).

const DB_NAME = 'memora';
const DB_VERSION = 2;
const STORES = ['progress', 'packs', 'settings', 'summaries', 'tests'];

let dbPromise = null;
const memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
let useMemory = false;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      useMemory = true;
      return resolve(null);
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) {
          db.createObjectStore(s, s === 'summaries' ? { autoIncrement: true } : undefined);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      useMemory = true;
      resolve(null);
    };
  });
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then((db) => {
    if (useMemory || !db) return fn(null, memory[store]);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  });
}

export const db = {
  get: (store, key) => run(store, 'readonly', (os, mem) => (os ? os.get(key) : mem.get(key))),
  put: (store, key, value) =>
    run(store, 'readwrite', (os, mem) => (os ? (key === undefined ? os.put(value) : os.put(value, key)) : mem.set(key ?? mem.size + 1, value))),
  delete: (store, key) => run(store, 'readwrite', (os, mem) => (os ? os.delete(key) : mem.delete(key))),
  getAll: (store) => run(store, 'readonly', (os, mem) => (os ? os.getAll() : [...mem.values()])),
  clear: (store) => run(store, 'readwrite', (os, mem) => (os ? os.clear() : mem.clear())),
  isPersistentStorage: async () => (await open(), !useMemory),
};

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* best effort */
  }
}
