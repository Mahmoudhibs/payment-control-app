/* Homevy Control – Petty cash: entries during the week, custom reports of ticked entries,
   closing a week with a full report. Data lives in its own table (pc_petty). The database only
   lets the owner and people given petty cash access read it; everyone else starts with no access. */
const PCPetty = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLLS = ['ent', 'wk', 'set'];
  const FMT = 'homevy-petty-v1';
  // Starting categories; the owner and editors can change the list in Settings.
  const CATS0 = ['Labour', 'Materials', 'Fuel', 'Transport', 'Car', 'Office', 'Other'];
  const TABS = [['week', 'This week'], ['weeks', 'Closed weeks'], ['settings', 'Settings'], ['activity', 'Activity']];
  let db = null, access = 'none', ro = true, tab = 'week', state = 'off', view = null; // view: null = open week, else a closed week id
  const S = { ent: {}, wk: {}, set: {} };
  const tick = new Set();
  const F = { cat: '', site: '', q: '' };

  /* ---------- helpers ---------- */
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const num = v => { if (v === '' || v == null) return NaN; const n = +String(v).replace(/,/g, '').trim(); return isFinite(n) ? n : NaN };
  const money = n => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pad = n => String(n).padStart(2, '0');
  const todayS = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) };
  const showD = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : '–' };
  const shortD = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? m[3] + '/' + m[2] : '–' };
  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const who = () => (typeof PCAuth !== 'undefined' && PCAuth.email()) || '';
  const nm = e => (e && typeof PCAuth !== 'undefined' && PCAuth.nameOf) ? PCAuth.nameOf(e) : (e || '');
  const set0 = () => S.set.main || null;
  const cats = () => (set0() && Array.isArray(set0().cats) && set0().cats.length ? set0().cats : CATS0);
  const opening0 = () => { const s = set0(); return s && isFinite(+s.opening) ? +s.opening : 0 };
  const can = () => !ro;
  const isOwner = () => access === 'owner';
  const sgn = e => (e.type === 'in' ? 1 : -1) * (+e.amt || 0);
  const ents = () => Object.entries(S.ent).map(([id, e]) => ({ id, ...e })).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at || 0) - (a.at || 0));
  const weeks = () => Object.entries(S.wk).map(([id, w]) => ({ id, ...w })).sort((a, b) => (a.at || 0) - (b.at || 0));
  const inWeek = id => ents().filter(e => (e.wk || null) === id);
  const sum = (l, t) => r2(l.filter(e => e.type === t).reduce((s, e) => s + (+e.amt || 0), 0));
  // Opening of the open week: the opening due plus everything in closed weeks.
  const openOpening = () => r2(opening0() + ents().filter(e => e.wk).reduce((s, e) => s + sgn(e), 0));
  const cashNow = () => r2(opening0() + ents().reduce((s, e) => s + sgn(e), 0));
  const lastWeek = () => { const w = weeks(); return w[w.length - 1] || null };
  const openFrom = () => { const l = inWeek(null); if (l.length) return l.reduce((m, e) => e.date < m ? e.date : m, l[0].date); const w = lastWeek(); return w ? w.to : todayS() };
  const sites = l => [...new Set(l.map(e => e.site).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const groupBy = (l, k) => { const m = new Map(); l.filter(e => e.type !== 'in').forEach(e => { const g = e[k] || (k === 'site' ? 'No site' : 'No category'); const x = m.get(g) || { g, n: 0, a: 0 }; x.n++; x.a = r2(x.a + (+e.amt || 0)); m.set(g, x) }); return [...m.values()].sort((a, b) => b.a - a.a) };

  /* ---------- saving ---------- */
  function msg(t) { const m = $('pcMsg'); if (m) { m.textContent = t || ''; m.hidden = !t } }
  async function write(path, fn, okText, act) {
    if (ro) { msg('You can view petty cash but not change it.'); return false }
    try { await fn(db.doc(path)); if (okText) msg(okText); if (act) log(act); return true } catch (e) { msg('Could not save (' + (e.message || e) + '). Check your connection and try again.'); return false }
  }
  function log(text) {
    if (ro || !db) return; const at = Date.now();
    db.doc('set/log-' + at.toString(36) + Math.random().toString(36).slice(2, 6)).set({ log: 1, text: String(text).slice(0, 600), by: who(), at }).catch(() => {});
  }
  const logs = () => Object.entries(S.set).filter(([k, v]) => k.startsWith('log-') && v && v.log).map(([, v]) => v).sort((a, b) => b.at - a.at);

  /* ---------- screen ---------- */
  function shell() {
    $('pcApp').innerHTML = `<div class="wrap">
      <nav class="tabbar hrtabs" role="tablist" aria-label="Petty cash sections">${TABS.map(([k, l]) => `<button type="button" role="tab" data-pctab="${k}">${l}</button>`).join('')}</nav>
      <p class="hrsub" id="pcSub"></p><p class="syncp" id="pcSync" aria-live="polite"></p><h1 id="pcTitle">Petty cash</h1>
      <div class="hrmsg" id="pcMsg" role="status" hidden></div>
      <div id="pcBody"></div></div>`;
  }
  function draw() {
    if (!$('pcBody')) return;
    document.querySelectorAll('[data-pctab]').forEach(b => b.setAttribute('aria-selected', b.dataset.pctab === tab));
    if (!set0() && tab !== 'activity') return startCard();
    const f = { week: weekView, weeks: weeksView, settings, activity }[tab] || weekView;
    const sy = scrollY; f(); scrollTo(0, sy);
  }
  const head = (t, s) => { $('pcTitle').textContent = t; $('pcSub').innerHTML = s };
  const lock = '<span class="pclock">Only people you allow</span>';
  const kpis = cells => `<section class="strip hrstrip">${cells.map(([l, v, n, c]) => `<div class="sc"><div class="sh"><span>${esc(l)}</span></div><b${c ? ` class="${c}"` : ''}>${v}</b><small>${esc(n || '')}</small></div>`).join('')}</section>`;
  const cnt = n => n + (n === 1 ? ' entry' : ' entries');
  const neg = v => v < 0 ? 'pcneg' : '';

  function startCard() {
    head('Petty cash', 'Petty cash ' + lock);
    $('pcBody').innerHTML = isOwner() ? `<div class="emptyb"><div><b>Start petty cash</b><span>First set the opening due from 2026. You can change it later in Settings.</span></div><button class="pri" type="button" id="pcStart">Start</button></div>`
      : `<div class="emptyb"><div><b>Petty cash is not started yet</b><span>The owner has not started petty cash yet.</span></div></div>`;
  }
  function startDlg() {
    dialog({ title: 'Start petty cash', sub: 'Opening due 2026: use a minus for money the company owes you (it starts the balance below zero).',
      fields: [['opening', 'Opening due 2026 (AED)', 'number', null, 1], ['openNote', 'Note', 'text']],
      vals: { opening: '', openNote: 'Opening due 2026 (from the 2026 petty cash sheet)' }, ok: 'Start',
      save: v => write('set/main', d => d.set({ opening: r2(v.opening), openNote: v.openNote || '', cats: CATS0.slice(), at: Date.now(), by: who() }), 'Petty cash started.', 'Started petty cash with opening due ' + money(v.opening)) });
  }

  // The open week (view = null) or a closed week: filters, ticks, totals and reports.
  function weekView() {
    const w = view && S.wk[view] ? { id: view, ...S.wk[view] } : null;
    if (view && !w) view = null;
    const all = inWeek(w ? w.id : null);
    const op = w ? +w.open : openOpening(), rec = sum(all, 'in'), spent = sum(all, 'out'), close = r2(op + rec - spent);
    head(w ? 'Week ' + showD(w.from) + ' – ' + showD(w.to) : 'Open week · ' + shortD(openFrom()) + ' – today',
      (w ? `<button class="lnk" type="button" data-pcback>‹ Back to closed weeks</button> · closed by ${esc(nm(w.by))} on ${esc(showD(new Date(w.at).toISOString().slice(0, 10)))} · ` : '') + 'Petty cash ' + lock);
    const q = F.q.toLowerCase();
    const list = all.filter(e => (!F.cat || (e.cat || '') === F.cat) && (!F.site || (e.site || '') === F.site) && (!q || [e.det, e.cat, e.site, e.ref, e.notes].some(x => String(x || '').toLowerCase().includes(q))));
    [...tick].forEach(id => { if (!all.some(e => e.id === id)) tick.delete(id) });
    const allTicked = list.length && list.every(e => tick.has(e.id));
    const editable = e => can() && !e.wk;
    const opt = (arr, sel, lab) => `<option value="">${lab}</option>` + arr.map(x => `<option value="${esc(x)}"${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('');
    $('pcBody').innerHTML = kpis([
      ['Opening balance', money(op), w ? 'at the start of this week' : (weeks().length ? 'from the last closed week' : 'opening due 2026'), neg(op)],
      ['Received', money(rec), cnt(all.filter(e => e.type === 'in').length)],
      ['Spent', money(spent), cnt(all.filter(e => e.type !== 'in').length)],
      [w ? 'Closing balance' : 'Cash in hand now', money(close), 'opening + received − spent', neg(close)]]) +
      `<section class="glass"><div class="hrow"><h2>${w ? 'Entries of this week' : 'Entries this week'}</h2><div class="tools">
        ${!w && can() ? '<button class="pri" type="button" data-pcadd="out">+ Add expense</button><button type="button" data-pcadd="in">+ Add cash received</button>' : ''}
        ${w ? '<button class="pri" type="button" data-pcfull>Full report (PDF)</button>' : ''}</div></div>
        <div class="pcfilt"><select id="pcFc" aria-label="Category">${opt([...new Set([...cats(), ...all.map(e => e.cat).filter(Boolean)])], F.cat, 'Category: all')}</select>
          <select id="pcFs" aria-label="Site">${opt(sites(all), F.site, 'Site: all')}</select>
          <input id="pcFq" type="search" placeholder="Search details, site, ref…" value="${esc(F.q)}" aria-label="Search">
          ${F.cat || F.site || F.q ? '<button class="sm" type="button" data-pcclear>Clear filters</button>' : ''}</div>
        <div class="pcwrap"><table class="ht pct"><thead><tr><th><input type="checkbox" id="pcAll" aria-label="Tick all shown"${allTicked ? ' checked' : ''}></th><th>Date</th><th>Details</th><th>Category</th><th>Site</th><th>Ref</th><th class="n">Received</th><th class="n">Spent</th></tr></thead><tbody>
        ${list.map(e => `<tr class="${tick.has(e.id) ? 'sel' : ''}"><td><input type="checkbox" data-tick="${esc(e.id)}" aria-label="Tick ${esc(e.det || 'entry')}"${tick.has(e.id) ? ' checked' : ''}></td><td>${shortD(e.date)}</td>
          <td dir="auto">${editable(e) ? `<button class="lnk" type="button" data-pcedit="${esc(e.id)}">${esc(e.det || '(no details)')}</button>` : esc(e.det || '')}${e.notes ? `<small dir="auto">${esc(e.notes)}</small>` : ''}<small class="pcm">${shortD(e.date)}${e.cat ? ' · ' + esc(e.cat) : ''}${e.site ? ' · ' + esc(e.site) : ''}${e.ref ? ' · ' + esc(e.ref) : ''}</small></td>
          <td>${e.cat ? `<span class="pcg">${esc(e.cat)}</span>` : '–'}</td><td dir="auto">${esc(e.site || '–')}</td><td dir="auto">${esc(e.ref || '–')}</td>
          <td class="n pcin">${e.type === 'in' ? '+' + money(e.amt) : ''}</td><td class="n">${e.type !== 'in' ? money(e.amt) : ''}</td></tr>`).join('') || `<tr><td colspan="8" class="note">${all.length ? 'No entries match the filters.' : w ? 'No entries.' : 'No entries yet this week.' + (can() ? ' Tap “+ Add expense”.' : '')}</td></tr>`}
        </tbody></table></div>
        ${list.length ? `<p class="note">Showing ${list.length} of ${all.length} · spent ${money(sum(list, 'out'))}${sum(list, 'in') ? ' · received ' + money(sum(list, 'in')) : ''}</p>` : ''}
        ${tickBar(all)}
        ${!w && can() && all.length ? '<div class="pcclose"><button class="pri gold" type="button" data-pcclose>Close week &amp; make full report</button></div>' : ''}</section>`;
  }
  function tickBar(all) {
    const t = all.filter(e => tick.has(e.id)); if (!t.length) return `<p class="note pctip">Tick entries to add them up and make a report of only those entries.</p>`;
    const sp = sum(t, 'out'), rc = sum(t, 'in');
    return `<div class="pcbar"><span>${t.length} ticked · ${rc ? 'spent ' : 'total '}</span><b>${money(sp)}</b>${rc ? `<span>· received ${money(rc)}</span>` : ''}<span class="sp"></span>
      <button class="sm" type="button" data-pcuntick>Clear ticks</button><button class="sm" type="button" data-pccopy>Copy total</button><button class="pri" type="button" data-pcrep>Report of ticked (PDF)</button></div>`;
  }

  function weeksView() {
    const ws = weeks().reverse(), last = lastWeek();
    head('Closed weeks', ws.length + ' closed · Petty cash ' + lock);
    $('pcBody').innerHTML = `<section class="glass"><div class="pcwrap"><table class="ht"><thead><tr><th>Week</th><th class="n">Entries</th><th class="n">Opening</th><th class="n">Received</th><th class="n">Spent</th><th class="n">Closing</th><th>Closed by</th><th></th></tr></thead><tbody>
      ${ws.map(w => `<tr><td><button class="lnk" type="button" data-pcwk="${esc(w.id)}">${showD(w.from)} – ${showD(w.to)}</button></td><td class="n">${w.n || inWeek(w.id).length}</td><td class="n ${neg(w.open)}">${money(w.open)}</td><td class="n">${money(w.rec)}</td><td class="n">${money(w.spent)}</td><td class="n ${neg(w.close)}"><b>${money(w.close)}</b></td><td>${esc(nm(w.by))}</td>
        <td class="pcact"><button class="sm" type="button" data-pcwk="${esc(w.id)}">Open</button><button class="sm" type="button" data-pcfull="${esc(w.id)}">Report PDF</button>${isOwner() && last && w.id === last.id ? `<button class="sm" type="button" data-pcreopen="${esc(w.id)}">Reopen</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="note">No closed weeks yet.</td></tr>'}
      </tbody></table></div>${isOwner() && ws.length ? '<p class="note">Only the last closed week can be reopened (so the balances stay right), and only by you.</p>' : ''}</section>`;
  }

  function settings() {
    const s = set0() || {};
    head('Settings', 'Petty cash ' + lock);
    $('pcBody').innerHTML = `<div class="hrgrid"><section class="glass"><h2>Opening due 2026</h2>
      <p class="pcbig ${neg(opening0())}">${money(opening0())} AED</p><p class="note">${esc(s.openNote || '')}</p><p class="note">A minus means the company owes this amount. ${isOwner() ? '' : 'Only the owner can change it.'}</p>
      ${isOwner() ? '<div class="tools"><button type="button" id="pcOpenEd">Change opening due</button></div>' : ''}</section>
      <section class="glass"><h2>Categories</h2><form id="pcCatF" class="hrform" novalidate><label class="full">One category per line<textarea name="cats" rows="9"${can() ? '' : ' disabled'}>${esc(cats().join('\n'))}</textarea></label>
      ${can() ? '<div class="btns full"><button class="pri" type="submit">Save categories</button></div>' : ''}</form><p class="note">Renaming a category here does not change entries already saved.</p></section></div>`;
    const f = $('pcCatF');
    if (f) f.onsubmit = e => { e.preventDefault(); const l = [...new Set(f.elements.cats.value.split('\n').map(x => x.trim().slice(0, 40)).filter(Boolean))]; if (!l.length) { msg('Add at least one category.'); return } write('set/main', d => d.update({ cats: l }), 'Categories saved.', 'Categories changed: ' + l.join(', ')) };
    const b = $('pcOpenEd');
    if (b) b.onclick = () => dialog({ title: 'Change opening due 2026', sub: 'Use a minus for money the company owes you. All balances change with it.', fields: [['opening', 'Opening due 2026 (AED)', 'number', null, 1], ['openNote', 'Note', 'text']], vals: { opening: String(opening0()), openNote: s.openNote || '' },
      save: v => write('set/main', d => d.update({ opening: r2(v.opening), openNote: v.openNote || '' }), 'Opening due saved.', 'Opening due changed from ' + money(opening0()) + ' to ' + money(v.opening)) });
  }
  function activity() {
    const l = logs();
    head('Activity', 'Every change to petty cash · Petty cash ' + lock);
    $('pcBody').innerHTML = `<section class="glass"><div class="pcwrap"><table class="ht"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>
      ${l.slice(0, 300).map(x => `<tr><td>${esc(new Date(x.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}</td><td>${esc(nm(x.by))}</td><td dir="auto">${esc(x.text)}</td></tr>`).join('') || '<tr><td colspan="3" class="note">No activity yet.</td></tr>'}</tbody></table></div></section>`;
  }

  /* ---------- add / edit / close / reopen ---------- */
  function editEnt(id, type) {
    const e = id ? S.ent[id] : null; if (id && !e) return;
    if (e && e.wk) { msg('This entry is in a closed week. Reopen the week first.'); return }
    const ty = e ? e.type : type, isIn = ty === 'in';
    const catList = [...new Set([...cats(), ...(e && e.cat ? [e.cat] : [])])];
    dialog({ title: (e ? 'Edit ' : 'Add ') + (isIn ? 'cash received' : 'expense'), sub: isIn ? 'Money put into petty cash (for example a transfer or a refund).' : 'Money paid from petty cash.',
      fields: [['date', 'Date', 'date', null, 1], ['amt', 'Amount (AED)', 'number', null, 1], ['det', 'Details', 'text', null, 1], ...(isIn ? [] : [['cat', 'Category', 'select', [['', '– choose –'], ...catList]]]), ['site', 'Site', 'site'], ['ref', 'Invoice / receipt ref', 'text'], ['notes', 'Notes', 'text']],
      vals: e ? { ...e, amt: String(e.amt) } : { date: todayS() }, ok: e ? 'Save' : 'Add', remove: !!e,
      save: v => {
        if (!(v.amt > 0)) return 'Amount must be more than 0.';
        if (!isIn && !v.cat) return 'Choose a category.';
        const d = { date: v.date, type: ty, amt: r2(v.amt), det: v.det || '', cat: isIn ? '' : (v.cat || ''), site: v.site || '', ref: v.ref || '', notes: v.notes || '', wk: null, by: e ? e.by : who(), at: e ? e.at : Date.now(), ...(e ? { ed: who(), edAt: Date.now() } : {}) };
        const nid = id || newId('e');
        return write('ent/' + nid, x => x.set(d), e ? 'Saved.' : 'Added.', (e ? 'Changed ' : 'Added ') + (isIn ? 'cash received ' : 'expense ') + money(d.amt) + ' · ' + d.det + (d.cat ? ' · ' + d.cat : '') + (d.site ? ' · ' + d.site : '') + ' (' + showD(d.date) + ')');
      },
      del: () => write('ent/' + id, x => x.delete(), 'Deleted.', 'Deleted ' + (isIn ? 'cash received ' : 'expense ') + money(e.amt) + ' · ' + (e.det || '') + ' (' + showD(e.date) + ')') });
  }
  function closeWeek() {
    const l = inWeek(null); if (!l.length) { msg('Nothing to close: there are no entries this week.'); return }
    const op = openOpening(), rec = sum(l, 'in'), spent = sum(l, 'out'), close = r2(op + rec - spent);
    const from = l.reduce((m, e) => e.date < m ? e.date : m, l[0].date), last = l.reduce((m, e) => e.date > m ? e.date : m, l[0].date);
    dialog({ title: 'Close this week', sub: `${l.length} entries · opening ${money(op)} · received ${money(rec)} · spent ${money(spent)} · closing ${money(close)}. After closing, the entries are locked and the closing balance carries into the next week. Only you (the owner) can reopen it.`,
      fields: [['from', 'Week from', 'date', null, 1], ['to', 'Week to', 'date', null, 1]], vals: { from, to: last > todayS() ? last : todayS() }, ok: 'Close week',
      save: async v => {
        if (v.to < v.from) return '“Week to” must be on or after “Week from”.';
        if (l.some(e => e.date > v.to)) return 'Some entries are dated after “Week to”. Change the date or the entries.';
        const wid = newId('w'), at = Date.now();
        const okW = await write('wk/' + wid, x => x.set({ from: v.from, to: v.to, open: op, rec, spent, close, n: l.length, by: who(), at }), null, null);
        if (!okW) return false;
        let bad = 0;
        for (let i = 0; i < l.length; i += 8) { const r = await Promise.all(l.slice(i, i + 8).map(e => db.doc('ent/' + e.id).update({ wk: wid }).then(() => 1, () => 0))); bad += r.filter(x => !x).length }
        if (bad) { msg(bad + ' entries could not be locked. Check your connection, then close the week again.'); return true }
        log('Closed week ' + showD(v.from) + ' – ' + showD(v.to) + ': ' + l.length + ' entries, received ' + money(rec) + ', spent ' + money(spent) + ', closing ' + money(close));
        tick.clear(); view = wid; tab = 'week'; setTimeout(() => { draw(); msg('Week closed. Tap “Full report (PDF)” to save or share the report.') }, 50);
        return true;
      } });
  }
  async function reopen(id, b) {
    if (!isOwner()) return; const w = S.wk[id], last = lastWeek(); if (!w || !last || last.id !== id) return;
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to reopen'; return }
    b.disabled = true;
    const l = inWeek(id); let bad = 0;
    for (let i = 0; i < l.length; i += 8) { const r = await Promise.all(l.slice(i, i + 8).map(e => db.doc('ent/' + e.id).update({ wk: null }).then(() => 1, () => 0))); bad += r.filter(x => !x).length }
    if (bad) { msg(bad + ' entries could not be reopened. Check your connection and tap Reopen again.'); b.disabled = false; return }
    if (await write('wk/' + id, x => x.delete(), 'Week reopened. Its entries are back in “This week”.', 'Reopened week ' + showD(w.from) + ' – ' + showD(w.to))) { view = null; go('week') }
  }

  /* ---------- dialog ---------- */
  function dialog({ title: t, sub, fields, vals = {}, ok = 'Save', save, remove, del }) {
    const o = $('pcDlg'); o.classList.add('on');
    const siteList = sites(ents());
    o.querySelector('.dlg').innerHTML = `<h2>${esc(t)}</h2>${sub ? `<div class="note">${esc(sub)}</div>` : ''}<form id="pcF" novalidate class="hrform">${fields.map(([k, l, ty, opts]) => {
      const v = vals[k] ?? '';
      if (ty === 'select') return `<label>${esc(l)}<select name="${k}">${(opts || []).map(x => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(lab)}</option>` }).join('')}</select></label>`;
      if (ty === 'site') return `<label>${esc(l)}<input name="${k}" list="pcSites" value="${esc(v)}" autocomplete="off" dir="auto"><datalist id="pcSites">${siteList.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>`;
      return `<label>${esc(l)}<input name="${k}" type="${ty === 'date' ? 'date' : 'text'}"${ty === 'number' ? ' inputmode="decimal"' : ' dir="auto"'} value="${esc(v)}" autocomplete="off"></label>`;
    }).join('')}<p class="ferr full" id="pcErr" role="alert"></p><div class="btns full">${remove ? '<button type="button" id="pcDel" class="danger">Delete</button>' : ''}<button type="button" id="pcCancel">Cancel</button><button class="pri" type="submit">${esc(ok)}</button></div></form>`;
    const f = $('pcF');
    f.onsubmit = async e => {
      e.preventDefault(); const v = {};
      for (const [k, l, ty, , req] of fields) {
        let x = f.elements[k].value.trim();
        if (req && !x) { $('pcErr').textContent = l + ' is required.'; return }
        if (ty === 'number') { if (x === '') x = null; else { x = num(x); if (isNaN(x)) { $('pcErr').textContent = l + ' must be a number.'; return } } }
        v[k] = x === '' ? null : x;
      }
      const b = f.querySelector('button[type=submit]'); b.disabled = true;
      const r = await save(v); b.disabled = false;
      if (r === false) { $('pcErr').textContent = $('pcErr').textContent || 'Not saved.'; return }
      if (typeof r === 'string') { $('pcErr').textContent = r; return }
      closeDlg();
    };
    $('pcCancel').onclick = closeDlg;
    const d = $('pcDel'); if (d) d.onclick = async () => { if (d.dataset.sure !== '1') { d.dataset.sure = '1'; d.textContent = 'Tap again to delete'; return } if (await del()) closeDlg() };
    setTimeout(() => { const i = f.querySelector('input,select'); i && i.focus() }, 30);
  }
  function closeDlg() { $('pcDlg').classList.remove('on'); draw() }

  /* ---------- PDF reports ---------- */
  let libs = null, logo = null;
  function loadLibs() {
    if (!libs) { const add = src => new Promise((res, rej) => { if ([...document.scripts].some(s => s.src.endsWith(src))) { if (src.includes('autotable') ? window.jspdf && window.jspdf.jsPDF.API.autoTable : window.jspdf) return res() } const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(sc) });
      libs = (window.jspdf ? Promise.resolve() : add('vendor/jspdf.umd.min.js')).then(() => window.jspdf.jsPDF.API.autoTable ? null : add('vendor/jspdf.plugin.autotable.min.js')).catch(e => { libs = null; throw e }) }
    if (!logo) fetch('icons/logo-wide.png').then(r => r.blob()).then(b => new Promise(r => { const f = new FileReader(); f.onload = () => { logo = f.result; r() }; f.readAsDataURL(b) })).catch(() => {});
    return libs;
  }
  const libsReady = () => !!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable);
  // PDF fonts have no Arabic letters: Arabic text is left out of the PDF (it stays in the app).
  const pt = s => String(s ?? '').replace(/\u2212/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x00-\xff\u2013\u2014\u2022]/g, '').replace(/\s+/g, ' ').trim();
  function newDoc(t, sub) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc._W = 210; const L = 14, R = 196, y = 14;
    if (logo) { try { doc.addImage(logo, 'PNG', L, y, 56, 56 * 240 / 1264) } catch {} }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(0); doc.text(pt(t), R, y + 5, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(70); if (sub) doc.text(pt(sub), R, y + 11, { align: 'right' });
    doc.setDrawColor(0); doc.setLineWidth(.8); doc.line(L, y + 15, R, y + 15); doc._y = y + 21; doc.setTextColor(0); return doc;
  }
  function table(doc, cols, body, opt = {}) {
    doc.autoTable({ startY: doc._y, margin: { left: 14, right: 14, top: 16 }, head: [cols.map(c => c[0])], body, theme: 'plain',
      styles: { font: 'helvetica', fontSize: opt.fs || 8.5, cellPadding: { top: 1.4, bottom: 1.4, left: 1.4, right: 1.4 }, textColor: 20, lineColor: [225, 225, 225], lineWidth: { bottom: .2 } },
      headStyles: { fontStyle: 'bold', textColor: 0, lineColor: [0, 0, 0], lineWidth: { bottom: .6 } },
      columnStyles: Object.fromEntries(cols.map((c, i) => [i, c[1] ? { halign: 'right' } : {}])),
      didParseCell: d => { if (d.section === 'head' && cols[d.column.index] && cols[d.column.index][1]) d.cell.styles.halign = 'right'; if (d.section === 'body' && opt.tot && d.row.index >= body.length - (opt.tot > 1 ? opt.tot : 1)) { d.cell.styles.fontStyle = 'bold'; if (d.row.index === body.length - (opt.tot > 1 ? opt.tot : 1)) { d.cell.styles.lineWidth = { top: .6 }; d.cell.styles.lineColor = [0, 0, 0] } } } });
    doc._y = doc.lastAutoTable.finalY + 7;
  }
  function sect(doc, t) { if (doc._y > 268) { doc.addPage(); doc._y = 16 } doc.setFillColor(255, 242, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); const w = doc.getTextWidth(pt(t)) + 5; doc.rect(14, doc._y - 4.4, w, 6.4, 'F'); doc.text(pt(t), 16.5, doc._y); doc._y += 4 }
  async function saveFile(blob, name) {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); msg('Done.'); return } catch (e) { if (e && e.name === 'AbortError') return }
    }
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    msg('Saved as "' + name + '" in your Downloads.');
  }
  function finish(doc, name) {
    const n = doc.getNumberOfPages(), made = 'Made ' + new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + (who() ? ' by ' + nm(who()) : '') + ' · Homevy Control';
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110); const h = doc.internal.pageSize.getHeight(); doc.text(pt(made), 14, h - 8); doc.text('Page ' + i + ' of ' + n, 196, h - 8, { align: 'right' }) }
    return saveFile(doc.output('blob'), name);
  }
  const rowOf = e => [showD(e.date), pt(e.det), pt(e.cat || (e.type === 'in' ? 'Received' : '')), pt(e.site), pt(e.ref), e.type === 'in' ? '+' + money(e.amt) : money(e.amt)];
  const COLS = [['Date'], ['Details'], ['Category'], ['Site'], ['Ref'], ['AED', 1]];
  function pdf(kind, id) {
    if (!libsReady()) {
      msg('Preparing the PDF…');
      const t = setTimeout(() => msg('The PDF tools are taking long to load. Check your internet connection, then tap the button again.'), 15000);
      loadLibs().then(() => { clearTimeout(t); msg('Ready: tap the same button again to save the PDF.') }, () => { clearTimeout(t); msg('Could not load the PDF tools. Check your internet connection and try again.') });
      return;
    }
    msg('');
    try {
      if (kind === 'ticked') {
        const w = view && S.wk[view] ? S.wk[view] : null, l = inWeek(w ? view : null).filter(e => tick.has(e.id)).sort((a, b) => String(a.date).localeCompare(b.date));
        if (!l.length) { msg('Tick at least one entry first.'); return }
        const sp = sum(l, 'out'), rc = sum(l, 'in'), gs = [...new Set(l.map(e => e.cat).filter(Boolean))], ss = [...new Set(l.map(e => e.site).filter(Boolean))];
        const what = [gs.length === 1 ? gs[0] : gs.length ? gs.length + ' categories' : '', ss.length === 1 ? ss[0] : ''].filter(Boolean).join(' · ');
        const d = newDoc('Petty cash – selected entries', (what ? what + ' · ' : '') + l.length + ' entries · ' + showD(l[0].date) + (l.length > 1 ? ' – ' + showD(l[l.length - 1].date) : ''));
        const body = l.map(rowOf); body.push(['', 'Total spent · ' + l.filter(e => e.type !== 'in').length + ' entries', '', '', '', money(sp)]);
        if (rc) body.push(['', 'Total received · ' + l.filter(e => e.type === 'in').length + ' entries', '', '', '', '+' + money(rc)]);
        table(d, COLS, body, { tot: rc ? 2 : 1, fs: 9.5 });
        return finish(d, 'Petty cash selected ' + (what ? pt(what).replace(/[\\/:*?"<>|]/g, '-') + ' ' : '') + todayS() + '.pdf');
      }
      if (kind === 'full') {
        const w = S.wk[id]; if (!w) return;
        const l = inWeek(id).sort((a, b) => String(a.date).localeCompare(b.date)), d = newDoc('Petty cash – week closing', 'Week ' + showD(w.from) + ' – ' + showD(w.to) + ' · closed by ' + nm(w.by) + ' · amounts in AED');
        sect(d, 'Summary'); table(d, [['Item'], ['AED', 1]], [['Opening balance', money(w.open)], ['Received (income)', '+' + money(w.rec)], ['Spent (outcome)', '-' + money(w.spent)], ['Closing balance', money(w.close)]], { tot: 1, fs: 10 });
        const byC = groupBy(l, 'cat'), byS = groupBy(l, 'site');
        sect(d, 'Spent by category'); table(d, [['Category'], ['Entries', 1], ['AED', 1]], byC.map(x => [pt(x.g), x.n, money(x.a)]).concat([['Total spent', byC.reduce((s, x) => s + x.n, 0), money(w.spent)]]), { tot: 1 });
        sect(d, 'Spent by site'); table(d, [['Site'], ['Entries', 1], ['AED', 1]], byS.map(x => [pt(x.g), x.n, money(x.a)]).concat([['Total spent', byS.reduce((s, x) => s + x.n, 0), money(w.spent)]]), { tot: 1 });
        const ins = l.filter(e => e.type === 'in');
        if (ins.length) { sect(d, 'Cash received'); table(d, COLS, ins.map(rowOf).concat([['', 'Total received', '', '', '', '+' + money(w.rec)]]), { tot: 1 }) }
        sect(d, 'All entries (' + l.length + ')'); table(d, COLS, l.map(rowOf));
        return finish(d, 'Petty cash week ' + w.from + ' to ' + w.to + '.pdf');
      }
    } catch (e) { msg('Could not make the PDF (' + (e.message || e) + ').') }
  }

  /* ---------- section switch ---------- */
  function go(t) { tab = t; if (t !== 'week') view = null; msg(''); draw() }
  function setMode(on) {
    document.body.classList.toggle('pcmode', on);
    if (on && access !== 'none') { if (state === 'off') boot(); else draw() }
  }
  async function boot() {
    state = 'checking'; shell();
    $('pcBody').innerHTML = '<p class="note">Loading petty cash…</p>';
    const c = PCAuth.conn();
    const { error } = await c.sb.from('pc_petty').select('id').limit(1);
    if (error) {
      state = 'off';
      if (access !== 'owner') { $('pcBody').innerHTML = `<section class="glass"><p class="note">Petty cash is not available yet (${esc(error.message)}). Ask the owner to switch it on.</p></section>`; return }
      return setupCard(error.message);
    }
    loadLibs().catch(() => {});
    setInterval(() => { const el = $('pcSync'); if (el && db && document.body.classList.contains('pcmode')) PCAuth.syncText(db.status(), el) }, 2000);
    db = PCDB.make(c.sb, c.uid, c.owner, access, { table: 'pc_petty', colls: COLLS, bk: 'set', format: FMT });
    state = 'on';
    let tm = 0; const re = () => { clearTimeout(tm); tm = setTimeout(() => { if (document.body.classList.contains('pcmode') && !$('pcDlg').classList.contains('on')) draw() }, 60) };
    for (const k of COLLS) db.collection(k).onSnapshot(s => { S[k] = {}; s.docs.forEach(d => { if (!(k === 'set' && d.id.startsWith('backup-'))) S[k][d.id] = d.data() }); re() }, e => msg('Could not load petty cash (' + (e.message || e) + ').'));
    (async () => { for (let i = 0; i < 120 && !db.isReady(); i++) await new Promise(r => setTimeout(r, 500)); dailyCopy() })();
  }
  // One online copy a day (owner and editors), the last 14 kept.
  async function dailyCopy() {
    if (!db || !db.isReady() || ro || !Object.keys(S.ent).length) return;
    if (!db.listBackups().some(b => b.id === 'backup-' + todayS())) { try { await db.saveBackup(who()) } catch {} }
  }
  function setupCard(err) {
    const ref = ((PCAuth.conn().cfg || {}).url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
    const link = ref ? 'https://supabase.com/dashboard/project/' + ref[1] + '/sql/new' : 'https://supabase.com/dashboard';
    head('Switch on petty cash', 'One time only, about 1 minute. Best done on a computer.');
    $('pcBody').innerHTML = `<section class="glass tsetup"><p class="note">Petty cash keeps its data in a separate, protected place. Nobody else can see it until you give them access in Settings → Team. It needs a one-time setup in Supabase, like HR.</p>
      <ol><li><button class="pri" type="button" id="psCopy">1. Copy the setup code</button></li>
      <li><a class="btnlink" href="${link}" target="_blank" rel="noopener noreferrer">2. Open Supabase</a><span class="note">Sign in if asked. A page with an empty box opens.</span></li>
      <li><span class="note"><b>3.</b> Click in the empty box, paste (Ctrl+V, or Cmd+V on Mac), then click the green <b>Run</b> button. It should say <b>Success</b>.</span></li>
      <li><button type="button" id="psCheck">4. Come back here and tap: Check again</button></li></ol><p class="note" id="psMsg"></p><details><summary class="note">Technical detail</summary><p class="note">${esc(err)}</p></details></section>`;
    let sql = ''; fetch('setup-petty.sql', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => { sql = t }).catch(() => {});
    $('psCopy').onclick = async () => { if (!sql) { try { sql = await (await fetch('setup-petty.sql', { cache: 'no-store' })).text() } catch {} } try { await navigator.clipboard.writeText(sql); $('psMsg').textContent = 'Setup code copied. Now tap 2. Open Supabase.' } catch { $('psMsg').textContent = 'Copying was blocked on this device. Please do this step on a computer.' } };
    $('psCheck').onclick = () => boot();
  }
  function init() {
    access = PCAuth.pcAccess ? PCAuth.pcAccess() : 'none'; ro = !(access === 'owner' || access === 'edit');
    if (access === 'none') return;
    const app = $('pcApp');
    app.addEventListener('click', e => {
      const t = e.target.closest('[data-pctab]'); if (t) { if (t.dataset.pctab === 'week') view = null; return go(t.dataset.pctab) }
      if (e.target.closest('#pcStart')) return startDlg();
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pcadd) return editEnt(null, b.dataset.pcadd);
      if (b.dataset.pcedit) return editEnt(b.dataset.pcedit);
      if ('pcclose' in b.dataset) return closeWeek();
      if ('pcclear' in b.dataset) { F.cat = F.site = F.q = ''; return draw() }
      if ('pcuntick' in b.dataset) { tick.clear(); return draw() }
      if ('pcrep' in b.dataset) return pdf('ticked');
      if ('pcfull' in b.dataset) return pdf('full', b.dataset.pcfull || view);
      if ('pcback' in b.dataset) { view = null; return go('weeks') }
      if (b.dataset.pcwk) { view = b.dataset.pcwk; tick.clear(); tab = 'week'; msg(''); return draw() }
      if (b.dataset.pcreopen) return reopen(b.dataset.pcreopen, b);
      if ('pccopy' in b.dataset) { const w = view && S.wk[view] ? view : null, v = money(sum(inWeek(w).filter(x => tick.has(x.id)), 'out')); navigator.clipboard.writeText(v).then(() => msg('Copied: ' + v), () => msg('Total: ' + v)) }
    });
    app.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset && t.dataset.tick) { t.checked ? tick.add(t.dataset.tick) : tick.delete(t.dataset.tick); return draw() }
      if (t.id === 'pcAll') { app.querySelectorAll('[data-tick]').forEach(c => t.checked ? tick.add(c.dataset.tick) : tick.delete(c.dataset.tick)); return draw() }
      if (t.id === 'pcFc') { F.cat = t.value; return draw() }
      if (t.id === 'pcFs') { F.site = t.value; return draw() }
    });
    let qt = 0;
    app.addEventListener('input', e => { if (e.target.id === 'pcFq') { clearTimeout(qt); const v = e.target.value; qt = setTimeout(() => { F.q = v; draw(); const i = $('pcFq'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length) } }, 250) } });
    $('pcDlg').addEventListener('click', e => { if (e.target === $('pcDlg')) closeDlg() });
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('pcDlg').classList.contains('on')) closeDlg() });
  }
  const calc = { openOpening, cashNow, sum, groupBy, inWeek, weeks };
  return { init, setMode, S, calc, pdf, go };
})();
