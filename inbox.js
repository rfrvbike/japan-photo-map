// JPM12a
(() => {
  'use strict';
  const DB = 'japan-photo-map-inbox-v1';
  const OLD = 'japan-photo-map-share-v1';
  const META = './_shared/meta.json';
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const q = req.result.createObjectStore('pending', { keyPath: 'id' });
        q.createIndex('receivedAt', 'receivedAt');
        req.result.createObjectStore('legacyDone');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  }

  // Resolve only after the transaction has committed, never on request success.
  async function run(store, mode, op) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode, { durability: 'strict' });
        tx.onabort = () => reject(tx.error || new Error('共有の保存処理が中断されました'));
        const req = op(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
      });
    } finally { db.close(); }
  }

  if (typeof window === 'undefined') {
    self.JPMInboxReceiver = async ({ files, title, text, url }) => {
      const item = {
        id: crypto.randomUUID(), receivedAt: Date.now(), title, text, url,
        files: files.map(f => ({
          blob: f.slice(0, f.size, f.type), name: f.name, lastModified: f.lastModified
        }))
      };
      return run('pending', 'readwrite', q => q.add(item));
    };
    return;
  }

  // Preserve pre-upgrade payloads. Record consumption separately so a later
  // legacy share cannot be erased by a reader of an earlier one.
  async function legacy() {
    if (!('caches' in window)) return null;
    const res = await caches.match(META, { cacheName: OLD });
    if (!res) return null;
    const bytes = await res.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const id = 'legacy-' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
    if (await run('legacyDone', 'readonly', q => q.get(id))) return null;
    return { id, bytes };
  }

  async function list() {
    const ids = await run('pending', 'readonly', q => q.index('receivedAt').getAllKeys());
    try {
      const old = await legacy();
      if (old) ids.push(old.id);
    } catch (error) {
      if (!ids.length) throw error;
    }
    return ids;
  }

  async function read(id) {
    let row;
    if (id.startsWith('legacy-')) {
      const old = await legacy();
      if (old?.id !== id) return null;
      row = JSON.parse(new TextDecoder().decode(old.bytes));
      if (!Array.isArray(row.files)) throw new Error('旧共有情報を確認できません');
      for (const [i, f] of row.files.entries()) {
        if (f.key !== './_shared/file-' + i) throw new Error('旧共有の写真情報が一致しません');
        const res = await caches.match(f.key, { cacheName: OLD });
        if (!res || res.headers.get('X-File-Name') !== encodeURIComponent(f.name)) {
          throw new Error('旧共有の写真が不足しています');
        }
        f.blob = await res.blob();
      }
      if ((await legacy())?.id !== id) throw new Error('旧共有が更新されました');
    } else {
      row = await run('pending', 'readonly', q => q.get(id));
      if (!row) return null;
    }
    const files = row.files.map(f => new File([f.blob], f.name, {
      type: f.blob.type || f.type || 'image/jpeg', lastModified: f.lastModified
    }));
    return { files, title: row.title, text: row.text, url: row.url };
  }

  async function done(id) {
    if (id.startsWith('legacy-')) {
      return run('legacyDone', 'readwrite', q => q.put(true, id));
    }
    return run('pending', 'readwrite', q => q.delete(id));
  }
  window.Inbox = Object.freeze({ list, read, done });
})();
