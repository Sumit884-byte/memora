// Local-only persistence in IndexedDB. Nothing leaves the device.
// Supports multiple isolated learner profiles: the original default profile
// keeps the 'memora' database, while every additional profile gets its own
// dedicated 'memora-learner-<id>' database so learner data never mixes.
// Falls back to memory if IndexedDB is unavailable (e.g. Node tests / private mode).

const DEFAULT_DB_NAME = 'memora';
const DB_VERSION = 3;
const STORES = ['progress', 'packs', 'settings', 'summaries', 'tests', 'assignments'];

let activeDbName = DEFAULT_DB_NAME;
let dbPromise = null;
const memoryByDb = new Map();
let useMemory = false;

function getMemory(name = activeDbName) {
  let mem = memoryByDb.get(name);
  if (!mem) {
    mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    memoryByDb.set(name, mem);
  }
  return mem;
}

function open() {
  if (dbPromise) return dbPromise;
  const targetName = activeDbName;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      useMemory = true;
      return resolve(null);
    }
    const req = indexedDB.open(targetName, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      for (const s of STORES) {
        if (!database.objectStoreNames.contains(s)) {
          database.createObjectStore(s, s === 'summaries' ? { autoIncrement: true } : undefined);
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
  const mem = getMemory(activeDbName);
  return open().then((database) => {
    if (useMemory || !database) return fn(null, mem[store]);
    return new Promise((resolve, reject) => {
      const tx = database.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  });
}

export function getActiveDbName() {
  return activeDbName;
}

export async function switchDatabase(dbName) {
  const nextName = dbName || DEFAULT_DB_NAME;
  if (nextName === activeDbName && dbPromise) return activeDbName;
  if (dbPromise) {
    try {
      const prev = await dbPromise;
      prev?.close?.();
    } catch {
      /* ignore close errors */
    }
  }
  activeDbName = nextName;
  dbPromise = null;
  await open();
  return activeDbName;
}

export async function deleteLearnerDatabase(dbName) {
  if (!dbName || dbName === DEFAULT_DB_NAME) {
    throw new Error('Refusing to delete the default Memora database.');
  }
  memoryByDb.delete(dbName);
  if (dbName === activeDbName) {
    await switchDatabase(DEFAULT_DB_NAME);
  }
  if (typeof indexedDB === 'undefined') return;
  await new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

export const db = {
  get: (store, key) => run(store, 'readonly', (os, mem) => (os ? os.get(key) : mem.get(key))),
  put: (store, key, value) =>
    run(store, 'readwrite', (os, mem) =>
      os ? (key === undefined ? os.put(value) : os.put(value, key)) : mem.set(key ?? mem.size + 1, value),
    ),
  delete: (store, key) => run(store, 'readwrite', (os, mem) => (os ? os.delete(key) : mem.delete(key))),
  getAll: (store) => run(store, 'readonly', (os, mem) => (os ? os.getAll() : [...mem.values()])),
  clear: (store) => run(store, 'readwrite', (os, mem) => (os ? os.clear() : mem.clear())),
  isPersistentStorage: async () => (await open(), !useMemory),
  getActiveDbName,
  switchDatabase,
  deleteLearnerDatabase,
};

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* best effort */
  }
}

export { DEFAULT_DB_NAME, STORES };
