/* Home overview page, the top-menu icons, search and the bell (Glass Sage Dark, v46).
   It only reads what Payments (PCPay), HR (PCHR) and Tasks/Quotes (PCTQ) already load. */
const PCHome = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayS = () => ymd(new Date());
  const addD = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)) };
  const days = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 864e5);
  const dueTxt = d => { if (!d) return 'no date'; const n = days(todayS(), d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? (-n) + ' day' + (n < -1 ? 's' : '') + ' late' : 'in ' + n + ' days' };
  const dm = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) : '–';
  const whole = n => Math.round(+n || 0).toLocaleString('en-US');
  const kfmt = n => { const a = Math.abs(+n || 0); return a >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : a >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : whole(n) };
  const P = () => window.PCPay, T = () => typeof PCTQ !== 'undefined' ? PCTQ : null, H = () => typeof PCHR !== 'undefined' ? PCHR : null;
  const nm = e => (e && typeof PCAuth !== 'undefined' && PCAuth.nameOf) ? PCAuth.nameOf(e) : (e || '');
  const ini = s => { const w = String(s || '?').replace(/@.*/, '').trim().split(/[\s._-]+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[1][0] : '')).toUpperCase() };
  const hrOn = () => typeof PCAuth !== 'undefined' && PCAuth.hrAccess && PCAuth.hrAccess() !== 'none';

  const I = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    pay: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    hr: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/>',
    tasks: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
    quotes: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    petty: '<path d="M4 7h15a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    chq: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h4M14 14h3M7 10h10"/>',
    doc: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2M14 10h4M14 13h4"/>',
    act: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/>'
  };
  const ic = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
  const chip = (k, c) => `<span class="hic ${c || ''}">${ic(k)}</span>`;

  /* ---------- what needs attention (Home card and the bell) ---------- */
  function attention() {
    const t = todayS(), out = [], pay = P();
    if (pay) for (const p of pay.S.payees) {
      for (const x of (p.plans || [])) if (!x.done && x.due && x.due <= t) out.push({ k: 'plan', ic: 'pay', c: 'bl', area: 'Payments', d: x.due, title: (p.name || '(no name)') + ' · ' + pay.fmt(x.amount) + ' ' + pay.cur(), sub: 'Planned payment · due ' + dm(x.due) + ' · ' + dueTxt(x.due) + (x.note ? ' · ' + x.note : ''), tag: dueTxt(x.due), pid: p.id, id: x.id, amt: x.amount });
      for (const c of (p.cheques || [])) { const due = c.due || c.date;
        if (c.status === 'Bounced' || (c.status === 'Pending' && due && due <= t)) out.push({ k: 'chq', ic: 'chq', c: 'am', area: 'Cheque', d: c.status === 'Bounced' ? '0000' : due, title: 'Cheque ' + (c.no || '') + (c.status === 'Bounced' ? ' bounced' : ' not cleared') + ' · ' + pay.fmt(c.amount) + ' ' + pay.cur(), sub: (p.name || '') + (c.bank ? ' · ' + c.bank : '') + ' · due ' + dm(due) + (c.status === 'Bounced' ? '' : ' · still counted as due'), tag: c.status === 'Bounced' ? 'Bounced' : dueTxt(due), pid: p.id, id: c.id, st: c.status }) }
    }
    const tq = T();
    if (tq && tq.tasks) {
      for (const k of tq.tasks()) if (k.status !== 'done' && k.due && k.due <= t) out.push({ k: 'task', ic: 'tasks', c: 'ok', area: 'Task', d: k.due, title: k.title || '(no title)', sub: (k.to || 'Not assigned') + ' · ' + dueTxt(k.due), tag: dueTxt(k.due), id: k.id });
      for (const q of tq.quotes()) if (['Draft', 'Submitted', 'Follow-up'].includes(q.status || 'Draft') && q.follow && q.follow <= t) out.push({ k: 'quote', ic: 'quotes', c: 'am', area: 'Quote', d: q.follow, title: 'Follow-up: ' + (q.client || q.no || 'quote'), sub: 'quote ' + (q.no || '–') + ' · ' + dueTxt(q.follow), tag: kfmt(q.amount), id: q.id });
    }
    const hr = H();
    if (hrOn() && hr && hr.ready && hr.ready()) {
      const al = hr.calc.alerts(), ex = al.filter(a => a.st === 'Expired'), rn = al.filter(a => a.st !== 'Expired');
      if (ex.length) out.push({ k: 'hr', ic: 'doc', c: 'rd', area: 'HR', d: '0001', title: ex.length + ' document' + (ex.length > 1 ? 's' : '') + ' expired', sub: [...new Set(ex.map(a => a.doc))].join(' · '), tag: 'Expired' });
      if (rn.length) out.push({ k: 'hr', ic: 'doc', c: 'bl', area: 'HR', d: t, title: rn.length + ' document' + (rn.length > 1 ? 's' : '') + ' to renew soon', sub: [...new Set(rn.map(a => a.doc))].join(' · '), tag: 'Renew soon' });
    }
    return out.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  }
  function openItem(x) {
    if (!x) return;
    if (x.k === 'plan' || x.k === 'chq') return P().openHov(x.pid);
    if (x.k === 'task') return T().editTask(x.id);
    if (x.k === 'quote') return T().editQuote(x.id);
    if (x.k === 'hr') { localStorage.setItem('hr_tab', 'documents'); T().setMode('hr'); H().go && H().go('documents') }
  }

  /* ---------- Home ---------- */
  let items = [];
  function draw() {
    const app = $('homeApp'); if (!app || !document.body.classList.contains('homemode')) return;
    const pay = P(); if (!pay) return;
    const M = pay.curM(), { t, ct } = pay.calc(M), due = t.open + t.chg, pct = due ? Math.round(t.paid / due * 100) : 0;
    const net = ct.got - t.paid, short = t.bal - net, after = short - ct.rem;
    items = attention();
    const top = items[0], rest = items.slice(1, 4);
    const can = pay.canEdit();
    const big = !top ? `<div class="hatt0"><p class="note">Nothing is overdue or due today. 🎉</p></div>` : `<div class="hbig"><div class="hbh">${chip(top.ic, top.c)}<span>${esc(top.area)}</span><span class="htag ${top.k === 'chq' && top.st === 'Bounced' || /late|Expired/.test(top.tag) ? 'rd' : 'am'}">${esc(top.tag)}</span></div>
      <b>${esc(top.title)}</b><small>${esc(top.sub)}</small><div class="hbb">
      ${top.k === 'chq' && can && top.st === 'Pending' ? `<button class="pri" type="button" data-chclr="${esc(top.pid)}|${esc(top.id)}">Mark cleared</button><button type="button" data-hbounce="${esc(top.pid)}|${esc(top.id)}">Bounced</button>` : ''}
      ${top.k === 'plan' && can ? `<button class="pri" type="button" data-pdone="${esc(top.pid)}|${esc(top.id)}">Mark paid</button>` : ''}
      ${top.k === 'task' && T().can && T().can() ? `<button class="pri" type="button" data-htdone="${esc(top.id)}">Mark done</button>` : ''}
      <button class="lnk hopen" type="button" data-hitem="0">Open ›</button></div></div>`;
    app.innerHTML = `<div class="wrap"><div class="hgrid">
      <section class="glass hhero"><span class="hpill">Month <b>${esc(pay.mName(M))}</b></span>
        <div class="hh1"><div><div class="hpct">${pct}%</div><p class="hcap">of total due paid this month · ${esc(whole(t.paid))} of ${esc(whole(due))} ${esc(pay.cur())}</p></div>
        <div class="hmini"><a href="#collections" data-hgo="pay"><span>Collected</span><b>${esc(whole(ct.got))}</b></a><a href="#payees" data-hgo="pay"><span>Shortfall after collections</span><b class="${after > 0 ? 'neg' : ''}">${esc(whole(after))}</b></a></div></div>
        ${week()}</section>
      <section class="glass hatt"><div class="hrow"><h2>${chip('alert')}Needs attention</h2><span class="hpill">Today</span></div>
        <div class="hcount"><b>${items.length}</b><span>${items.length === 1 ? 'item waits' : 'items wait'} for you today</span></div>
        ${big}${rest.map((x, i) => `<button type="button" class="hitem" data-hitem="${i + 1}">${chip(x.ic, x.c)}<span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><em>${esc(x.k === 'quote' ? x.tag : x.area)}</em></button>`).join('')}
        ${items.length > 4 ? `<button type="button" class="lnk" data-hbell>See all ${items.length} ›</button>` : ''}</section>
      </div><div class="hgrid4">${tasksCard()}${quotesCard()}${hrCard()}${actCard()}</div></div>`;
  }
  function week() {
    const pay = P(), tq = T(), t = todayS(), d0 = new Date(); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
    const ds = [...Array(7)].map((_, i) => { const d = new Date(d0); d.setDate(d0.getDate() + i); return ymd(d) });
    const inW = d => d && d >= ds[0] && d <= ds[6];
    const rows = [['Payments', 'planned this week', 'pay', 'bl', []], ['Cheques', 'due dates', 'chq', 'am', []], ['Tasks', 'due this week', 'tasks', 'ok', []]];
    for (const p of pay.S.payees) {
      for (const x of (p.plans || [])) if (inW(x.due)) rows[0][4].push({ d: x.due, a: p.name || '(no name)', b: pay.fmt(x.amount) + ' · ' + (x.done ? 'done' : dueTxt(x.due)), c: x.done ? 'dn' : x.due < t ? 'rd' : 'bl', at: `data-open="${esc(p.id)}"` });
      for (const c of (p.cheques || [])) { const due = c.due || c.date; if (inW(due)) rows[1][4].push({ d: due, a: 'Chq ' + (c.no || ''), b: pay.fmt(c.amount) + ' · ' + (p.name || ''), c: c.status === 'Cleared' ? 'dn' : c.status === 'Bounced' || due < t ? 'rd' : 'am', at: `data-open="${esc(p.id)}"` }) }
    }
    if (tq && tq.tasks) for (const k of tq.tasks()) if (inW(k.due)) rows[2][4].push({ d: k.due, a: k.title || '(no title)', b: (k.to || 'Not assigned') + ' · ' + (k.status === 'done' ? 'done' : dueTxt(k.due)), c: k.status === 'done' ? 'dn' : k.due < t ? 'rd' : 'ok', at: `data-task="${esc(k.id)}"` });
    const dn = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + +d.slice(8);
    const ch = x => `<button type="button" class="wch ${x.c}" ${x.at}><b>${esc(x.a)}</b><small>${esc(x.b)}</small></button>`;
    const grid = `<div class="wk"><span></span>${ds.map(d => `<span class="wd${d === t ? ' on' : ''}">${d === t ? '● ' : ''}${esc(dn(d))}</span>`).join('')}
      ${rows.map(([l, s, k, c, a]) => `<div class="wl">${chip(k, c)}<span><b>${l}</b><small>${s}</small></span></div>${ds.map(d => { const its = a.filter(x => x.d === d); return `<div class="wc">${its.slice(0, 2).map(ch).join('')}${its.length > 2 ? `<small class="wmore">+${its.length - 2} more</small>` : ''}</div>` }).join('')}`).join('')}</div>`;
    const all = rows.flatMap(([l, , k, c, a]) => a.map(x => ({ ...x, l, k, cc: c }))).sort((a, b) => a.d.localeCompare(b.d));
    const list = `<div class="wkl"><h3>This week</h3>${all.map(x => `<div class="wkr">${chip(x.k, x.cc)}<span class="wkd">${esc(dn(x.d))}</span>${ch(x)}</div>`).join('') || '<p class="note">Nothing planned this week.</p>'}</div>`;
    return `<div class="hweek">${all.length ? grid : '<p class="note">No planned payments, cheques or tasks due this week.</p>'}${list}</div>`;
  }
  const bars = (vals, cls) => { const mx = Math.max(1, ...vals); return `<div class="hbars">${vals.map((v, i) => `<i class="${cls ? cls(i) : ''}" style="height:${Math.max(4, v / mx * 100).toFixed(0)}%"></i>`).join('')}</div>` };
  function tasksCard() {
    const tq = T(); if (!tq || !tq.tStats) return '';
    const s = tq.tStats(), done = s.done.length, open = s.open.length, all = done + open, pct = all ? Math.round(done / all * 100) : 0;
    const t = todayS(), m = t.slice(0, 7), nd = +t.slice(8), per = [...Array(nd)].map((_, i) => s.done.filter(x => String(x.doneAt || '').slice(0, 10) === m + '-' + pad(i + 1)).length);
    return `<section class="glass hcard"><div class="hrow"><h2>${chip('tasks')}Tasks done</h2><span class="hpill">This month</span></div>
      <div class="hbn"><b>${pct}%</b><span>of ${all} task${all === 1 ? '' : 's'}<br><small>open + done this month</small></span></div>
      ${bars(per)}<div class="hleg3"><span><i class="ok"></i>Done<b>${done}</b></span><span><i></i>Open<b>${open}</b></span><span><i class="rd"></i>Overdue<b>${s.over.length}</b></span></div>
      <button type="button" class="hgo" data-hmod="tasks">Open Tasks ›</button></section>`;
  }
  function quotesCard() {
    const tq = T(); if (!tq || !tq.qStats) return '';
    const s = tq.qStats(), dec = s.won.length + s.lost.length, wr = dec ? Math.round(s.won.length / dec * 100) + '%' : '–', y = todayS().slice(0, 4);
    const per = [...Array(12)].map((_, i) => s.all.filter(q => String(q.submitted || '').slice(0, 7) === y + '-' + pad(i + 1)).length);
    return `<section class="glass hcard"><div class="hrow"><h2>${chip('quotes')}Quotes</h2><span class="hpill">This year</span></div>
      <div class="hbn"><b>${wr}</b><span>win rate<br><small>${dec ? s.won.length + ' won of ' + dec + ' decided' : 'no decided quotes yet'}</small></span></div>
      ${bars(per, () => 'g')}<div class="hleg3"><span><i></i>Open<b>${kfmt(s.sum(s.open))}</b></span><span title="Won in ${y}"><i class="ok"></i>Won<b>${kfmt(s.sum(s.wonY))}</b></span><span><i class="am"></i>Follow-ups<b>${s.fol.length}</b></span></div>
      <button type="button" class="hgo" data-hmod="quotes">Open Quotes ›</button></section>`;
  }
  function hrCard() {
    if (!hrOn()) return '';
    const hr = H();
    if (!hr || !hr.ready || !hr.ready()) return `<section class="glass hcard"><div class="hrow"><h2>${chip('hr')}HR</h2></div><p class="note">Loading HR…</p></section>`;
    if (!hr.current().length) return `<section class="glass hcard"><div class="hrow"><h2>${chip('hr')}HR</h2></div><p class="note">No HR data yet.</p><button type="button" class="hgo" data-hmod="hr">Open HR ›</button></section>`;
    const cur = hr.current(), ok = cur.filter(e => hr.docState(e.id) === 'a').length, pct = cur.length ? Math.round(ok / cur.length * 100) : 0;
    const al = hr.calc.alerts(), ex = al.filter(a => a.st === 'Expired').length, ms = Object.keys(hr.S.pay).sort(), last = ms[ms.length - 1];
    const C = 2 * Math.PI * 42;
    return `<section class="glass hcard"><div class="hrow"><h2>${chip('hr')}HR</h2><span class="hpill">${cur.length} staff</span></div>
      <div class="hring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="rb"/><circle cx="50" cy="50" r="42" class="rf" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/><text x="50" y="58" text-anchor="middle">${pct}%</text></svg>
      <span><b>Documents valid</b><small>${ok} of ${cur.length} staff</small></span></div>
      <div class="hleg3"><span><i class="ok"></i>Payroll<b>${last ? (hr.S.pay[last].status === 'closed' ? 'Closed' : 'Draft') : '–'}</b><small>${last ? esc(hr.mName(last).replace(/^(\w{3})\w*/, '$1')) : ''}</small></span><span><i class="am"></i>Expiring<b>${al.length - ex}</b></span><span><i class="rd"></i>Expired<b>${ex}</b></span></div>
      <button type="button" class="hgo" data-hmod="hr">Open HR ›</button></section>`;
  }
  function actCard() {
    const pay = P(), tq = T(), hr = H(), K = { paid: 'Paid', update: 'Update', collected: 'Received' }, out = [];
    const name = id => (pay.S.payees.find(p => p.id === id) || pay.S.clients.find(c => c.id === id) || {}).name || '';
    for (const m of pay.S.moves) if (m.at) out.push({ at: +m.at, text: (K[m.kind] || m.kind) + ' ' + name(m.ref) + ' ' + whole(m.amount), by: m.by, area: 'Payments' });
    if (tq && tq.S) for (const l of Object.values(tq.S.log || {})) out.push({ at: +l.at || 0, text: l.text, by: l.by, area: l.area || 'Tasks' });
    if (hrOn() && hr && hr.logs) for (const l of hr.logs()) out.push({ at: +l.at || 0, text: l.text, by: l.by, area: 'HR' });
    out.sort((a, b) => b.at - a.at);
    const t = todayS(), tm = at => { const d = new Date(at); return ymd(d) === t ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) };
    const cls = a => /pay/i.test(a) ? 'ok' : /task/i.test(a) ? 'bl' : /quote/i.test(a) ? 'am' : 'hr';
    return `<section class="glass hcard hact"><div class="hrow"><h2>${chip('act')}Recent activity</h2></div>
      <table class="hat"><thead><tr><th>Time</th><th>Action</th><th>By</th><th>Area</th></tr></thead><tbody>
      ${out.slice(0, 6).map(x => `<tr><td>${esc(tm(x.at))}</td><td title="${esc(x.text)}">${esc(String(x.text || '').slice(0, 120))}</td><td><span class="av" title="${esc(nm(x.by))}">${esc(ini(nm(x.by)))}</span></td><td><span class="htag ${cls(x.area)}">${esc(x.area)}</span></td></tr>`).join('') || '<tr><td colspan="4" class="note">No activity yet.</td></tr>'}</tbody></table></section>`;
  }

  /* ---------- search ---------- */
  let res = [];
  function search(q) {
    q = q.trim().toLowerCase(); res = [];
    const box = $('srRes'); if (!q) { box.innerHTML = '<p class="note">Type a payee, client, employee, task, quote or cheque number.</p>'; return }
    const has = (...a) => a.join(' ').toLowerCase().includes(q), add = (g, k, a, b, go) => res.push({ g, k, a, b, go });
    const pay = P(), tq = T(), hr = H();
    for (const p of pay.S.payees) { if (has(p.name, p.desc, p.group)) add('Payees', 'pay', p.name || '(no name)', p.desc || p.group || '', () => pay.openHov(p.id));
      for (const c of (p.cheques || [])) if (has(c.no, c.bank, c.note)) add('Cheques', 'chq', 'Cheque ' + c.no + ' · ' + pay.fmt(c.amount), (p.name || '') + ' · ' + (c.status || ''), () => pay.openHov(p.id)) }
    for (const c of pay.S.clients) if (has(c.name, c.note)) add('Clients', 'pay', c.name || '(no name)', 'Collections', () => { tq.setMode('pay'); location.hash = 'collections' });
    if (hrOn() && hr && hr.ready && hr.ready()) for (const e of hr.emps()) if (has(e.name, e.code, e.job, e.dept)) add('Employees', 'hr', hr.title(e.name), [e.job, e.code, e.status].filter(Boolean).join(' · '), () => { tq.setMode('hr'); hr.profile(e.id) });
    if (tq && tq.tasks) { for (const k of tq.tasks()) if (has(k.title, k.note, k.project, k.to)) add('Tasks', 'tasks', k.title || '(no title)', [k.to, k.due ? 'due ' + dm(k.due) : '', k.status === 'done' ? 'done' : ''].filter(Boolean).join(' · '), () => tq.editTask(k.id));
      for (const x of tq.quotes()) if (has(x.no, x.client, x.project, x.note)) add('Quotes', 'quotes', (x.no || '–') + ' · ' + (x.client || ''), (x.status || 'Draft') + ' · ' + kfmt(x.amount), () => tq.editQuote(x.id)) }
    const gs = [...new Set(res.map(r => r.g))];
    box.innerHTML = gs.map(g => `<h3>${esc(g)}</h3>` + res.map((r, i) => [r, i]).filter(([r]) => r.g === g).slice(0, 8).map(([r, i]) => `<button type="button" class="hitem" data-sr="${i}">${chip(r.k)}<span><b>${esc(r.a)}</b><small>${esc(r.b)}</small></span></button>`).join('')).join('') || '<p class="note">Nothing found.</p>';
  }
  const openSr = () => { $('srOvl').classList.add('on'); const i = $('srQ'); i.value = ''; search(''); setTimeout(() => i.focus(), 30) };
  const closeSr = () => $('srOvl').classList.remove('on');

  /* ---------- bell ---------- */
  function bell() {
    const its = attention(); $('bBell').classList.toggle('dot', its.length > 0); $('bBell').setAttribute('aria-label', its.length ? its.length + ' items need attention' : 'Notifications');
    if ($('bellOvl').classList.contains('on')) $('bellRes').innerHTML = its.map((x, i) => `<button type="button" class="hitem" data-bi="${i}">${chip(x.ic, x.c)}<span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><em>${esc(x.area)}</em></button>`).join('') || '<p class="note">Nothing is overdue or due today.</p>';
    return its;
  }
  let bellItems = [];
  const openBell = () => { $('bellOvl').classList.add('on'); bellItems = bell() };

  /* ---------- wiring ---------- */
  let tm = 0;
  function refresh() { clearTimeout(tm); tm = setTimeout(() => { try { draw(); bell(); acctName() } catch (e) { console.error(e) } }, 80) }
  function acctName() { const b = $('bAcct'); if (!b || typeof PCAuth === 'undefined' || !PCAuth.email || !PCAuth.email()) return; const n = nm(PCAuth.email()); b.textContent = ini(n); b.title = 'Account · ' + n; b.setAttribute('aria-label', 'Account (' + n + ')') }
  function init() {
    document.querySelectorAll('#modSw [data-mod]').forEach(b => { if (!b.querySelector('svg')) b.innerHTML = ic(b.dataset.mod) + '<span>' + b.textContent + '</span>' });
    $('bSearch').innerHTML = ic('search'); $('bBell').innerHTML = ic('bell');
    $('bSearch').onclick = openSr; $('bBell').onclick = openBell;
    $('srQ').addEventListener('input', e => search(e.target.value));
    $('srQ').addEventListener('keydown', e => { if (e.key === 'Enter' && res[0]) { closeSr(); res[0].go() } });
    $('srRes').addEventListener('click', e => { const b = e.target.closest('[data-sr]'); if (b) { closeSr(); res[+b.dataset.sr].go() } });
    $('bellRes').addEventListener('click', e => { const b = e.target.closest('[data-bi]'); if (b) { $('bellOvl').classList.remove('on'); openItem(bellItems[+b.dataset.bi]) } });
    for (const id of ['srOvl', 'bellOvl']) $(id).addEventListener('click', e => { if (e.target === $(id) || e.target.closest('[data-x]')) $(id).classList.remove('on') });
    addEventListener('keydown', e => { if (e.key === 'Escape') { closeSr(); $('bellOvl').classList.remove('on') } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSr() } });
    $('homeApp').addEventListener('click', async e => {
      const b = e.target.closest('button,a'); if (!b) return; const d = b.dataset;
      if (d.hitem) return openItem(items[+d.hitem]);
      if ('hbell' in d) return openBell();
      if (d.hmod) return T().setMode(d.hmod);
      if (d.hgo) { T().setMode('pay'); return }
      if (d.task) return T().editTask(d.task);
      if (d.htdone) { b.disabled = true; return T().setStatus(d.htdone, 'done') }
      if (d.hbounce) { const [pid, cid] = d.hbounce.split('|'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again: bounced'; return } b.disabled = true; return P().chequeStatus(pid, cid, 'Bounced') }
    });
    try { if (hrOn() && H().ensure) H().ensure() } catch (e) { console.error(e) }
    acctName(); refresh(); setInterval(bell, 60000);
  }
  return { init, refresh, draw, attention };
})();
