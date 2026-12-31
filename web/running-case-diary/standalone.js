/* Case diary — standalone runtime.
   Replaces the services the page had inside Claude (database, downloads, file storage)
   with storage on this device (IndexedDB), so the diary works as an installable app, offline. */
(() => {
  const DB_NAME = 'running-case-diary', DB_VER = 1;
  let idb = null;
  const open = () => idb || (idb = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs'); if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const s = t.objectStore(store); let out; Promise.resolve(fn(s)).then(v => out = v); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Not saved')); }); };
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  /* ---- documents: path "collection/id" -> data ---- */
  const cache = new Map();            // collection -> Map(id -> data)
  const listeners = new Map();        // collection -> Set(cb)
  let ready = null;
  const clone = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  const load = () => ready || (ready = tx('docs', 'readonly', async s => {
    const keys = await reqP(s.getAllKeys()); const vals = await reqP(s.getAll());
    keys.forEach((k, i) => { const [c, ...rest] = String(k).split('/'); const id = rest.join('/'); if (!cache.has(c)) cache.set(c, new Map()); cache.get(c).set(id, vals[i]); });
  }));
  const snap = c => ({ docs: [...(cache.get(c) || new Map()).entries()].map(([id, d]) => ({ id, data: () => clone(d), exists: true })), size: (cache.get(c) || new Map()).size, empty: !(cache.get(c) || new Map()).size });
  const emit = c => (listeners.get(c) || new Set()).forEach(cb => { try { cb(snap(c)); } catch (e) { console.error(e); } });
  const split = p => { const i = String(p).indexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };
  const clean = v => JSON.parse(JSON.stringify(v ?? {}));   // drops undefined, like a cloud database would

  async function put(path, data) { await load(); const [c, id] = split(path); const v = clean(data); await tx('docs', 'readwrite', s => s.put(v, path)); if (!cache.has(c)) cache.set(c, new Map()); cache.get(c).set(id, v); emit(c); }
  async function del(path) { await load(); const [c, id] = split(path); await tx('docs', 'readwrite', s => s.delete(path)); cache.get(c)?.delete(id); emit(c); }

  const db = {
    doc(path) {
      return {
        id: split(path)[1],
        async get() { await load(); const [c, id] = split(path); const d = cache.get(c)?.get(id); return { id, exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)) }; },
        set: data => put(path, data),
        async update(patch) { await load(); const [c, id] = split(path); const old = cache.get(c)?.get(id); if (old === undefined) throw new Error('This record no longer exists.'); return put(path, { ...old, ...patch }); },
        delete: () => del(path)
      };
    },
    collection(c) {
      return {
        doc: id => db.doc(c + '/' + id),
        async get() { await load(); return snap(c); },
        onSnapshot(cb, err) {
          if (!listeners.has(c)) listeners.set(c, new Set()); listeners.get(c).add(cb);
          load().then(() => cb(snap(c))).catch(e => err && err(e));
          return () => listeners.get(c).delete(cb);
        }
      };
    },
    /* used by backup restore and "delete all data" */
    async _dumpAll() { await load(); const o = {}; for (const [c, m] of cache) o[c] = Object.fromEntries(m); return o; },
    async _replaceAll(obj) {
      await load();
      await tx('docs', 'readwrite', s => { s.clear(); for (const [c, m] of Object.entries(obj || {})) for (const [id, d] of Object.entries(m || {})) s.put(clean(d), c + '/' + id); });
      const cols = new Set([...cache.keys(), ...Object.keys(obj || {})]); cache.clear();
      for (const [c, m] of Object.entries(obj || {})) cache.set(c, new Map(Object.entries(m || {}).map(([k, v]) => [k, clean(v)])));
      cols.forEach(emit);
    },
    async _wipe() { await this._replaceAll({}); await tx('blobs', 'readwrite', s => s.clear()); }
  };

  const blobB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  /* ---- downloads ---- */
  const downloads = {
    async save({ filename, data, type }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: type || (/\.docx$/i.test(filename) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : /\.json$/i.test(filename) ? 'application/json' : /\.csv$/i.test(filename) ? 'text/csv;charset=utf-8' : 'application/octet-stream') });
      if (window.AndroidBridge) { const d = await blobB64(blob); const r = window.AndroidBridge.saveFile(filename, blob.type, d); if (r !== 'ok') throw new Error(r || 'Not saved'); return; }
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && /Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    }
  };

  /* ---- order files kept on this device ---- */
  const assets = {
    async upload(file) {
      if (file.size > 25 * 1024 * 1024) throw new Error('That file is larger than 25 MB.');
      const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      await tx('blobs', 'readwrite', s => s.put({ blob: file, name: file.name, type: file.type }, id));
      return { id };
    },
    async get(id) { return tx('blobs', 'readonly', async s => reqP(s.get(id))); },
    async _all() { return tx('blobs', 'readonly', async s => { const k = await reqP(s.getAllKeys()); const v = await reqP(s.getAll()); return k.map((id, i) => ({ id, ...v[i] })); }); },
    async _put(id, rec) { await tx('blobs', 'readwrite', s => s.put(rec, id)); return id; }
  };
  /* open attached files (the page links them as /_blob/<id>) */
  document.addEventListener('click', async e => {
    const a = e.target.closest && e.target.closest('a[href*="/_blob/"]'); if (!a) return;
    e.preventDefault();
    const id = decodeURIComponent(a.getAttribute('href').split('/_blob/')[1] || '');
    if (window.AndroidBridge) { const rec = await assets.get(id).catch(() => null); if (!rec) { alert('This file is not on this device. Attach it again here.'); return; } const r = window.AndroidBridge.openFile(rec.name || 'order', rec.type || rec.blob.type || 'application/octet-stream', await blobB64(rec.blob)); if (r !== 'ok') alert(r); return; }
    const w = window.open('', '_blank');
    const rec = await assets.get(id).catch(() => null);
    if (!rec) { if (w) w.close(); alert('This file is not on this device. Files attached inside Claude stay there; attach it again here.'); return; }
    const u = URL.createObjectURL(rec.blob); if (w) w.location = u; else location.href = u;
  }, true);

  window.CASE_DIARY_STANDALONE = { db, downloads, assets };
  window.claude = { use: async n => ({ db, downloads, assets }[n] || null) };
})();
