/* Case diary — Judge-in-Chamber cause list watch (Appellate Division).
   In the Android app the phone checks the Supreme Court website itself every day between 1 and 3 pm.
   In a browser the website cannot be read directly, so this shows the links instead. */
(() => {
  const S = window.CASE_DIARY_STANDALONE; if (!S) return;
  const { db } = S; const A = window.AndroidBridge;
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DEFAULT_LINK = 'https://www.supremecourt.gov.bd/web/index.php/web/resources/resources/web/?page=cause_list.php&menu=00&div_id=1&court_id=89';
  const pad = n => String(n).padStart(2, '0');
  const dhaka = (add = 0) => { const d = new Date(Date.now() + 6 * 3600e3 + add * 864e5); return { y: d.getUTCFullYear(), m: pad(d.getUTCMonth() + 1), d: pad(d.getUTCDate()) }; };
  const todayIso = () => { const t = dhaka(); return `${t.y}-${t.m}-${t.d}`; };
  const fmt = s => s ? s.split('-').reverse().join('.') : '';
  const wd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short' }); };
  const say = t => { const el = $('#toast'); if (!el) return; el.textContent = t; el.style.display = 'block'; clearTimeout(say.t); say.t = setTimeout(() => el.style.display = 'none', 3500); };
  const param = (l, n, d) => ((String(l).match(new RegExp('[?&]' + n + '=(\\d+)')) || [])[1]) || d;
  const listUrl = (link, add = 0) => { const t = dhaka(add); return `https://www.supremecourt.gov.bd/web/?page=cause_list.php&menu=00&div_id=${param(link, 'div_id', '1')}&court_id=${param(link, 'court_id', '89')}&date1=${t.d}/${t.m}/${t.y}`; };

  /* diary case type -> name used on the cause list */
  const SITE = { 'Civil Petition for Leave to Appeal': 'Civil Petition', 'Criminal Petition for Leave to Appeal': 'Criminal Petition', 'Jail Petition': 'Jail Petition', 'Civil Appeal': 'Civil Appeal', 'Criminal Appeal (Appellate Division)': 'Criminal Appeal', 'Jail Appeal (Appellate Division)': 'Jail Appeal', 'Civil Review Petition': 'Civil Review Petition', 'Criminal Review Petition': 'Criminal Review Petition', 'Civil Miscellaneous Petition': 'Civil Misc Petition', 'Criminal Miscellaneous Petition': 'Criminal Misc Petition', 'Contempt Petition (Appellate Division)': 'Contempt Petition' };
  const ABBR = [[/^(crl\.?\s*r\.?\s*p|criminal\s+review\s+petition)$/i, 'Criminal Review Petition'], [/^(crl\.?\s*m\.?\s*p|criminal\s+misc(ellaneous)?\.?\s+petition)$/i, 'Criminal Misc Petition'], [/^(crl\.?\s*p|criminal\s+petition(\s+for\s+leave\s+to\s+appeal)?)$/i, 'Criminal Petition'], [/^(crl\.?\s*a|criminal\s+appeal)$/i, 'Criminal Appeal'], [/^(c\.?\s*r\.?\s*p|civil\s+review\s+petition)$/i, 'Civil Review Petition'], [/^(c\.?\s*m\.?\s*p|civil\s+misc(ellaneous)?\.?\s+petition)$/i, 'Civil Misc Petition'], [/^(c\.?\s*p|civil\s+petition(\s+for\s+leave\s+to\s+appeal)?)$/i, 'Civil Petition'], [/^(c\.?\s*a|civil\s+appeal)$/i, 'Civil Appeal'], [/^(j\.?\s*p|jail\s+petition)$/i, 'Jail Petition'], [/^(j\.?\s*a|jail\s+appeal)$/i, 'Jail Appeal'], [/^contempt(\s+petition)?$/i, 'Contempt Petition']];
  const siteType = t => { const s = String(t || '').trim().replace(/\.+$/, ''); for (const [re, n] of ABBR) if (re.test(s)) return n; return ''; };
  /* "C.M.P. 1136/2026, Civil Appeal No. 45 of 2026" -> [{type,no,year}] */
  const numbersIn = text => { const out = []; const re = /([A-Za-z][A-Za-z.\s()]*?)\s*(?:No\.?|Nos\.?)?\s*(\d{1,6})\s*(?:\/|\s+of\s+)\s*(\d{4})/gi; let m; while ((m = re.exec(String(text || '')))) { const t = siteType(m[1].replace(/\b(No|Nos)\.?\s*$/i, '').trim()); if (t) out.push({ type: t, no: String(+m[2]), year: m[3] }); } return out; };
  const firstParty = p => String(p || '').split(/\s*-?\s*vs\.?\s*-?\s*/i)[0].replace(/\s+(and|&)\s+(others|ors|anr|another)\.?$/i, '').trim();

  async function watchList() {
    const out = [];
    const cs = (await db.collection('cases').get()).docs.map(d => ({ ...d.data(), _id: d.id })).filter(c => c.court === 'Appellate Division' && c.stage !== 'Disposed');
    for (const c of cs) {
      const label = c.no ? `${SITE[c.type] || c.type} ${c.no}/${c.year}` : `${c.type} (no number yet)`;
      const nm = label + (c.parties ? ` · ${String(c.parties).slice(0, 60)}` : '');
      const add = (type, no, year) => { if (type && no && /^\d{4}$/.test(year) && !out.some(x => x.id === c._id && x.type === type && x.no === no && x.year === year)) out.push({ id: c._id, label: nm, type, no: String(+no), year }); };
      if (c.no && c.year) add(SITE[c.type] || siteType(c.type), c.no, c.year);
      numbersIn(c.adAppealNo).forEach(x => add(x.type, x.no, x.year));
      numbersIn(c.adWatch).forEach(x => add(x.type, x.no, x.year));
      if (!c.no) { const p = firstParty(c.parties); if (p.length >= 6) out.push({ id: c._id, label: nm, type: SITE[c.type] || '', no: '', year: '', party: p }); }
    }
    return out;
  }

  /* ---------- Settings panel ---------- */
  const fs = document.createElement('fieldset'); fs.id = 'chSet';
  fs.innerHTML = `<legend>Judge-in-Chamber cause list (Appellate Division)</legend>
<p class="hint" style="margin-top:0" id="chIntro"></p>
<div id="chCtl" hidden>
<label class="checkl"><input type="checkbox" id="chOn"> Watch the Judge-in-Chamber list for my Appellate Division cases</label>
<label style="margin-top:10px">Cause list link (from the Supreme Court website; the date in it does not matter)<input id="chLink" inputmode="url"></label>
<div class="btnrow"><button class="btn blue" type="button" id="chSave">Save</button><button class="btn" type="button" id="chNow">Check now</button></div>
<p class="status" id="chStatus"></p>
</div>
<div class="btnrow"><a class="btn sm" id="chToday" target="_blank" rel="noopener">Open today's list</a><a class="btn sm" id="chTomorrow" target="_blank" rel="noopener">Open tomorrow's list</a></div>`;
  const app = $('#apApp'); if (app && app.parentNode) app.parentNode.insertBefore(fs, app); else { const sv = $('#v-settings .wrap'); sv && sv.insertBefore(fs, sv.querySelector('.foot')); }

  /* ---------- Home box ---------- */
  const home = document.createElement('div'); home.id = 'chHome';
  const hw = $('#v-home .wrap'); if (hw) hw.insertBefore(home, hw.firstChild);

  let state = { enabled: true, link: DEFAULT_LINK, hits: [], hidden: [], lastStatus: '', watching: 0 };
  const readState = () => { if (A && A.getChamberState) { try { state = { ...state, ...JSON.parse(A.getChamberState()) }; } catch (e) { } } };

  function drawSettings() {
    const link = state.link || DEFAULT_LINK;
    $('#chToday').href = listUrl(link, 0); $('#chTomorrow').href = listUrl(link, 1);
    if (!A || !A.getChamberState) { $('#chIntro').textContent = 'In the Android app, the phone checks this list every day between 1 and 3 pm and tells you when one of your Appellate Division cases is listed. In a browser, open the list here.'; return; }
    $('#chCtl').hidden = false;
    $('#chIntro').textContent = 'Every day at about 1:05, 1:30, 2:00, 2:30 and 3:00 pm (Bangladesh time) the phone reads the Judge-in-Chamber list for today and the next three days on the Supreme Court website. If one of your Appellate Division case numbers, a number in “Also watch these numbers”, or a connected matter is listed, you get a notification with the serial number and the result. Cases without a number are matched by the first party\'s name in the “No Number” items. The phone needs internet then, and notifications must be on.';
    if (document.activeElement !== $('#chLink')) $('#chLink').value = link;
    $('#chOn').checked = !!state.enabled;
    const next = state.nextAt ? new Date(state.nextAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' }) : '';
    $('#chStatus').textContent = `Watching ${state.watching || 0} number${state.watching === 1 ? '' : 's'} from your Appellate Division cases.` + (state.enabled && next ? ` Next check: ${next}.` : state.enabled ? '' : ' Watching is off.') + (state.lastStatus ? ' ' + state.lastStatus : ' Not checked yet.');
  }

  function drawHome() {
    const t = todayIso(), hidden = new Set(state.hidden || []);
    const rows = (state.hits || []).filter(h => h.date >= t && !hidden.has(h.key)).sort((a, b) => a.date.localeCompare(b.date) || (+a.sl || 0) - (+b.sl || 0));
    if (!rows.length) { home.innerHTML = ''; return; }
    home.innerHTML = `<div class="box" style="margin-top:14px;border-inline-start:6px solid var(--red)"><h4>In the Judge-in-Chamber list</h4>` + rows.map(h => {
      const how = h.kind === 'connected' ? `<p class="meta">Listed as a connected matter of ${esc(h.type)} ${esc(h.no)}/${esc(h.year)}: ${esc(h.note)}</p>` : h.kind === 'name' ? `<p class="meta" style="color:var(--amber)">Possible match by party name (${esc(h.note || 'no number')}). Check that it is your case.</p>` : '';
      return `<div style="border-top:1px solid var(--line);padding:10px 0">
<p style="margin:0"><b>${esc(wd(h.date))} ${esc(fmt(h.date))}</b> · Sl. <b>${esc(h.sl)}</b>${h.time ? ' · ' + esc(h.time) : ''}${h.bench ? ' · ' + esc(h.bench) : ''}</p>
<p style="margin:2px 0"><button class="linkish" type="button" data-open="${esc(h.id)}" style="font-size:16px;font-weight:700">${esc(h.label)}</button></p>
<p class="meta" style="margin:0">${esc(h.parties)}</p>${how}
${h.result ? `<p style="margin:4px 0"><b>Result:</b> ${esc(h.result)}</p>` : ''}
<div class="btnrow"><button class="btn sm blue" type="button" data-chnext="${esc(h.key)}">Set as next date</button>${h.result ? `<button class="btn sm" type="button" data-chres="${esc(h.key)}">Add result to orders</button>` : ''}<a class="btn sm" href="${esc(h.url)}" target="_blank" rel="noopener">Open the list</a><button class="btn sm quiet" type="button" data-chhide="${esc(h.key)}">Hide</button></div></div>`;
    }).join('') + '</div>';
  }

  const refresh = () => { readState(); drawSettings(); drawHome(); };
  window.caseDiaryChamberUpdated = refresh;

  async function pushWatch() { if (!A || !A.setChamberWatch) return; try { A.setChamberWatch(JSON.stringify(await watchList())); } catch (e) { } refresh(); }
  let t = null; db.collection('cases').onSnapshot(() => { clearTimeout(t); t = setTimeout(pushWatch, 1200); });

  fs.addEventListener('click', e => {
    if (e.target.id === 'chSave') { A.setChamberConfig(!!$('#chOn').checked, $('#chLink').value.trim()); say('Saved'); refresh(); }
    if (e.target.id === 'chNow') { pushWatch().then(() => { A.chamberCheckNow(); $('#chStatus').textContent = 'Checking the Supreme Court website… this can take a minute.'; }); }
  });
  $('#chOn') && $('#chOn').addEventListener('change', () => { A && A.setChamberConfig(!!$('#chOn').checked, $('#chLink').value.trim()); refresh(); });

  home.addEventListener('click', async e => {
    const b = e.target.closest('[data-chnext],[data-chres],[data-chhide]'); if (!b) return;
    const key = b.dataset.chnext || b.dataset.chres || b.dataset.chhide; const h = (state.hits || []).find(x => x.key === key); if (!h) return;
    if (b.dataset.chhide) { A && A.hideChamberHit(key); refresh(); return; }
    const ref = db.doc('cases/' + h.id); const snap = await ref.get(); if (!snap.exists) { say('That case is no longer in your diary.'); return; }
    const c = snap.data();
    try {
      if (b.dataset.chnext) { await ref.update({ nextDate: h.date, nextFor: `Judge-in-Chamber, Sl. ${h.sl}${h.time ? ', ' + h.time : ''}`, adBefore: 'Judge-in-Chamber', updated: Date.now() }); say(`Next date set to ${fmt(h.date)}`); }
      else { const orders = Array.isArray(c.orders) ? c.orders : []; if (!orders.some(o => o.d === h.date && String(o.t).includes(h.result))) orders.push({ d: h.date, t: 'Judge-in-Chamber: ' + h.result }); await ref.update({ orders, adChamberOrder: h.result, updated: Date.now() }); say('Result added to the orders'); }
    } catch (err) { say('Could not save. Please try again.'); }
  });

  refresh();
})();
