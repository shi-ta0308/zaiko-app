// 保存処理はこのファイルに閉じ込める（クラウド保存に変えるときはここだけ差し替える）
let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('zaiko', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('items', mode);
    const req = action(tx.objectStore('items'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const allItems = () => run('readonly', (s) => s.getAll());
export const getItem = (id) => run('readonly', (s) => s.get(id));
export const putItem = (item) => run('readwrite', (s) => s.put({ ...item, updatedAt: Date.now() }));
export const deleteItem = (id) => run('readwrite', (s) => s.delete(id));
export const importItems = (items) => run('readwrite', (s) => { items.forEach((i) => s.put(i)); });
