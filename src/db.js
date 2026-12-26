// Almacenamiento local en el celular (IndexedDB).
const STORES = ['services', 'payments', 'files', 'settings'];
let dbp;

function open() {
  dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('mis-servicios', 1);
    req.onupgradeneeded = () => STORES.forEach((s) => req.result.createObjectStore(s, { keyPath: 'id' }));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const req = fn(tx);
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export const all = (s) => run(s, 'readonly', (tx) => tx.objectStore(s).getAll());
export const get = (s, id) => run(s, 'readonly', (tx) => tx.objectStore(s).get(id));
export const put = (s, v) => run(s, 'readwrite', (tx) => tx.objectStore(s).put(v));
export const del = (s, id) => run(s, 'readwrite', (tx) => tx.objectStore(s).delete(id));
export const replaceAll = (data) =>
  run(STORES, 'readwrite', (tx) => {
    for (const s of STORES) {
      const store = tx.objectStore(s);
      store.clear();
      for (const v of data[s] || []) store.put(v);
    }
  });
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
