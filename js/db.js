// IndexedDB storage: audio blobs stay on-device (offline-first); small data lives in a key/value store.
const NAME = 'luma-tune-db', V = 3; let db;
const open = () => db ? Promise.resolve(db) : new Promise((res, rej) => {
  const r = indexedDB.open(NAME, V);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' }); if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache'); };
  r.onsuccess = () => { db = r.result; res(db); }; r.onerror = () => rej(r.error);
});
const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
export const allTracks = () => tx('tracks', 'readonly', s => s.getAll());
export const putTrack = t => tx('tracks', 'readwrite', s => s.put(t));
export const delTrack = id => tx('tracks', 'readwrite', s => s.delete(id));
export const kvGet = async (k, d) => { const v = await tx('kv', 'readonly', s => s.get(k)); return v === undefined ? d : v; };
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
export const kvAll = async () => { const d = await open(); return new Promise(res => { const o = {}; const c = d.transaction('kv').objectStore('kv').openCursor(); c.onsuccess = () => { const x = c.result; if (x) { o[x.key] = x.value; x.continue(); } else res(o); }; }); };
export async function storageInfo() { try { const e = await navigator.storage.estimate(); return { used: e.usage || 0, quota: e.quota || 0 }; } catch { return { used: 0, quota: 0 }; } }
export const persist = () => navigator.storage?.persist?.().catch(() => false);
// v4.1 derived-data cache (audio analysis + artwork thumbnails), size-capped with LRU eviction. Never holds the audio itself.
export const cacheGet = k => tx('cache', 'readonly', s => s.get(k));
export const cachePut = (k, v) => tx('cache', 'readwrite', s => s.put(v, k));
export const cacheDel = k => tx('cache', 'readwrite', s => s.delete(k));
export const cacheClear = () => tx('cache', 'readwrite', s => s.clear());
export const cacheAll = async () => { const d = await open(); return new Promise(res => { const o = {}; const c = d.transaction('cache').objectStore('cache').openCursor(); c.onsuccess = () => { const x = c.result; if (x) { o[x.key] = x.value; x.continue(); } else res(o); }; c.onerror = () => res(o); }); };
export const clearHistoryStore = () => kvSet('history', []);
