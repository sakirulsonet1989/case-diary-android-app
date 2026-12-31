/* Running Case Diary on claude.ai: the same diary, with its records kept in the owner's Claude storage
   (so the link shows the same cases on every phone and computer) and order files kept as Claude uploads. */
(() => {
  const COLS = ['cases', 'drafts', 'settings', 'phonebook'];
  const live = (async () => {
    const c = window.claude;
    if (!c || !c.use) return {};
    const [db, assets, downloads] = await Promise.all(['db', 'assets', 'downloads'].map(n => c.use(n).catch(() => null)));
    return { db, assets, downloads };
  })();
  const banner = msg => { let b = document.getElementById('cloudMsg'); if (!b) { b = document.createElement('div'); b.id = 'cloudMsg'; b.setAttribute('role', 'status'); b.style.cssText = 'background:#9a5b00;color:#fff;padding:10px 16px;font-size:15px'; document.body.prepend(b); } b.textContent = msg; b.hidden = !msg; };
  const need = async () => { const r = await live; if (!r.db) throw new Error('The diary storage is not available. Open this link while signed in to Claude.'); return r.db; };
  const clean = v => JSON.parse(JSON.stringify(v ?? {}));

  let firstData = false;
  setTimeout(() => { if (!firstData) banner('Still loading your diary… check the internet connection. Nothing is lost.'); }, 10000);

  const db = {
    doc(path) {
      return {
        async get() { return (await need()).doc(path).get(); },
        async set(data) { return (await need()).doc(path).set(clean(data)); },
        async update(patch) { return (await need()).doc(path).update(clean(patch)); },
        async delete() { return (await need()).doc(path).delete(); }
      };
    },
    collection(name) {
      return {
        async get() { return (await need()).collection(name).get(); },
        onSnapshot(cb, err) {
          let off = null, stop = false;
          live.then(r => {
            if (stop) return;
            if (!r.db) { firstData = true; banner('Open this link while signed in to Claude to see and save your diary.'); cb({ docs: [] }); return; }
            off = r.db.collection(name).onSnapshot(s => { firstData = true; banner(''); cb(s); }, e => { banner('Could not load the diary: ' + (e && e.message || e)); if (err) err(e); });
          });
          return () => { stop = true; if (typeof off === 'function') off(); };
        }
      };
    },
    async _dumpAll() {
      const d = await need(), o = {};
      for (const c of COLS) { const s = await d.collection(c).get(); o[c] = {}; for (const x of s.docs) o[c][x.id] = x.data(); }
      return o;
    },
    async _replaceAll(obj) {
      const d = await need();
      for (const c of COLS) { const s = await d.collection(c).get(); for (const x of s.docs) await d.doc(c + '/' + x.id).delete(); }
      for (const [c, m] of Object.entries(obj || {})) if (COLS.includes(c)) for (const [id, v] of Object.entries(m || {})) await d.doc(c + '/' + id).set(clean(v));
    },
    async _wipe() { await this._replaceAll({}); }
  };

  const assets = {
    async upload(file) {
      const r = await live; if (!r.assets) throw new Error('Attaching files needs you to be signed in as the owner.');
      const a = await r.assets.upload(file); return { id: a.id };
    },
    /* backup files: the order files stay in Claude storage, so a backup holds the records */
    async _all() { return []; },
    async _put(id, rec) {
      const r = await live; if (!r.assets) throw new Error('Adding files needs you to be signed in as the owner.');
      const f = new File([rec.blob], rec.name || 'order', { type: rec.type || rec.blob.type || 'application/octet-stream' });
      const a = await r.assets.upload(f); return a.id;
    }
  };

  const downloads = {
    async save({ filename, data, type }) {
      const r = await live; if (!r.downloads) throw new Error('Saving files is not available here.');
      return r.downloads.save({ filename, data: data instanceof Blob ? data : new Blob([data], { type: type || 'application/json' }) });
    }
  };

  window.CASE_DIARY_STANDALONE = { db, downloads, assets };
})();
