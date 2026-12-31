/* Automatic reminder messages (SMS / WhatsApp) to the petitioner and the reference,
   30 days and 15 days before an interim order ends. Shared by the Running Case Diary and the Case diary.
   In the Android apps the phone sends them by itself at the set time, even when the app is closed.
   In a browser or inside Claude nothing can run in the background, so the due messages are listed
   with one-tap SMS and WhatsApp buttons. */
(() => {
  const CFG = window.AUTOMSG || {};
  const APP = CFG.app || 'running';
  const A = window.AndroidBridge && window.AndroidBridge.scheduleMessages ? window.AndroidBridge : null;
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const plus = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const fmt = s => s ? s.split('-').reverse().join('.') : '';
  const bn = s => String(s).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
  const digits = p => String(p || '').replace(/\D/g, '');
  const SHORT = { 'Criminal Miscellaneous Case': 'Crl. Misc.', 'Criminal Appeal': 'Crl. Appeal', 'Criminal Jail Appeal': 'Crl. Jail Appeal', 'Criminal Revision': 'Crl. Rev.', 'Writ Petition': 'W.P.', 'Civil Revision': 'C.R.', 'Civil Rule (Miscellaneous)': 'C.R.(M)', 'First Miscellaneous Appeal': 'F.M.A.', 'First Appeal': 'F.A.', 'Criminal Petition for Leave to Appeal': 'Crl. P.L.A.', 'Civil Petition for Leave to Appeal': 'C.P.L.A.' };
  const DEF = { by: 'off', to: 'both', d1: 30, d2: 15, hour: 10, msg: '', sign: '', myNo: '', manual: {} };
  const MSG_DEFAULT = 'আসসালামু আলাইকুম {to}। {whose} {case} মামলায় (জি.আর. নং {gr}) {court}-এর {order}-এর মেয়াদ {expiry} তারিখে শেষ হবে ({days} দিন বাকি)। মেয়াদ বাড়াতে দ্রুত চেম্বারে যোগাযোগ করুন। {advocate} {mywa}';
  let db = null, S = { ...DEF }, CASES = [], state = { sent: {}, log: [], sms: false, wa: {} };

  /* ---------- reading a case, for either diary ---------- */
  const firstName = s => String(s || '').replace(/^\s*Ref[.:]\s*/i, '').split(/\s*[(,]|\s+s\/o\s+|\s+d\/o\s+|\s+w\/o\s+/i)[0].trim();
  const petitioner = c => firstName(APP === 'running' ? (c.owner || '') : (c.client || '')) || firstName(String(c.parties || '').split(/\s*-?\s*v(?:s|ersus)?\.?\s*-?\s+/i)[0]);
  const active = c => APP === 'running' ? !c.closed : c.stage !== 'Disposed';
  const caseName = c => c.no ? `${SHORT[c.type] || c.type || ''} ${c.no}/${c.year || ''}`.trim() : (c.type || 'Case');
  const GR_RE = /(?:G\.?\s?R\.?|জি\.?\s?আর\.?)\s*(?:Case\s*)?(?:Nos?\.?|নং)?\s*[:.\-]?\s*(\d+\s*(?:(?:\/|of)\s*\d{2,4})?)/i;
  const grNo = c => { if (c.grNo) return String(c.grNo).trim(); for (const t of [c.notes, c.matter, c.position, c.check, c.parties]) { const m = String(t || '').match(GR_RE); if (m) return m[1].replace(/\s*of\s*/i, '/').replace(/\s+/g, '').trim(); } return ''; };
  const orderBn = c => { const t = String(c.interimWhat || c.position || '').toLowerCase(); return /bail/.test(t) ? 'জামিন' : /stay/.test(t) ? 'স্থগিতাদেশ' : /injunction|status quo/.test(t) ? 'নিষেধাজ্ঞা' : 'অন্তর্বর্তীকালীন আদেশ'; };
  const courtBn = c => /appellate/i.test(c.court || '') ? 'মহামান্য আপিল বিভাগ' : 'মহামান্য হাইকোর্ট বিভাগ';
  function people(c) {
    const out = [], ref = firstName(c.ref) || 'Reference';
    if (S.to !== 'ref') { const p = APP === 'running' ? c.ownerPhone : c.phone; if (digits(p).length >= 10) out.push({ who: 'petitioner', name: petitioner(c) || 'Petitioner', p }); }
    if (S.to !== 'petitioner') for (const p of [c.refPhone, c.refPhone2]) if (digits(p).length >= 10 && !out.some(x => digits(x.p).slice(-10) === digits(p).slice(-10))) out.push({ who: 'reference', name: ref, p });
    return out;
  }
  function text(c, x) {
    const d = diff(today(), c.expiry);
    const v = { to: x ? x.name : '', whose: x && x.who === 'petitioner' ? 'আপনার' : (petitioner(c) || 'মক্কেল') + '-এর', petitioner: petitioner(c) || 'মক্কেল', gr: grNo(c) ? bn(grNo(c)) : 'উল্লেখ নেই', case: caseName(c), court: courtBn(c), order: orderBn(c), expiry: bn(fmt(c.expiry)), days: bn(Math.max(0, d)), advocate: S.sign ? '— ' + S.sign : '', mywa: S.myNo ? S.myNo : '' };
    return String(S.msg || MSG_DEFAULT).replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m).replace(/[ \t]+/g, ' ').replace(/\s+([।,])/g, '$1').trim();
  }
  const waParams = c => [petitioner(c) || '-', grNo(c) || '-', fmt(c.expiry), caseName(c)];

  /* ---------- the plan: every message due, 30 and 15 days before each end date ---------- */
  function plan(all) {
    const now = Date.now(), t = today(), out = [];
    const chans = S.by === 'both' ? ['sms', 'wa'] : S.by === 'sms' || S.by === 'wa' ? [S.by] : ['sms'];
    const days = [...new Set([+S.d1 || 30, +S.d2 || 15].filter(n => n > 0))].sort((a, b) => b - a);
    for (const c of CASES) {
      if (!active(c) || !okDate(c.expiry) || c.expiry < t) continue;
      const ppl = people(c); if (!ppl.length && !all) continue;
      const st = days.map(n => { const day = plus(c.expiry, -n); const [y, m, d] = day.split('-').map(Number); return { n, day, at: new Date(y, m - 1, d, +S.hour || 10, 0, 0).getTime() }; });
      const past = st.filter(s => s.at <= now), last = past.length ? past[past.length - 1] : null;
      for (const s of st) {
        if (s.at <= now && s !== last) continue;
        const at = s.at <= now ? now : s.at;
        if (!ppl.length) { out.push({ c, n: s.n, at, day: s.day, late: s.at <= now, noPhone: true }); continue; }
        for (const x of ppl) for (const ch of chans) {
          const key = `${c._id}|${s.n}|${c.expiry}|${digits(x.p).slice(-10)}|${ch}`;
          out.push({ key, c, x, ch, n: s.n, at, day: s.day, late: s.at <= now, to: x.p, name: x.name, case: caseName(c), text: text(c, x), params: waParams(c) });
        }
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const isSent = m => !!(m.key && (state.sent[m.key] || (S.manual || {})[m.key]));

  /* ---------- talking to the phone ---------- */
  function readState() { if (!A) return; try { state = { sent: {}, log: [], sms: false, wa: {}, ...JSON.parse(A.autoState() || '{}') }; } catch (e) { } }
  let schedT = null;
  function schedule() {
    clearTimeout(schedT);
    schedT = setTimeout(() => {
      if (!A) return; readState();
      const on = S.by !== 'off', list = on ? plan(false).filter(m => !m.noPhone && (m.ch !== 'wa' || state.wa.hasToken)) : [];
      A.scheduleMessages(JSON.stringify(list.map(m => ({ key: m.key, at: m.at, ch: m.ch, to: m.to, name: m.name, case: m.case, text: m.text, params: m.params }))));
      render();
    }, 600);
  }

  /* ---------- screen ---------- */
  const chLabel = ch => ch === 'wa' ? 'WhatsApp' : 'SMS';
  const when = m => m.late ? 'now (the ' + m.n + '-day day has passed)' : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(m.at).getDay()]} ${fmt(m.day)}, ${(+S.hour || 10) > 12 ? (+S.hour - 12) + ' pm' : (+S.hour || 10) + (+S.hour === 12 ? ' pm' : ' am')}`;
  const smsHref = m => `sms:${digits(m.to)}?body=${encodeURIComponent(m.text)}`;
  const waHref = m => { let d = digits(m.to); if (d.startsWith('0') && d.length === 11) d = '88' + d; return `https://wa.me/${d}?text=${encodeURIComponent(m.text)}`; };
  function box() {
    let el = $('#amBox'); if (el) return el;
    const host = $(CFG.mount || '#v-options .wrap') || $('#v-settings .wrap'); if (!host) return null;
    el = document.createElement('fieldset'); el.id = 'amBox';
    el.innerHTML = `<legend>Automatic reminder messages · স্বয়ংক্রিয় এসএমএস / হোয়াটসঅ্যাপ</legend>
<p class="hint" style="margin-top:0">A message with the petitioner's name, the G.R. number and the date the interim order ends goes to the petitioner and the reference <b>${'{d1}'}</b> days and again <b>${'{d2}'}</b> days before it ends.</p>
<p class="status" id="amWhere"></p>
<div class="grid3" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
<label>Send by<select id="amBy"><option value="off">Off</option><option value="sms">SMS from this phone (automatic)</option><option value="wa">WhatsApp Business (automatic)</option><option value="both">SMS and WhatsApp Business</option></select></label>
<label>Send to<select id="amTo"><option value="both">Petitioner and reference</option><option value="ref">Reference only</option><option value="petitioner">Petitioner only</option></select></label>
<label>First message (days before the end)<input id="amD1" type="number" min="1" max="120"></label>
<label>Second message (days before the end)<input id="amD2" type="number" min="1" max="60"></label>
<label>Time of sending<select id="amHour">${[8, 9, 10, 11, 12, 15, 17, 19].map(h => `<option value="${h}">${h > 12 ? h - 12 + ':00 pm' : h + ':00 ' + (h === 12 ? 'pm' : 'am')}</option>`).join('')}</select></label>
<label>Your name at the end<input id="amSign" placeholder="Adv. … , Supreme Court"></label>
<label>Your mobile / WhatsApp<input id="amMy" type="tel" inputmode="tel" placeholder="01XXXXXXXXX"></label>
</div>
<label style="display:block;margin-top:10px">Message (leave empty for the standard Bangla message)<textarea id="amMsg" rows="4" style="width:100%" placeholder="${esc(MSG_DEFAULT)}"></textarea></label>
<p class="hint">Filled in for each case: {to} the person the message goes to, {whose} (“আপনার” to the petitioner, “<name>-এর” to the reference), {petitioner}, {gr} the G.R. number, {case}, {court}, {order} (জামিন, স্থগিতাদেশ…), {expiry} the end date, {days} days left, {advocate} your name, {mywa} your number. The G.R. number is taken from the case's G.R. field, or from “G.R. No. …” written in its notes.</p>
<div id="amAndroid" hidden>
<p class="status" id="amSmsSt"></p>
<div class="btnrow row"><button class="btn" type="button" id="amSmsOn">Allow sending SMS</button><button class="btn" type="button" id="amTest">Send a test to my own number</button></div>
<details style="margin-top:10px"><summary><b>WhatsApp Business set-up</b> (only for automatic WhatsApp)</summary>
<p class="hint">Automatic WhatsApp needs Meta's WhatsApp Business Platform: a business number (not the one in your WhatsApp app), and a message template approved by Meta with four blanks in this order: {{1}} petitioner, {{2}} G.R. number, {{3}} end date, {{4}} case number. Example: “আসসালামু আলাইকুম। {{1}}-এর জি.আর. নং {{2}} মামলায় অন্তর্বর্তীকালীন আদেশের মেয়াদ {{3}} তারিখে শেষ হবে। মামলা: {{4}}। মেয়াদ বাড়াতে দ্রুত চেম্বারে যোগাযোগ করুন।” The access token stays on this phone only.</p>
<div class="grid3" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
<label>Phone number ID<input id="amWaId" inputmode="numeric"></label>
<label>Template name<input id="amWaTpl" placeholder="interim_order_reminder"></label>
<label>Template language<select id="amWaLang"><option value="bn">Bangla (bn)</option><option value="en">English (en)</option><option value="en_US">English US (en_US)</option></select></label>
<label>Access token<input id="amWaTok" type="password" autocomplete="off" placeholder="Saved tokens are not shown"></label>
</div>
<div class="btnrow row"><button class="btn" type="button" id="amWaSave">Save WhatsApp set-up</button><button class="btn quiet" type="button" id="amWaClear">Remove</button><span class="meta" id="amWaSt"></span></div>
</details>
</div>
<div class="btnrow row" style="margin-top:10px"><button class="btn main" type="button" id="amSave">Save</button></div>
<h4 style="margin:16px 0 4px">Messages planned <small class="meta" id="amCount"></small></h4>
<div id="amList"></div>
<h4 style="margin:16px 0 4px" id="amLogH" hidden>Sent recently</h4>
<div id="amLog"></div>`;
    const foot = host.querySelector('.foot'); host.insertBefore(el, CFG.before ? host.querySelector(CFG.before) : foot || null);
    el.addEventListener('click', onClick);
    return el;
  }
  function fill() {
    const el = box(); if (!el || el.dataset.filled) return;
    $('#amBy').value = S.by; $('#amTo').value = S.to; $('#amD1').value = S.d1; $('#amD2').value = S.d2; $('#amHour').value = String(S.hour); $('#amSign').value = S.sign || ''; $('#amMy').value = S.myNo || ''; $('#amMsg').value = S.msg || '';
    el.dataset.filled = '1';
  }
  function render() {
    const el = box(); if (!el) return; fill(); readState();
    el.querySelector('.hint').innerHTML = `A message with the petitioner's name, the G.R. number and the date the interim order ends goes to the petitioner and the reference <b>${+S.d1 || 30}</b> days and again <b>${+S.d2 || 15}</b> days before it ends.`;
    $('#amAndroid').hidden = !A;
    $('#amWhere').innerHTML = A ? (S.by === 'off' ? '<b>Off.</b> Choose how to send, check the list below, then press Save.' : `<b>On.</b> This phone sends them by itself at the time shown, even when the app is closed. It needs to be switched on with mobile balance (SMS) or internet (WhatsApp).`) : '<b>Automatic sending works only in the Android app.</b> A browser page cannot send messages by itself. Here, the messages that are due are listed below with one-tap SMS and WhatsApp buttons: tap, check, and press Send.';
    if (A) {
      $('#amSmsSt').textContent = state.sms ? 'SMS sending is allowed.' : 'SMS sending is not allowed yet. Press “Allow sending SMS”.';
      $('#amSmsOn').hidden = !!state.sms;
      const w = state.wa || {}; $('#amWaId').value = $('#amWaId').value || w.id || ''; $('#amWaTpl').value = $('#amWaTpl').value || w.tpl || ''; if (w.lang) $('#amWaLang').value = w.lang;
      $('#amWaSt').textContent = w.hasToken && w.id && w.tpl ? 'WhatsApp Business is set up.' : 'Not set up.';
    }
    const L = plan(true), t = today();
    const shown = L.filter(m => m.noPhone || !isSent(m) || m.at > Date.now() - 864e5);
    $('#amCount').textContent = L.length ? `${L.filter(m => !m.noPhone && !isSent(m)).length} to send` : '';
    $('#amList').innerHTML = shown.length ? shown.slice(0, 60).map(m => {
      const gr = grNo(m.c);
      if (m.noPhone) return `<div class="callrow" style="border-inline-start:4px solid var(--amber,#9a5b00);padding:6px 10px;margin:6px 0"><b>${esc(caseName(m.c))}</b> · ends ${esc(fmt(m.c.expiry))} · ${m.n}-day message: <span style="color:var(--red,#c1121f)">no mobile number for the ${S.to === 'ref' ? 'reference' : S.to === 'petitioner' ? 'petitioner' : 'petitioner or reference'}</span></div>`;
      const sent = isSent(m), due = m.at <= Date.now();
      const btn = !A && !sent ? (m.ch === 'wa' || S.by === 'off' ? `<a class="btn sm" style="background:#1f7a4a;border-color:#1f7a4a;color:#fff" href="${esc(waHref(m))}" target="_blank" rel="noopener" data-amsent="${esc(m.key)}">WhatsApp</a>` : '') + (m.ch !== 'wa' ? `<a class="btn sm" href="${esc(smsHref(m))}" data-amsent="${esc(m.key)}">SMS</a>` : '') : '';
      return `<div style="border:1px solid var(--line,#ddd);border-inline-start:4px solid ${sent ? 'var(--green,#1d6b3a)' : due ? 'var(--red,#c1121f)' : 'var(--blue,#0b4f8a)'};border-radius:10px;padding:8px 10px;margin:6px 0">
<div><b>${esc(caseName(m.c))}</b> · ${esc(m.name)} (${esc(m.x.who)}) ${esc(m.to)} · ${chLabel(m.ch)} · ${m.n} days before</div>
<div class="meta">${sent ? 'Sent ✓' : (A && S.by !== 'off' ? 'Will be sent ' : 'Due ') + esc(when(m))}${gr ? '' : ' · <span style="color:var(--red,#c1121f)">G.R. number not found: add it to the case</span>'}</div>
<details><summary class="meta">Message</summary><div style="white-space:pre-wrap;font-size:14px">${esc(m.text)}</div></details>
${btn && (due || !A) ? `<div class="btnrow row" style="margin-top:4px">${btn}</div>` : ''}</div>`;
    }).join('') + (shown.length > 60 ? `<p class="meta">and ${shown.length - 60} more.</p>` : '') : '<p class="meta">No messages planned: no running case has an end date with a mobile number yet.</p>';
    const log = (state.log || []).slice(-15).reverse();
    $('#amLogH').hidden = !log.length;
    $('#amLog').innerHTML = log.map(l => `<div class="meta">${esc(new Date(l.at).toLocaleString('en-GB'))} · ${esc(l.case)} · ${esc(l.name)} ${esc(l.to)} · ${l.ch === 'wa' ? 'WhatsApp' : 'SMS'}: ${l.ok ? 'sent ✓' : '<span style="color:var(--red,#c1121f)">not sent, ' + esc(l.err) + '</span>'}</div>`).join('');
    banner(L);
  }
  /* due messages on the home page (browser / Claude: to tap and send) */
  function banner(L) {
    const home = $(CFG.home || '#v-home .wrap'); if (!home) return;
    let b = $('#amBanner'); const due = A || S.by === 'off' ? [] : L.filter(m => !m.noPhone && !isSent(m) && m.at <= Date.now());
    if (!due.length) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'amBanner'; b.style.cssText = 'border:1px solid var(--line,#ddd);border-inline-start:6px solid #1f7a4a;border-radius:12px;padding:10px 12px;margin:14px 0 0'; home.insertBefore(b, home.firstChild); }
    b.innerHTML = `<b>${due.length} reminder message${due.length > 1 ? 's' : ''} to send</b> (${+S.d1 || 30}- and ${+S.d2 || 15}-day reminders to petitioners and references). <a href="${esc(CFG.settingsHash || '#options')}" class="btn sm" style="margin-inline-start:6px">Open and send</a>`;
  }
  async function save(patch, msg) {
    S = { ...S, ...patch };
    try { await db.doc('settings/automsg').set(S); } catch (e) { }
    if (msg && window.toast) window.toast(msg);
    schedule(); render();
  }
  function onClick(e) {
    const t = e.target;
    if (t.id === 'amSave') { const d1 = Math.max(1, +$('#amD1').value || 30), d2 = Math.max(1, +$('#amD2').value || 15); const by = $('#amBy').value;
      save({ by, to: $('#amTo').value, d1: Math.max(d1, d2), d2: Math.min(d1, d2), hour: +$('#amHour').value || 10, sign: $('#amSign').value.trim(), myNo: $('#amMy').value.trim(), msg: $('#amMsg').value.trim() });
      const m = $('#amWhere'); setTimeout(() => { m.innerHTML = (by === 'off' ? 'Saved. Automatic messages are off.' : A ? 'Saved. Automatic messages are on.' : 'Saved.') + (A && by !== 'off' && by !== 'wa' && !state.sms ? ' Now press “Allow sending SMS”.' : ''); }, 700); return; }
    if (t.id === 'amSmsOn' && A) { A.requestSms(); return; }
    if (t.id === 'amTest' && A) { const my = $('#amMy').value.trim() || S.myNo; if (digits(my).length < 10) { $('#amWhere').textContent = 'Enter your own mobile number first.'; return; }
      const c = CASES.find(c => active(c) && okDate(c.expiry) && c.expiry >= today()) || { _id: 'test', type: 'Criminal Miscellaneous Case', no: '1234', year: '2026', parties: 'Md. Test -Vs- The State', interimWhat: 'Ad-interim bail', expiry: plus(today(), 30), notes: 'G.R. No. 98 of 2026' };
      const x = { who: 'test', name: 'Test', p: my }; const ch = $('#amBy').value === 'wa' ? 'wa' : 'sms';
      A.sendMessageNow(JSON.stringify({ key: 'test|' + Date.now(), at: Date.now(), ch, to: my, name: 'Test', case: caseName(c), text: text(c, x), params: waParams(c) }));
      $('#amWhere').textContent = `Sending a test ${chLabel(ch)} to ${my}… a notification will say whether it went.`; setTimeout(render, 4000); return; }
    if (t.id === 'amWaSave' && A) { A.setWaApi(JSON.stringify({ id: $('#amWaId').value.trim(), tpl: $('#amWaTpl').value.trim(), lang: $('#amWaLang').value, token: $('#amWaTok').value.trim() })); $('#amWaTok').value = ''; schedule(); render(); return; }
    if (t.id === 'amWaClear' && A) { A.setWaApi(JSON.stringify({ clear: true })); $('#amWaId').value = $('#amWaTpl').value = ''; schedule(); render(); return; }
    const s = t.closest('[data-amsent]'); if (s) { const k = s.dataset.amsent; setTimeout(() => save({ manual: { ...(S.manual || {}), [k]: Date.now() } }), 300); }
  }
  window.autoMsgRefresh = () => { readState(); schedule(); render(); };

  /* ---------- start ---------- */
  async function getDb() {
    for (let i = 0; i < 100; i++) {
      if (window.CASE_DIARY_STANDALONE && window.CASE_DIARY_STANDALONE.db) return window.CASE_DIARY_STANDALONE.db;
      if (window.claude && window.claude.use && !window.CASE_DIARY_STANDALONE) { try { const d = await window.claude.use('db'); if (d) return d; } catch (e) { } }
      await new Promise(r => setTimeout(r, 200));
    }
    return null;
  }
  (async () => {
    db = await getDb(); if (!db) return;
    db.collection('settings').onSnapshot(s => { const d = s.docs.find(x => x.id === 'automsg'); S = { ...DEF, ...(d ? d.data() : {}) }; if (!S.manual || typeof S.manual !== 'object') S.manual = {}; const el = $('#amBox'); if (el && !el.contains(document.activeElement)) el.dataset.filled = ''; schedule(); render(); });
    db.collection('cases').onSnapshot(s => { CASES = s.docs.map(d => ({ ...d.data(), _id: d.id })); schedule(); render(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { readState(); render(); } });
    setInterval(() => { if (!document.hidden) render(); }, 60000);
  })();
})();
