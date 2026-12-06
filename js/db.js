/* Penyimpanan lokal (IndexedDB) — semua data tersimpan di perangkat, tanpa internet. */
const DB = (() => {
  'use strict';
  const NAME = 'ayu-seserahan';
  const VERSION = 2;
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('orders')) {
            db.createObjectStore('orders', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('photos')) {
            const photos = db.createObjectStore('photos', { keyPath: 'id' });
            photos.createIndex('orderId', 'orderId', { unique: false });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
          // v2: catatan penghapusan yang belum dikirim ke server (sinkronisasi)
          if (!db.objectStoreNames.contains('tombstones')) {
            db.createObjectStore('tombstones', { keyPath: 'key' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          // Jika versi baru aplikasi dibuka di tab lain, tutup koneksi lama agar upgrade tidak terhambat.
          db.onversionchange = () => { db.close(); location.reload(); };
          resolve(db);
        };
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const st = tx.objectStore(store);
      let result;
      const req = fn(st);
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaksi dibatalkan'));
    });
  }

  async function putMany(store, values) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const st = tx.objectStore(store);
      values.forEach((v) => st.put(v));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaksi dibatalkan'));
    });
  }

  async function deleteByIndex(store, index, value) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).index(index).openKeyCursor(IDBKeyRange.only(value));
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) { tx.objectStore(store).delete(cur.primaryKey); cur.continue(); }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  return {
    get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
    getAll: (store) => run(store, 'readonly', (s) => s.getAll()),
    put: (store, value) => run(store, 'readwrite', (s) => s.put(value)),
    del: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
    clear: (store) => run(store, 'readwrite', (s) => s.clear()),
    byIndex: (store, index, value) => run(store, 'readonly', (s) => s.index(index).getAll(value)),
    putMany,
    deleteByIndex,
  };
})();
