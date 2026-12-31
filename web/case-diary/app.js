/* Case diary — app features for the standalone version:
   install, backup and restore, reminders, app lock, delete all data, court website links. */
(() => {
  const S = window.CASE_DIARY_STANDALONE; if (!S) return;
  const { db, downloads, assets } = S;
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const plus = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
  const fmt = s => s ? s.split('-').reverse().join('.') : '';
  const say = t => { const el = $('#toast'); if (!el) return alert(t); el.textContent = t; el.style.display = 'block'; clearTimeout(say.t); say.t = setTimeout(() => el.style.display = 'none', 4000); };
  const SC = 'https://www.supremecourt.gov.bd/web/';

  /* ---------- service worker (offline + install) ---------- */
  let swReg = null;
  const ANDROID = !!window.AndroidBridge;
  if (!ANDROID && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  }
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const b = $('#apInstall'); if (b) b.hidden = false; });

  /* ---------- Settings: "This app" panel ---------- */
  const box = document.createElement('div');
  box.innerHTML = `
<fieldset id="apApp"><legend>This app on your phone or computer</legend>
<p class="hint" style="margin-top:0">Everything is saved on this device only. Nothing is sent to any server. Back up regularly and keep the file safe (Google Drive, e-mail to yourself), because clearing the browser or uninstalling the app removes the data.</p>
<div class="btnrow"><button class="btn main" type="button" id="apInstall" hidden>Install as an app</button>
<button class="btn blue" type="button" id="apBackup">Back up everything (.json)</button>
<label class="btn" style="color:var(--ink)">Restore from a backup<input type="file" id="apRestore" accept=".json,application/json" hidden></label></div>
<p class="hint" id="apInstallHint">To install: in Chrome on Android open the menu (⋮) and choose “Add to Home screen” or “Install app”. On iPhone: Safari, Share, “Add to Home Screen”.</p>
<p class="hint">Restore also accepts the “full backup (.json)” downloaded from the Case diary inside Claude, so you can bring all your cases here.</p>
<p class="status" id="apMsg"></p>
</fieldset>
<fieldset><legend>Daily reminders</legend>
<p class="hint" style="margin-top:0">When you open the app each day it reminds you of today's and tomorrow's cases, tasks due, and interim orders that end soon or must be filed for.</p>
<div class="btnrow"><button class="btn blue" type="button" id="apNotif">Turn on notifications</button><button class="btn" type="button" id="apNotifTest">Show today's reminder now</button></div>
<p class="status" id="apNotifMsg"></p>
</fieldset>
<fieldset><legend>App lock</legend>
<p class="hint" style="margin-top:0">Ask for a PIN when the app opens. This keeps casual eyes out; it does not encrypt the data.</p>
<div class="grid3"><label>New PIN (4 to 8 digits)<input type="password" id="apPin" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label>Repeat PIN<input type="password" id="apPin2" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
<div class="btnrow"><button class="btn blue" type="button" id="apPinSet">Set PIN</button><button class="btn" type="button" id="apPinOff">Remove PIN</button></div>
<p class="status" id="apPinMsg"></p>
</fieldset>
<fieldset><legend>Supreme Court website</legend>
<div class="btnrow">
<a class="btn sm" target="_blank" rel="noopener" href="${SC}?page=case_search.php&amp;menu=11">Case search</a>
<a class="btn sm" target="_blank" rel="noopener" href="${SC}?page=bench_list.php&amp;menu=00&amp;div_id=2">High Court Division bench list</a>
<a class="btn sm" target="_blank" rel="noopener" href="${SC}?page=bench_list_app.php&amp;menu=01&amp;div_id=1">Appellate Division bench list</a>
<a class="btn sm" target="_blank" rel="noopener" href="${SC}?page=calendar.php&amp;menu=00">Court calendar</a>
<a class="btn sm" target="_blank" rel="noopener" href="${SC}?page=notices.php&amp;menu=11&amp;notice_type=1">Notices</a>
</div>
</fieldset>
<fieldset><legend>Delete all data</legend>
<p class="hint" style="margin-top:0">Removes every case, contact, library entry, setting and attached file from this device. Make a backup first.</p>
<div class="grid3"><label>Type DELETE to confirm<input id="apDelT" autocomplete="off"></label></div>
<div class="btnrow"><button class="btn quiet" type="button" id="apDel" style="color:var(--red)">Delete everything on this device</button></div>
</fieldset>`;
  const sv = $('#v-settings .wrap'), foot = sv && sv.querySelector('.foot');
  if (sv) sv.insertBefore(box, foot);
  if (foot) foot.innerHTML = '<p>Settings are saved on this device and used by every draft and alert.</p>';
  if (ANDROID || window.matchMedia('(display-mode: standalone)').matches) $('#apInstallHint').textContent = 'The app is installed on this device.';
  if (ANDROID) { $('#apApp legend').textContent = 'Backup and restore'; $('#apApp .hint').textContent = 'Everything is saved on this phone only. Nothing is sent to any server. Back up regularly and keep the file safe (Google Drive, e-mail to yourself), because uninstalling the app or clearing its storage removes the data. Backups are saved in the Downloads folder.'; }

  $('#apInstall').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('#apInstall').hidden = true; });

  /* ---------- backup ---------- */
  const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const unb64 = (s, type) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type || 'application/octet-stream' }); };
  $('#apBackup').addEventListener('click', async () => {
    try {
      $('#apMsg').textContent = 'Preparing the backup…';
      const docs = await db._dumpAll();
      const files = []; for (const f of await assets._all()) files.push({ id: f.id, name: f.name, type: f.type, data: await b64(f.blob) });
      const n = Object.keys(docs.cases || {}).length;
      await downloads.save({ filename: `case-diary-backup-${today()}.json`, data: JSON.stringify({ format: 'case-diary-device', version: 1, exported: new Date().toISOString(), docs, files }) });
      localStorage.setItem('cd-lastBackup', today());
      $('#apMsg').textContent = `Backup of ${n} case${n === 1 ? '' : 's'} and ${files.length} file${files.length === 1 ? '' : 's'} saved.`;
    } catch (e) { $('#apMsg').textContent = 'The backup could not be made: ' + (e && e.message || e); }
  });
  $('#apRestore').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let o; try { o = JSON.parse(await f.text()); } catch (err) { $('#apMsg').textContent = 'That file is not a Case diary backup.'; return; }
    let docs = null, files = [];
    if (o && o.format === 'case-diary-device' && o.docs) { docs = o.docs; files = o.files || []; }
    else if (o && Array.isArray(o.cases)) {               // backup downloaded from the diary inside Claude
      docs = { cases: {}, contacts: o.contacts || {}, library: o.library || {}, settings: {} };
      for (const c of o.cases) { const { _id, ...d } = c; docs.cases[_id || ('c' + Math.random().toString(36).slice(2))] = d; }
      if (o.settings) docs.settings.main = o.settings;
    }
    if (!docs) { $('#apMsg').textContent = 'That file is not a Case diary backup.'; return; }
    const n = Object.keys(docs.cases || {}).length;
    const have = Object.keys((await db._dumpAll()).cases || {}).length;
    if (!confirm(`Restore ${n} case${n === 1 ? '' : 's'} from this backup?` + (have ? `\n\nThe ${have} case${have === 1 ? '' : 's'} now on this device will be replaced.` : ''))) return;
    try {
      await db._replaceAll(docs);
      for (const x of files) if (x && x.id && x.data) await assets._put(x.id, { blob: unb64(x.data, x.type), name: x.name, type: x.type });
      $('#apMsg').textContent = `Restored ${n} case${n === 1 ? '' : 's'}${files.length ? ' and ' + files.length + ' files' : ''}.`;
      say('Backup restored');
    } catch (err) { $('#apMsg').textContent = 'The backup could not be restored: ' + (err && err.message || err); }
  });

  /* ---------- delete all ---------- */
  $('#apDel').addEventListener('click', async () => {
    if ($('#apDelT').value.trim() !== 'DELETE') { say('Type DELETE in the box first.'); return; }
    if (!confirm('Delete every case, contact and file on this device? This cannot be undone.')) return;
    await db._wipe(); localStorage.removeItem('cd-pin'); $('#apDelT').value = ''; say('All data deleted from this device.');
  });

  /* ---------- reminders ---------- */
  /* On Android the reminders are real scheduled notifications: each time the app opens it
     works out the reminder for each of the next 14 mornings and hands them to the phone. */
  async function digestFor(day) {
    const set = (await db.doc('settings/main').get()).data() || {};
    const a2 = +set.a2 || 15, buffer = +set.buffer || 7;
    const t = day, tm = plus(t, 1); const L = [];
    const nm = c => c.no ? `${c.type} ${c.no}/${c.year}` : c.type;
    const cs = (await db.collection('cases').get()).docs.map(d => d.data()).filter(c => c.stage !== 'Disposed');
    const onT = cs.filter(c => c.nextDate === t), onTm = cs.filter(c => c.nextDate === tm);
    if (onT.length) L.push(`Today ${onT.length}: ` + onT.slice(0, 4).map(nm).join('; '));
    if (onTm.length) L.push(`Tomorrow ${onTm.length}: ` + onTm.slice(0, 4).map(nm).join('; '));
    const ending = cs.filter(c => c.expiry && c.expiry >= t && c.expiry <= plus(t, a2)).sort((a, b) => a.expiry.localeCompare(b.expiry));
    if (ending.length) L.push('Interim order ending: ' + ending.slice(0, 3).map(c => `${nm(c)} on ${fmt(c.expiry)}`).join('; '));
    const fileNow = cs.filter(c => c.expiry && plus(c.expiry, -buffer) <= t && c.expiry >= t);
    if (fileNow.length) L.push('File extension now: ' + fileNow.slice(0, 3).map(nm).join('; '));
    const adLast = c => { if (!c.adJdate) return ''; let n = +c.adLimit || 60; if (c.adCcApplied && c.adCcGot && c.adCcGot > c.adCcApplied) n += Math.round((new Date(c.adCcGot) - new Date(c.adCcApplied)) / 864e5); return plus(c.adJdate, n); };
    const adDue = cs.filter(c => c.court === 'Appellate Division' && (c.stage === 'To file' || c.adLeave === 'Leave petition to be filed') && adLast(c) && adLast(c) >= t && adLast(c) <= plus(t, a2)).sort((x, y) => adLast(x).localeCompare(adLast(y)));
    if (adDue.length) L.push('File in Appellate Division: ' + adDue.slice(0, 3).map(c => `${nm(c)} by ${fmt(adLast(c))}`).join('; '));
    let tasks = 0; cs.forEach(c => (c.tasks || []).forEach(x => { if (!x.done && x.d && x.d <= t) tasks++; })); if (tasks) L.push(`${tasks} task${tasks > 1 ? 's' : ''} due or overdue`);
    return L;
  }
  const digest = async () => { const L = await digestFor(today()); const lb = localStorage.getItem('cd-lastBackup'); if (L.length && (!lb || lb < plus(today(), -14))) L.push('Back up your diary (Settings).'); return L; };
  const remindHour = () => +(localStorage.getItem('cd-hour') || 8);
  async function scheduleAndroid() {
    if (!ANDROID || !window.AndroidBridge.scheduleReminders) return;
    const out = []; const now = Date.now();
    for (let i = 0; i < 14; i++) {
      const d = plus(today(), i); const [y, m, dd] = d.split('-').map(Number);
      const at = new Date(y, m - 1, dd, remindHour(), 0, 0).getTime(); if (at <= now) continue;
      const L = await digestFor(d); if (L.length) out.push({ at, title: 'Case diary', body: L.join('\n') });
    }
    window.AndroidBridge.scheduleReminders(JSON.stringify(out));
  }
  async function notify(force) {
    if (ANDROID) { if (force) { const L = await digest(); window.AndroidBridge.notifyNow('Case diary', L.length ? L.join('\n') : 'Nothing due today.'); } return true; }
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    if (!force && localStorage.getItem('cd-notified') === today()) return true;
    const L = await digest(); localStorage.setItem('cd-notified', today());
    if (!L.length && !force) return true;
    const body = L.length ? L.join('\n') : 'Nothing due today.';
    const opt = { body, tag: 'case-diary-daily', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './#home' } };
    try { const r = swReg || (navigator.serviceWorker && await navigator.serviceWorker.ready); if (r) await r.showNotification('Case diary', opt); else new Notification('Case diary', opt); } catch (e) { try { new Notification('Case diary', opt); } catch (_) {} }
    return true;
  }
  const notifState = () => {
    const m = $('#apNotifMsg');
    if (ANDROID) { const ok = window.AndroidBridge.notificationsAllowed() === 'yes'; m.textContent = ok ? `Notifications are on. You get a reminder at ${remindHour()}:00 each morning when something is due.` : 'Notifications are off. Press “Turn on notifications”.'; $('#apNotif').hidden = ok; return; }
    if (!('Notification' in window)) { m.textContent = 'This browser does not support notifications.'; $('#apNotif').hidden = true; return; }
    m.textContent = { granted: 'Notifications are on.', denied: 'Notifications are blocked. Allow them in the browser or phone settings for this app.', default: '' }[Notification.permission]; $('#apNotif').hidden = Notification.permission === 'granted';
  };
  if (ANDROID) {
    const fs = document.querySelector('#apNotif').closest('fieldset');
    fs.querySelector('.hint').textContent = 'The phone reminds you each morning of that day\'s and the next day\'s cases, tasks due, and interim orders that end soon or must be filed for. Open the app after adding cases so the reminders are brought up to date.';
    const lab = document.createElement('label'); lab.style.cssText = 'max-width:220px;margin-top:10px';
    lab.innerHTML = 'Reminder time<select id="apHour">' + [6, 7, 8, 9, 10, 18, 19, 20, 21].map(h => `<option value="${h}">${h}:00</option>`).join('') + '</select>';
    fs.insertBefore(lab, fs.querySelector('.btnrow')); $('#apHour').value = String(remindHour());
    $('#apHour').addEventListener('change', e => { localStorage.setItem('cd-hour', e.target.value); scheduleAndroid(); notifState(); });
    window.caseDiaryNotifChanged = () => { notifState(); scheduleAndroid(); };
    ['cases', 'settings'].forEach(c => { let t = null; db.collection(c).onSnapshot(() => { clearTimeout(t); t = setTimeout(scheduleAndroid, 1500); }); });
  }
  $('#apNotif').addEventListener('click', async () => { if (ANDROID) { window.AndroidBridge.requestNotifications(); return; } if (!('Notification' in window)) return; await Notification.requestPermission(); notifState(); notify(true); });
  $('#apNotifTest').addEventListener('click', async () => { const L = await digest(); if (!(await notify(true))) alert(L.length ? L.join('\n') : 'Nothing due today.'); });
  notifState();
  if (!ANDROID) { setTimeout(() => notify(false), 4000); setInterval(() => notify(false), 30 * 60 * 1000); }

  /* ---------- app lock ---------- */
  const hash = async s => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('case-diary:' + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const pinMsg = () => { $('#apPinMsg').textContent = localStorage.getItem('cd-pin') ? 'A PIN is set.' : 'No PIN set.'; };
  $('#apPinSet').addEventListener('click', async () => {
    const a = $('#apPin').value, b = $('#apPin2').value;
    if (!/^\d{4,8}$/.test(a)) { $('#apPinMsg').textContent = 'Use 4 to 8 digits.'; return; }
    if (a !== b) { $('#apPinMsg').textContent = 'The two PINs are not the same.'; return; }
    localStorage.setItem('cd-pin', await hash(a)); $('#apPin').value = $('#apPin2').value = ''; pinMsg(); say('PIN set');
  });
  $('#apPinOff').addEventListener('click', () => { localStorage.removeItem('cd-pin'); pinMsg(); say('PIN removed'); });
  pinMsg();
  function lock() {
    const h = localStorage.getItem('cd-pin'); if (!h || !crypto.subtle) return;
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:100;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:20px';
    o.innerHTML = `<form style="max-width:320px;width:100%;text-align:center"><h2 style="margin:0 0 12px">Case diary</h2><label>Enter PIN<input type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" style="text-align:center;font-size:22px;letter-spacing:6px"></label><button class="btn main" style="margin-top:12px;width:100%">Unlock</button><p class="status err" aria-live="polite"></p></form>`;
    document.body.appendChild(o); const inp = o.querySelector('input'); setTimeout(() => inp.focus(), 50);
    o.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); if (await hash(inp.value) === h) o.remove(); else { o.querySelector('p').textContent = 'Wrong PIN.'; inp.value = ''; } });
  }
  lock();
})();
