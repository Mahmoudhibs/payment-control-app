/* Homevy Control – HR section: employees, payroll, leave, advances, documents, gratuity and reports.
   Data lives in its own table (pc_hr). The database only lets the owner and people given HR access read it.
   Calculations follow the formulas of Homevy_HR_System.xlsx. */
const PCHR = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLLS = ['emp', 'pay', 'leave', 'adv', 'set'];
  const FMT = 'homevy-hr-v1';
  const STATUSES = ['Active', 'On Leave', 'Left'];
  const TABS = [['overview', 'Overview'], ['employees', 'Employees'], ['payroll', 'Payroll'], ['leave', 'Leave'], ['advances', 'Advances'], ['documents', 'Documents'], ['gratuity', 'Gratuity'], ['reports', 'Reports'], ['activity', 'Activity'], ['settings', 'Settings']];
  let db = null, access = 'none', ro = true, tab = localStorage.getItem('hr_tab') || 'overview', state = 'off';
  const S = { emp: {}, pay: {}, leave: {}, adv: {}, set: {} };

  /* ---------- small helpers ---------- */
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const num = v => { if (v === '' || v == null) return 0; const n = +String(v).replace(/,/g, ''); return isFinite(n) ? n : NaN };
  const money = n => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const whole = n => (Math.round(+n || 0)).toLocaleString('en-US');
  const pad = n => String(n).padStart(2, '0');
  const todayS = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) };
  const dn = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null };
  const showD = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '–' };
  const mName = m => { const x = /^(\d{4})-(\d\d)/.exec(m || ''); return x ? new Date(Date.UTC(+x[1], +x[2] - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : m };
  const nextM = m => { let [y, mo] = m.split('-').map(Number); mo++; if (mo > 12) { mo = 1; y++ } return y + '-' + pad(mo) };
  const title = s => String(s || '').toLowerCase().replace(/(^|[\s\-\/(&])([a-z])/g, (a, b, c) => b + c.toUpperCase()).replace(/\bHr\b/g, 'HR');
  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const who = () => (typeof PCAuth !== 'undefined' && PCAuth.email()) || '';
  const nm = e => (e && typeof PCAuth !== 'undefined' && PCAuth.nameOf) ? PCAuth.nameOf(e) : (e || '');
  const set0 = () => S.set.main || {};
  const notice = () => ({ passport: 180, eid: 30, wp: 30, ...(set0().notice || {}) });
  const depts = () => set0().depts || [];
  const emps = () => Object.entries(S.emp).map(([id, e]) => ({ id, ...e })).sort((a, b) => (a.order || 9999) - (b.order || 9999) || String(a.name).localeCompare(b.name));
  const current = () => emps().filter(e => e.status !== 'Left');
  const months = () => Object.keys(S.pay).sort();
  const empName = id => (S.emp[id] && S.emp[id].name) || '(removed)';

  /* ---------- calculations (same as the Excel formulas) ---------- */
  const svcYears = (e, asOf = todayS()) => { const j = dn(e.join), t = dn(e.lwd || asOf); return j == null || t == null ? null : Math.round((t - j) / 365 * 100) / 100 };
  const leaveDays = l => { const a = dn(l.start), b = dn(l.end); return a == null || b == null ? null : b - a + 1 };
  const leaveStatus = l => { const t = dn(todayS()), a = dn(l.start), b = dn(l.end); if (a == null) return ''; if (a > t) return 'Planned'; return (b == null || b >= t) ? 'On Leave' : 'Completed' };
  const leaveEarned = e => { const y = svcYears(e); return y == null ? null : Math.round(y * (e.leaveYear || 30)) };
  const annualTaken = id => Object.values(S.leave).filter(l => l.emp === id && l.type === 'Annual').reduce((a, l) => a + (leaveDays(l) || 0), 0) + (+(S.emp[id] || {}).leaveBefore || 0);
  const leaveBal = id => { const e = S.emp[id], er = leaveEarned(e); return er == null ? null : er - annualTaken(id) };
  const advGiven = id => Object.values(S.adv).filter(a => a.emp === id).reduce((s, a) => s + (+a.amount || 0), 0);
  const advRec = id => Object.values(S.adv).filter(a => a.emp === id).reduce((s, a) => s + (+a.recBefore || 0), 0) + Object.values(S.pay).reduce((s, p) => s + (+((p.lines || {})[id] || {}).adv || 0), 0);
  const advBal = id => r2(advGiven(id) - advRec(id));
  const grat = (basic, years) => years == null || basic == null ? null : years < 1 ? 0 : r2(Math.min(basic * 24, basic / 30 * 21 * Math.min(years, 5) + basic / 30 * 30 * Math.max(years - 5, 0)));
  const gratToDate = e => grat(e.basic, svcYears(e));
  const L = (l, k) => +(l[k] || 0);
  const addTot = l => L(l, 'allow') + L(l, 'add') + L(l, 'ot') + L(l, 'other');
  const dedTot = l => L(l, 'absDed') + L(l, 'pen') + L(l, 'ded') + L(l, 'adv') + L(l, 'unpaid');
  const net = l => r2(L(l, 'salary') - L(l, 'absDed') + addTot(l) - L(l, 'pen') - L(l, 'ded') - L(l, 'adv') - L(l, 'unpaid'));
  const payLines = m => { const p = S.pay[m]; if (!p) return []; const ord = p.order || Object.keys(p.lines || {}); const ids = [...ord.filter(id => p.lines[id]), ...Object.keys(p.lines || {}).filter(id => !ord.includes(id))]; return ids.map(id => ({ id, ...p.lines[id] })) };
  const monthNet = m => payLines(m).reduce((s, l) => s + net(l), 0);
  // WPS amount for one payroll line: what was saved in that month's WPS file, else net plus any
  // refund taken off as unpaid, to the nearest dirham. Compared with the MOHRE contract salary.
  const wpsCalc = l => Math.round(r2(net(l) + Math.min(L(l, 'refund'), L(l, 'unpaid'))));
  const wpsAmt = (m, l) => { const r = Object.values(((S.pay[m] || {}).wps || {}).rows || {}).find(x => x.id === l.id); return r ? +r.amt || 0 : Math.max(wpsCalc(l), 0) };
  const WPS_MIN = 85;
  const wpsPct = (m, l) => { const c = +((S.emp[l.id] || {}).mohreSal) || 0; return c > 0 ? Math.round(wpsAmt(m, l) / c * 1000) / 10 : null };
  function alerts(all = false) {
    const n = notice(), t = dn(todayS()), out = [];
    for (const e of current()) for (const [doc, no, exp, k] of [['Passport', e.passNo, e.passExp, 'passport'], ['Residence / Emirates ID', e.eidNo, e.eidExp, 'eid'], ['Work Permit / Labour Card', e.wpNo, e.wpExp, 'wp']]) {
      if (!exp) continue;
      const days = dn(exp) - t, st = days < 0 ? 'Expired' : days <= n[k] ? 'Renew now' : 'OK';
      if (all || st !== 'OK') out.push({ id: e.id, name: e.name, doc, no, exp, days, st });
    }
    return out.sort((a, b) => a.days - b.days);
  }
  const docState = id => { const a = alerts().filter(x => x.id === id); return a.some(x => x.st === 'Expired') ? 'x' : a.length ? 'l' : 'a' };

  /* ---------- screen ---------- */
  const can = () => !ro;
  function msg(t) { const m = $('hrMsg'); if (m) { m.textContent = t || ''; m.hidden = !t } }
  // act: what changed, in words, for the Activity tab (text, or [area, text])
  async function write(path, fn, okText, act) {
    if (ro) { msg('You can view HR but not change it.'); return false }
    try { await fn(db.doc(path)); if (okText) msg(okText); if (act) Array.isArray(act) ? log(act[0], act[1]) : log(path.split('/')[0], act); return true } catch (e) { msg('Could not save (' + (e.message || e) + '). Check your connection and try again.'); return false }
  }
  function log(area, text) {
    if (ro || !db) return; const at = Date.now();
    db.doc('set/log-' + at.toString(36) + Math.random().toString(36).slice(2, 6)).set({ log: 1, area, text: String(text).slice(0, 600), by: who(), at }).catch(() => {});
  }
  function shell() {
    $('hrApp').innerHTML = `<div class="wrap">
      <nav class="tabbar hrtabs" role="tablist" aria-label="HR sections">${TABS.map(([k, l]) => `<button type="button" role="tab" data-hrtab="${k}">${l}</button>`).join('')}</nav>
      <p class="hrsub" id="hrSub"></p><p class="syncp" id="hrSync" aria-live="polite"></p><h1 id="hrTitle">HR</h1>
      <div class="hrmsg" id="hrMsg" role="status" hidden></div>
      <div id="hrBody"></div></div>`;
  }
  function draw() {
    if (!$('hrBody')) return;
    document.querySelectorAll('[data-hrtab]').forEach(b => b.setAttribute('aria-selected', b.dataset.hrtab === tab));
    const f = { overview, employees, payroll, leave, advances, documents, gratuity, reports, activity, settings }[tab] || overview;
    const sy = scrollY; f(); scrollTo(0, sy);
  }
  const head = (t, s) => { $('hrTitle').textContent = t; $('hrSub').textContent = s };
  const kpis = cells => `<section class="strip hrstrip">${cells.map(([l, v, n, u]) => `<div class="sc"><div class="sh"><span>${esc(l)}</span></div><b>${v}${u ? `<em>${u}</em>` : ''}</b><small>${esc(n || '')}</small></div>`).join('')}</section>`;
  const st = s => `<span class="hst ${s === 'Active' || s === 'OK' || s === 'Completed' ? 'a' : s === 'Left' ? 'o' : s === 'Expired' ? 'x' : 'l'}">${esc(s)}</span>`;
  const empOpts = (sel, list = current()) => list.map(e => `<option value="${esc(e.id)}"${e.id === sel ? ' selected' : ''}>${esc(title(e.name))}</option>`).join('');

  function overview() {
    const cur = current(), act = cur.filter(e => e.status === 'Active').length, ms = months(), last = ms[ms.length - 1];
    const al = alerts(), exp = al.filter(a => a.st === 'Expired').length;
    const out = Object.keys(S.emp).reduce((s, id) => s + Math.max(advBal(id), 0), 0);
    head(mName(todayS().slice(0, 7)), 'HR');
    const l12 = ms.slice(-12), mx = Math.max(1, ...l12.map(monthNet));
    const onl = cur.filter(e => e.status === 'On Leave');
    const dc = {}; cur.forEach(e => { dc[e.dept || 'No department'] = (dc[e.dept || 'No department'] || 0) + 1 });
    $('hrBody').innerHTML = (!Object.keys(S.emp).length ? emptyBox() : '') + kpis([
      ['Current staff', cur.length, act + ' active · ' + onl.length + ' on leave'],
      ['Net salaries · ' + (last ? mName(last) : '–'), last ? money(monthNet(last)) : '–', last ? payLines(last).length + ' salary lines' + (S.pay[last].status === 'draft' ? ' · draft' : '') : 'no payroll yet', 'AED'],
      ['Advances outstanding', money(out), 'recovered through payroll', 'AED'],
      ['Documents to renew', al.length, exp + ' already expired']]) +
      `<div class="hrgrid"><section class="glass"><div class="hrow"><h2>Net salaries by month</h2><span class="note">last ${l12.length} months</span></div>
        <div class="hrchart">${l12.map(m => { const v = monthNet(m); return `<div class="hb"><b>${(v / 1000).toFixed(0)}k</b><div class="tr"><i style="height:${(v / mx * 100).toFixed(1)}%"${m === last ? ' class="last"' : ''}></i></div><span>${esc(mName(m).slice(0, 3))}</span></div>` }).join('') || '<p class="note">No payroll yet.</p>'}</div></section>
      <section class="glass"><div class="hrow"><h2>Documents to renew</h2><button class="sm" type="button" data-go-hr="documents">See all</button></div>
        ${al.length ? `<table class="ht">${al.slice(0, 7).map(a => `<tr><td><button class="lnk" type="button" data-emp="${esc(a.id)}">${esc(title(a.name))}</button></td><td>${esc(a.doc)}</td><td>${showD(a.exp)}</td><td>${a.days < 0 ? st('Expired') : `<span class="hst l">${a.days} days left</span>`}</td></tr>`).join('')}</table>` : '<p class="note">Nothing to renew.</p>'}</section>
      ${wpsCard()}
      <section class="glass"><div class="hrow"><h2>On leave now</h2><span class="note">${onl.length} people</span></div>
        ${onl.length ? `<ul class="hl">${onl.map(e => `<li><button class="lnk" type="button" data-emp="${esc(e.id)}">${esc(title(e.name))}</button><small>${esc(e.job || '')}</small></li>`).join('')}</ul>` : '<p class="note">Nobody is on leave.</p>'}</section>
      <section class="glass"><div class="hrow"><h2>Current staff by department</h2></div>
        ${Object.entries(dc).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="hd"><span>${esc(title(k))}</span><div><i style="width:${(v / cur.length * 100).toFixed(0)}%"></i></div><b>${v}</b></div>`).join('')}</section></div>`;
  }
  function emptyBox() {
    return access === 'owner' ? `<div class="emptyb"><div><b>HR data is not loaded yet</b><span>Choose the file <i>homevy-hr-start-data.json</i> once (made from your HR Excel). After that, everyone with HR access sees it.</span></div><button class="pri" type="button" data-hrload>Load HR data file</button></div>`
      : `<div class="emptyb"><div><b>No HR data yet</b><span>The owner has not loaded the HR data yet.</span></div></div>`;
  }

  const AVC = ['g', 's', 'c', 'd'];
  const avatar = e => { const w = title(e.name).split(/\s+/).filter(Boolean); const h = [...String(e.id)].reduce((a, c) => a + c.charCodeAt(0), 0); return `<span class="eav ${AVC[h % 4]}">${esc(((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase())}</span>` };
  // WPS check for the latest payroll month: staff paid at least 85% of their MOHRE contract salary.
  function wpsCard() {
    const ms = months(), m = ms[ms.length - 1]; if (!m) return '';
    const rows = payLines(m).map(l => ({ l, p: wpsPct(m, l) })).filter(x => x.p != null), ok = rows.filter(x => x.p >= WPS_MIN), low = rows.filter(x => x.p < WPS_MIN).sort((a, b) => a.p - b.p);
    if (!rows.length) return `<section class="glass"><div class="hrow"><h2><span class="hic">${ICW}</span>WPS check</h2><span class="hpill">${esc(mName(m))}</span></div><p class="note">No MOHRE contract salaries yet, so the 85% check cannot run. They are copied in when you use “Fill WPS file” in Payroll.</p></section>`;
    const pct = Math.round(ok.length / rows.length * 100), C = 2 * Math.PI * 42;
    return `<section class="glass"><div class="hrow"><h2><span class="hic">${ICW}</span>WPS check</h2><span class="hpill">${esc(mName(m))}</span></div>
      <div class="hring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="rb"/><circle cx="50" cy="50" r="42" class="rf" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/><text x="50" y="58" text-anchor="middle">${pct}%</text></svg>
      <span><b>Staff at ${WPS_MIN}% or more</b><small>${ok.length} of ${rows.length} with a MOHRE salary</small></span></div>
      ${low.slice(0, 4).map(x => `<div class="wlow"><span class="hic am">${ICW}</span><span><b>${esc(title(empName(x.l.id)))} · ${x.p}%</b><small>WPS ${whole(wpsAmt(m, x.l))} vs MOHRE ${whole((S.emp[x.l.id] || {}).mohreSal)}</small></span></div>`).join('')}
      ${low.length > 4 ? `<p class="note">${low.length - 4} more under ${WPS_MIN}%.</p>` : ''}
      <div class="tools"><button class="pri" type="button" data-go-hr="payroll">Open payroll</button></div></section>`;
  }
  const ICW = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>';
  let fE = { q: '', dept: '', status: 'current', docs: '' };
  function employees() {
    const all = emps(); head('Employees', current().length + ' current staff · ' + all.filter(e => e.status === 'Left').length + ' left');
    const q = fE.q.toLowerCase();
    const list = all.filter(e => (fE.status === 'current' ? e.status !== 'Left' : fE.status === 'all' ? true : e.status === fE.status) && (!fE.dept || e.dept === fE.dept) &&
      (!fE.docs || docState(e.id) === fE.docs) && (!q || [e.name, e.code, e.job, e.dept, e.nat].join(' ').toLowerCase().includes(q)));
    const ds = [...new Set([...depts(), ...all.map(e => e.dept).filter(Boolean)])];
    $('hrBody').innerHTML = `<section class="glass"><div class="hrow"><h2>Employees</h2><div class="tools">
      <input type="search" id="eQ" placeholder="Search name, code, job" value="${esc(fE.q)}" aria-label="Search employees">
      <select id="eD" aria-label="Department"><option value="">All departments</option>${ds.map(d => `<option${d === fE.dept ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
      <select id="eS" aria-label="Status">${[['current', 'Current staff'], ['Active', 'Active'], ['On Leave', 'On leave'], ['Left', 'Left'], ['all', 'Everyone']].map(([v, l]) => `<option value="${v}"${v === fE.status ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <select id="eX" aria-label="Documents">${[['', 'All documents'], ['x', 'Expired'], ['l', 'Renew soon'], ['a', 'OK']].map(([v, l]) => `<option value="${v}"${v === fE.docs ? ' selected' : ''}>${l}</option>`).join('')}</select>
      ${can() ? '<button class="pri" type="button" id="eAdd">+ Add employee</button>' : ''}</div></div>
      <div class="hscroll"><table class="ht"><thead><tr><th>Name</th><th>Code</th><th>Job</th><th>Department</th><th>Status</th><th>Joined</th><th class="n">Salary AED</th><th class="n">Leave days left</th><th>Documents</th></tr></thead><tbody>
      ${list.map(e => { const d = docState(e.id), lb = leaveBal(e.id); return `<tr><td class="enm">${avatar(e)}<button class="lnk" type="button" data-emp="${esc(e.id)}">${esc(title(e.name))}</button></td><td>${esc(e.code || '–')}</td><td>${esc(e.job || '')}</td><td>${esc(title(e.dept))}</td><td>${st(e.status)}</td><td>${showD(e.join)}</td><td class="n">${e.salary != null ? whole(e.salary) : '–'}</td><td class="n${lb < 0 ? ' neg' : ''}">${lb == null ? '–' : lb}</td><td>${e.status === 'Left' ? '–' : d === 'x' ? st('Expired') : d === 'l' ? '<span class="hst l">Renew soon</span>' : st('OK')}</td></tr>` }).join('') || '<tr><td colspan="9" class="note">No employees match.</td></tr>'}
      </tbody></table></div><p class="note">${list.length} shown. Tap a name to open the profile.</p></section>`;
    $('eQ').oninput = e => { fE.q = e.target.value; const p = e.target.selectionStart; employees(); $('eQ').focus(); $('eQ').setSelectionRange(p, p) };
    $('eD').onchange = e => { fE.dept = e.target.value; employees() };
    $('eS').onchange = e => { fE.status = e.target.value; employees() };
    $('eX').onchange = e => { fE.docs = e.target.value; employees() };
    if ($('eAdd')) $('eAdd').onclick = () => editEmp(null);
  }

  /* ---------- dialog ---------- */
  function dialog({ title: t, sub, fields, vals = {}, ok = 'Save', save, remove }) {
    const o = $('hrDlg'); o.classList.add('on');
    o.querySelector('.dlg').innerHTML = `<h2>${esc(t)}</h2>${sub ? `<div class="note">${esc(sub)}</div>` : ''}<form id="hrF" novalidate class="hrform">${fields.map(([k, l, ty, opts]) => {
      const v = vals[k] ?? '';
      if (ty === 'h') return `<h3>${esc(l)}</h3>`;
      if (ty === 'select') return `<label>${esc(l)}<select name="${k}">${(opts || []).map(x => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(lab)}</option>` }).join('')}</select></label>`;
      if (ty === 'textarea') return `<label class="full">${esc(l)}<textarea name="${k}" rows="4">${esc(v)}</textarea></label>`;
      return `<label>${esc(l)}<input name="${k}" type="${ty === 'date' ? 'date' : 'text'}"${ty === 'number' ? ' inputmode="decimal"' : ''} value="${esc(v)}" autocomplete="off"></label>`;
    }).join('')}<p class="ferr full" id="hrErr" role="alert"></p><div class="btns full">${remove ? '<button type="button" id="hrDel" class="danger">Delete</button>' : ''}<button type="button" id="hrCancel">Cancel</button><button class="pri" type="submit">${esc(ok)}</button></div></form>`;
    const f = $('hrF');
    f.onsubmit = async e => {
      e.preventDefault(); const v = {};
      for (const [k, l, ty, , req] of fields) {
        if (ty === 'h') continue; let x = f.elements[k].value.trim();
        if (req && !x) { $('hrErr').textContent = l + ' is required.'; return }
        if (ty === 'number') { if (x === '') x = null; else { x = num(x); if (isNaN(x)) { $('hrErr').textContent = l + ' must be a number.'; return } } }
        v[k] = x === '' ? null : x;
      }
      const b = f.querySelector('button[type=submit]'); b.disabled = true;
      const r = await save(v); b.disabled = false;
      if (r === false) { $('hrErr').textContent = $('hrErr').textContent || 'Not saved.'; return }
      if (typeof r === 'string') { $('hrErr').textContent = r; return }
      closeDlg();
    };
    $('hrCancel').onclick = closeDlg;
    if (remove) $('hrDel').onclick = async () => { const b = $('hrDel'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return } if (await remove() !== false) closeDlg() };
    setTimeout(() => { const x = f.querySelector('input,select'); if (x) x.focus() }, 30);
  }
  const closeDlg = () => $('hrDlg').classList.remove('on');
  const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== ''));

  const EMPF = () => [['h', 'Personal & job', 'h'], ['name', 'Employee name', 'text', null, 1], ['code', 'Employee code'], ['job', 'Designation'], ['dept', 'Department', 'select', ['', ...new Set([...depts(), ...emps().map(e => e.dept).filter(Boolean)])]],
    ['nat', 'Nationality'], ['status', 'Status', 'select', STATUSES], ['join', 'Join date', 'date'], ['lwd', 'Last working day', 'date'], ['mobile', 'Mobile'], ['dob', 'Date of birth', 'date'],
    ['h', 'Documents', 'h'], ['passNo', 'Passport no'], ['passExp', 'Passport expiry', 'date'], ['eidNo', 'Emirates ID no'], ['eidExp', 'Residence / Emirates ID expiry', 'date'], ['wpNo', 'Work permit no'], ['mohre', 'Personal no (MOHRE)'], ['wpExp', 'Work permit / labour card expiry', 'date'],
    ['h', 'Pay & leave', 'h'], ['salary', 'Monthly salary (AED)', 'number'], ['basic', 'Basic salary for gratuity (AED)', 'number'], ['mohreSal', 'MOHRE contract salary (AED)', 'number'], ['routing', 'Bank routing code'], ['iban', 'Bank account / IBAN'], ['leaveYear', 'Annual leave days per year', 'number'], ['leaveBefore', 'Leave days taken before register', 'number'], ['notes', 'Notes', 'textarea']].map(x => x[0] === 'h' ? ['h', x[1], 'h'] : x);
  function editEmp(id) {
    const e = id ? S.emp[id] : { status: 'Active', leaveYear: 30 };
    const used = id && (Object.values(S.pay).some(p => (p.lines || {})[id]) || Object.values(S.leave).some(l => l.emp === id) || Object.values(S.adv).some(a => a.emp === id));
    dialog({
      title: id ? 'Edit ' + title(e.name) : 'Add employee', sub: id ? (used ? 'This person has payroll, leave or advance records, so they cannot be deleted. Set Status to "Left" instead.' : '') : 'Only the name is required. You can fill in the rest later.',
      fields: EMPF(), vals: e,
      save: v => { if (Object.values(S.emp).some((x, i) => x.name && x.name.toLowerCase() === v.name.toLowerCase() && Object.keys(S.emp)[i] !== id)) return 'Another employee already has this name.';
        const nid = id || newId('e'), order = id ? e.order : Math.max(0, ...Object.values(S.emp).map(x => x.order || 0)) + 1;
        const chg = id ? EMPF().filter(([k, , ty]) => ty !== 'h' && String(e[k] ?? '') !== String((k === 'name' ? (v.name || '').toUpperCase() : v[k]) ?? '')).map(([k, lab]) => k === 'notes' ? lab : lab + ': ' + (e[k] ?? '–') + ' → ' + (v[k] ?? '–')) : [];
        return write('emp/' + nid, d => d.set(clean({ ...v, name: v.name.toUpperCase(), order, by: who(), at: Date.now() })), id ? 'Saved.' : 'Employee added.', id ? (chg.length ? 'Edited ' + title(v.name) + ' · ' + chg.join(' · ') : null) : 'Added employee ' + title(v.name)) },
      remove: id && !used ? () => write('emp/' + id, d => d.delete(), 'Employee deleted.', 'Deleted employee ' + title(e.name)) : null
    });
  }

  /* ---------- profile ---------- */
  function profile(id) {
    const e = S.emp[id]; if (!e) return;
    const ms = months().filter(m => S.pay[m].lines && S.pay[m].lines[id]).reverse();
    const lv = Object.entries(S.leave).filter(([, l]) => l.emp === id).sort((a, b) => String(b[1].start).localeCompare(a[1].start));
    const ad = Object.entries(S.adv).filter(([, a]) => a.emp === id);
    const o = $('hrDlg'); o.classList.add('on');
    const kv = rows => `<div class="hkv">${rows.map(([k, v]) => `<span>${esc(k)}</span><b>${v}</b>`).join('')}</div>`;
    o.querySelector('.dlg').innerHTML = `<div class="hrow"><h2>${esc(title(e.name))}</h2><button type="button" id="hrCancel">Close</button></div>
      <div class="hrprof">
      <section><h3>Personal &amp; job</h3>${kv([['Code', esc(e.code || '–')], ['Job', esc(e.job || '–')], ['Department', esc(title(e.dept) || '–')], ['Nationality', esc(title(e.nat) || '–')], ['Status', st(e.status)], ['Joined', showD(e.join)], ['Last working day', showD(e.lwd)], ['Service', svcYears(e) == null ? '–' : svcYears(e) + ' years'], ['Mobile', esc(e.mobile || '–')], ['Date of birth', showD(e.dob)]])}</section>
      <section><h3>Documents</h3>${kv([['Passport', esc(e.passNo || '–') + ' · ' + showD(e.passExp)], ['Emirates ID', esc(e.eidNo || '–') + ' · ' + showD(e.eidExp)], ['Work permit', esc(e.wpNo || '–') + ' · ' + showD(e.wpExp)], ['MOHRE personal no', esc(e.mohre || '–')]])}</section>
      <section><h3>Pay</h3>${kv([['Monthly salary', e.salary != null ? money(e.salary) + ' AED' : '–'], ['Basic for gratuity', e.basic != null ? money(e.basic) + ' AED' : '–'], ['Bank routing code', esc(e.routing || '–')], ['Bank / IBAN', esc(e.iban || '–')], ['Gratuity to date', gratToDate(e) == null ? '–' : money(gratToDate(e)) + ' AED']])}</section>
      <section><h3>Leave &amp; advances</h3>${kv([['Leave earned', (leaveEarned(e) ?? '–') + ' days'], ['Annual leave taken', annualTaken(id) + ' days'], ['Leave balance', (leaveBal(id) ?? '–') + ' days'], ['Advances given', money(advGiven(id)) + ' AED'], ['Advances recovered', money(advRec(id)) + ' AED'], ['Advance balance', money(advBal(id)) + ' AED']])}</section></div>
      ${e.notes ? `<p class="note" dir="auto">${esc(e.notes)}</p>` : ''}
      <div class="tools" style="margin:12px 0">${ms.length ? `<select id="pfM" aria-label="Payslip month">${ms.map(m => `<option value="${m}">${esc(mName(m))}</option>`).join('')}</select><button class="pri" type="button" id="pfSlip">Payslip PDF</button>` : ''}${can() ? '<button type="button" id="pfEdit">Edit</button>' : ''}<button type="button" id="pfGrat">Gratuity</button></div>
      <h3>Salary – last 12 months</h3><div class="hscroll"><table class="ht"><thead><tr><th>Month</th><th class="n">Salary</th><th class="n">Deductions</th><th class="n">Net paid</th><th>Notes</th></tr></thead><tbody>${ms.slice(0, 12).map(m => { const l = S.pay[m].lines[id]; return `<tr><td>${esc(mName(m))}</td><td class="n">${money(l.salary)}</td><td class="n">${money(dedTot(l))}</td><td class="n"><b>${money(net(l))}</b></td><td dir="auto">${esc(l.notes || '')}</td></tr>` }).join('') || '<tr><td colspan="5" class="note">No salary lines.</td></tr>'}</tbody></table></div>
      <h3>Leave history</h3><div class="hscroll"><table class="ht"><tbody>${lv.map(([, l]) => `<tr><td>${esc(l.type || '')}</td><td>${showD(l.start)} – ${showD(l.end)}</td><td class="n">${leaveDays(l) ?? '–'} days</td><td>${st(leaveStatus(l))}</td></tr>`).join('') || '<tr><td class="note">No leave.</td></tr>'}</tbody></table></div>
      <h3>Advances &amp; loans</h3><div class="hscroll"><table class="ht"><tbody>${ad.map(([, a]) => `<tr><td>${showD(a.date)}</td><td>${esc(a.type || '')}</td><td class="n">${money(a.amount)}</td><td class="n">${money(a.inst)} / month</td><td>${esc(a.notes || '')}</td></tr>`).join('') || '<tr><td class="note">No advances.</td></tr>'}</tbody></table></div>`;
    $('hrCancel').onclick = closeDlg;
    if ($('pfSlip')) $('pfSlip').onclick = () => pdf('payslip', { id, m: $('pfM').value });
    if ($('pfEdit')) $('pfEdit').onclick = () => editEmp(id);
    $('pfGrat').onclick = () => { closeDlg(); gS.id = id; go('gratuity') };
  }

  /* ---------- payroll ---------- */
  let payM = null;
  const PAYK = [['absent', 'Absent days'], ['absDed', 'Absence deduction'], ['allow', 'Allowances'], ['add', 'Additional'], ['ot', 'Overtime'], ['other', 'Other additions'], ['pen', 'Penalties'], ['ded', 'Deductions'], ['adv', 'Advance recovery'], ['unpaid', 'Unpaid leave / other'], ['refund', 'Refund to company']];
  function pctCell(m, l) {
    const q = wpsPct(m, l); if (q == null) return '–';
    const t = whole(wpsAmt(m, l)) + ' of ' + whole(S.emp[l.id].mohreSal);
    return q < WPS_MIN ? `<span class="palarm" title="${esc(t)}">⚠ ${q}%</span><small>${esc(t)}</small>` : `<span class="pok">${q}%</span>`;
  }
  function payroll() {
    if (W) return wpsView(); // a sync refresh keeps the WPS review open with its edits
    const ms = months(); if (!payM || !S.pay[payM]) payM = ms[ms.length - 1] || null;
    const last = ms[ms.length - 1], canStart = can() && (!last || S.pay[last].status === 'closed');
    head(payM ? 'Payroll · ' + mName(payM) : 'Payroll', payM ? (S.pay[payM].status === 'closed' ? 'Closed month (saved in history)' : 'Draft: type absences, additions and deductions; the net updates by itself') : 'No payroll yet');
    if (!payM) { $('hrBody').innerHTML = `<section class="glass"><p class="note">No payroll months yet.</p>${canStart ? '<button class="pri" type="button" id="pNew">Start payroll for ' + esc(mName(todayS().slice(0, 7))) + '</button>' : ''}</section>`; if ($('pNew')) $('pNew').onclick = () => startMonth(todayS().slice(0, 7)); return }
    const p = S.pay[payM], lines = payLines(payM), draft = p.status !== 'closed', ed = draft && can();
    const T = k => lines.reduce((s, l) => s + L(l, k), 0);
    // Additional, Other additions, Penalties, Deductions and Advance recovery show only in a month where someone has an amount in them.
    const PK = PAYK.filter(([k]) => !['add', 'other', 'pen', 'ded', 'adv'].includes(k) || lines.some(l => L(l, k)));
    const low = lines.filter(l => { const q = wpsPct(payM, l); return q != null && q < WPS_MIN }).length, noM = lines.filter(l => wpsPct(payM, l) == null).length;
    $('hrBody').innerHTML = `<section class="glass"><div class="hrow"><div class="tools"><select id="pM" aria-label="Month">${ms.slice().reverse().map(m => `<option value="${m}"${m === payM ? ' selected' : ''}>${esc(mName(m))}${S.pay[m].status === 'closed' ? '' : ' (draft)'}</option>`).join('')}</select>${st(draft ? 'Draft' : 'Completed').replace('Completed', 'Closed')}</div>
      <div class="tools">${canStart ? `<button type="button" id="pNew">Start ${esc(mName(nextM(last)))}</button>` : ''}<button type="button" id="pWps">Fill WPS file</button><button type="button" id="pSum">Payroll summary PDF</button><button type="button" id="pAll">All payslips PDF</button>
      ${can() ? (draft ? '<button class="pri" type="button" id="pClose">Close month &amp; save to history</button>' : '<button type="button" id="pOpen">Reopen month</button>') : ''}</div></div>
      ${draft ? '<p class="note">Employees with status Active or On Leave are included. For someone on leave, put the salary not paid in "Unpaid leave / other". Typing absent days fills the absence deduction (salary ÷ 30 × days); you can change it.</p>' : ''}
      ${low ? `<p class="palarmbar">⚠ ${low} employee${low > 1 ? 's are' : ' is'} paid less than ${WPS_MIN}% of the MOHRE contract salary in WPS this month (see the "WPS vs MOHRE" column).</p>` : ''}
      <p class="note">WPS vs MOHRE = WPS amount ÷ MOHRE contract salary. The MOHRE salary is copied from the Al Ansari file when you use "Fill WPS file", or typed in the employee record.${noM ? ' ' + noM + ' employee' + (noM > 1 ? 's have' : ' has') + ' no MOHRE salary yet (shown as –).' : ''}</p>
      <div class="hscroll"><table class="ht pay"><thead><tr><th>Employee</th><th class="n">Salary</th>${PK.map(([k, l]) => `<th class="n">${esc(l)}</th>`).join('')}<th class="n">Net AED</th><th class="n">WPS vs MOHRE</th><th>Notes</th><th></th></tr></thead><tbody>
      ${lines.map(l => `<tr data-line="${esc(l.id)}"><td><button class="lnk" type="button" data-emp="${esc(l.id)}">${esc(title(empName(l.id)))}</button><small>${esc(l.job || '')}</small></td>
        <td class="n">${ed ? `<input class="pin" data-k="salary" inputmode="decimal" value="${l.salary ?? ''}" aria-label="Salary">` : money(l.salary)}</td>
        ${PK.map(([k, lab]) => `<td class="n">${ed ? `<input class="pin" data-k="${k}" inputmode="decimal" value="${l[k] ?? ''}" aria-label="${esc(lab)}">` : (L(l, k) ? money(l[k]).replace('.00', k === 'absent' ? '' : '.00') : '–')}</td>`).join('')}
        <td class="n"><b>${money(net(l))}</b></td><td class="n">${pctCell(payM, l)}</td><td dir="auto">${ed ? `<input class="pnote" data-k="notes" value="${esc(l.notes || '')}" aria-label="Notes">` : esc(l.notes || '')}</td><td><button class="sm" type="button" data-slip="${esc(l.id)}">Payslip</button></td></tr>`).join('')}
      <tr class="tot"><td>Total · ${lines.length} lines</td><td class="n">${money(T('salary'))}</td>${PK.map(([k]) => `<td class="n">${k === 'absent' ? whole(T(k)) : money(T(k))}</td>`).join('')}<td class="n">${money(lines.reduce((s, l) => s + net(l), 0))}</td><td class="n">${low ? `<span class="palarm">⚠ ${low}</span>` : ''}</td><td></td><td></td></tr></tbody></table></div>
      ${ed ? `<div class="tools" style="margin-top:10px"><select id="pAddE" aria-label="Add employee to this month"><option value="">Add someone to this month…</option>${empOpts('', emps().filter(e => !p.lines[e.id]))}</select></div>` : ''}</section>`;
    $('pM').onchange = e => { payM = e.target.value; payroll() };
    if ($('pNew')) $('pNew').onclick = () => startMonth(nextM(last));
    $('pWps').onclick = wpsStart;
    $('pSum').onclick = () => pdf('payroll', { m: payM });
    $('pAll').onclick = () => pdf('payslips', { m: payM });
    if ($('pClose')) $('pClose').onclick = async e => { const b = e.target; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to close ' + mName(payM); return } await write('pay/' + payM, d => d.update({ status: 'closed', closedBy: who(), closedAt: Date.now() }), mName(payM) + ' closed and saved in history.', 'Closed payroll ' + mName(payM)) };
    if ($('pOpen')) $('pOpen').onclick = () => write('pay/' + payM, d => d.update({ status: 'draft' }), mName(payM) + ' reopened.', 'Reopened payroll ' + mName(payM));
    $('hrBody').querySelectorAll('[data-slip]').forEach(b => b.onclick = () => pdf('payslip', { id: b.dataset.slip, m: payM }));
    $('hrBody').querySelectorAll('.pin,.pnote').forEach(inp => inp.onchange = () => saveLine(inp));
    if ($('pAddE')) $('pAddE').onchange = e => { const id = e.target.value; if (!id) return; const em = S.emp[id]; write('pay/' + payM, d => d.update({ lines: { ...p.lines, [id]: clean({ job: em.job, salary: em.salary }) }, order: [...(p.order || Object.keys(p.lines)), id] }), title(em.name) + ' added to ' + mName(payM) + '.', 'Added ' + title(em.name) + ' to payroll ' + mName(payM)) };
  }
  async function saveLine(inp) {
    const id = inp.closest('tr').dataset.line, k = inp.dataset.k, p = S.pay[payM], old = p.lines[id] || {}, l = { ...old };
    if (k === 'notes') { const v = inp.value.trim(); if (v) l.notes = v; else delete l.notes }
    else {
      const v = num(inp.value); if (isNaN(v)) { msg('Please type a number.'); inp.focus(); return }
      if (v) l[k] = v; else delete l[k];
      if (k === 'absent' || k === 'salary') { const ad = r2(L(l, 'salary') / 30 * L(l, 'absent')); if (ad) l.absDed = ad; else delete l.absDed }
    }
    const lab = k === 'salary' ? 'Salary' : k === 'notes' ? 'Notes' : (PAYK.find(x => x[0] === k) || [, k])[1];
    if (k === 'notes' ? (old.notes || '') === (l.notes || '') : L(old, k) === L(l, k)) return;
    await write('pay/' + payM, d => d.update({ lines: { ...p.lines, [id]: l } }), 'Saved · ' + title(empName(id)) + ': net ' + money(net(l)) + ' AED',
      'Payroll ' + mName(payM) + ' · ' + title(empName(id)) + ' · ' + lab + ': ' + (k === 'notes' ? (old.notes || '–') + ' → ' + (l.notes || '–') : (k === 'absent' ? (L(old, k) + ' → ' + L(l, k) + ' days') : money(L(old, k)) + ' → ' + money(L(l, k))) + ' (net ' + money(net(old)) + ' → ' + money(net(l)) + ')'));
  }
  async function startMonth(m) {
    if (S.pay[m]) { payM = m; return payroll() }
    const list = emps().filter(e => e.status === 'Active' || e.status === 'On Leave'), lines = {};
    list.forEach(e => { lines[e.id] = clean({ job: e.job, salary: e.salary }) });
    if (await write('pay/' + m, d => d.set({ month: m, status: 'draft', lines, order: list.map(e => e.id), by: who(), at: Date.now() }), mName(m) + ' started with ' + list.length + ' employees.', 'Started payroll ' + mName(m) + ' with ' + list.length + ' employees')) { payM = m; payroll() }
  }

  /* ---------- WPS file (Al Ansari SIF template) ---------- */
  // The person downloads the month's template from the Al Ansari portal and chooses it here.
  // The app fills "Income Variable Component" (net + refund to company, to the nearest dirham),
  // the Salary Variance, its justification and the SCR total, shows everything for review, and
  // gives back the same file. Every other cell stays as Al Ansari gave it.
  const WPSR = ['LEFT COMPANY', 'ON LEAVE', 'O.T', 'ALLOWANCE', 'LOAN DEDUCT', 'WORK ABSENCE'];
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let xl = null, W = null;
  function loadXL() {
    if (window.XLSX && window.XLSPatch) return Promise.resolve();
    const add = src => new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => { sc.remove(); rej(new Error('could not load the Excel tools')) }; document.head.appendChild(sc) });
    if (!xl) xl = Promise.all([window.XLSX ? null : add('vendor/xlsx.core.min.js'), window.XLSPatch ? null : add('xlspatch.js')]).catch(e => { xl = null; throw e });
    return xl;
  }
  const normN = s => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const idKey = s => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');
  function pickFile(cb) { document.querySelectorAll('input.wpsin').forEach(x => x.remove()); const inp = document.createElement('input'); inp.type = 'file'; inp.className = 'wpsin'; inp.hidden = true; inp.accept = '.xls,.xlsx,application/vnd.ms-excel'; inp.onchange = () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) cb(f) }; document.body.appendChild(inp); inp.click() }
  async function readSheet(f) { await loadXL(); const buf = new Uint8Array(await f.arrayBuffer()), wb = window.XLSX.read(buf, { type: 'array', cellNF: true }); return { wb, ws: wb.Sheets[wb.SheetNames[0]], buf } }
  const cv = (ws, a) => ws[a] ? ws[a].v : '';
  function edr(ws) {
    const R = window.XLSX.utils.decode_range(ws['!ref'] || 'A1'), rows = []; let scr = null;
    for (let r = R.s.r + 1; r <= R.e.r + 1; r++) { const t = String(cv(ws, 'A' + r)).trim().toUpperCase(); if (t === 'EDR') rows.push(r); else if (t === 'SCR') scr = r }
    return { rows, scr };
  }
  const wVar = x => r2(x.fixed + x.amt - x.contract);
  function defJust(x, prevW) { if (!wVar(x)) return ''; if (!x.amt) return x.id && x.status !== 'Left' ? 'ON LEAVE' : 'LEFT COMPANY'; const p = (prevW[x.uid] || {}).just || ''; return p === 'ON LEAVE' || p === 'LEFT COMPANY' ? '' : p }
  function wpsStart() {
    pickFile(async f => {
      msg('Reading ' + f.name + '…');
      try { const { wb, ws, buf } = await readSheet(f); wpsBuild(wb, ws, f.name, buf) }
      catch (e) { msg('Could not read this file (' + (e.message || e) + '). Choose the WPS template downloaded from the Al Ansari portal.') }
    });
  }
  function wpsBuild(wb, ws, fname, buf) {
    const { rows, scr } = edr(ws);
    if (!rows.length || !scr) return msg('This file has no EDR and SCR rows. Choose the WPS (SIF) template downloaded from the Al Ansari portal.');
    const ps = /^(\d\d?)-([A-Za-z]{3})-(\d{4})$/.exec(String(cv(ws, 'F' + rows[0])).trim()), mi = ps ? MON3.findIndex(x => x.toUpperCase() === ps[2].toUpperCase()) : -1;
    if (mi < 0) return msg('Could not read the pay month from the file ("Pay Start Date").');
    const m = ps[3] + '-' + pad(mi + 1), p = S.pay[m];
    if (!p) return msg('This file is for ' + mName(m) + ', but there is no payroll for ' + mName(m) + ' in the app yet. Start it in Payroll first.');
    const prevM = months().filter(x => x < m).pop(), prevW = ((S.pay[prevM] || {}).wps || {}).rows || {}, saved = (p.wps || {}).rows || {};
    const byId = {}, byName = {}; emps().forEach(e => { if (idKey(e.mohre)) byId[idKey(e.mohre)] = e.id; byName[normN(e.name)] = e.id });
    const list = rows.map(r => {
      const uid = String(cv(ws, 'B' + r)).trim(), nm = String(cv(ws, 'C' + r)), rout = String(cv(ws, 'D' + r)).trim(), acc = String(cv(ws, 'E' + r)).trim();
      let id = byId[idKey(uid)], how = 'id'; if (!id && byName[normN(nm)]) { id = byName[normN(nm)]; how = 'name' }
      const e = id ? S.emp[id] : null, l = id ? (p.lines || {})[id] : null, app = l ? wpsCalc(l) : 0, sv = saved[uid];
      const notes = [];
      if (!e) notes.push('Not in the app');
      else {
        if (how === 'name') notes.push('ID missing in the app, matched by name');
        if (!l) notes.push(e.status === 'Left' ? 'Left the company' : 'Not in ' + mName(m) + ' payroll');
        if (e.iban && acc && String(e.iban).replace(/\s/g, '') !== acc) notes.push('Account differs from the app');
        if (e.routing && rout && String(e.routing).trim() !== rout) notes.push('Routing code differs from the app');
      }
      if (app < 0) notes.push('Payroll net is below 0');
      return { r, uid, nm, rout, acc, id, how, status: e ? e.status : null, app, amt: sv ? +sv.amt || 0 : Math.max(app, 0), fixed: +cv(ws, 'I' + r) || 0, contract: +cv(ws, 'L' + r) || 0, just: sv ? sv.just || '' : null, notes };
    });
    list.forEach(x => { if (x.just == null) x.just = defJust(x, prevW) });
    const inFile = new Set(list.map(x => x.id).filter(Boolean)), used = new Set(WPSR);
    Object.values(S.pay).forEach(q => Object.values((q.wps || {}).rows || {}).forEach(v => v.just && used.add(v.just)));
    W = { wb, ws, buf, fname, m, scr, list, prevW, reasons: [...used], outside: current().filter(e => !inFile.has(e.id)), ext: /\.xlsx$/i.test(fname) ? 'xlsx' : 'xls', savedAt: (p.wps || {}).at };
    msg(''); wpsView();
    if (can()) { const up = list.filter(x => x.id && x.contract > 0 && +(S.emp[x.id].mohreSal || 0) !== x.contract); up.forEach(x => write('emp/' + x.id, d => d.update({ mohreSal: x.contract }))); if (up.length) log('wps', 'MOHRE contract salary copied from ' + fname + ' for ' + up.length + ' employees: ' + up.map(x => title(x.nm) + ' ' + whole(x.contract)).join(', ')); if (up.length) msg('MOHRE contract salary copied from the file into ' + up.length + ' employee record' + (up.length > 1 ? 's' : '') + '.') }
  }
  function wpsKpis() {
    const L2 = W.list, tot = L2.reduce((s, x) => s + x.fixed + x.amt, 0), need = L2.filter(x => wVar(x) && !x.just).length, chg = L2.filter(x => x.amt !== Math.max(x.app, 0)).length;
    return kpis([['Employees in the file', L2.length, 'EDR count', ''], ['Total salary', money(tot), 'goes into the SCR total', 'AED'], ['Changed by hand', chg, 'differ from the payroll', ''], ['Reasons missing', need, need ? 'variance with no reason' : 'all set', '']]);
  }
  function wpsRow(x, i) {
    const v = wVar(x), e = x.id ? S.emp[x.id] : null, other = e && normN(e.name) !== normN(x.nm) ? title(e.name) : '';
    const flags = [...x.notes, ...(v && !x.just ? ['Choose a reason'] : [])];
    return `<td>${i + 1}</td><td>${esc(title(x.nm))}${other ? `<small>In the app: ${esc(other)}</small>` : ''}</td><td class="n">${money(x.contract)}</td><td class="n">${x.id && (S.pay[W.m].lines || {})[x.id] ? whole(x.app) : '–'}</td>
      <td class="n"><input class="pin" data-w="amt" inputmode="decimal" value="${x.amt}" aria-label="WPS amount for ${esc(title(x.nm))}"></td><td class="n${v < 0 ? ' neg' : ''}">${money(v)}</td>
      <td><input class="pnote" data-w="just" list="wpsR" value="${esc(x.just)}" aria-label="Reason for ${esc(title(x.nm))}"></td><td>${flags.map(f => `<span class="wflag${f === 'Choose a reason' ? ' x' : ''}">${esc(f)}</span>`).join('')}</td>`;
  }
  function wpsView() {
    const { m, list, outside } = W, byName = list.filter(x => x.how === 'name' && x.id);
    head('WPS file · ' + mName(m), 'Al Ansari template: ' + W.fname);
    $('hrBody').innerHTML = `<div id="wK">${wpsKpis()}</div><section class="glass"><div class="hrow"><div class="tools"><button type="button" id="wBack">← Back to payroll</button></div>
      <div class="tools"><button type="button" id="wCopy">Copy reasons from an earlier WPS file</button><button class="pri" type="button" id="wSave">Save filled WPS file</button></div></div>
      <p class="note">WPS amount = net salary, plus any refund to company that was taken off the net as unpaid, to the nearest dirham. You can change any amount or reason before saving; orange rows differ from the payroll. Income Fixed, Days on leave and all other columns stay exactly as in the Al Ansari file. Variance = WPS amount − MOHRE contract salary.${W.savedAt ? ' Amounts and reasons saved earlier for this month are shown.' : ''}</p>
      <div class="hscroll"><table class="ht pay wps"><thead><tr><th>#</th><th>Employee (as in the WPS file)</th><th class="n">MOHRE contract</th><th class="n">From payroll</th><th class="n">WPS amount</th><th class="n">Variance</th><th>Reason (Salary Variance Justification)</th><th>Check</th></tr></thead>
      <tbody>${list.map((x, i) => `<tr data-i="${i}" class="${x.amt !== Math.max(x.app, 0) ? 'chg' : ''}">${wpsRow(x, i)}</tr>`).join('')}</tbody></table></div>
      <datalist id="wpsR">${W.reasons.map(r => `<option value="${esc(r)}">`).join('')}</datalist>
      ${byName.length && can() ? `<label class="wchk"><input type="checkbox" id="wIds" checked> When saving, copy the WPS ID${byName.length > 1 ? 's' : ''} into the employee record (and the account and routing code if empty there): ${byName.map(x => esc(title(x.nm))).join(', ')}</label>` : ''}
      ${outside.length ? `<p class="note"><b>Current staff not in this WPS file</b> (paid outside WPS, so not added): ${outside.map(e => esc(title(e.name))).join(', ')}.</p>` : ''}
      ${can() ? '' : '<p class="note">You have view access: the file can be saved, but amounts and reasons are not remembered for next month.</p>'}</section>`;
    $('wBack').onclick = () => { W = null; payM = m; payroll() };
    $('wSave').onclick = wpsSave;
    $('wCopy').onclick = () => pickFile(async f => {
      try {
        const { ws } = await readSheet(f), { rows } = edr(ws), got = {}; rows.forEach(r => { const j = String(cv(ws, 'N' + r)).trim(); if (j) got[String(cv(ws, 'B' + r)).trim()] = j });
        let n = 0; W.list.forEach(x => { const j = got[x.uid]; if (j && x.amt && wVar(x) && j !== 'ON LEAVE' && j !== 'LEFT COMPANY') { x.just = j; n++ } if (j && !W.reasons.includes(j)) W.reasons.push(j) });
        wpsView(); msg(n ? 'Copied ' + n + ' reasons from ' + f.name + '. Rows paid 0 keep ON LEAVE / LEFT COMPANY. Please check them.' : 'No reasons to copy from ' + f.name + '.');
      } catch (e) { msg('Could not read this file (' + (e.message || e) + ').') }
    });
    $('hrBody').querySelectorAll('[data-w]').forEach(inp => inp.onchange = () => {
      const tr = inp.closest('tr'), x = W.list[+tr.dataset.i];
      if (inp.dataset.w === 'amt') { const v = num(inp.value); if (isNaN(v) || v < 0) { msg('Please type an amount of 0 or more.'); inp.value = x.amt; return } x.amt = r2(v); if (!wVar(x)) x.just = ''; else if (!x.just) x.just = defJust(x, W.prevW) }
      else x.just = inp.value.trim().toUpperCase();
      tr.className = x.amt !== Math.max(x.app, 0) ? 'chg' : ''; tr.innerHTML = wpsRow(x, +tr.dataset.i); $('wK').innerHTML = wpsKpis(); msg('');
      tr.querySelectorAll('[data-w]').forEach(i2 => i2.onchange = inp.onchange);
    });
  }
  function wpsSave() {
    if (!W || !window.XLSX || !window.XLSPatch) return msg('Choose the WPS file again.');
    const { ws, list, scr, m } = W, xlsx = W.ext === 'xlsx'; let tot = 0, out;
    list.forEach(x => { tot += x.fixed + x.amt });
    try {
      if (xlsx) {
        for (const x of list) { ws['J' + x.r] = { t: 'n', v: x.amt, z: '0.00' }; ws['M' + x.r] = { ...(ws['M' + x.r] || {}), t: 'n', v: wVar(x), z: '0.00' }; if (x.just) ws['N' + x.r] = { t: 's', v: x.just }; else delete ws['N' + x.r] }
        ws['H' + scr] = { ...(ws['H' + scr] || {}), t: 'n', v: r2(tot), z: '0.00' };
        out = window.XLSX.write(W.wb, { type: 'array', bookType: 'xlsx' });
      } else {
        // .xls from the portal: change only these cells in Al Ansari's own file; formulas, formats,
        // column widths and everything else stay byte for byte as they were
        const ed = []; for (const x of list) ed.push({ r: x.r - 1, c: 9, n: x.amt }, { r: x.r - 1, c: 12, n: wVar(x) }, { r: x.r - 1, c: 13, s: x.just || '' });
        ed.push({ r: scr - 1, c: 7, n: r2(tot) });
        out = window.XLSPatch.patch(W.buf, ed);
      }
    } catch (e) { return msg('Could not fill the file (' + (e.message || e) + '). Nothing was saved. Please send this message to support.') }
    const [y, mo] = m.split('-'), name = mo + '_Payroll_' + MON3[+mo - 1] + '_' + y + '.' + W.ext;
    const type = xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.ms-excel';
    saveFile(new Blob([out], { type }), name, type);
    if (!can()) return;
    const rows = Object.fromEntries(list.map(x => [x.uid, clean({ amt: x.amt, just: x.just, id: x.id })]));
    const hand = list.filter(x => x.amt !== Math.max(x.app, 0));
    write('pay/' + m, d => d.update({ wps: { rows, total: r2(tot), file: name, by: who(), at: Date.now() } }), null, ['wps', 'Saved WPS file ' + name + ' · ' + list.length + ' employees · total ' + money(tot) + (hand.length ? ' · changed by hand: ' + hand.map(x => title(x.nm) + ' ' + whole(Math.max(x.app, 0)) + ' → ' + whole(x.amt)).join(', ') : '')]);
    if ($('wIds') && $('wIds').checked) list.filter(x => x.how === 'name' && x.id).forEach(x => { const e = S.emp[x.id]; write('emp/' + x.id, d => d.update(clean({ mohre: x.uid, iban: e.iban ? null : x.acc, routing: e.routing ? null : x.rout })), null, ['wps', 'WPS ID copied into the employee record of ' + title(e.name)]); x.how = 'id'; x.notes = x.notes.filter(n => !n.startsWith('ID missing')) });
  }

  /* ---------- leave ---------- */
  let fL = { st: '', ty: '' };
  function leave() {
    const all = Object.entries(S.leave).map(([id, l]) => ({ id, ...l, d: leaveDays(l), s: leaveStatus(l) })).sort((a, b) => String(b.start).localeCompare(a.start));
    const list = all.filter(l => (!fL.st || l.s === fL.st) && (!fL.ty || l.type === fL.ty)), neg = current().filter(e => (leaveBal(e.id) ?? 0) < 0).length;
    head('Leave', all.length + ' leave records · ' + all.filter(l => l.s === 'On Leave').length + ' on leave now');
    $('hrBody').innerHTML = `<section class="glass"><div class="hrow"><div class="tools"><select id="lS" aria-label="Status">${[['', 'All statuses'], ['On Leave', 'On leave now'], ['Planned', 'Planned'], ['Completed', 'Completed']].map(([v, t]) => `<option value="${v}"${v === fL.st ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <select id="lT" aria-label="Type"><option value="">All types</option>${(set0().leaveTypes || []).map(t => `<option${t === fL.ty ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${neg ? `<span class="hst x">${neg} with a negative leave balance</span>` : ''}</div>
      <div class="tools"><button type="button" id="lPdf">Leave report PDF</button>${can() ? '<button class="pri" type="button" id="lAdd">+ Add leave</button>' : ''}</div></div>
      <p class="note">When someone starts leave, set their Status to "On Leave" in Employees, and back to "Active" when they return.</p>
      <div class="hscroll"><table class="ht"><thead><tr><th>Employee</th><th>Type</th><th>Start</th><th>End</th><th class="n">Days</th><th>Back to work</th><th>Status</th><th>Dates confirmed</th><th>Notes</th></tr></thead><tbody>
      ${list.map(l => `<tr><td>${can() ? `<button class="lnk" type="button" data-leave="${esc(l.id)}">${esc(title(empName(l.emp)))}</button>` : esc(title(empName(l.emp)))}</td><td>${esc(l.type || '')}</td><td>${showD(l.start)}</td><td>${showD(l.end)}</td><td class="n">${l.d ?? '–'}</td><td>${showD(l.back)}</td><td>${st(l.s)}</td><td>${esc(l.confirmed || '–')}</td><td dir="auto">${esc(l.notes || '')}</td></tr>`).join('') || '<tr><td colspan="9" class="note">No leave records match.</td></tr>'}</tbody></table></div></section>`;
    $('lS').onchange = e => { fL.st = e.target.value; leave() }; $('lT').onchange = e => { fL.ty = e.target.value; leave() };
    $('lPdf').onclick = () => pdf('leave');
    if ($('lAdd')) $('lAdd').onclick = () => editLeave(null);
    $('hrBody').querySelectorAll('[data-leave]').forEach(b => b.onclick = () => editLeave(b.dataset.leave));
  }
  function editLeave(id) {
    const l = id ? S.leave[id] : { type: 'Annual' };
    dialog({ title: id ? 'Edit leave' : 'Add leave', fields: [['emp', 'Employee', 'select', [['', 'Choose…'], ...emps().map(e => [e.id, title(e.name)])], 1], ['type', 'Leave type', 'select', set0().leaveTypes || ['Annual']], ['start', 'Start date', 'date', null, 1], ['end', 'End date', 'date'], ['back', 'Return to work date', 'date'], ['confirmed', 'Dates confirmed', 'select', ['', 'Yes', 'No']], ['ticket', 'Air ticket given', 'select', ['', 'Yes', 'No']], ['leaveSalary', 'Leave salary paid (AED)', 'number'], ['approvedBy', 'Approved by'], ['notes', 'Notes', 'textarea']], vals: l,
      save: v => { if (v.end && v.start && v.end < v.start) return 'The end date is before the start date.'; return write('leave/' + (id || newId('l')), d => d.set(clean({ ...v, by: who(), at: Date.now() })), id ? 'Leave saved.' : 'Leave added.', (id ? 'Edited leave: ' : 'Added leave: ') + title(empName(v.emp)) + ' · ' + (v.type || '') + ' · ' + showD(v.start) + (v.end ? ' – ' + showD(v.end) : '')) },
      remove: id ? () => write('leave/' + id, d => d.delete(), 'Leave deleted.', 'Deleted leave: ' + title(empName(l.emp)) + ' · ' + (l.type || '') + ' · ' + showD(l.start)) : null });
  }

  /* ---------- advances ---------- */
  function advances() {
    const all = Object.entries(S.adv).map(([id, a]) => ({ id, ...a })).sort((a, b) => String(b.date).localeCompare(a.date));
    const ids = [...new Set(all.map(a => a.emp))], given = ids.reduce((s, i) => s + advGiven(i), 0), rec = ids.reduce((s, i) => s + advRec(i), 0);
    head('Advances, loans & fines', 'Recovered through the monthly payroll ("Advance recovery")');
    $('hrBody').innerHTML = kpis([['Given', money(given), all.length + ' records', 'AED'], ['Recovered', money(rec), 'through payroll', 'AED'], ['Outstanding', money(given - rec), 'still to deduct', 'AED']]) +
      `<section class="glass"><div class="hrow"><h2>Records</h2><div class="tools"><button type="button" id="aPdf">Advances report PDF</button>${can() ? '<button class="pri" type="button" id="aAdd">+ Add advance / loan / fine</button>' : ''}</div></div>
      <div class="hscroll"><table class="ht"><thead><tr><th>Date</th><th>Employee</th><th>Type</th><th class="n">Amount</th><th class="n">Monthly instalment</th><th class="n">Employee balance</th><th>Notes</th></tr></thead><tbody>
      ${all.map(a => `<tr><td>${showD(a.date)}</td><td>${can() ? `<button class="lnk" type="button" data-adv="${esc(a.id)}">${esc(title(empName(a.emp)))}</button>` : esc(title(empName(a.emp)))}</td><td>${esc(a.type || '')}</td><td class="n">${money(a.amount)}</td><td class="n">${a.inst ? money(a.inst) : '–'}</td><td class="n"><b>${money(advBal(a.emp))}</b></td><td dir="auto">${esc(a.notes || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="note">No advances.</td></tr>'}</tbody></table></div>
      <p class="note">Employee balance = all advances given − recovered before the register − "Advance recovery" in every payroll month.</p></section>`;
    $('aPdf').onclick = () => pdf('advances');
    if ($('aAdd')) $('aAdd').onclick = () => editAdv(null);
    $('hrBody').querySelectorAll('[data-adv]').forEach(b => b.onclick = () => editAdv(b.dataset.adv));
  }
  function editAdv(id) {
    const a = id ? S.adv[id] : { date: todayS(), type: (set0().advTypes || ['Salary Advance'])[0] };
    dialog({ title: id ? 'Edit advance' : 'Add advance, loan or fine', fields: [['date', 'Date given', 'date', null, 1], ['emp', 'Employee', 'select', [['', 'Choose…'], ...emps().map(e => [e.id, title(e.name)])], 1], ['type', 'Type', 'select', set0().advTypes || ['Salary Advance']], ['amount', 'Amount (AED)', 'number', null, 1], ['inst', 'Monthly instalment (AED)', 'number'], ['fromMonth', 'Deduct from month (YYYY-MM)'], ['recBefore', 'Recovered before register (AED)', 'number'], ['notes', 'Notes', 'textarea']], vals: a,
      save: v => write('adv/' + (id || newId('a')), d => d.set(clean({ ...v, by: who(), at: Date.now() })), id ? 'Saved.' : 'Advance added. Deduct it each month in Payroll → "Advance recovery".', (id ? 'Edited ' : 'Added ') + (v.type || 'advance') + ': ' + title(empName(v.emp)) + ' · ' + money(v.amount) + ' AED · ' + showD(v.date)),
      remove: id ? () => write('adv/' + id, d => d.delete(), 'Deleted.', 'Deleted ' + (a.type || 'advance') + ': ' + title(empName(a.emp)) + ' · ' + money(a.amount) + ' AED') : null });
  }

  /* ---------- documents ---------- */
  let fD = { all: false, doc: '' };
  const byEmp = list => { const g = new Map(); list.forEach(a => { if (!g.has(a.id)) g.set(a.id, []); g.get(a.id).push(a) }); return [...g.values()] };
  function documents() {
    const n = notice(), list = alerts(fD.all).filter(a => !fD.doc || a.doc === fD.doc);
    head('Documents to renew', `Alerts: passport ${n.passport} days before expiry · Emirates ID and work permit ${n.eid} / ${n.wp} days before`);
    $('hrBody').innerHTML = `<section class="glass"><div class="hrow"><div class="tools"><select id="dD" aria-label="Document"><option value="">All documents</option>${['Passport', 'Residence / Emirates ID', 'Work Permit / Labour Card'].map(d => `<option${d === fD.doc ? ' selected' : ''}>${d}</option>`).join('')}</select>
      <select id="dA" aria-label="Show"><option value="">Expired &amp; due only</option><option value="1"${fD.all ? ' selected' : ''}>All documents</option></select></div><button type="button" id="dPdf">Documents report PDF</button></div>
      <div class="hscroll"><table class="ht"><thead><tr><th>Employee</th><th>Document</th><th>Number</th><th>Expiry</th><th class="n">Days left</th><th>Status</th></tr></thead><tbody>
      ${byEmp(list).map(g => g.map((a, i) => `<tr${i ? ' class="dsub"' : ''}>${i ? '' : `<td rowspan="${g.length}"><button class="lnk" type="button" data-emp="${esc(a.id)}">${esc(title(a.name))}</button></td>`}<td>${esc(a.doc)}</td><td>${esc(a.no || '–')}</td><td>${showD(a.exp)}</td><td class="n">${a.days}</td><td>${st(a.st)}</td></tr>`).join('')).join('') || '<tr><td colspan="6" class="note">Nothing to renew.</td></tr>'}</tbody></table></div>
      <p class="note">Missing expiry dates are not checked. ${current().filter(e => !e.passExp || !e.eidExp || !e.wpExp).length} current employees have at least one expiry date missing.</p></section>`;
    $('dD').onchange = e => { fD.doc = e.target.value; documents() }; $('dA').onchange = e => { fD.all = !!e.target.value; documents() };
    $('dPdf').onclick = () => pdf('documents');
  }

  /* ---------- gratuity ---------- */
  const gS = { id: '', end: '', basic: '' };
  function gCalc() {
    const e = S.emp[gS.id]; if (!e) return null;
    const end = gS.end || todayS(), basic = gS.basic !== '' && !isNaN(num(gS.basic)) ? num(gS.basic) : e.basic;
    if (!e.join || basic == null) return { e, end, basic, missing: !e.join ? 'join date' : 'basic salary' };
    const days = dn(end) - dn(e.join) + 1, years = Math.round(days / 365 * 1000) / 1000, daily = basic / 30, y1 = Math.min(years, 5), y2 = Math.max(years - 5, 0);
    const g1 = daily * 21 * y1, g2 = daily * 30 * y2, cap = basic * 24, total = years < 1 ? 0 : r2(Math.min(g1 + g2, cap));
    return { e, end, basic, days, years, daily, y1, y2, g1, g2, cap, total, adv: advBal(gS.id) };
  }
  function gratuity() {
    if (!gS.id || !S.emp[gS.id]) gS.id = (current()[0] || emps()[0] || {}).id || '';
    head('End-of-service gratuity', 'Pick an employee and the last working day');
    const c = gCalc(), e = c && c.e;
    $('hrBody').innerHTML = `<div class="hrgrid"><section class="glass"><h2>Inputs</h2><div class="hrform">
      <label>Employee<select id="gE">${empOpts(gS.id, emps())}</select></label>
      <label>Last working day<input type="date" id="gD" value="${esc(gS.end || (e && e.lwd) || todayS())}"></label>
      <label>Basic salary override (leave blank to use the master list)<input id="gB" inputmode="decimal" value="${esc(gS.basic)}" placeholder="${e && e.basic != null ? money(e.basic) : ''}"></label></div>
      ${e ? `<p class="note">Join date ${showD(e.join)} · basic salary from master: ${e.basic != null ? money(e.basic) + ' AED' : 'missing'}${e.basicSrc ? ' (' + esc(e.basicSrc) + ')' : ''}</p>` : ''}</section>
      <section class="glass"><h2>Result</h2>${!c ? '<p class="note">No employees.</p>' : c.missing ? `<p class="note">Cannot calculate: the ${c.missing} is missing for this employee.</p>` :
        `<div class="hkv"><span>Daily basic (basic ÷ 30)</span><b>${money(c.daily)} AED</b><span>Service</span><b>${c.days} days · ${c.years} years</b><span>Years at 21 days (first 5)</span><b>${r2(c.y1)}</b><span>Years at 30 days (after 5)</span><b>${r2(c.y2)}</b><span>Gratuity, first 5 years</span><b>${money(c.g1)} AED</b><span>Gratuity, after 5 years</span><b>${money(c.g2)} AED</b><span>Cap (2 years basic)</span><b>${money(c.cap)} AED</b></div>
        <p class="hbig">${money(c.total)} <small>AED total gratuity</small></p>${c.years < 1 ? '<p class="note">Less than 1 year of service: no gratuity.</p>' : ''}
        ${c.adv > 0 ? `<p class="note">Outstanding advance: ${money(c.adv)} AED → after deducting it: <b>${money(c.total - c.adv)} AED</b></p>` : ''}
        <button class="pri" type="button" id="gPdf">Final settlement PDF</button>`}</section></div>
      <p class="note">Same rules as the Excel sheet: basic salary only (not total salary); deduct any outstanding advance or loan from the final settlement; unpaid leave days are not counted as service. Check with MOHRE / legal before paying large settlements.</p>`;
    $('gE').onchange = ev => { gS.id = ev.target.value; gS.basic = ''; gS.end = ''; gratuity() };
    $('gD').onchange = ev => { gS.end = ev.target.value; gratuity() };
    $('gB').onchange = ev => { gS.basic = ev.target.value.trim(); gratuity() };
    if ($('gPdf')) $('gPdf').onclick = () => pdf('settlement');
  }

  /* ---------- reports ---------- */
  function reports() {
    const ms = months(), last = ms[ms.length - 1];
    head('Reports', 'Each report is saved as a PDF (on a phone: share it, save it to Files or print it)');
    const R = [['payroll', 'Monthly payroll summary', 'Every employee\'s salary, additions, deductions and net, with totals.', 1], ['payslips', 'All payslips of a month', 'One page per employee.', 1], ['staff', 'Staff list', 'Current employees by department, job and salary.'], ['documents', 'Documents expiring', 'Expired and due documents.'], ['leave', 'Leave report', 'Who is on leave, leave records and balances.'], ['advances', 'Advances report', 'Given, recovered and outstanding.'], ['settlement', 'Final settlement / gratuity', 'Open the Gratuity tab, pick the employee, then tap "Final settlement PDF".']];
    $('hrBody').innerHTML = `<section class="glass"><div class="tools" style="margin-bottom:12px"><label>Month for payroll reports <select id="rM">${ms.slice().reverse().map(m => `<option value="${m}">${esc(mName(m))}</option>`).join('')}</select></label></div>
      <div class="hreps">${R.map(([k, t, d, m]) => `<div class="hrep"><div><b>${esc(t)}</b><small>${esc(d)}</small></div><button class="${k === 'settlement' ? '' : 'pri'}" type="button" data-rep="${k}"${m && !last ? ' disabled' : ''}>${k === 'settlement' ? 'Open Gratuity' : 'Save PDF'}</button></div>`).join('')}</div></section>`;
    $('hrBody').querySelectorAll('[data-rep]').forEach(b => b.onclick = () => b.dataset.rep === 'settlement' ? go('gratuity') : pdf(b.dataset.rep, { m: $('rM').value }));
  }

  /* ---------- activity ---------- */
  const AREA = { emp: 'Employees', pay: 'Payroll', leave: 'Leave', adv: 'Advances', wps: 'WPS', set: 'Settings' };
  const fA = { q: '', by: '', area: '', all: false };
  const logs = () => Object.entries(S.set).filter(([id, d]) => id.startsWith('log-') && d && d.log).map(([, d]) => d).sort((a, b) => (b.at || 0) - (a.at || 0));
  const ymOf = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) };
  function activity() {
    const all = logs(), ppl = [...new Set(all.map(a => a.by).filter(Boolean))].sort((a, b) => nm(a).localeCompare(nm(b)));
    head('Activity', 'Who changed what in HR');
    $('hrBody').innerHTML = `<section class="glass"><div class="hrow"><div class="tools"><input id="acQ" type="search" placeholder="Search employee or change" aria-label="Search activity" value="${esc(fA.q)}">
      <select id="acBy" aria-label="Changed by"><option value="">Everyone</option>${ppl.map(e => `<option value="${esc(e)}"${e === fA.by ? ' selected' : ''}>${esc(nm(e))}</option>`).join('')}</select>
      <select id="acAr" aria-label="Area"><option value="">All areas</option>${Object.entries(AREA).map(([k, v]) => `<option value="${k}"${k === fA.area ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select id="acM" aria-label="Period"><option value="">This month</option><option value="1"${fA.all ? ' selected' : ''}>All months</option></select></div></div>
      <div id="acL"></div></section>`;
    const list = () => {
      const q = fA.q.toLowerCase(), M = todayS().slice(0, 7), sel = all.filter(a => (fA.all || ymOf(a.at) === M) && (!fA.by || a.by === fA.by) && (!fA.area || a.area === fA.area) && (!q || String(a.text || '').toLowerCase().includes(q))), sh = sel.slice(0, 300);
      $('acL').innerHTML = `<div class="hscroll"><table class="ht act"><thead><tr><th>When</th><th>Who</th><th>Area</th><th>What changed</th></tr></thead><tbody>
        ${sh.map(a => `<tr><td>${esc(new Date(a.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(nm(a.by) || '–')}</td><td><span class="hst o">${esc(AREA[a.area] || a.area || '')}</span></td><td dir="auto">${esc(a.text || '')}</td></tr>`).join('') || `<tr><td colspan="4" class="note">No HR activity ${fA.all ? 'yet' : 'this month'}.</td></tr>`}</tbody></table></div>
        <p class="note">${sel.length} entr${sel.length === 1 ? 'y' : 'ies'}${sel.length > sh.length ? ' (showing the latest ' + sh.length + ')' : ''}. HR activity is recorded from version 32; changes made before that are not listed.</p>`;
    };
    list();
    $('acQ').oninput = e => { fA.q = e.target.value; list() };
    $('acBy').onchange = e => { fA.by = e.target.value; list() };
    $('acAr').onchange = e => { fA.area = e.target.value; list() };
    $('acM').onchange = e => { fA.all = !!e.target.value; list() };
  }

  /* ---------- settings ---------- */
  function settings() {
    const s = set0(), n = notice(), bks = db ? db.listBackups() : [];
    head('HR settings', 'Lists used in the forms, alert days, data file and online copies');
    $('hrBody').innerHTML = `<div class="hrgrid"><section class="glass"><h2>Lists &amp; alerts</h2>${can() ? '' : '<p class="note">View only.</p>'}<form id="sF" class="hrform" novalidate>
      <label class="full">Departments (one per line)<textarea name="depts" rows="5">${esc((s.depts || []).join('\n'))}</textarea></label>
      <label>Leave types (one per line)<textarea name="leaveTypes" rows="6">${esc((s.leaveTypes || []).join('\n'))}</textarea></label>
      <label>Advance types (one per line)<textarea name="advTypes" rows="6">${esc((s.advTypes || []).join('\n'))}</textarea></label>
      <label>Passport alert (days before)<input name="passport" inputmode="numeric" value="${n.passport}"></label>
      <label>Emirates ID alert (days before)<input name="eid" inputmode="numeric" value="${n.eid}"></label>
      <label>Work permit alert (days before)<input name="wp" inputmode="numeric" value="${n.wp}"></label>
      <label>Company name on payslips<input name="company" value="${esc(s.company || '')}"></label>
      ${can() ? '<div class="btns full"><button class="pri" type="submit">Save settings</button></div>' : ''}</form></section>
      <section class="glass"><h2>Data</h2><p class="note">Saved now: ${Object.keys(S.emp).length} employees, ${months().length} payroll months, ${Object.keys(S.leave).length} leave records, ${Object.keys(S.adv).length} advances.</p>
      <div class="tools">${access === 'owner' ? '<button type="button" data-hrload>Load HR data file</button>' : ''}<button type="button" id="sBk">Download HR backup</button></div>
      ${access === 'owner' ? `<h3>Online copies</h3><p class="note">A copy of the HR data is saved online once a day, automatically. The last 14 are kept. Restore puts all HR data back exactly as it was in that copy.</p>
      <div class="members">${bks.map(b => `<div class="mrow"><span>${esc(new Date(b.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}${/before-restore/.test(b.id) ? ' (before restore)' : ''}<small>${b.n.emp || 0} employees · ${b.n.pay || 0} months${b.by ? ' · by ' + esc(nm(b.by)) : ''}</small></span><button type="button" data-hrrs="${esc(b.id)}">Restore</button></div>`).join('') || '<p class="note">No copies yet.</p>'}</div>` : ''}</section></div>`;
    $('sF').onsubmit = e => {
      e.preventDefault(); const f = e.target, lines = k => [...new Set(f.elements[k].value.split('\n').map(x => x.trim()).filter(Boolean))], d = k => Math.max(0, Math.round(num(f.elements[k].value) || 0));
      write('set/main', x => x.set({ ...s, depts: lines('depts'), leaveTypes: lines('leaveTypes'), advTypes: lines('advTypes'), notice: { passport: d('passport'), eid: d('eid'), wp: d('wp') }, company: f.elements.company.value.trim() }), 'Settings saved.', 'Changed HR settings');
    };
    $('sBk').onclick = () => { const blob = new Blob([JSON.stringify(db.exportAll(), null, 1)], { type: 'application/json' }); saveFile(blob, 'homevy-hr-backup-' + todayS() + '.json', 'application/json') };
    $('hrBody').querySelectorAll('[data-hrrs]').forEach(b => b.onclick = async () => {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to restore'; return }
      b.disabled = true; try { const n = await db.restoreBackup(b.dataset.hrrs, who()); msg('HR data restored from that copy (' + n + ' items). The data as it was just before is kept as a copy marked "before restore".') } catch (err) { msg('Restore failed: ' + (err.message || err)) }
    });
  }

  /* ---------- load the data file ---------- */
  function loadFile() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return; let file;
      try { file = PCDB.parseFile(await f.text(), FMT, COLLS) } catch (e) { msg('That is not the HR data file (' + e.message + ')'); return }
      const c = file.collections, k = x => Object.keys(c[x] || {}).length;
      dialog({ title: 'Load HR data file', sub: `This file has ${k('emp')} employees, ${k('pay')} payroll months, ${k('leave')} leave records and ${k('adv')} advances. Anything already saved with the same ID is replaced by the file's version; nothing else is deleted.`, fields: [], ok: 'Load',
        save: async () => { try { const n = await db.importAll(file); msg('Loaded ' + n + ' HR items.'); log('set', 'Loaded HR data file ' + f.name + ' (' + n + ' items)'); setTimeout(dailyCopy, 300); return true } catch (e) { return 'Load failed: ' + (e.message || e) } } });
    };
    inp.click();
  }
  async function saveFile(blob, name, type) {
    const file = new File([blob], name, { type });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); msg('Done.'); return } catch (e) { if (e && e.name === 'AbortError') return }
    }
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    msg('Saved as "' + name + '" in your Downloads.');
  }

  /* ---------- PDF reports ---------- */
  let libs = null, logo = null;
  function loadLibs() {
    if (!libs) { const add = src => new Promise((res, rej) => { if ([...document.scripts].some(s => s.src.endsWith(src))) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(sc) });
      libs = (window.jspdf ? Promise.resolve() : add('vendor/jspdf.umd.min.js')).then(() => window.jspdf.jsPDF.API.autoTable ? null : add('vendor/jspdf.plugin.autotable.min.js')).catch(e => { libs = null; throw e }) }
    if (!logo) fetch('icons/logo-wide.png').then(r => r.blob()).then(b => new Promise(r => { const f = new FileReader(); f.onload = () => { logo = f.result; r() }; f.readAsDataURL(b) })).catch(() => {});
    return libs;
  }
  const pt = s => String(s ?? '').replace(/\u2212/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x00-\xff\u2013\u2014\u2022]/g, '').replace(/\s+/g, ' ').trim();
  function newDoc(t, sub, land) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: land ? 'landscape' : 'portrait', compress: true });
    doc._W = land ? 297 : 210; doc._t = t; header(doc, t, sub); return doc;
  }
  function header(doc, t, sub) {
    const L = 14, R = doc._W - 14, y = 14;
    if (logo) { try { doc.addImage(logo, 'PNG', L, y, 56, 56 * 240 / 1264) } catch {} }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(0); doc.text(pt(t), R, y + 5, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(70); if (sub) doc.text(pt(sub), R, y + 11, { align: 'right' });
    doc.setDrawColor(0); doc.setLineWidth(.8); doc.line(L, y + 15, R, y + 15); doc._y = y + 21; doc.setTextColor(0);
  }
  function table(doc, cols, body, opt = {}) {
    doc.autoTable({ startY: doc._y, margin: { left: 14, right: 14, top: 16 }, head: [cols.map(c => c[0])], body, theme: 'plain',
      styles: { font: 'helvetica', fontSize: opt.fs || 8.5, cellPadding: { top: 1.4, bottom: 1.4, left: 1.4, right: 1.4 }, textColor: 20, lineColor: [225, 225, 225], lineWidth: { bottom: .2 } },
      headStyles: { fontStyle: 'bold', textColor: 0, lineColor: [0, 0, 0], lineWidth: { bottom: .6 } },
      columnStyles: Object.fromEntries(cols.map((c, i) => [i, c[1] ? { halign: 'right' } : {}])),
      didParseCell: d => { if (d.section === 'head' && cols[d.column.index] && cols[d.column.index][1]) d.cell.styles.halign = 'right'; if (d.section === 'body' && opt.tot && d.row.index === body.length - 1) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.lineWidth = { top: .6 }; d.cell.styles.lineColor = [0, 0, 0] } } });
    doc._y = doc.lastAutoTable.finalY + 7;
  }
  function sect(doc, t) { if (doc._y > (doc._W > 250 ? 180 : 268)) { doc.addPage(); doc._y = 16 } doc.setFillColor(255, 242, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); const w = doc.getTextWidth(pt(t)) + 5; doc.rect(14, doc._y - 4.4, w, 6.4, 'F'); doc.text(pt(t), 16.5, doc._y); doc._y += 4 }
  function finish(doc, name) {
    const n = doc.getNumberOfPages(), made = 'Made ' + new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + (who() ? ' by ' + nm(who()) : '') + ' · Homevy Control';
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110); const h = doc.internal.pageSize.getHeight(); doc.text(pt(made), 14, h - 8); doc.text('Page ' + i + ' of ' + n, doc._W - 14, h - 8, { align: 'right' }) }
    return saveFile(doc.output('blob'), name, 'application/pdf');
  }
  function slipPage(doc, id, m) {
    const e = S.emp[id] || {}, l = (S.pay[m].lines || {})[id] || {}, co = set0().company || 'HOMEVY BUILDING CONTRACTING L.L.C.';
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(pt(co), 14, doc._y); doc._y += 7;
    const kv = (rows, x) => { let y = doc._y; rows.forEach(([k, v]) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90); doc.text(pt(k), x, y); doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.text(pt(v), x + 36, y); y += 5.6 }); return y };
    const y1 = kv([['Employee', title(e.name)], ['Employee code', e.code || '-'], ['Designation', l.job || e.job || '-'], ['Department', title(e.dept) || '-']], 14);
    const y2 = kv([['Join date', showD(e.join)], ['Personal no (MOHRE)', e.mohre || '-'], ['Bank / IBAN', e.iban || '-'], ['Month', mName(m)]], 108);
    doc._y = Math.max(y1, y2) + 3;
    const ea = [['Monthly salary', L(l, 'salary')], ['Allowances', L(l, 'allow')], ['Additional', L(l, 'add')], ['Overtime', L(l, 'ot')], ['Other additions', L(l, 'other')]];
    const de = [['Absence (' + (L(l, 'absent') || 0) + ' days)', L(l, 'absDed')], ['Penalties', L(l, 'pen')], ['Deductions', L(l, 'ded')], ['Advance recovery', L(l, 'adv')], ['Unpaid leave / other', L(l, 'unpaid')]];
    const body = ea.map((r, i) => [r[0], money(r[1]), de[i][0], money(de[i][1])]);
    body.push(['Total earnings', money(ea.reduce((s, r) => s + r[1], 0)), 'Total deductions', money(dedTot(l))]);
    table(doc, [['Earnings'], ['AED', 1], ['Deductions'], ['AED', 1]], body, { tot: 1, fs: 9.5 });
    doc.setFillColor(0); doc.rect(14, doc._y - 3, doc._W - 28, 11, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('NET SALARY (AED)', 18, doc._y + 4); doc.text(money(net(l)), doc._W - 18, doc._y + 4, { align: 'right' }); doc.setTextColor(0); doc._y += 16;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(pt('Advance balance (all months to date): ' + money(advBal(id)) + ' AED    ·    Annual leave balance: ' + (leaveBal(id) ?? '-') + ' days'), 14, doc._y); doc._y += 6;
    if (L(l, 'refund')) { doc.text('Refund to company: ' + money(l.refund) + ' AED', 14, doc._y); doc._y += 6 }
    if (pt(l.notes)) { doc.text(pt('Notes: ' + l.notes), 14, doc._y); doc._y += 6 }
    doc._y += 18; doc.text('Employee signature: ____________________', 14, doc._y); doc.text('Accountant / HR: ____________________', 108, doc._y); doc._y += 8; doc.setFontSize(8.5); doc.setTextColor(90); doc.text('Received the above amount in full.', 14, doc._y); doc.setTextColor(0);
  }
  // Like the Payments report: the PDF is made and shared straight from the tap (iPad and iPhone
  // only allow sharing right after a tap). If the PDF tools are not loaded yet, they load first
  // and the person taps once more.
  const libsReady = () => !!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable);
  function pdf(kind, o = {}) {
    if (!libsReady()) {
      msg('Preparing the PDF…');
      const t = setTimeout(() => msg('The PDF tools are taking long to load. Check your internet connection, then tap the button again.'), 15000);
      loadLibs().then(() => { clearTimeout(t); msg('Ready: tap the same button again to save the PDF.') }, () => { clearTimeout(t); msg('Could not load the PDF tools. Check your internet connection and try again.') });
      return;
    }
    msg('');
    try {
      const T = todayS(), m = o.m;
      if (kind === 'payslip') { const d = newDoc('Salary slip', mName(m)); slipPage(d, o.id, m); return finish(d, 'Payslip ' + pt(title(empName(o.id))) + ' ' + mName(m) + '.pdf') }
      if (kind === 'payslips') { const d = newDoc('Salary slip', mName(m)); payLines(m).forEach((l, i) => { if (i) { d.addPage(); header(d, 'Salary slip', mName(m)) } slipPage(d, l.id, m) }); return finish(d, 'Payslips ' + mName(m) + '.pdf') }
      if (kind === 'payroll') {
        const ls = payLines(m), d = newDoc('Monthly payroll', mName(m) + (S.pay[m].status === 'closed' ? '' : ' (draft)') + ' · amounts in AED', 1), Tt = k => ls.reduce((s, l) => s + L(l, k), 0);
        const body = ls.map((l, i) => [i + 1, pt(title(empName(l.id))), pt(l.job || ''), money(l.salary), L(l, 'absent') || '', money(L(l, 'absDed')), money(addTot(l)), money(L(l, 'pen') + L(l, 'ded') + L(l, 'unpaid')), money(L(l, 'adv')), money(net(l))]);
        body.push(['', 'Total · ' + ls.length + ' employees', '', money(Tt('salary')), Tt('absent') || '', money(Tt('absDed')), money(ls.reduce((s, l) => s + addTot(l), 0)), money(Tt('pen') + Tt('ded') + Tt('unpaid')), money(Tt('adv')), money(ls.reduce((s, l) => s + net(l), 0))]);
        table(d, [['#'], ['Employee'], ['Designation'], ['Salary', 1], ['Absent', 1], ['Absence ded.', 1], ['Additions', 1], ['Penalties / ded. / unpaid', 1], ['Advance rec.', 1], ['Net', 1]], body, { tot: 1 });
        return finish(d, 'Payroll ' + mName(m) + '.pdf');
      }
      if (kind === 'staff') {
        const cur = current(), d = newDoc('Staff list', cur.length + ' current employees · ' + showD(T));
        const ds = [...new Set(cur.map(e => e.dept || 'No department'))];
        for (const dp of ds) { const g = cur.filter(e => (e.dept || 'No department') === dp); sect(d, title(dp) + ' (' + g.length + ')'); table(d, [['Name'], ['Code'], ['Designation'], ['Nationality'], ['Status'], ['Joined'], ['Salary', 1]], g.map(e => [pt(title(e.name)), pt(e.code || ''), pt(e.job || ''), pt(title(e.nat)), e.status, showD(e.join), e.salary != null ? money(e.salary) : ''])) }
        return finish(d, 'Staff list ' + T + '.pdf');
      }
      if (kind === 'documents') {
        const al = alerts(), d = newDoc('Documents to renew', al.length + ' expired or due · ' + showD(T));
        table(d, [['Employee'], ['Document'], ['Number'], ['Expiry'], ['Days left', 1], ['Status']], byEmp(al).flatMap(g => g.map((a, i) => [...(i ? [] : [{ content: pt(title(a.name)), rowSpan: g.length, styles: { valign: 'top', fontStyle: 'bold' } }]), a.doc, pt(a.no || ''), showD(a.exp), a.days, a.st])).concat(al.length ? [] : [['Nothing to renew.', '', '', '', '', '']]));
        return finish(d, 'Documents to renew ' + T + '.pdf');
      }
      if (kind === 'leave') {
        const all = Object.values(S.leave).sort((a, b) => String(b.start).localeCompare(a.start)), d = newDoc('Leave report', showD(T));
        const on = all.filter(l => leaveStatus(l) === 'On Leave');
        sect(d, 'On leave now (' + on.length + ')'); table(d, [['Employee'], ['Type'], ['Start'], ['End'], ['Days', 1], ['Back to work']], on.map(l => [pt(title(empName(l.emp))), l.type || '', showD(l.start), showD(l.end), leaveDays(l) ?? '', showD(l.back)]).concat(on.length ? [] : [['Nobody.', '', '', '', '', '']]));
        sect(d, 'Leave balances – current staff'); table(d, [['Employee'], ['Joined'], ['Service (years)', 1], ['Earned', 1], ['Annual taken', 1], ['Balance', 1]], current().map(e => [pt(title(e.name)), showD(e.join), svcYears(e) ?? '', leaveEarned(e) ?? '', annualTaken(e.id), leaveBal(e.id) ?? '']));
        sect(d, 'All leave records (' + all.length + ')'); table(d, [['Employee'], ['Type'], ['Start'], ['End'], ['Days', 1], ['Status'], ['Confirmed']], all.map(l => [pt(title(empName(l.emp))), l.type || '', showD(l.start), showD(l.end), leaveDays(l) ?? '', leaveStatus(l), l.confirmed || '']));
        return finish(d, 'Leave report ' + T + '.pdf');
      }
      if (kind === 'advances') {
        const all = Object.values(S.adv).sort((a, b) => String(b.date).localeCompare(a.date)), ids = [...new Set(all.map(a => a.emp))], d = newDoc('Advances, loans & fines', showD(T) + ' · amounts in AED');
        sect(d, 'By employee'); const rows = ids.map(i => [pt(title(empName(i))), money(advGiven(i)), money(advRec(i)), money(advBal(i))]); rows.push(['Total', money(ids.reduce((s, i) => s + advGiven(i), 0)), money(ids.reduce((s, i) => s + advRec(i), 0)), money(ids.reduce((s, i) => s + advBal(i), 0))]);
        table(d, [['Employee'], ['Given', 1], ['Recovered', 1], ['Outstanding', 1]], rows, { tot: 1 });
        sect(d, 'All records'); table(d, [['Date'], ['Employee'], ['Type'], ['Amount', 1], ['Instalment', 1], ['Notes']], all.map(a => [showD(a.date), pt(title(empName(a.emp))), a.type || '', money(a.amount), a.inst ? money(a.inst) : '', pt(a.notes || '')]));
        return finish(d, 'Advances report ' + T + '.pdf');
      }
      if (kind === 'settlement') {
        const c = gCalc(); if (!c || c.missing) { msg('Cannot make the statement: ' + (c ? c.missing + ' missing.' : 'no employee.')); return }
        const e = c.e, d = newDoc('Final settlement – gratuity', title(e.name));
        table(d, [['Item'], ['Value', 1]], [['Employee', pt(title(e.name))], ['Designation', pt(e.job || '')], ['Join date', showD(e.join)], ['Last working day', showD(c.end)], ['Basic salary used (AED)', money(c.basic)], ['Daily basic (basic / 30)', money(c.daily)], ['Service', c.days + ' days (' + c.years + ' years)'], ['Gratuity - first 5 years (21 days a year)', money(c.g1)], ['Gratuity - after 5 years (30 days a year)', money(c.g2)], ['Cap (2 years basic)', money(c.cap)], ['TOTAL GRATUITY (AED)', money(c.total)]], { tot: 1, fs: 10 });
        if (c.adv > 0) table(d, [['Deduction'], ['AED', 1]], [['Outstanding advance / loan', money(c.adv)], ['Gratuity after deducting the advance', money(c.total - c.adv)]], { tot: 1, fs: 10 });
        d.setFont('helvetica', 'normal'); d.setFontSize(8.5); d.setTextColor(80);
        ['Gratuity is based on basic salary, not total salary.', 'Unpaid leave days are not counted as service. Check with MOHRE / legal before paying large settlements.'].forEach(t => { d.text(t, 14, d._y); d._y += 5 });
        d.setTextColor(0); d._y += 16; d.setFontSize(9); d.text('Employee signature: ____________________', 14, d._y); d.text('Approved by: ____________________', 108, d._y);
        return finish(d, 'Final settlement ' + pt(title(e.name)) + '.pdf');
      }
    } catch (e) { msg('Could not make the PDF (' + (e.message || e) + ').') }
  }

  /* ---------- switching between Payments and HR ---------- */
  function go(t) { tab = t; localStorage.setItem('hr_tab', t); draw() }
  // ext: called by the section switch (tq.js), which keeps the buttons and the saved choice itself.
  function setMode(hr, ext) {
    document.body.classList.toggle('hrmode', hr);
    if (!ext) { localStorage.setItem('pc_mod', hr ? 'hr' : 'pay'); document.querySelectorAll('[data-mod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mod === (hr ? 'hr' : 'pay'))) }
    if (hr && access !== 'none') { if (state === 'off') boot(); else draw() }
    scrollTo(0, 0);
  }
  async function boot() {
    state = 'checking'; shell();
    $('hrBody').innerHTML = '<p class="note">Loading HR…</p>';
    const c = PCAuth.conn();
    const { error } = await c.sb.from('pc_hr').select('id').limit(1);
    if (error) {
      state = 'off';
      if (access !== 'owner') { $('hrBody').innerHTML = `<section class="glass"><p class="note">HR is not available yet (${esc(error.message)}). Ask the owner to switch it on.</p></section>`; return }
      return setupCard(error.message);
    }
    loadLibs().catch(() => {});
    setInterval(() => { const el = $('hrSync'); if (el && db && document.body.classList.contains('hrmode')) PCAuth.syncText(db.status(), el) }, 2000);
    db = PCDB.make(c.sb, c.uid, c.owner, access, { table: 'pc_hr', colls: COLLS, bk: 'set', format: FMT });
    state = 'on';
    let tm = 0; const re = () => { clearTimeout(tm); tm = setTimeout(() => { if (document.body.classList.contains('hrmode') && !$('hrDlg').classList.contains('on')) draw(); typeof PCHome !== 'undefined' && PCHome.refresh() }, 60) };
    for (const k of COLLS) db.collection(k).onSnapshot(s => { S[k] = {}; s.docs.forEach(d => { if (!(k === 'set' && d.id.startsWith('backup-'))) S[k][d.id] = d.data() }); re() }, e => msg('Could not load HR (' + (e.message || e) + ').'));
    (async () => { for (let i = 0; i < 120 && !db.isReady(); i++) await new Promise(r => setTimeout(r, 500)); dailyCopy() })();
  }
  // One online copy of the HR data a day (owner and HR editors), the last 14 kept.
  async function dailyCopy() {
    if (!db || !db.isReady() || ro || !Object.keys(S.emp).length) return;
    if (!db.listBackups().some(b => b.id === 'backup-' + todayS())) { try { await db.saveBackup(who()) } catch {} }
  }
  function setupCard(err) {
    const ref = ((PCAuth.conn().cfg || {}).url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
    const link = ref ? 'https://supabase.com/dashboard/project/' + ref[1] + '/sql/new' : 'https://supabase.com/dashboard';
    head('Switch on HR', 'One time only, about 1 minute. Best done on a computer.');
    $('hrBody').innerHTML = `<section class="glass tsetup"><p class="note">HR keeps salaries and ID details in a separate, protected place. It needs a one-time setup in Supabase, like team access.</p>
      <ol><li><button class="pri" type="button" id="hsCopy">1. Copy the setup code</button></li>
      <li><a class="btnlink" href="${link}" target="_blank" rel="noopener noreferrer">2. Open Supabase</a><span class="note">Sign in if asked. A page with an empty box opens.</span></li>
      <li><span class="note"><b>3.</b> Click in the empty box, paste (Ctrl+V, or Cmd+V on Mac), then click the green <b>Run</b> button. It should say <b>Success</b>.</span></li>
      <li><button type="button" id="hsCheck">4. Come back here and tap: Check again</button></li></ol><p class="note" id="hsMsg"></p><details><summary class="note">Technical detail</summary><p class="note">${esc(err)}</p></details></section>`;
    let sql = ''; fetch('setup-hr.sql', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => { sql = t }).catch(() => {});
    $('hsCopy').onclick = async () => { if (!sql) { try { sql = await (await fetch('setup-hr.sql', { cache: 'no-store' })).text() } catch {} } try { await navigator.clipboard.writeText(sql); $('hsMsg').textContent = 'Setup code copied. Now tap 2. Open Supabase.' } catch { $('hsMsg').textContent = 'Copying was blocked on this device. Please do this step on a computer.' } };
    $('hsCheck').onclick = () => boot();
  }
  function init() {
    access = PCAuth.hrAccess(); ro = !(access === 'owner' || access === 'edit');
    if (access === 'none') return;
    $('hrApp').addEventListener('click', e => {
      const t = e.target.closest('[data-hrtab]'); if (t) return go(t.dataset.hrtab);
      const g = e.target.closest('[data-go-hr]'); if (g) return go(g.dataset.goHr);
      const p = e.target.closest('[data-emp]'); if (p) return profile(p.dataset.emp);
      if (e.target.closest('[data-hrload]')) return loadFile();
    });
    $('hrDlg').addEventListener('click', e => { if (e.target === $('hrDlg')) closeDlg() });
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('hrDlg').classList.contains('on')) closeDlg() });
    if (localStorage.getItem('pc_mod') === 'hr') setMode(true);
  }
  // Exposed for checks.
  const calc = { svcYears, leaveEarned, annualTaken, leaveBal, advGiven, advRec, advBal, gratToDate, net, monthNet, alerts, leaveStatus };
  // For Home and search: load HR in the background (no change of section).
  function ensure() { if (access !== 'none' && state === 'off') boot() }
  const ready = () => state === 'on' && !!db && db.isReady();
  return { init, calc, S, pdf, setMode, ensure, ready, current, docState, emps, title, profile, go, logs, mName };
})();
