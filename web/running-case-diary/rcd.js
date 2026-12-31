/* Running Case Diary — running cases with interim orders, their extensions, calls to make, and new drafts. */
(() => {
const S = window.CASE_DIARY_STANDALONE; const { db, downloads, assets } = S;
const A = window.AndroidBridge || null;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => iso(new Date());
const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plus = (s, n) => { const t = parse(s); t.setDate(t.getDate() + n); return iso(t); };
const addMonths = (s, n) => { const [y, m, d] = s.split('-').map(Number); const last = new Date(y, m - 1 + n + 1, 0).getDate(); return iso(new Date(y, m - 1 + n, Math.min(d, last))); };
const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const fmt = s => okDate(s) ? s.split('-').reverse().join('.') : '';
const wday = s => okDate(s) ? parse(s).toLocaleDateString('en-GB', { weekday: 'short' }) : '';
const dayLong = s => parse(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const DEF = { a1: 30, a2: 15, buffer: 7, hour: 9, recall: 3, holidays: [], myWa: '', waSign: '', waMsg: '', waNotify: 'yes' };
const TEXT_SET = ['myWa', 'waSign', 'waMsg', 'waNotify'];
let SET = { ...DEF };
const holiday = s => { if (!okDate(s)) return ''; const w = parse(s).getDay(); if (w === 5) return 'Friday'; if (w === 6) return 'Saturday'; const h = (SET.holidays || []).find(h => s >= h.f && s <= (h.t || h.f)); return h ? (h.n || 'Holiday') : ''; };
const prevWork = s => { let x = s, k = 0; while (holiday(x) && k++ < 90) x = plus(x, -1); return x; };
const calcEnd = (base, mode, n, until) => mode === 'months' && okDate(base) ? addMonths(base, +n || 6) : mode === 'days' && okDate(base) ? plus(base, +n || 0) : mode === 'date' ? (until || '') : '';
const periodText = (mode, n, until) => mode === 'months' ? `${n} month${+n === 1 ? '' : 's'}` : mode === 'days' ? `${n} days` : mode === 'date' ? `until ${fmt(until)}` : mode === 'disposal' ? 'till disposal' : mode === 'further' ? 'until further order' : '';

/* ---------- cases ---------- */
const SHORT = { 'Criminal Miscellaneous Case': 'Crl. Misc.', 'Criminal Revision': 'Crl. Rev.', 'Criminal Appeal': 'Crl. Appeal', 'Writ Petition': 'W.P.', 'Civil Revision': 'Civil Rev.', 'First Appeal': 'F.A.', 'First Miscellaneous Appeal': 'F.M.A.', 'Civil Rule (Miscellaneous)': 'C.R. (Misc.)', 'Civil Petition for Leave to Appeal': 'C.P.', 'Criminal Petition for Leave to Appeal': 'Crl. P.', 'Civil Miscellaneous Petition': 'C.M.P.', 'Criminal Miscellaneous Petition': 'Crl. M.P.' };
const name = c => (SHORT[c.type] || c.type || 'Case') + (c.no ? ` ${c.no}${c.year ? '/' + c.year : ''}` : '');
const running = c => !c.closed;
const fileBy = c => okDate(c.expiry) ? prevWork(plus(c.expiry, -(+SET.buffer || 0))) : '';
const level = c => { if (!running(c) || !okDate(c.expiry)) return null; const d = diff(today(), c.expiry); if (d < 0) return 0; if (d <= (+SET.a2 || 15)) return 15; if (d <= (+SET.a1 || 30)) return 30; return null; };
const what = c => c.interimWhat || 'Interim order';
const telHref = p => 'tel:' + String(p).replace(/[^\d+]/g, '');
const waHref = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0') && d.length === 11) d = '88' + d; return d.length >= 10 ? 'https://wa.me/' + d : ''; };
const people = c => [c.ownerPhone ? { who: 'owner', label: (c.owner || 'Petitioner'), role: 'petitioner', p: c.ownerPhone } : null, c.refPhone ? { who: 'ref', label: (c.ref || 'Reference'), role: 'reference', p: c.refPhone } : null, c.refPhone2 ? { who: 'ref2', label: (c.ref || 'Reference') + ' (2nd)', role: 'reference', p: c.refPhone2 } : null].filter(Boolean);

/* reminder days for a case: first and second reminder, file-by day, day before, end day, then every few days after it ends */
function stages(c, horizon) {
  if (!running(c) || !okDate(c.expiry)) return [];
  const e = c.expiry, out = [];
  const add = (d, kind) => { if (okDate(d) && !out.some(x => x.d === d)) out.push({ d, kind }); };
  add(plus(e, -(+SET.a1 || 30)), 'a1'); add(plus(e, -(+SET.a2 || 15)), 'a2'); add(fileBy(c), 'file'); add(plus(e, -1), 'eve'); add(e, 'end');
  const r = Math.max(1, +SET.recall || 3), lim = horizon || plus(today(), 60);
  for (let d = plus(e, r); d <= lim; d = plus(d, r)) add(d, 'after');
  return out.sort((a, b) => a.d.localeCompare(b.d));
}
const lastStage = c => { const t = today(); const s = stages(c, t).filter(x => x.d <= t); return s.length ? s[s.length - 1] : null; };
const calledSince = (c, d) => (c.calls || []).some(x => x.d >= d && x.who !== 'snooze') || (c.snoozeUntil && c.snoozeUntil > today()) || (people(c).length > 0 && people(c).every(x => (c.waSent || []).some(w => w.who === x.who && w.d >= d)));
/* ---------- WhatsApp reminder messages ---------- */
const WA_DEFAULT = 'আসসালামু আলাইকুম {name},\n{case} ({parties}) মামলায় {court} যে {order} দিয়েছেন, {status}\nমেয়াদ বাড়ানোর (এক্সটেনশন) আবেদন {fileby} তারিখের মধ্যে দাখিল করতে হবে। অনুগ্রহ করে দ্রুত চেম্বারে যোগাযোগ করুন।\n— {advocate} {mywa}';
const bnNum = s => String(s).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
const bnOrder = w => { const t = String(w || '').toLowerCase(); return /bail/.test(t) ? 'জামিন' : /stay/.test(t) ? 'স্থগিতাদেশ' : /injunction|status quo/.test(t) ? 'নিষেধাজ্ঞা' : (w || 'অন্তর্বর্তীকালীন আদেশ'); };
const bnCourt = c => /appellate/i.test(c || '') ? 'মহামান্য আপিল বিভাগ' : /high court/i.test(c || '') || !c ? 'মহামান্য হাইকোর্ট বিভাগ' : c;
function waText(c, x) {
  const d = okDate(c.expiry) ? diff(today(), c.expiry) : null, fb = fileBy(c);
  const status = d === null ? 'তার মেয়াদ শেষ হওয়ার তারিখ দেখে নিন।' : d < 0 ? `তার মেয়াদ ${bnNum(fmt(c.expiry))} তারিখে শেষ হয়ে গেছে।` : d === 0 ? `তার মেয়াদ আজ (${bnNum(fmt(c.expiry))}) শেষ হচ্ছে।` : `তার মেয়াদ ${bnNum(fmt(c.expiry))} তারিখে শেষ হবে (আর ${bnNum(d)} দিন বাকি)।`;
  const v = { name: x ? x.label.replace(/\s*\(2nd\)$/, '').split(/\s*[(,]/)[0].trim() : '', case: name(c), parties: c.parties || '', court: bnCourt(c.court), order: bnOrder(c.interimWhat || what(c)), status, end: okDate(c.expiry) ? bnNum(fmt(c.expiry)) : '', days: d === null ? '' : bnNum(Math.max(0, d)), fileby: fb ? bnNum(fmt(d !== null && d < 0 ? today() : fb)) : 'দ্রুত', advocate: SET.waSign || '', mywa: SET.myWa ? 'WhatsApp: ' + SET.myWa : '' };
  return String(SET.waMsg || WA_DEFAULT).replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m).replace(/[ \t]+\n/g, '\n').replace(/\(\)\s*/g, '').trim();
}
const waLink = (p, text) => { const h = waHref(p); return h ? h + '?text=' + encodeURIComponent(text) : ''; };
const waSentSince = (c, who, d) => (c.waSent || []).some(x => x.who === who && x.d >= d);
const needsCall = c => { const st = lastStage(c); return !!st && !calledSince(c, st.d) && people(c).length > 0; };
function reason(c) {
  const t = today(), d = diff(t, c.expiry), fb = fileBy(c);
  if (d < 0) return { cls: 'r0', urgent: true, text: `${what(c)} ENDED on ${wday(c.expiry)} ${fmt(c.expiry)} (${-d} day${d === -1 ? '' : 's'} ago). Has it been extended?` };
  if (d === 0) return { cls: 'r15', urgent: true, text: `${what(c)} ends TODAY (${fmt(c.expiry)}).` };
  const f = fb && fb <= t ? ' File the extension now.' : fb ? ` File the extension by ${wday(fb)} ${fmt(fb)}.` : '';
  return { cls: d <= (+SET.a2 || 15) ? 'r15' : d <= (+SET.a1 || 30) ? 'r30' : 'rok', urgent: d <= (+SET.a2 || 15), text: `${what(c)} ends ${wday(c.expiry)} ${fmt(c.expiry)} (${d} day${d === 1 ? '' : 's'} left).${f}` };
}

/* ---------- drafts ---------- */
const DSTAT = ['Drafted', 'Affidavit sworn', 'Filed', 'Moved / heard', 'Order passed', 'Numbered', 'Moved to running cases', 'Not pursued'];
const dDone = d => ['Moved to running cases', 'Not pursued'].includes(d.status);

/* ---------- state ---------- */
let cases = new Map(), drafts = new Map(), loaded = { c: false, d: false }, tab = 'home', view = 'all', curCase = null, curDraft = null, ed = null, upFiles = [];
function ask(msg, yes = 'Yes', no = 'Cancel') {
  return new Promise(res => {
    const o = document.createElement('div'); o.className = 'sheet open'; o.style.zIndex = 60; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    o.innerHTML = `<div class="panel" style="max-width:460px;min-height:0;margin:20vh auto 0;border-radius:16px"><p style="margin:0 0 14px;font-size:17px"></p><div class="actions"><button class="btn main" type="button" data-y></button><button class="btn" type="button" data-n></button></div></div>`;
    o.querySelector('p').textContent = msg; o.querySelector('[data-y]').textContent = yes; o.querySelector('[data-n]').textContent = no;
    const done = v => { o.remove(); res(v); };
    o.querySelector('[data-y]').onclick = () => done(true); o.querySelector('[data-n]').onclick = () => done(false);
    o.addEventListener('click', e => { if (e.target === o) done(false); });
    document.body.appendChild(o); o.querySelector('[data-y]').focus();
  });
}
const toast = t => { const el = $('#toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => el.style.display = 'none', 3500); };
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sortCases = arr => arr.sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999') || name(a).localeCompare(name(b)));
const phoneBtns = (c, compact) => people(c).map(x => `<a class="btn ${compact ? 'sm' : ''} call" href="${esc(telHref(x.p))}">Call ${esc(x.label)} · ${esc(x.p)}</a>${waHref(x.p) ? `<a class="btn sm" href="${esc(waHref(x.p))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}`).join('');

/* ---------- routing ---------- */
function route() {
  const h = (location.hash || '').slice(1); const [t, v] = h.split(':');
  tab = ['home', 'cases', 'upload', 'calls', 'contacts', 'causelist', 'drafts', 'options'].includes(t) ? t : 'home';
  if (tab === 'cases' && v) view = v;
  $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + tab));
  $$('#tabs a').forEach(a => a.dataset.t === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
function render() {
  if (!loaded.c || !loaded.d) return;
  const nc = [...cases.values()].filter(needsCall).length; $('#tabCalls').textContent = nc || '';
  ({ home: renderHome, cases: renderCases, upload: renderUpload, calls: renderCalls, contacts: renderContacts, causelist: renderCause, drafts: renderDrafts, options: renderSettings })[tab]();
  const cs = causeState(); const tc = cs && cs.hits ? cs.hits.length : 0; $('#tabCause').textContent = tc || '';
}

/* ---------- home ---------- */
function caseCard(c, withUpload) {
  const r = okDate(c.expiry) ? reason(c) : { cls: 'rok', text: c.mode === 'disposal' ? `${what(c)} till disposal` : c.mode === 'further' ? `${what(c)} until further order` : 'End date not entered' };
  const ext = (c.exts || []).filter(x => x.kind !== 'first').length;
  return `<div class="card ${r.cls}"><h3><button type="button" data-open="${esc(c._id)}">${esc(name(c))}</button></h3>
<div>${esc(c.parties || '')}</div>
<div class="meta">${esc([c.court && c.court !== 'High Court Division' ? c.court : '', c.bench, c.district].filter(Boolean).join(' · '))}</div>
<p style="margin:6px 0 0" class="tag ${r.cls === 'r15' || r.cls === 'r0' ? 'red' : r.cls === 'r30' ? 'amber' : ''}">${esc(r.text)}</p>
${c.tender ? `<div class="meta">Tender No. ${esc(c.tender)}${c.tenderYear ? '/' + esc(c.tenderYear) : ''}</div>` : ''}${okDate(c.nextDate) && c.nextDate >= today() ? `<div class="tag green">Next date ${esc(wday(c.nextDate))} ${esc(fmt(c.nextDate))}${c.nextFor ? ': ' + esc(c.nextFor) : ''}</div>` : ''}
${c.orderDate ? `<div class="meta">Latest order ${esc(fmt(c.orderDate))}${c.mode ? ', ' + esc(periodText(c.mode, c.n, c.expiry)) : ''}${ext ? ` · extended ${ext}×` : ''}</div>` : ''}
${people(c).length ? `<div class="meta">${people(c).map(x => `${esc(x.label)}${x.label.toLowerCase().startsWith(x.role) ? '' : ' (' + x.role + ')'} ${esc(x.p)}`).join(' · ')}</div>` : '<div class="meta tag amber">No mobile number entered</div>'}
<div class="calls">${phoneBtns(c, true)}${withUpload ? `<a class="btn sm main" href="#upload" data-up="${esc(c._id)}">Upload extension order</a>` : ''}</div></div>`;
}
function renderHome() {
  const all = [...cases.values()], run = all.filter(running), t = today();
  const soon = run.filter(c => level(c) === 15 || level(c) === 30), gone = run.filter(c => level(c) === 0);
  const calls = run.filter(needsCall); const dt = [...drafts.values()].filter(d => d.date === t);
  $('#fRun').textContent = run.length; $('#fSoon').textContent = soon.length + gone.length; $('#fCalls').textContent = calls.length; $('#fDrafts').textContent = dt.length;
  $('#fSoonL').textContent = `Ending within ${+SET.a1 || 30} days or ended`;
  const first = sortCases([...gone, ...soon])[0];
  $('#headline').textContent = !all.length ? 'Add your running cases to begin' : first ? `${name(first)}: ${what(first).toLowerCase()} ${level(first) === 0 ? 'ended' : 'ends'} ${fmt(first.expiry)}` : `${run.length} running case${run.length === 1 ? '' : 's'}, nothing due within ${+SET.a1 || 30} days`;
  const groups = [['Ended: check the extension · মেয়াদ শেষ', sortCases(gone)], [`Ending within ${+SET.a2 || 15} days · ${+SET.a2 || 15} দিনের মধ্যে`, sortCases(run.filter(c => level(c) === 15))], [`Ending within ${+SET.a1 || 30} days · ${+SET.a1 || 30} দিনের মধ্যে`, sortCases(run.filter(c => level(c) === 30))]];
  const dueDrafts = [...drafts.values()].filter(d => !dDone(d) && okDate(d.nextDate) && d.nextDate <= t).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  renderHomeCause();
  $('#homeAlerts').innerHTML = groups.map(([g, rows]) => rows.length ? `<h3 class="group">${esc(g)} <small>${rows.length}</small></h3><div class="list" style="padding-bottom:6px">${rows.map(c => caseCard(c, true)).join('')}</div>` : '').join('')
    + (dueDrafts.length ? `<h3 class="group">Drafts: next step due · ড্রাফটের পরবর্তী কাজ <small>${dueDrafts.length}</small></h3><div style="padding-bottom:6px">${dueDrafts.map(draftCard).join('')}</div>` : '')
    + (!groups.some(g => g[1].length) && !dueDrafts.length ? `<p class="meta" style="padding:16px 0">${all.length ? 'No interim order ends within ' + (+SET.a1 || 30) + ' days.' : 'Press “Add running case”, or import your cases from the Case diary in Settings.'}</p>` : '');
}

/* ---------- running cases ---------- */
const VIEWS = [['all', 'Running'], ['soon', 'Ending soon or ended'], ['noexp', 'End date not entered'], ['nophone', 'No mobile number'], ['closed', 'Closed']];
function inView(c, v) {
  switch (v) {
    case 'soon': return running(c) && level(c) !== null;
    case 'noexp': return running(c) && !okDate(c.expiry) && !['disposal', 'further'].includes(c.mode);
    case 'nophone': return running(c) && !people(c).length;
    case 'closed': return !running(c);
    default: return running(c);
  }
}
const hay = c => [name(c), c.tender, c.watchMore, c.type, c.no + '/' + c.year, c.parties, c.owner, c.ownerPhone, c.ref, c.refPhone, c.refPhone2, c.bench, c.district, c.court, c.interimWhat, c.notes].join(' ').toLowerCase();
function renderCases() {
  const all = [...cases.values()], q = $('#q').value.trim().toLowerCase(), fc = $('#fCourt').value;
  $('#chips').innerHTML = VIEWS.map(([k, l]) => `<button class="chip" type="button" data-v="${k}" aria-pressed="${k === view}">${esc(l)}<i>${all.filter(c => inView(c, k)).length}</i></button>`).join('');
  const rows = sortCases(all.filter(c => inView(c, view) && (!fc || (fc === 'LOW' ? !['High Court Division', 'Appellate Division'].includes(c.court || 'High Court Division') : (c.court || 'High Court Division') === fc)) && (!q || q.split(/\s+/).every(w => hay(c).includes(w)))));
  $('#count').textContent = `${rows.length} case${rows.length === 1 ? '' : 's'}`;
  $('#list').innerHTML = rows.length ? rows.map(c => caseCard(c, running(c))).join('') : `<p class="empty">${all.length ? 'Nothing here.' : 'No running cases yet. Press “Add running case”.'}</p>`;
}

/* ---------- upload extension order ---------- */
function upCaseOptions() {
  const sel = $('#upCase'), v = sel.value;
  sel.innerHTML = '<option value="">Choose the case…</option><option value="__new">+ A case not in the diary yet (add it first)</option>' + sortCases([...cases.values()].filter(running)).map(c => `<option value="${esc(c._id)}">${esc(name(c))} · ${esc(String(c.parties || '').slice(0, 50))}${c.expiry ? ' · ends ' + esc(fmt(c.expiry)) : ''}</option>`).join('');
  if ([...sel.options].some(o => o.value === v)) sel.value = v;
}
function upCalc() {
  const c = cases.get($('#upCase').value), mode = $('#upMode').value, n = +$('#upN').value || 0, u = $('#upU').value, d = $('#upDate').value;
  $('#upNL').hidden = !['months', 'days'].includes(mode); $('#upUL').hidden = mode !== 'date';
  const base = $('#upFrom').value === 'end' && c && okDate(c.expiry) ? c.expiry : d;
  const end = calcEnd(base, mode, n, u);
  if (c) {
    $('#upNow').hidden = false;
    $('#upNow').innerHTML = `<p><b>${esc(name(c))}</b> · ${esc(c.parties || '')}</p><p>${esc(what(c))} now ${okDate(c.expiry) ? 'runs until <b>' + esc(wday(c.expiry) + ' ' + fmt(c.expiry)) + '</b>' : 'has no end date entered'}${(c.exts || []).filter(x => x.kind !== 'first').length ? ` · extended ${c.exts.filter(x => x.kind !== 'first').length}× before` : ''}</p>${people(c).length ? `<p class="meta">${people(c).map(x => esc(x.label + ' ' + x.p)).join(' · ')}</p>` : ''}`;
    if (!$('#upWhat').value) $('#upWhat').value = c.interimWhat || '';
  } else $('#upNow').hidden = true;
  if (!okDate(d)) { $('#upOut').innerHTML = '<p>Enter the date of the order.</p>'; return null; }
  if (['disposal', 'further'].includes(mode)) { $('#upOut').innerHTML = `<p class="big">${esc(periodText(mode))}</p><p>No end date, so no extension reminders for this case.</p>`; return { end: '', base }; }
  if (!okDate(end)) { $('#upOut').innerHTML = '<p>Enter the period.</p>'; return null; }
  const fb = prevWork(plus(end, -(+SET.buffer || 0))), hol = holiday(end);
  $('#upOut').innerHTML = `<p>New end date · নতুন মেয়াদ</p><p class="big">${esc(dayLong(end))}</p>${hol && !/Friday|Saturday/.test(hol) ? `<p class="tag amber">That day is ${esc(hol)}.</p>` : ''}<p>File the next extension by <b>${esc(wday(fb))} ${esc(fmt(fb))}</b>. Reminders from ${esc(fmt(plus(end, -(+SET.a1 || 30))))}.</p><p class="meta">Counted from ${esc(fmt(base))}${$('#upFrom').value === 'end' && c && okDate(c.expiry) ? ' (end of the previous order)' : ' (date of this order)'} for ${esc(periodText(mode, n, u))}.</p>`;
  return { end, base };
}
function renderUpload() { upCaseOptions(); if (!$('#upDate').value) $('#upDate').value = today(); upCalc(); }
async function upSave() {
  const id = $('#upCase').value; const c = cases.get(id);
  if (!c) { toast('Choose the case first.'); return; }
  const r = upCalc(); if (!r) { toast('Enter the order date and the period.'); return; }
  const btn = $('#upSave'); btn.disabled = true; $('#upMsg').textContent = 'Saving…';
  try {
    const files = [];
    for (const f of upFiles) { const a = await assets.upload(f); files.push({ id: a.id, n: f.name, t: f.type, d: $('#upDate').value }); }
    const mode = $('#upMode').value, n = +$('#upN').value || 0, kind = $('#upKind').value;
    const ext = { d: $('#upDate').value, kind, what: $('#upWhat').value.trim(), mode, n, until: $('#upU').value, from: $('#upFrom').value, prev: c.expiry || '', expiry: r.end, note: $('#upNote').value.trim(), files: files.map(f => f.id), at: Date.now() };
    const patch = { exts: [...(c.exts || []), ext], files: [...(c.files || []), ...files], interimWhat: ext.what || c.interimWhat || '', orderDate: ext.d, mode, n: ['months', 'days'].includes(mode) ? n : '', expiry: r.end, updated: Date.now(), snoozeUntil: '' };
    if (kind === 'first' && !c.firstDate) patch.firstDate = ext.d;
    await db.doc('cases/' + id).update(patch);
    upFiles = []; $('#upFile').value = ''; $('#upFiles').textContent = 'No file chosen · কোনো ফাইল নেই'; $('#upNote').value = '';
    $('#upMsg').textContent = `Saved. ${name(c)} now runs ${r.end ? 'until ' + fmt(r.end) : periodText(mode)}.`; toast('Extension order saved');
  } catch (e) { $('#upMsg').textContent = 'Could not save: ' + (e && e.message || e); }
  btn.disabled = false;
}

/* ---------- calls ---------- */
function waBtns(c) {
  const st = lastStage(c), since = st ? st.d : today();
  return people(c).map(x => { const l = waLink(x.p, waText(c, x)); if (!l) return ''; const sent = (c.waSent || []).filter(w => w.who === x.who).map(w => w.d).sort().pop();
    return `<a class="btn sm ${sent && sent >= since ? '' : 'wa'}" href="${esc(l)}" target="_blank" rel="noopener" data-wasent="${esc(c._id)}|${esc(x.who)}">WhatsApp reminder to ${esc(x.label)}${sent ? ` <small>(sent ${esc(fmt(sent))})</small>` : ''}</a>`; }).join('');
}
function renderCalls() {
  const rows = sortCases([...cases.values()].filter(c => running(c) && needsCall(c)));
  const noPhone = [...cases.values()].filter(c => running(c) && lastStage(c) && !people(c).length);
  $('#callList').innerHTML = (rows.length ? rows.map(c => {
    const r = reason(c);
    return `<div class="callrow ${r.urgent ? 'urgent' : ''}"><div><b><button class="btn quiet sm" style="padding:0;min-height:0" type="button" data-open="${esc(c._id)}">${esc(name(c))}</button></b> · ${esc(c.parties || '')}<div class="${r.urgent ? 'tag red' : 'tag amber'}">${esc(r.text)}</div>
<div class="calls">${phoneBtns(c)}</div>
<div class="calls">${waBtns(c)}</div>
<div class="row">${people(c).some(x => x.who === 'owner') ? `<button class="btn sm" type="button" data-called="${esc(c._id)}|owner">Called the petitioner</button>` : ''}${people(c).some(x => x.who !== 'owner') ? `<button class="btn sm" type="button" data-called="${esc(c._id)}|ref">Called the reference</button>` : ''}<button class="btn sm quiet" type="button" data-called="${esc(c._id)}|snooze">Remind me tomorrow</button><a class="btn sm main" href="#upload" data-up="${esc(c._id)}">Upload extension order</a></div></div></div>`;
  }).join('') : '<p class="meta">Nobody to call right now. Cases appear here on each reminder day until you mark the call as made.</p>')
    + (noPhone.length ? `<h3 class="group">Due, but no mobile number entered <small>${noPhone.length}</small></h3>` + noPhone.map(c => `<p><button class="btn sm" type="button" data-open="${esc(c._id)}">${esc(name(c))}</button> ${esc(c.parties || '')} — add the petitioner's or reference's mobile.</p>`).join('') : '');
}
async function logCall(id, who) {
  const c = cases.get(id); if (!c) return;
  const patch = who === 'snooze' ? { snoozeUntil: plus(today(), 1), calls: [...(c.calls || []), { d: today(), who: 'snooze', at: Date.now() }] } : { calls: [...(c.calls || []), { d: today(), who, at: Date.now() }] };
  await db.doc('cases/' + id).update(patch); toast(who === 'snooze' ? 'You will be reminded tomorrow' : 'Call recorded');
}

/* ---------- drafts ---------- */
function draftCard(d) {
  const due = (+d.fee || 0) - (+d.paid || 0);
  const ph = [d.ownerPhone ? `<a class="btn sm call" href="${esc(telHref(d.ownerPhone))}">Call ${esc(d.owner || 'client')}</a>` : '', d.refPhone ? `<a class="btn sm call" href="${esc(telHref(d.refPhone))}">Call ${esc(d.ref || 'reference')}</a>` : ''].join('');
  const late = okDate(d.nextDate) && d.nextDate <= today() && !dDone(d);
  return `<div class="card ${dDone(d) ? 'r0' : late ? 'r15' : 'rok'}" style="margin-bottom:10px"><h3><button type="button" data-draft="${esc(d._id)}">${esc(d.kind || 'Draft')}</button> <span class="meta">· ${esc(d.status || 'Drafted')}</span></h3>
<div>${esc(d.parties || '')}</div><div class="meta">${esc([d.court, d.district, d.from, d.tender ? 'Tender No. ' + d.tender : '', d.caseNo ? (d.caseType ? (SHORT[d.caseType] || d.caseType) + ' ' : 'No. ') + d.caseNo : ''].filter(Boolean).join(' · '))}</div>
${okDate(d.nextDate) && !dDone(d) ? `<div class="tag ${late ? 'red' : ''}">Next: ${esc(d.nextFor || 'step')} on ${esc(fmt(d.nextDate))}</div>` : ''}
${due > 0 ? `<div class="meta">Fee due ৳${esc(due.toLocaleString('en-IN'))}</div>` : ''}
${ph ? `<div class="calls">${ph}</div>` : ''}</div>`;
}
function renderDrafts() {
  const sel = $('#dStatus'); if (sel.options.length < 2) sel.innerHTML += DSTAT.map(s => `<option>${esc(s)}</option>`).join('');
  const q = $('#dq').value.trim().toLowerCase(), st = sel.value;
  const rows = [...drafts.values()].filter(d => (!st || d.status === st) && (!q || [d.kind, d.tender, d.caseType, d.parties, d.owner, d.ownerPhone, d.ref, d.refPhone, d.court, d.district, d.from, d.caseNo, d.notes].join(' ').toLowerCase().includes(q))).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.at || 0) - (a.at || 0));
  $('#dCount').textContent = `${rows.length} draft${rows.length === 1 ? '' : 's'}`;
  const byDay = new Map(); rows.forEach(d => { const k = d.date || 'No date'; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(d); });
  $('#dList').innerHTML = rows.length ? [...byDay].map(([k, list]) => `<div class="dday"><h3>${okDate(k) ? esc(dayLong(k)) : esc(k)}</h3><span class="meta">${list.length} draft${list.length === 1 ? '' : 's'}</span></div>` + list.map(draftCard).join('')).join('') : '<p class="meta">No drafts recorded yet. Press “Record a new draft” each time you draft a new matter.</p>';
}
function openDraft(id) {
  curDraft = id ? drafts.get(id) : null; const d = curDraft || { date: today(), status: 'Drafted', court: 'High Court Division' };
  const f = $('#draftForm'); $('#deTitle').textContent = curDraft ? (d.kind || 'Draft') : 'New draft · নতুন ড্রাফট';
  f.elements.status.innerHTML = DSTAT.map(s => `<option>${esc(s)}</option>`).join('');
  for (const el of f.elements) if (el.name) el.value = d[el.name] ?? '';
  $('#deDel').hidden = !curDraft; $('#deMove').hidden = !curDraft || d.status === 'Moved to running cases';
  $('#draftSheet').classList.add('open');
}
async function saveDraft(e) {
  e && e.preventDefault(); const f = $('#draftForm'); const d = { ...(curDraft || {}), at: curDraft?.at || Date.now(), updated: Date.now() };
  for (const el of f.elements) if (el.name) d[el.name] = String(el.value || '').trim();
  delete d._id; const id = curDraft?._id || newId('d');
  try { await db.doc('drafts/' + id).set(d); $('#draftSheet').classList.remove('open'); toast('Draft saved'); return id; } catch (err) { toast('Could not save. Please try again.'); }
}
async function moveDraft() {
  const id = await saveDraft(); if (!id) return; const d = drafts.get(id) || {};
  const m = String(d.caseNo || '').match(/(\d+)\s*(?:\/|of)\s*(\d{4})/);
  const cid = newId('c');
  const tm = String(d.tender || '').match(/(\d+)\s*(?:\/|of)?\s*(\d{4})?/);
  const c = { tender: tm ? tm[1] : '', tenderYear: tm ? (tm[2] || (d.filedOn || today()).slice(0, 4)) : '', type: d.caseType || (/bail|498|561/i.test(d.kind) ? 'Criminal Miscellaneous Case' : (d.kind || '')), court: d.court || 'High Court Division', no: m ? m[1] : '', year: m ? m[2] : '', parties: d.parties || '', district: d.district || '', owner: d.owner || '', ownerPhone: d.ownerPhone || '', ref: d.ref || '', refPhone: d.refPhone || '', notes: [d.from ? 'Arising out of ' + d.from : '', d.notes].filter(Boolean).join('\n'), mode: 'months', n: 6, fromDraft: id, updated: Date.now() };
  await db.doc('cases/' + cid).set(c); await db.doc('drafts/' + id).update({ status: 'Moved to running cases', caseId: cid });
  toast('Moved to Running cases. Now enter the interim order.'); setTimeout(() => openCase(cid), 300);
}

/* ---------- case editor ---------- */
const rmBtn = (k, i) => `<button class="x" type="button" data-rm="${k}|${i}">Remove</button>`;
function drawEd() {
  $('#ceExts').innerHTML = ed.exts.length ? ed.exts.map((x, i) => `<li><b>${esc(fmt(x.d))}</b><span>${esc(x.kind === 'first' ? 'Interim order' : 'Extended')} ${esc(x.what || '')} ${x.n || x.mode === 'disposal' || x.mode === 'further' ? esc(periodText(x.mode, x.n, x.until)) : ''}${x.expiry ? ', until ' + esc(fmt(x.expiry)) : ''}${x.note ? ' · ' + esc(x.note) : ''}</span>${rmBtn('exts', i)}</li>`).join('') : '<li><span>No extensions recorded yet. Use “Upload extension order”.</span></li>';
  $('#ceFiles').innerHTML = ed.files.length ? ed.files.map((x, i) => `<li><b>${esc(fmt(x.d))}</b><span><a href="/_blob/${encodeURIComponent(x.id)}">${esc(x.n || 'Order')}</a></span>${rmBtn('files', i)}</li>`).join('') : '<li><span>No files attached.</span></li>';
  $('#ceCalls').innerHTML = ed.calls.length ? [...ed.calls].reverse().slice(0, 20).map(x => `<li><b>${esc(fmt(x.d))}</b><span>${x.who === 'snooze' ? 'Postponed to the next day' : 'Called the ' + (x.who === 'owner' ? 'petitioner' : 'reference')}</span></li>`).join('') : '<li><span>No calls recorded.</span></li>';
}
function edCalc(fromUser) {
  const f = $('#caseForm').elements, mode = f.mode.value;
  f.n.closest('label').hidden = !['months', 'days'].includes(mode);
  if (fromUser && ['months', 'days'].includes(mode) && okDate(f.orderDate.value)) f.expiry.value = calcEnd(f.orderDate.value, mode, f.n.value || 6);
  if (['disposal', 'further'].includes(mode) && fromUser) f.expiry.value = '';
  const e = f.expiry.value;
  $('#ceExp').textContent = okDate(e) ? `Ends ${dayLong(e)} (${diff(today(), e)} days from today). File the extension by ${wday(prevWork(plus(e, -(+SET.buffer || 0))))} ${fmt(prevWork(plus(e, -(+SET.buffer || 0))))}.` : ['disposal', 'further'].includes(mode) ? 'No end date: no extension reminders.' : 'Enter the order date and period, or the end date.';
}
function openCase(id, preset) {
  curCase = id ? cases.get(id) : null; const c = curCase || { court: 'High Court Division', mode: 'months', n: 6, ...(preset || {}) };
  const f = $('#caseForm'); $('#ceTitle').textContent = curCase ? name(c) : 'Add running case · নতুন চলমান মামলা';
  for (const el of f.elements) if (el.name) { if (el.type === 'checkbox') el.checked = !!c[el.name]; else el.value = c[el.name] ?? ''; }
  ed = { exts: [...(c.exts || [])], files: [...(c.files || [])], calls: [...(c.calls || [])] };
  $('#ceDel').hidden = !curCase; drawEd(); edCalc(false);
  $('#caseSheet').classList.add('open');
}
async function saveCase(e) {
  e.preventDefault(); const f = $('#caseForm'); const c = { ...(curCase || {}) };
  for (const el of f.elements) if (el.name) c[el.name] = el.type === 'checkbox' ? el.checked : String(el.value || '').trim();
  if (!c.no && !c.parties) { toast('Enter the case number or the parties.'); return; }
  Object.assign(c, ed, { updated: Date.now() }); delete c._id;
  const id = curCase?._id || newId('c');
  try { await db.doc('cases/' + id).set(c); $('#caseSheet').classList.remove('open'); toast('Saved'); if (tab === 'upload') { upCaseOptions(); $('#upCase').value = id; upCalc(); } } catch (err) { toast('Could not save. Please try again.'); }
}

/* ---------- settings ---------- */
function renderSettings() {
  const f = $('#setForm'); if (!f.dataset.filled) { for (const el of f.elements) if (el.name && el.name in SET) el.value = SET[el.name]; f.dataset.filled = '1'; }
  const hs = [...(SET.holidays || [])].sort((a, b) => a.f.localeCompare(b.f));
  $('#hols').innerHTML = hs.length ? hs.map(h => `<li><b>${esc(fmt(h.f))}</b><span>${h.t && h.t !== h.f ? 'to ' + esc(fmt(h.t)) + ' · ' : ''}${esc(h.n || 'Holiday')}</span><button class="x" type="button" data-hdel="${esc(h.f)}|${esc(h.n || '')}">Remove</button></li>`).join('') : '<li><span>No holidays added yet.</span></li>';
  ntState(); $('#pinMsg').textContent = localStorage.getItem('rcd-pin') ? 'A PIN is set.' : 'No PIN set.';
}
const saveSet = async (patch, msg) => { SET = { ...SET, ...patch }; await db.doc('settings/main').set(SET); if (msg) toast(msg); };

/* ---------- reminders and notifications ---------- */
function events() {
  const out = [], now = Date.now(), hour = +SET.hour || 9;
  for (const c of cases.values()) for (const s of stages(c)) {
    const [y, m, d] = s.d.split('-').map(Number); const at = new Date(y, m - 1, d, hour, 0, 0).getTime();
    if (at <= now) continue;
    const left = diff(s.d, c.expiry); const fb = fileBy(c);
    const title = s.kind === 'after' || s.kind === 'end' ? `${what(c)} ${s.kind === 'end' ? 'ends today' : 'ENDED'}: ${name(c)}` : `Extension due: ${name(c)}`;
    const body = (s.kind === 'after' ? `${what(c)} ended on ${fmt(c.expiry)}. Was it extended? Upload the order or call.` : s.kind === 'end' ? `${what(c)} ends today (${fmt(c.expiry)}). File the extension today.` : `${what(c)} ends ${wday(c.expiry)} ${fmt(c.expiry)} (${left} days). ${fb && fb <= s.d ? 'File the extension now.' : 'File by ' + wday(fb) + ' ' + fmt(fb) + '.'}`) + `\n${c.parties || ''}` + (people(c).length ? `\nPlease call: ${people(c).map(x => `${x.label} (${x.role}) ${x.p}`).join(', ')}` : '\nNo mobile number entered for this case.');
    const btns = SET.waNotify === 'no' ? people(c).map(x => ({ label: `Call ${x.role}`, number: x.p })) : [...people(c).filter(x => x.who !== 'ref2').map(x => ({ label: `WhatsApp ${x.role}`, number: x.p, url: waLink(x.p, waText(c, x)) })), ...people(c).filter(x => x.who !== 'ref2').map(x => ({ label: `Call ${x.role}`, number: x.p }))].slice(0, 3);
    out.push({ at, key: c._id + '|' + s.d, title, body, calls: btns });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 120);
}
let schedT = null;
const schedule = () => { clearTimeout(schedT); schedT = setTimeout(() => { if (A && A.scheduleAlerts) A.scheduleAlerts(JSON.stringify(events())); }, 800); };
function digest() {
  const due = [...cases.values()].filter(c => running(c) && needsCall(c));
  return due.length ? { title: `Running Case Diary: ${due.length} case${due.length === 1 ? '' : 's'} need attention`, body: sortCases(due).slice(0, 5).map(c => `${name(c)}: ${reason(c).text}`).join('\n') + '\nOpen the app to call the petitioner or reference.', calls: due.length === 1 ? people(due[0]).map(x => ({ label: `Call ${x.role}`, number: x.p })) : [] } : null;
}
function ntState() {
  const m = $('#ntMsg');
  if (A) { const ok = A.notificationsAllowed() === 'yes'; m.textContent = ok ? `Notifications are on. Reminders come at ${(+SET.hour || 9) > 12 ? (+SET.hour - 12) + ':00 pm' : (+SET.hour || 9) + ':00 am'} on each reminder day, with buttons to call the petitioner and the reference.` : 'Notifications are off. Turn them on to be reminded.'; $('#ntOn').hidden = ok; return; }
  if (!('Notification' in window)) { m.textContent = 'This browser cannot show notifications. Install the Android app for reminders.'; $('#ntOn').hidden = true; return; }
  m.textContent = Notification.permission === 'granted' ? 'Notifications are on. In a browser you are reminded when you open the app; the Android app reminds you at the set time even when closed.' : Notification.permission === 'denied' ? 'Notifications are blocked in this browser.' : '';
  $('#ntOn').hidden = Notification.permission === 'granted';
}
async function webNotify(force) {
  if (A || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && localStorage.getItem('rcd-notified') === today()) return;
  const d = digest(); localStorage.setItem('rcd-notified', today());
  if (!d && !force) return;
  const opt = { body: d ? d.body : 'Nothing due today.', icon: 'icon-192.png', tag: 'rcd-daily' };
  try { const r = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (r) r.showNotification(d ? d.title : 'Running Case Diary', opt); else new Notification(d ? d.title : 'Running Case Diary', opt); } catch (e) { }
}

/* ---------- backup, restore, import ---------- */
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const unb64 = (s, type) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type || 'application/octet-stream' }); };
async function backup() {
  $('#bkMsg').textContent = 'Preparing the backup…';
  try {
    const docs = await db._dumpAll(); const files = [];
    for (const f of await assets._all()) files.push({ id: f.id, name: f.name, type: f.type, data: await b64(f.blob) });
    await downloads.save({ filename: `running-case-diary-backup-${today()}.json`, data: JSON.stringify({ format: 'running-case-diary', version: 1, exported: new Date().toISOString(), docs, files }) });
    localStorage.setItem('rcd-lastBackup', today());
    $('#bkMsg').textContent = `Backup saved: ${Object.keys(docs.cases || {}).length} cases, ${Object.keys(docs.drafts || {}).length} drafts, ${files.length} files.`;
  } catch (e) { $('#bkMsg').textContent = 'The backup could not be made: ' + (e && e.message || e); }
}
async function restore(file) {
  let o; try { o = JSON.parse(await file.text()); } catch (e) { $('#bkMsg').textContent = 'That file is not a backup.'; return; }
  if (!o || o.format !== 'running-case-diary' || !o.docs) { $('#bkMsg').textContent = 'That is not a Running Case Diary backup. To bring cases from the Case diary, use “Import running cases from Case diary”.'; return; }
  const n = Object.keys(o.docs.cases || {}).length;
  if (!await ask(`Restore ${n} cases and ${Object.keys(o.docs.drafts || {}).length} drafts? Everything now in the diary will be replaced.`, 'Replace everything')) return;
  let docsJson = JSON.stringify(o.docs);
  for (const x of o.files || []) if (x.id && x.data) { const nid = (await assets._put(x.id, { blob: unb64(x.data, x.type), name: x.name, type: x.type })) || x.id; if (nid !== x.id) docsJson = docsJson.split('"' + x.id + '"').join('"' + nid + '"'); }
  await db._replaceAll(JSON.parse(docsJson));
  $('#bkMsg').textContent = `Restored ${n} cases.`; toast('Backup restored');
}
async function importCaseDiary(file) {
  let o; try { o = JSON.parse(await file.text()); } catch (e) { $('#bkMsg').textContent = 'That file is not a Case diary backup.'; return; }
  if (o && o.format === 'running-case-diary-add' && Array.isArray(o.cases)) {
    const have = new Set([...cases.values()].map(c => `${c.type}|${c.no}|${c.year}`.toLowerCase()));
    let added = 0, skipped = 0;
    let casesJson = JSON.stringify(o.cases);
    for (const x of o.files || []) if (x.id && x.data) { const nid = (await assets._put(x.id, { blob: unb64(x.data, x.type), name: x.name, type: x.type })) || x.id; if (nid !== x.id) casesJson = casesJson.split('"' + x.id + '"').join('"' + nid + '"'); }
    for (const c of JSON.parse(casesJson)) {
      const k = `${c.type}|${c.no}|${c.year}`.toLowerCase(); if (c.no && have.has(k)) { skipped++; continue; } have.add(k);
      const d = { ...c, updated: Date.now() }; delete d._id;
      await db.doc('cases/' + newId('c')).set(d); added++;
    }
    $('#bkMsg').textContent = `Added ${added} running case${added === 1 ? '' : 's'}${skipped ? `, ${skipped} already here (not changed)` : ''}. Nothing else was changed.`; toast('Cases added');
    return;
  }
  let list = [];
  if (o && o.format === 'case-diary-device' && o.docs && o.docs.cases) list = Object.entries(o.docs.cases).map(([id, c]) => ({ ...c, _src: id }));
  else if (o && Array.isArray(o.cases)) list = o.cases.map(c => ({ ...c, _src: c._id }));
  else { $('#bkMsg').textContent = 'That file is not a Case diary backup.'; return; }
  const have = new Set([...cases.values()].map(c => `${c.type}|${c.no}|${c.year}`.toLowerCase()));
  let added = 0, skipped = 0;
  for (const c of list) {
    if (c.stage === 'Disposed' || !(okDate(c.expiry) || c.interimWhat || ['disposal', 'further'].includes(c.interimMode))) continue;
    const k = `${c.type}|${c.no}|${c.year}`.toLowerCase(); if (c.no && have.has(k)) { skipped++; continue; } have.add(k);
    const mode = c.interimMode || 'months';
    const exts = (Array.isArray(c.extensions) ? c.extensions : []).map(x => ({ d: x.d || '', kind: 'ext', what: c.interimWhat || '', mode: x.mode || '', n: '', until: x.until || '', expiry: x.until || '', prev: x.from || '', note: x.p ? 'Extended ' + x.p : '', at: Date.now() }));
    await db.doc('cases/' + newId('c')).set({ type: c.type || '', court: c.court || 'High Court Division', no: c.no || '', year: c.year || '', parties: c.parties || '', bench: c.bench || '', district: c.district || '', owner: c.client || '', ownerPhone: c.phone || '', ref: String(c.ref || '').replace(/^\s*Ref[.:]\s*/i, ''), refPhone: c.refPhone || '', refPhone2: c.refPhone2 || '', interimWhat: c.interimWhat || '', orderDate: c.interimDate || '', mode, n: mode === 'days' ? (c.interimDays || '') : (c.interimMonths || 6), expiry: okDate(c.expiry) ? c.expiry : '', firstDate: c.interimFirst || '', exts, files: [], calls: [], notes: [c.position, c.notes].filter(Boolean).join('\n'), fromCaseDiary: c._src || '', updated: Date.now() });
    added++;
  }
  $('#bkMsg').textContent = `Imported ${added} running case${added === 1 ? '' : 's'} from the Case diary${skipped ? `, ${skipped} already here` : ''}.`; toast('Import finished');
}

/* ---------- contacts ---------- */
let BOOK = [], bookLoaded = false, bookSaved = new Map(), pickFor = null, curCt = null;
const CHUNK = 400;
const canon = c => ({ id: String(c.id || ''), n: String(c.n || ''), o: String(c.o || ''), p: (c.p || []).map(String) });
const normPhone = p => { let d = String(p || '').replace(/[০-৯]/g, ch => String('০১২৩৪৫৬৭৮৯'.indexOf(ch))).replace(/[^\d+]/g, ''); if (d.startsWith('+880')) d = '0' + d.slice(4); else if (d.startsWith('880') && d.length === 13) d = '0' + d.slice(3); else if (d.startsWith('+')) return d; if (/^1\d{9}$/.test(d)) d = '0' + d; return d; };
const phoneKey = p => normPhone(p).replace(/\D/g, '').slice(-10);
// one field can hold several numbers: "a ::: b", "01711p01711", or numbers run together by old phones
function splitPhones(v) {
  const out = []; const add = x => { const n = normPhone(x); if (n.replace(/\D/g, '').length >= 6 && !out.some(o => phoneKey(o) === phoneKey(n))) out.push(n); };
  const t = String(v || '').replace(/[০-৯]/g, ch => String('০১২৩৪৫৬৭৮৯'.indexOf(ch))).replace(/(\d)[\s\-().]+(?=\d)/g, '$1');
  for (const tok of t.split(/[^\d+]+/)) {
    if (!tok) continue; const d = tok.replace(/\D/g, '');
    if (d.length > 14) { const m = tok.match(/(?:\+?88)?01[1-9]\d{8}/g) || []; if (m.join('').replace(/\D/g, '').length >= d.length - 2) { m.forEach(add); continue; } }
    add(tok);
  }
  return out;
}
function qpDecode(t) { const bytes = []; t = t.replace(/=\r?\n/g, ''); for (let i = 0; i < t.length; i++) { if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.substr(i + 1, 2))) { bytes.push(parseInt(t.substr(i + 1, 2), 16)); i += 2; } else { const e = new TextEncoder().encode(t[i]); for (const b of e) bytes.push(b); } } try { return new TextDecoder('utf-8').decode(new Uint8Array(bytes)); } catch (e) { return t; } }
function parseVcf(text) {
  const out = []; const raw = text.replace(/\r\n/g, '\n');
  // join folded lines and quoted-printable soft breaks
  const lines = []; for (const l of raw.split('\n')) { if (/^[ \t]/.test(l) && lines.length) lines[lines.length - 1] += l.slice(1); else if (lines.length && /QUOTED-PRINTABLE/i.test(lines[lines.length - 1]) && /=$/.test(lines[lines.length - 1])) lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1) + l; else lines.push(l); }
  let c = null;
  for (const l of lines) {
    if (/^BEGIN:VCARD/i.test(l)) { c = { n: '', p: [], o: '' }; continue; }
    if (/^END:VCARD/i.test(l)) { if (c && c.p.length) out.push(c); c = null; continue; }
    if (!c) continue;
    const i = l.indexOf(':'); if (i < 0) continue;
    const head = l.slice(0, i), val0 = l.slice(i + 1), key = head.split(';')[0].replace(/^item\d+\./i, '').toUpperCase();
    let val = /QUOTED-PRINTABLE/i.test(head) ? qpDecode(val0) : val0;
    val = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ').trim();
    if (key === 'FN' && val) c.n = val;
    else if (key === 'N' && !c.n) c.n = val.split(';').filter(Boolean).reverse().join(' ').trim();
    else if (key === 'TEL' && val) { for (const p of splitPhones(val)) if (!c.p.some(q => phoneKey(q) === phoneKey(p))) c.p.push(p); }
    else if (key === 'ORG' && val) c.o = val.replace(/;+$/, '').replace(/;/g, ', ');
  }
  return out;
}
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += ch; }
  if (f || row.length) { row.push(f); rows.push(row); }
  if (rows.length < 2) return [];
  const h = rows[0].map(x => x.trim().toLowerCase());
  const nameCols = ['name', 'full name', 'display name'].map(x => h.indexOf(x)).filter(i => i >= 0);
  const partCols = ['first name', 'given name', 'middle name', 'additional name', 'last name', 'family name'].map(x => h.indexOf(x)).filter(i => i >= 0);
  const telCols = h.map((x, i) => /phone|mobile|tel/.test(x) && !/type|label/.test(x) ? i : -1).filter(i => i >= 0);
  const orgCols = h.map((x, i) => /organi[sz]ation \d* ?- ?name$|^organi[sz]ation name$|^company/.test(x) ? i : -1).filter(i => i >= 0);
  const noteCol = h.indexOf('notes');
  return rows.slice(1).map(r => {
    const n = (nameCols.map(i => r[i]).find(Boolean) || partCols.map(i => r[i]).filter(Boolean).join(' ')).trim();
    const p = []; const put = v => { for (const x of splitPhones(v)) if (!p.some(q => phoneKey(q) === phoneKey(x))) p.push(x); };
    for (const i of telCols) put(r[i]);
    if (noteCol >= 0) for (const m of String(r[noteCol] || '').matchAll(/phone ?number\d*\s*\(phone ?number\)\s*:\s*([^\n]+)/gi)) put(m[1]);
    return { n, p, o: orgCols.map(i => r[i]).filter(Boolean).join(', ') };
  }).filter(c => c.p.length);
}
function mergeContacts(list) {
  const byKey = new Map(); BOOK.forEach(c => c.p.forEach(p => byKey.set(phoneKey(p), c)));
  let added = 0, merged = 0;
  for (const x of list) {
    const nk = v => String(v || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]/g, '');
    const hit = x.p.map(p => byKey.get(phoneKey(p))).find(h => h && (!x.n || nk(h.n) === nk(x.n) || h.p.includes(h.n)));
    if (hit) { let ch = false; for (const p of x.p) if (!hit.p.some(q => phoneKey(q) === phoneKey(p))) { hit.p.push(p); byKey.set(phoneKey(p), hit); ch = true; } if (!hit.n && x.n) { hit.n = x.n; ch = true; } if (ch) merged++; continue; }
    const c = { id: newId('k'), n: x.n || x.p[0], p: x.p.slice(0, 6), o: x.o || '' }; BOOK.push(c); c.p.forEach(p => byKey.set(phoneKey(p), c)); added++;
  }
  return { added, merged };
}
async function saveBook() {
  const sorted = [...BOOK].sort((a, b) => a.n.localeCompare(b.n));
  const chunks = []; for (let i = 0; i < sorted.length; i += CHUNK) chunks.push(sorted.slice(i, i + CHUNK));
  const want = new Map(chunks.map((c, i) => ['b' + i, JSON.stringify(c.map(canon))]));
  for (const [id, js] of want) if (bookSaved.get(id) !== js) { await db.doc('phonebook/' + id).set({ list: JSON.parse(js) }); bookSaved.set(id, js); }
  for (const id of [...bookSaved.keys()]) if (!want.has(id)) { await db.doc('phonebook/' + id).delete(); bookSaved.delete(id); }
}
const ctHay = c => (c.n + ' ' + c.o + ' ' + c.p.join(' ') + ' ' + c.p.map(p => p.replace(/\D/g, '')).join(' ')).toLowerCase();
const ctFind = q => { const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return [...BOOK].filter(c => w.every(x => ctHay(c).includes(x.replace(/^\+?88/, '')))).sort((a, b) => a.n.localeCompare(b.n)); };
function usedIn(c) {
  const keys = new Set(c.p.map(phoneKey)); const out = [];
  for (const x of cases.values()) for (const [f, role] of [['ownerPhone', 'petitioner'], ['refPhone', 'reference'], ['refPhone2', 'reference']]) if (x[f] && keys.has(phoneKey(x[f]))) out.push(name(x) + ' (' + role + ')');
  for (const d of drafts.values()) for (const [f, role] of [['ownerPhone', 'client'], ['refPhone', 'reference']]) if (d[f] && keys.has(phoneKey(d[f]))) out.push((d.kind || 'Draft') + ' (' + role + ')');
  return [...new Set(out)];
}
const ctRow = (c, pick) => `<div class="callrow" style="border-inline-start-color:var(--green)"><div><b>${esc(c.n)}</b>${c.o ? ` <span class="meta">· ${esc(c.o)}</span>` : ''}<div class="calls">${c.p.map(p => pick ? `<button class="btn sm main" type="button" data-pk="${esc(c.id)}|${esc(p)}">Use ${esc(p)}</button>` : `<a class="btn sm call" href="${esc(telHref(p))}">${esc(p)}</a>`).join('')}${pick ? '' : `<button class="btn sm" type="button" data-ct="${esc(c.id)}">Edit / add to a case</button>`}</div>${pick ? '' : (u => u.length ? `<div class="meta">In: ${esc(u.slice(0, 3).join(', '))}${u.length > 3 ? ' and ' + (u.length - 3) + ' more' : ''}</div>` : '')(usedIn(c))}</div></div>`;
function renderContacts() {
  $('#ctCount').textContent = BOOK.length;
  $('#ctPick').hidden = !('contacts' in navigator && navigator.contacts && navigator.contacts.select);
  if (!bookLoaded) { $('#ctList').innerHTML = '<p class="meta">Loading contacts…</p>'; return; }
  const q = $('#ctQ').value, rows = ctFind(q);
  $('#ctShown').textContent = BOOK.length ? (rows.length > 100 ? `Showing 100 of ${rows.length}. Type a name or number to find others.` : `${rows.length} contact${rows.length === 1 ? '' : 's'}`) : '';
  $('#ctList').innerHTML = BOOK.length ? rows.slice(0, 100).map(c => ctRow(c, false)).join('') : '<p class="meta">No contacts yet. Upload your phone contacts file, or press “Add contact”.</p>';
}
function openPicker(target) {
  pickFor = target; $('#pkQ').value = ''; drawPicker(); $('#pickSheet').classList.add('open'); setTimeout(() => $('#pkQ').focus(), 60);
}
function drawPicker() {
  const rows = ctFind($('#pkQ').value);
  $('#pkList').innerHTML = BOOK.length ? (rows.slice(0, 60).map(c => ctRow(c, true)).join('') || '<p class="meta">No contact matches.</p>') + (rows.length > 60 ? `<p class="meta">${rows.length - 60} more: type more of the name.</p>` : '') : '<p class="meta">No contacts yet. Upload them in the Contacts section first.</p>';
}
function usePick(c, phone) {
  const [where, role] = pickFor.split('|'); const f = $(where === 'case' ? '#caseForm' : '#draftForm').elements;
  if (role === 'owner') { f.owner.value = c.n; f.ownerPhone.value = phone; }
  else if (role === 'ref') { f.ref.value = c.n; f.refPhone.value = phone; }
  else { f.refPhone2.value = phone; if (!f.ref.value) f.ref.value = c.n; }
  $('#pickSheet').classList.remove('open'); toast(`${c.n} added. Press Save to keep it.`);
}
function openContact(id) {
  curCt = id ? BOOK.find(c => c.id === id) : null; const c = curCt || { n: '', p: [], o: '' };
  $('#ctTitle').textContent = curCt ? c.n : 'New contact'; $('#ctN').value = c.n; $('#ctP').value = c.p.join('\n'); $('#ctO').value = c.o || '';
  $('#ctCase').innerHTML = sortCases([...cases.values()].filter(running)).map(x => `<option value="${esc(x._id)}">${esc(name(x))} · ${esc(String(x.parties || '').slice(0, 40))}</option>`).join('') || '<option value="">No running cases</option>';
  const u = curCt ? usedIn(c) : []; $('#ctUsed').textContent = u.length ? 'Already in: ' + u.join(', ') : '';
  $('#ctDel').hidden = !curCt; $('#ctSheet').classList.add('open');
}
function ctFromForm() { const p = []; for (const x of $('#ctP').value.split(/[\n,;]+/)) { const v = normPhone(x); if (v.replace(/\D/g, '').length >= 6 && !p.includes(v)) p.push(v); } return { n: $('#ctN').value.trim(), p, o: $('#ctO').value.trim() }; }
async function saveContact(e) {
  e && e.preventDefault(); const v = ctFromForm(); if (!v.p.length) { toast('Enter at least one mobile number.'); return null; }
  if (!v.n) v.n = v.p[0];
  const ex = curCt && BOOK.find(c => c.id === curCt.id); if (ex) { Object.assign(ex, v); curCt = ex; } else { curCt = { id: curCt ? curCt.id : newId('k'), ...v }; BOOK.push(curCt); }
  try { await saveBook(); toast('Contact saved'); renderContacts(); return curCt; } catch (err) { toast('Could not save: ' + (err.message || err)); return null; }
}

/* ---------- Supreme Court cause list ---------- */
const HCD_TYPE = { 'Civil Rule (Miscellaneous)': 'Civil Rule', 'First Miscellaneous Appeal': 'First Misc Appeal', 'Criminal Miscellaneous Case': 'Criminal Misc', 'Civil Miscellaneous Case': 'Civil Misc' };
const AD_TYPE = { 'Civil Petition for Leave to Appeal': 'Civil Petition', 'Criminal Petition for Leave to Appeal': 'Criminal Petition', 'Civil Miscellaneous Petition': 'Civil Misc Petition', 'Criminal Miscellaneous Petition': 'Criminal Misc Petition', 'Civil Review Petition': 'Civil Review Petition', 'Criminal Review Petition': 'Criminal Review Petition' };
const isAD = court => /appellate/i.test(court || '');
const splitNo = v => { const m = String(v || '').match(/(\d+)\s*(\([^)]*\))?\s*(?:\/|of)?\s*(\d{4})?/i); return m ? { no: m[1], suffix: m[2] || '', year: m[3] || '' } : null; };
function numbersIn(text) {
  const out = []; const re = /([A-Za-z][A-Za-z .()]*?)\s*(?:Nos?\.?)?\s*(\d{1,7})\s*(\([^)]*\))?\s*(?:\/|of)\s*(\d{4})/gi; let m;
  while ((m = re.exec(String(text || '')))) out.push({ type: m[1].replace(/\s+No\.?$/i, '').trim(), no: m[2], suffix: m[3] || '', year: m[4] });
  return out;
}
function watchList() {
  const out = [];
  const push = (src, kind, label, court, type, no, suffix, year, tender, tenderYear, party, op, rp) => {
    if (!no && !tender && !(party && party.length >= 8)) return;
    const ad = isAD(court);
    out.push({ id: src, kind, label, type: ad ? '' : (HCD_TYPE[type] || type || ''), adType: ad ? (AD_TYPE[type] || type || '') : '', no: no || '', suffix: suffix || '', year: year || '', tender: tender || '', tenderYear: tenderYear || '', party: !no && !tender ? party : '', ownerPhone: op || '', refPhone: rp || '' });
  };
  const firstParty = p => String(p || '').split(/\s+-?vs\.?-?\s+/i)[0].replace(/\s+and\s+others?\.?$/i, '').trim();
  for (const c of cases.values()) {
    if (!running(c)) continue;
    const n = splitNo(c.no + (c.year ? '/' + c.year : ''));
    push('c:' + c._id, 'case', name(c), c.court, c.type, n && n.no, n && n.suffix, c.year || (n && n.year), c.tender, c.tenderYear, firstParty(c.parties), c.ownerPhone, c.refPhone);
    for (const x of numbersIn(c.watchMore)) push('c:' + c._id, 'case', name(c) + ' (with ' + x.type + ' ' + x.no + x.suffix + '/' + x.year + ')', c.court, x.type, x.no, x.suffix, x.year, '', '', '', c.ownerPhone, c.refPhone);
  }
  for (const d of drafts.values()) {
    if (dDone(d) || d.status === 'Drafted' && !d.tender && !d.caseNo) continue;
    const n = splitNo(d.caseNo), t = splitNo(d.tender);
    const label = (d.caseNo ? (SHORT[d.caseType] || d.caseType || 'Case') + ' ' + d.caseNo : d.tender ? 'Tender No. ' + d.tender : d.kind || 'Draft') + (d.parties ? ' · ' + String(d.parties).slice(0, 40) : '');
    push('d:' + d._id, 'draft', label, d.court, d.caseType, n && n.no, n && n.suffix, n && n.year, t && t.no, t && (t.year || (d.filedOn || d.date || today()).slice(0, 4)), d.caseNo || d.tender ? '' : firstParty(d.parties), d.ownerPhone, d.refPhone);
  }
  return out;
}
let watchT = null;
const pushWatch = () => { clearTimeout(watchT); watchT = setTimeout(() => { if (A && A.setCauseWatch) A.setCauseWatch(JSON.stringify(watchList())); if (tab === 'causelist') renderCause(); }, 900); };
function causeState() { if (!A || !A.getCauseState) return null; try { return JSON.parse(A.getCauseState()); } catch (e) { return null; } }
const when = ms => ms ? new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' }) : '';
const HOW = { listed: '', tender: 'Found by tender number', connected: 'Listed as a connected matter', name: 'Found by party name only: please check' };
function hitCard(h, st) {
  const [k, id] = String(h.id).split(':'); const c = k === 'c' ? cases.get(id) : null, d = k === 'd' ? drafts.get(id) : null; const who = c || d || {};
  const calls = [who.ownerPhone ? `<a class="btn sm call" href="${esc(telHref(who.ownerPhone))}">Call ${esc(who.owner || 'petitioner')}</a>` : '', who.refPhone ? `<a class="btn sm call" href="${esc(telHref(who.refPhone))}">Call ${esc(who.ref || 'reference')}</a>` : ''].join('');
  const set = c && c.nextDate === h.date ? `<span class="tag green">Next date saved</span>` : c ? `<button class="btn sm main" type="button" data-hnext="${esc(h.id)}|${esc(h.date)}|${esc(h.court + ', Sl. ' + h.sl)}">Save as next date</button>` : d ? `<button class="btn sm main" type="button" data-hdraft="${esc(id)}|${esc(h.date)}|${esc(h.court + ', Sl. ' + h.sl)}">Save as next step</button>` : '';
  return `<div class="card ${h.how === 'name' ? 'r30' : 'rok'}" style="margin-bottom:10px"><h3>${c || d ? `<button type="button" ${c ? `data-open="${esc(id)}"` : `data-draft="${esc(id)}"`}>${esc(h.label)}</button>` : esc(h.label)}</h3>
<p class="big" style="margin:4px 0">${esc(h.court)} · Sl. ${esc(h.sl)}${h.with ? ' (with)' : ''}</p>
${h.section ? `<div>${esc(h.section)}</div>` : ''}${h.judges ? `<div class="meta">${esc(h.judges)}</div>` : ''}
<div class="meta">${esc(h.listed)} · ${esc(h.parties)}</div>${HOW[h.how] ? `<div class="tag ${h.how === 'name' ? 'amber' : ''}">${esc(HOW[h.how])}</div>` : ''}
<div class="calls">${set}${calls}<a class="btn sm" href="${esc(h.url)}" target="_blank" rel="noopener">Open the list</a></div></div>`;
}
function renderCause() {
  const w = watchList();
  $('#clWatch').innerHTML = w.length ? w.map(x => `<li><b>${x.kind === 'draft' ? 'Draft' : 'Case'}</b><span>${esc(x.label)}${x.tender ? ' · Tender ' + esc(x.tender + '/' + x.tenderYear) : ''}${x.party ? ' · by party name “' + esc(x.party) + '”' : ''}</span></li>`).join('') : '<li><span>Nothing yet. Add case numbers or tender numbers to your running cases and drafts.</span></li>';
  const st = causeState();
  if (!st) {
    $('#clState').innerHTML = `<h3>Works in the Android app</h3><p>The Supreme Court website does not let a web page read its lists, so the nightly check runs only in the installed Android app. Here you can open the list yourself:</p><div class="row"><a class="btn main" href="https://www.supremecourt.gov.bd/web/index.php/web/resources/resources/web/?page=bench_list.php&amp;menu=00&amp;div_id=2" target="_blank" rel="noopener">High Court Division list</a><a class="btn" href="https://www.supremecourt.gov.bd/web/index.php/web/resources/resources/web/?page=cause_list.php&amp;menu=00&amp;div_id=1" target="_blank" rel="noopener">Appellate Division list</a></div>`;
    $('#clHits').innerHTML = ''; $('#clOn').closest('fieldset').hidden = true; return;
  }
  $('#clOn').checked = !!st.enabled; $('#clNone').checked = st.notifyNone !== false;
  $('#clState').innerHTML = `<h3>${st.targetText ? 'List for ' + esc(st.targetText) : 'Not checked yet'}</h3><p>${esc(st.lastStatus || 'The first check runs tonight after 9 pm, or press “Check now”.')}</p><p class="meta">${st.busy ? '<b>Reading the lists now… this takes 1 to 3 minutes.</b> ' : ''}${st.enabled ? 'Next check: ' + esc(when(st.nextAt)) + '. ' : 'Nightly check is off. '}Looking for ${w.length} number${w.length === 1 ? '' : 's'}.</p>`;
  const hits = (st.hits || []).filter(h => h.date >= today());
  $('#clHits').innerHTML = hits.length ? `<h3 class="group">Your cases in the list <small>${hits.length}</small></h3>` + hits.map(h => hitCard(h, st)).join('') : '';
}
function renderHomeCause() {
  const st = causeState(); const el = $('#homeCause'); if (!el) return;
  const hits = st && st.hits ? st.hits.filter(h => h.date >= today()) : [];
  el.innerHTML = hits.length ? `<h3 class="group">In the cause list for ${esc(st.targetText || '')} · কজ লিস্টে <small>${hits.length}</small></h3>` + hits.map(h => hitCard(h, st)).join('') : '';
}
window.rcdCauseUpdated = () => { if (tab === 'causelist') renderCause(); if (tab === 'home') renderHomeCause(); const cs = causeState(); $('#tabCause').textContent = cs && cs.hits && cs.hits.filter(h => h.date >= today()).length || ''; };

/* ---------- lock ---------- */
const hash = async s => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rcd:' + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
function lock() {
  const h = localStorage.getItem('rcd-pin'); if (!h || !crypto.subtle) return;
  const o = document.createElement('div'); o.style.cssText = 'position:fixed;inset:0;z-index:100;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:20px';
  o.innerHTML = '<form style="max-width:320px;width:100%;text-align:center"><h2>Running Case Diary</h2><label>Enter PIN<input type="password" inputmode="numeric" maxlength="8" style="text-align:center;font-size:22px;letter-spacing:6px"></label><button class="btn main" style="margin-top:12px;width:100%">Unlock</button><p class="status" style="color:var(--red)"></p></form>';
  document.body.appendChild(o); const inp = o.querySelector('input'); setTimeout(() => inp.focus(), 50);
  o.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); if (await hash(inp.value) === h) o.remove(); else { o.querySelector('p').textContent = 'Wrong PIN.'; inp.value = ''; } });
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target;
  const o = t.closest('[data-open]'); if (o) { e.preventDefault(); openCase(o.dataset.open); return; }
  const dr = t.closest('[data-draft]'); if (dr) { openDraft(dr.dataset.draft); return; }
  const up = t.closest('[data-up]'); if (up) { setTimeout(() => { upCaseOptions(); $('#upCase').value = up.dataset.up; $('#upWhat').value = ''; upCalc(); }, 60); return; }
  const g = t.closest('[data-go]'); if (g) { location.hash = '#' + g.dataset.go; return; }
  const ch = t.closest('[data-v]'); if (ch) { view = ch.dataset.v; renderCases(); return; }
  const cl = t.closest('[data-called]'); if (cl) { const [id, who] = cl.dataset.called.split('|'); logCall(id, who); return; }
  const cz = t.closest('[data-close]'); if (cz) { cz.closest('.sheet').classList.remove('open'); return; }
  const rm = t.closest('[data-rm]'); if (rm) { const [k, i] = rm.dataset.rm.split('|'); ed[k].splice(+i, 1); drawEd(); return; }
  const hd = t.closest('[data-hdel]'); if (hd) { const [f, n] = hd.dataset.hdel.split('|'); saveSet({ holidays: (SET.holidays || []).filter(h => !(h.f === f && (h.n || '') === n)) }, 'Removed'); return; }
  const hn = t.closest('[data-hnext]'); if (hn) { const [cid, d, f] = hn.dataset.hnext.split('|'); await db.doc('cases/' + cid.slice(2)).update({ nextDate: d, nextFor: f }); toast('Next date saved'); return; }
  const hdr = t.closest('[data-hdraft]'); if (hdr) { const [id, d, f] = hdr.dataset.hdraft.split('|'); await db.doc('drafts/' + id).update({ nextDate: d, nextFor: 'Listed: ' + f }); toast('Saved in the draft'); return; }
  const ws = t.closest('[data-wasent]'); if (ws) { const [id, who] = ws.dataset.wasent.split('|'); const c = cases.get(id); if (c) db.doc('cases/' + id).update({ waSent: [...(c.waSent || []), { d: today(), who, at: Date.now() }] }).catch(() => {}); return; }
  const cp = t.closest('[data-cpick]'); if (cp) { openPicker(cp.dataset.cpick); return; }
  const pk = t.closest('[data-pk]'); if (pk) { const [id, ph] = pk.dataset.pk.split('|'); const c = BOOK.find(x => x.id === id); if (c) usePick(c, ph); return; }
  const ctb = t.closest('[data-ct]'); if (ctb) { openContact(ctb.dataset.ct); return; }
  const pp = t.closest('[data-pp]'); if (pp) { const [m, n] = pp.dataset.pp.split('|'); $('#upMode').value = m; if (+n) $('#upN').value = n; upCalc(); return; }
});
$('#addCase').addEventListener('click', () => openCase(null));
$('#addDraft').addEventListener('click', () => openDraft(null));
$('#homeDraft').addEventListener('click', () => openDraft(null));
$('#caseForm').addEventListener('submit', saveCase);
$('#caseForm').addEventListener('input', e => { if (['orderDate', 'mode', 'n'].includes(e.target.name)) edCalc(true); if (e.target.name === 'expiry') edCalc(false); });
$('#ceFile').addEventListener('change', async e => { for (const f of e.target.files) { try { const a = await assets.upload(f); ed.files.push({ id: a.id, n: f.name, t: f.type, d: today() }); } catch (err) { toast(err.message || 'Could not attach'); } } e.target.value = ''; drawEd(); toast('Attached. Press Save to keep it.'); });
let delArmed = false;
$('#ceDel').addEventListener('click', async () => { if (!curCase) return; if (!delArmed) { delArmed = true; $('#ceDel').textContent = 'Press again to delete'; setTimeout(() => { delArmed = false; $('#ceDel').textContent = 'Delete case'; }, 3000); return; } await db.doc('cases/' + curCase._id).delete(); $('#caseSheet').classList.remove('open'); toast('Deleted'); });
$('#draftForm').addEventListener('submit', saveDraft);
$('#deMove').addEventListener('click', moveDraft);
$('#deDel').addEventListener('click', async () => { if (curDraft && await ask('Delete this draft record?', 'Delete')) { await db.doc('drafts/' + curDraft._id).delete(); $('#draftSheet').classList.remove('open'); } });
$('#deCallO').addEventListener('click', () => { const p = $('#draftForm').elements.ownerPhone.value; if (p) location.href = telHref(p); else toast('Enter the mobile number first.'); });
$('#deCallR').addEventListener('click', () => { const p = $('#draftForm').elements.refPhone.value; if (p) location.href = telHref(p); else toast('Enter the mobile number first.'); });
for (const id of ['#q', '#fCourt']) $(id).addEventListener('input', renderCases);
for (const id of ['#dq', '#dStatus']) $(id).addEventListener('input', renderDrafts);
for (const id of ['#upCase', '#upDate', '#upFrom', '#upMode', '#upN', '#upU']) $(id).addEventListener('input', () => { if (id === '#upCase') { if ($('#upCase').value === '__new') { $('#upCase').value = ''; openCase(null); return; } $('#upWhat').value = ''; } upCalc(); });
$('#upFile').addEventListener('change', e => { upFiles = [...e.target.files]; $('#upFiles').textContent = upFiles.length ? upFiles.map(f => f.name).join(', ') : 'No file chosen'; });
$('#upSave').addEventListener('click', upSave);
$('#setForm').addEventListener('submit', async e => { e.preventDefault(); const f = e.target, p = {}; for (const el of f.elements) if (el.name) p[el.name] = TEXT_SET.includes(el.name) ? el.value.trim() : (+el.value || DEF[el.name]); await saveSet(p, 'Settings saved'); });
$('#hAdd').addEventListener('click', () => { const f = $('#hF').value, t = $('#hT').value || f; if (!okDate(f)) { toast('Choose the first day.'); return; } saveSet({ holidays: [...(SET.holidays || []), { f, t: t < f ? f : t, n: $('#hN').value.trim() }] }, 'Holiday added'); $('#hF').value = $('#hT').value = $('#hN').value = ''; });
$('#ntOn').addEventListener('click', async () => { if (A) { A.requestNotifications(); return; } if ('Notification' in window) { await Notification.requestPermission(); ntState(); webNotify(true); } });
$('#ntTest').addEventListener('click', () => { const d = digest() || { title: 'Running Case Diary', body: 'Nothing due today. This is how a reminder looks.', calls: [] }; if (A) A.notifyNow(d.title, d.body, JSON.stringify(d.calls || [])); else if ('Notification' in window && Notification.permission === 'granted') webNotify(true); else toast(d.title + ': ' + d.body.split('\n')[0]); });
$('#bkSave').addEventListener('click', backup);
$('#bkLoad').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); });
$('#bkImport').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCaseDiary(f); });
$('#pinSet').addEventListener('click', async () => { const a = $('#pin1').value, b = $('#pin2').value; if (!/^\d{4,8}$/.test(a)) { $('#pinMsg').textContent = 'Use 4 to 8 digits.'; return; } if (a !== b) { $('#pinMsg').textContent = 'The two PINs are not the same.'; return; } localStorage.setItem('rcd-pin', await hash(a)); $('#pin1').value = $('#pin2').value = ''; $('#pinMsg').textContent = 'PIN set.'; });
$('#pinOff').addEventListener('click', () => { localStorage.removeItem('rcd-pin'); $('#pinMsg').textContent = 'No PIN set.'; });
$('#delAll').addEventListener('click', async () => { if ($('#delT').value.trim() !== 'DELETE') { toast('Type DELETE first.'); return; } if (!await ask('Delete every case, draft and file in the diary?', 'Delete everything')) return; await db._wipe(); localStorage.removeItem('rcd-pin'); $('#delT').value = ''; toast('All data deleted'); });
$('#clNow').addEventListener('click', () => { if (!A) return; A.setCauseWatch(JSON.stringify(watchList())); A.causeCheckNow(); toast('Reading the cause list… this takes 1 to 3 minutes'); setTimeout(renderCause, 500); clearInterval(window.__clPoll); window.__clPoll = setInterval(() => { renderCause(); const s = causeState(); if (s && !s.busy) clearInterval(window.__clPoll); }, 4000); });
for (const id of ['#clOn', '#clNone']) $(id).addEventListener('change', () => { if (A) A.setCauseConfig($('#clOn').checked, $('#clNone').checked); renderCause(); });
$('#ctNew').addEventListener('click', () => openContact(null));
$('#ctForm').addEventListener('submit', async e => { if (await saveContact(e)) $('#ctSheet').classList.remove('open'); });
$('#ctQ').addEventListener('input', renderContacts);
$('#pkQ').addEventListener('input', drawPicker);
$('#ctDel').addEventListener('click', async () => { if (!curCt || !await ask(`Delete ${curCt.n} from contacts? Cases keep their numbers.`, 'Delete')) return; BOOK = BOOK.filter(c => c.id !== curCt.id); await saveBook(); $('#ctSheet').classList.remove('open'); renderContacts(); toast('Deleted'); });
$('#ctClear').addEventListener('click', async () => { if (!BOOK.length || !await ask(`Delete all ${BOOK.length} contacts? Cases keep their numbers.`, 'Delete all')) return; BOOK = []; await saveBook(); renderContacts(); toast('All contacts deleted'); });
$('#ctToCase').addEventListener('click', async () => {
  const c = await saveContact(); if (!c) return; const id = $('#ctCase').value, x = cases.get(id); if (!x) { toast('Choose a case.'); return; }
  const role = $('#ctRole').value, phone = c.p[0];
  const patch = role === 'owner' ? { owner: c.n, ownerPhone: phone } : role === 'ref' ? { ref: c.n, refPhone: phone } : { refPhone2: phone, ...(x.ref ? {} : { ref: c.n }) };
  const old = role === 'owner' ? x.ownerPhone : role === 'ref' ? x.refPhone : x.refPhone2;
  if (old && phoneKey(old) !== phoneKey(phone) && !await ask(`${name(x)} already has ${old} there. Replace it with ${c.n} ${phone}?`, 'Replace')) return;
  await db.doc('cases/' + id).update({ ...patch, updated: Date.now() }); toast(`${c.n} added to ${name(x)}`); setTimeout(() => { if ($('#ctSheet').classList.contains('open')) openContact(c.id); }, 400);
});
$('#ctFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  $('#ctMsg').textContent = 'Reading the file…';
  try {
    const text = await f.text(); const list = /BEGIN:VCARD/i.test(text) ? parseVcf(text) : parseCsv(text);
    if (!list.length) { $('#ctMsg').textContent = 'No contacts with a phone number were found in that file. Use the .vcf file exported from the Contacts app.'; return; }
    const r = mergeContacts(list); $('#ctMsg').textContent = `Saving ${BOOK.length} contacts…`; await saveBook();
    $('#ctMsg').textContent = `Done: ${list.length} contacts read, ${r.added} new added${r.merged ? `, ${r.merged} updated with new numbers` : ''}. You now have ${BOOK.length} contacts.`; renderContacts();
  } catch (err) { $('#ctMsg').textContent = 'Could not read the file: ' + (err.message || err); }
});
$('#ctPick').addEventListener('click', async () => {
  try { const got = await navigator.contacts.select(['name', 'tel'], { multiple: true }); const list = got.map(x => ({ n: (x.name || [])[0] || '', p: (x.tel || []).map(normPhone).filter(Boolean), o: '' })).filter(x => x.p.length); const r = mergeContacts(list); await saveBook(); $('#ctMsg').textContent = `${r.added} contact${r.added === 1 ? '' : 's'} added.`; renderContacts(); }
  catch (err) { $('#ctMsg').textContent = 'This phone did not allow picking contacts here. Use the .vcf file instead.'; }
});
$('#waPreview').addEventListener('click', () => { const f = $('#setForm'); const keep = { ...SET }; for (const k of TEXT_SET) SET[k] = f.elements[k].value.trim(); const c = sortCases([...cases.values()].filter(c => running(c) && okDate(c.expiry)))[0] || { type: 'Criminal Miscellaneous Case', no: '1234', year: '2026', parties: 'X -Vs- The State', interimWhat: 'Ad-interim bail', expiry: plus(today(), 20), court: 'High Court Division' }; const x = people(c)[0] || { label: 'জনাব', who: 'owner' }; $('#waOut').textContent = waText(c, x); const my = f.elements.myWa.value.trim(); $('#waMe').hidden = !waHref(my); $('#waMe').href = waLink(my, waText(c, x)) || '#'; SET = keep; });
window.rcdResumed = () => { render(); schedule(); ntState(); };
window.rcdNotifChanged = () => { ntState(); schedule(); };

/* ---------- data ---------- */
db.collection('cases').onSnapshot(s => { cases = new Map(s.docs.map(d => [d.id, { ...d.data(), _id: d.id }])); loaded.c = true; pushWatch(); $('#refList').innerHTML = [...new Set([...cases.values()].map(c => c.ref).filter(Boolean))].map(r => `<option value="${esc(r)}">`).join(''); render(); schedule(); });
db.collection('phonebook').onSnapshot(s => { const js = d => JSON.stringify((d.data().list || []).map(canon)); if (bookLoaded && s.docs.length === bookSaved.size && s.docs.every(d => bookSaved.get(d.id) === js(d))) return; bookSaved = new Map(); BOOK = []; for (const d of s.docs) { bookSaved.set(d.id, js(d)); BOOK.push(...(d.data().list || []).map(canon)); } bookLoaded = true; $('#refList').innerHTML = [...new Set([...[...cases.values()].map(c => c.ref), ...BOOK.map(c => c.n)].filter(Boolean))].slice(0, 3000).map(r => `<option value="${esc(r)}">`).join(''); if (tab === 'contacts') renderContacts(); });
db.collection('drafts').onSnapshot(s => { drafts = new Map(s.docs.map(d => [d.id, { ...d.data(), _id: d.id }])); loaded.d = true; render(); pushWatch(); });
db.collection('settings').onSnapshot(s => { const m = s.docs.find(d => d.id === 'main'); SET = { ...DEF, ...(m ? m.data() : {}) }; if (!Array.isArray(SET.holidays)) SET.holidays = []; $('#setForm').dataset.filled = ''; render(); schedule(); });
if (!A && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
route(); lock(); setTimeout(() => webNotify(false), 3000);
})();
