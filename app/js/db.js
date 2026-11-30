// IndexedDB の小さなラッパー。外部ライブラリなし。
// ストア：progress（語ごとの習熟度）、answers（回答ログ）、confusions（取り違え）、sessions（日ごとの記録）、kv（設定・メタ情報）

const DB_NAME = 'kotodama';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('progress', { keyPath: 'wordId' });
      db.createObjectStore('answers', { keyPath: 'n', autoIncrement: true });
      db.createObjectStore('confusions', { keyPath: 'key' });
      db.createObjectStore('sessions', { keyPath: 'date' });
      db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export async function get(name, key) { return wrap((await store(name)).get(key)); }
export async function getAll(name) { return wrap((await store(name)).getAll()); }
export async function put(name, value) { return wrap((await store(name, 'readwrite')).put(value)); }
export async function add(name, value) { return wrap((await store(name, 'readwrite')).add(value)); }

export async function putMany(name, values) {
  const db = await open();
  const tx = db.transaction(name, 'readwrite');
  const s = tx.objectStore(name);
  for (const v of values) s.put(v);
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}

export async function clearAll() {
  const db = await open();
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}

// 設定・メタ情報（kv ストア）
export async function getKV(key, fallback) {
  const r = await get('kv', key);
  return r ? r.value : fallback;
}
export async function setKV(key, value) { return put('kv', { key, value }); }

// バックアップ：全ストアを1つの JSON にする／戻す
export async function exportAll() {
  const out = { app: 'kotodama', format: 1, exportedAt: new Date().toISOString(), stores: {} };
  for (const n of ['progress', 'answers', 'confusions', 'sessions', 'kv']) out.stores[n] = await getAll(n);
  return out;
}

export async function importAll(data) {
  if (!data || data.app !== 'kotodama' || !data.stores) throw new Error('このアプリのバックアップではありません');
  await clearAll();
  for (const [n, rows] of Object.entries(data.stores)) {
    if (['progress', 'answers', 'confusions', 'sessions', 'kv'].includes(n) && Array.isArray(rows)) await putMany(n, rows);
  }
}
