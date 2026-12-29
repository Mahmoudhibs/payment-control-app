// Tasks and Submitted quotes. Kept with the payments data (settings rows named task-…, quote-…, tqlog-…),
// so they sync, back up and share with the team the same way as payments.
const PCTQ = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = n => String(n).padStart(2, '0');
  const todayS = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) };
  const addD = (s, n) => { const [y, m, d] = s.split('-').map(Number), t = new Date(y, m - 1, d + n); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) };
  const showD = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '–';
  const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const dueTxt = d => { if (!d) return 'no date'; const t = todayS(), n = days(t, d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? (-n) + ' day' + (n < -1 ? 's' : '') + ' late' : 'in ' + n + ' days' };
  const num = v => { const x = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(x) ? x : NaN };
  const money = v => (Math.round((+v || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  let db = null, ctx = null, mode = 'pay', libs = null, logo = null;
  const S = { tasks: {}, quotes: {}, log: {} };
  const tabs = { tasks: localStorage.getItem('tq_ttab') || 'board', quotes: localStorage.getItem('tq_qtab') || 'overview' };
  const f = { tq: '', tp: '', tpr: '', tm: '', qq: '', qs: '', aq: '', aa: '', cal: '' };

  const TST = [['todo', 'To do'], ['doing', 'In progress'], ['wait', 'Waiting'], ['done', 'Done']];
  const TSTN = Object.fromEntries(TST);
  const PRI = ['High', 'Medium', 'Low'];
  const QST = ['Draft', 'Submitted', 'Follow-up', 'Won', 'Lost'];
  const QOPEN = ['Draft', 'Submitted', 'Follow-up'];
  const priCls = p => p === 'High' ? 'hi' : p === 'Low' ? 'lo' : 'md';
  const qCls = s => ({ Draft: 'dr', Submitted: 'lo', 'Follow-up': 'md', Won: 'ok', Lost: 'xx' })[s] || 'dr';

  const can = () => !!(ctx && ctx.canEdit());
  const me = () => ctx ? ctx.nm(ctx.who()) : '';
  let teamEmails = [];
  const sortU = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
  // App users: the owner (Admin), everyone given a name in Account → Team, and every team member.
  const users = () => sortU(['Admin', me(), ...Object.values((ctx && ctx.names()) || {}), ...teamEmails.map(e => ctx.nm(e))]);
  const hrStaff = () => { try { return sortU(Object.values((typeof PCHR !== 'undefined' && PCHR.S && PCHR.S.emp) || {}).filter(e => e && e.name && e.status !== 'Left').map(e => e.name)) } catch { return [] } };
  const others = () => { const u = new Set([...users(), ...hrStaff()].map(x => x.toLowerCase())); return sortU(Object.values(S.tasks).map(t => t.to).filter(x => x && !u.has(x.toLowerCase()))) };
  const people = () => sortU([...users(), ...others(), ...hrStaff()]);
  // The "Assigned to" dropdown: app users, people used before, HR staff, and "Someone else…".
  function whoPick(name, val, ro) {
    const og = (l, a) => a.length ? `<optgroup label="${esc(l)}">${a.map(p => `<option${p === val ? ' selected' : ''}>${esc(p)}</option>`).join('')}</optgroup>` : '';
    const known = people().includes(val) || !val;
    return `<select name="${name}" data-who ${ro ? 'disabled' : ''}><option value=""${!val ? ' selected' : ''}>Not assigned</option>${og('App users', users())}${og('Others (used before)', others())}${og('HR staff', hrStaff())}${!known ? `<option selected>${esc(val)}</option>` : ''}<option value="__new">+ Someone else…</option></select>
      <input name="${name}_new" placeholder="Type the person's name" hidden autocomplete="off">`;
  }
  const whoVal = (F, name) => F.elements[name].value === '__new' ? F.elements[name + '_new'].value.trim() : F.elements[name].value.trim();
  document.addEventListener('change', e => { const s = e.target.closest('select[data-who]'); if (!s) return; const i = s.form.elements[s.name + '_new']; i.hidden = s.value !== '__new'; if (!i.hidden) i.focus() });
  const tasks = () => Object.entries(S.tasks).map(([id, t]) => ({ ...t, id }));
  const quotes = () => Object.entries(S.quotes).map(([id, q]) => ({ ...q, id }));
  const isMine = t => String(t.to || '').trim().toLowerCase() === me().toLowerCase();
  const late = t => t.status !== 'done' && t.due && t.due < todayS();

  /* ---------- saving ---------- */
  async function put(id, data, act) {
    try {
      if (data === null) await db.doc('settings/' + id).delete(); else await db.doc('settings/' + id).set(data);
      if (act) log(act[0], act[1]);
      return true;
    } catch (e) { msg(/permission|denied|not allowed/i.test(String(e.code || e.message)) ? 'You can view only: ask the owner for edit access.' : 'Not saved (' + (e.message || e) + '). Check the connection and try again.'); return false }
  }
  function log(area, text) { const id = 'tqlog-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); db.doc('settings/' + id).set({ tqlog: 1, area, text, by: ctx.who(), at: Date.now() }).catch(() => {}) }
  function waMsg(d) { const m = $('tqMsg'); if (!m) return; m.innerHTML = 'Task “' + esc(d.title) + '” added. <a class="wa sm" href="' + esc(waLink(d)) + '" target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>'; m.hidden = false; clearTimeout(msg.t); msg.t = setTimeout(() => { m.hidden = true }, 15000) }
  function msg(t) { const m = $('tqMsg'); if (!m) return; m.textContent = t; m.hidden = !t; clearTimeout(msg.t); if (t) msg.t = setTimeout(() => { m.hidden = true }, 8000) }

  /* ---------- page frame ---------- */
  const TT = { tasks: [['board', 'Board'], ['mine', 'My tasks'], ['list', 'List'], ['cal', 'Calendar'], ['activity', 'Activity'], ['notify', 'Notifications']],
    quotes: [['overview', 'Overview'], ['all', 'All quotes'], ['follow', 'Follow-ups'], ['reports', 'Reports'], ['activity', 'Activity']] };
  function shell() {
    const tb = TT[mode];
    $('tqApp').innerHTML = `<div class="wrap">
      <nav class="tabbar hrtabs" role="tablist" aria-label="Sections">${tb.map(([k, l]) => `<button type="button" role="tab" data-tqtab="${k}">${l}</button>`).join('')}
      ${can() ? `<button type="button" class="pri tqnew" id="tqNew">${mode === 'tasks' ? '+ New task' : '+ New quote'}</button>` : ''}</nav>
      <p class="syncp" id="tqSync" aria-live="polite"></p><h1 id="tqTitle"></h1>
      <div class="hrmsg" id="tqMsg" role="status" hidden></div><div id="tqBody"></div></div>`;
  }
  function draw() {
    if (mode !== 'tasks' && mode !== 'quotes') return;
    if (!$('tqBody') || $('tqApp').dataset.m !== mode) { shell(); $('tqApp').dataset.m = mode }
    const t = tabs[mode];
    document.querySelectorAll('[data-tqtab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tqtab === t));
    const sy = scrollY;
    if (mode === 'tasks') ({ board: tBoard, mine: tMine, list: tList, cal: tCal, activity: () => activity('Tasks'), notify: tNotify }[t] || tBoard)();
    else ({ overview: qOverview, all: qAll, follow: qFollow, reports: qReports, activity: () => activity('Quotes') }[t] || qOverview)();
    scrollTo(0, sy);
  }
  const strip = items => `<div class="strip hrstrip">${items.map(([l, v, s]) => `<div class="sc"><div class="sh"><span>${esc(l)}</span></div><b>${esc(v)}</b><small>${esc(s || '')}</small></div>`).join('')}</div>`;

  /* ---------- tasks ---------- */
  function tStats() {
    const all = tasks(), open = all.filter(t => t.status !== 'done'), t = todayS(), wk = addD(t, 7), m = t.slice(0, 7);
    const done = all.filter(x => x.status === 'done' && String(x.doneAt || '').slice(0, 7) === m), onTime = done.filter(x => !x.due || String(x.doneAt).slice(0, 10) <= x.due);
    return { all, open, over: open.filter(late), week: open.filter(x => x.due && x.due >= t && x.due <= wk), done, onTime };
  }
  function tFilter(list) {
    const q = f.tq.toLowerCase();
    return list.filter(t => (!f.tp || t.to === f.tp) && (!f.tpr || (t.project || '') === f.tpr) && (!q || [t.title, t.note, t.project, t.to].join(' ').toLowerCase().includes(q)));
  }
  const projects = () => [...new Set(tasks().map(t => t.project).filter(Boolean))].sort();
  const tTools = () => `<div class="tools"><input id="tQ" type="search" placeholder="Search tasks" value="${esc(f.tq)}" aria-label="Search tasks">
    <select id="tP" aria-label="Person"><option value="">All people</option>${people().map(p => `<option${p === f.tp ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>
    <select id="tPr" aria-label="Project"><option value="">All projects</option>${projects().map(p => `<option${p === f.tpr ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div>`;
  function wireTTools(again) {
    const q = $('tQ'); if (!q) return;
    q.oninput = e => { f.tq = e.target.value; const p = e.target.selectionStart; again(); $('tQ').focus(); $('tQ').setSelectionRange(p, p) };
    $('tP').onchange = e => { f.tp = e.target.value; again() };
    $('tPr').onchange = e => { f.tpr = e.target.value; again() };
  }
  function card(t) {
    const ck = t.checklist || [], dn = ck.filter(c => c.done).length;
    return `<div class="tcard${t.status === 'done' ? ' tdone' : ''}" draggable="${can()}" data-task="${esc(t.id)}"><b>${esc(t.title)}</b>
      <div class="tm"><span class="pill ${priCls(t.pri)}">${esc(t.pri || 'Medium')}</span>${t.status === 'done' ? `<span class="pill ok">Done ${esc(showD(String(t.doneAt || '').slice(0, 10)).slice(0, 5))}</span>` : t.due ? `<span class="${late(t) ? 'late' : ''}">Due ${esc(showD(t.due).slice(0, 5))}${late(t) ? ' · ' + esc(dueTxt(t.due)) : ''}</span>` : ''}
      ${t.to ? `<span class="av">${esc(t.to.slice(0, 2))}</span>${esc(t.to)}` : '<span>Not assigned</span>'}</div>
      ${t.project ? `<div class="tm">${esc(t.project)}</div>` : ''}
      ${ck.length ? `<div class="tbar"><i style="width:${Math.round(dn / ck.length * 100)}%"></i></div><div class="tm">Checklist ${dn} of ${ck.length}</div>` : ''}</div>`;
  }
  function tBoard() {
    const s = tStats(); $('tqTitle').textContent = 'Tasks';
    const list = tFilter(s.all), dLimit = addD(todayS(), -30);
    $('tqBody').innerHTML = strip([['Open tasks', s.open.length, 'across ' + new Set(s.open.map(t => t.to || '–')).size + ' people'], ['Overdue', s.over.length, s.over.length ? 'need action' : 'none'], ['Due in 7 days', s.week.length, 'until ' + showD(addD(todayS(), 7))], ['Done this month', s.done.length, s.done.length ? 'on time ' + Math.round(s.onTime.length / s.done.length * 100) + '%' : '–']]) +
      `<section class="glass"><div class="hrow"><h2>Board</h2>${tTools()}</div><div class="tcols">${TST.map(([k, l]) => {
        let cs = list.filter(t => (t.status || 'todo') === k);
        let more = 0; if (k === 'done') { const all = cs.length; cs = cs.filter(t => String(t.doneAt || '').slice(0, 10) >= dLimit); more = all - cs.length }
        cs.sort((a, b) => k === 'done' ? String(b.doneAt).localeCompare(String(a.doneAt)) : (PRI.indexOf(a.pri) - PRI.indexOf(b.pri)) || String(a.due || '9').localeCompare(String(b.due || '9')));
        return `<div class="tcol" data-col="${k}"><h3>${l} <i>${cs.length + more}</i></h3>${cs.map(card).join('') || '<p class="note">Nothing here.</p>'}${more ? `<p class="note">${more} older done task${more > 1 ? 's' : ''}: see List.</p>` : ''}</div>`
      }).join('')}</div><p class="note">${can() ? 'Tap a task to open it. On a computer you can also drag it to another column.' : 'Tap a task to see it.'}</p></section>`;
    wireTTools(tBoard);
  }
  function tMine() {
    $('tqTitle').textContent = 'My tasks';
    const mine = tasks().filter(isMine), open = mine.filter(t => t.status !== 'done'), t = todayS(), wk = addD(t, 7);
    const over = open.filter(late), week = open.filter(x => !late(x) && x.due && x.due <= wk), later = open.filter(x => !late(x) && (!x.due || x.due > wk));
    const row = x => `<div class="trow">${card(x)}${can() ? `<div class="tacts"><button class="sm pri" type="button" data-tdone="${esc(x.id)}">✓ Mark done</button>${x.status === 'todo' ? `<button class="sm" type="button" data-tstart="${esc(x.id)}">Start</button>` : ''}</div>` : ''}</div>`;
    $('tqBody').innerHTML = strip([['My open tasks', open.length, me()], ['Overdue', over.length, over.length ? 'need action' : 'none'], ['Due in 7 days', week.length, ''], ['Done by me this month', mine.filter(x => x.status === 'done' && String(x.doneAt || '').slice(0, 7) === t.slice(0, 7)).length, '']]) +
      `<section class="glass">${!open.length ? `<p class="note">No open tasks for ${esc(me())}. Tasks show here when they are assigned to the name “${esc(me())}”.</p>` : ''}
      ${over.length ? `<h3 class="late">Overdue (${over.length})</h3>` + over.map(row).join('') : ''}${week.length ? `<h3>Due in the next 7 days (${week.length})</h3>` + week.map(row).join('') : ''}${later.length ? `<h3>Later (${later.length})</h3>` + later.map(row).join('') : ''}</section>`;
  }
  function tList() {
    $('tqTitle').textContent = 'All tasks';
    const st = f.tm, list = tFilter(tasks()).filter(t => !st || (st === 'open' ? t.status !== 'done' : st === 'late' ? late(t) : t.status === st))
      .sort((a, b) => (a.status === 'done') - (b.status === 'done') || String(a.due || '9').localeCompare(String(b.due || '9')));
    $('tqBody').innerHTML = `<section class="glass"><div class="hrow"><h2>Tasks</h2>${tTools()}<select id="tS" aria-label="Status"><option value="">All statuses</option><option value="open"${st === 'open' ? ' selected' : ''}>Not done</option><option value="late"${st === 'late' ? ' selected' : ''}>Overdue</option>${TST.map(([k, l]) => `<option value="${k}"${st === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="hscroll"><table class="ht"><thead><tr><th>Task</th><th>Assigned to</th><th>Project</th><th>Priority</th><th>Due</th><th>Status</th><th>Checklist</th></tr></thead><tbody>
      ${list.map(t => { const ck = t.checklist || []; return `<tr><td><button class="lnk" type="button" data-task="${esc(t.id)}">${esc(t.title)}</button>${t.note ? `<small>${esc(t.note)}</small>` : ''}</td><td>${esc(t.to || '–')}</td><td>${esc(t.project || '–')}</td><td><span class="pill ${priCls(t.pri)}">${esc(t.pri || 'Medium')}</span></td><td class="${late(t) ? 'late' : ''}">${esc(showD(t.due))}${late(t) ? '<small>' + esc(dueTxt(t.due)) + '</small>' : ''}</td><td>${esc(TSTN[t.status || 'todo'])}${t.status === 'done' ? '<small>' + esc(showD(String(t.doneAt || '').slice(0, 10))) + '</small>' : ''}</td><td>${ck.length ? ck.filter(c => c.done).length + ' of ' + ck.length : '–'}</td></tr>` }).join('') || '<tr><td colspan="7" class="note">No tasks.</td></tr>'}</tbody></table></div><p class="note">${list.length} shown.</p></section>`;
    wireTTools(tList); $('tS').onchange = e => { f.tm = e.target.value; tList() };
  }
  function tCal() {
    $('tqTitle').textContent = 'Calendar';
    const m = f.cal || todayS().slice(0, 7), [y, mo] = m.split('-').map(Number), first = new Date(y, mo - 1, 1), n = new Date(y, mo, 0).getDate(), lead = (first.getDay() + 6) % 7, t = todayS();
    const list = tFilter(tasks()).filter(x => x.due && x.due.slice(0, 7) === m);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="cday off"></div>');
    for (let d = 1; d <= n; d++) { const ds = m + '-' + pad(d), its = list.filter(x => x.due === ds);
      cells.push(`<div class="cday${ds === t ? ' today' : ''}"><span>${d}</span>${its.map(x => `<button type="button" class="cit ${x.status === 'done' ? 'cdone' : late(x) ? 'clate' : priCls(x.pri)}" data-task="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div>`) }
    const mn = first.toLocaleString('en-GB', { month: 'long', year: 'numeric' }), mv = k => { const d = new Date(y, mo - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1) };
    $('tqBody').innerHTML = `<section class="glass"><div class="hrow"><h2>${esc(mn)}</h2><div class="tools"><button class="sm" type="button" id="cPrev">‹ Previous</button><button class="sm" type="button" id="cNow">This month</button><button class="sm" type="button" id="cNext">Next ›</button></div>${tTools()}</div>
      <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="chd">${d}</div>`).join('')}${cells.join('')}</div><p class="note">Tasks are shown on their due date. Tasks with no due date are in the List.</p></section>`;
    $('cPrev').onclick = () => { f.cal = mv(-1); tCal() }; $('cNext').onclick = () => { f.cal = mv(1); tCal() }; $('cNow').onclick = () => { f.cal = ''; tCal() };
    wireTTools(tCal);
  }
  function editTask(id, pre) {
    const t = id ? S.tasks[id] : null, ro = !can();
    const ppl = people();
    openDlg(`<h2>${t ? esc(t.title) : 'New task'}</h2>${t ? `<div class="note">Added ${esc(showD(new Date(t.at || 0).toISOString().slice(0, 10)))}${t.by ? ' by ' + esc(ctx.nm(t.by)) : ''}${t.status === 'done' && t.doneBy ? ' · done by ' + esc(ctx.nm(t.doneBy)) : ''}</div>` : ''}
      <form id="tqF" class="hrform" novalidate>
      <label class="full">Task<input name="title" value="${esc(t?.title || pre?.title || '')}" required ${ro ? 'disabled' : ''}></label>
      <label>Assigned to${whoPick('to', t ? t.to || '' : pre?.to ?? me(), ro)}</label>
      <label>Due date<input name="due" type="date" value="${esc(t?.due || pre?.due || '')}" ${ro ? 'disabled' : ''}></label>
      <label>Priority<select name="pri" ${ro ? 'disabled' : ''}>${PRI.map(p => `<option${p === (t?.pri || 'Medium') ? ' selected' : ''}>${p}</option>`).join('')}</select></label>
      <label>Status<select name="status" ${ro ? 'disabled' : ''}>${TST.map(([k, l]) => `<option value="${k}"${k === (t?.status || 'todo') ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="full">Project / site<input name="project" list="tqProj" value="${esc(t?.project || pre?.project || '')}" ${ro ? 'disabled' : ''}><datalist id="tqProj">${projects().map(p => `<option value="${esc(p)}">`).join('')}</datalist></label>
      <label class="full">Note<textarea name="note" rows="3" ${ro ? 'disabled' : ''}>${esc(t?.note || pre?.note || '')}</textarea></label>
      <div class="full"><b class="note">Checklist</b><div id="tqCk"></div>${ro ? '' : '<button class="sm" type="button" id="tqCkAdd">+ Add checklist item</button>'}</div>
      <p class="ferr full" id="tqErr" role="alert"></p>
      ${t ? `<div class="full"><a class="wa" href="${esc(waLink(t))}" target="_blank" rel="noopener noreferrer">Send on WhatsApp</a><small class="note" style="display:block;margin-top:4px">${waNum(t.to) ? 'Opens a chat with ' + esc(t.to) + ' (' + esc(waNum(t.to)) + ') with the task written in. You tap send.' : 'Opens WhatsApp with the task written in. Choose the person, then tap send.'}</small></div>` : ''}
      <div class="btns full">${t && !ro ? '<button type="button" id="tqDel" class="danger">Delete</button>' : ''}<button type="button" data-tqclose>${ro ? 'Close' : 'Cancel'}</button>${ro ? '' : `<button class="pri" type="submit">${t ? 'Save' : 'Add task'}</button>`}</div></form>`);
    let ck = (t?.checklist || []).map(c => ({ ...c }));
    const drawCk = () => { $('tqCk').innerHTML = ck.map((c, i) => `<div class="ckrow"><input type="checkbox" data-ck="${i}"${c.done ? ' checked' : ''} ${ro ? 'disabled' : ''} aria-label="Done"><input data-ckt="${i}" value="${esc(c.x)}" ${ro ? 'disabled' : ''} aria-label="Checklist item">${ro ? '' : `<button class="sm" type="button" data-ckdel="${i}" aria-label="Remove">✕</button>`}</div>`).join('') || '<p class="note">No checklist items.</p>' };
    drawCk();
    const F = $('tqF');
    F.addEventListener('input', e => { const i = e.target.dataset.ckt; if (i != null) ck[+i].x = e.target.value });
    F.addEventListener('change', e => { const i = e.target.dataset.ck; if (i != null) ck[+i].done = e.target.checked });
    F.addEventListener('click', e => { const d = e.target.closest('[data-ckdel]'); if (d) { ck.splice(+d.dataset.ckdel, 1); drawCk() } if (e.target.id === 'tqCkAdd') { ck.push({ x: '', done: false }); drawCk(); const ins = $('tqCk').querySelectorAll('[data-ckt]'); ins[ins.length - 1].focus() } });
    if ($('tqDel')) $('tqDel').onclick = async () => { const b = $('tqDel'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return } if (await put(id, null, ['Tasks', 'Deleted task “' + t.title + '”'])) closeDlg() };
    F.onsubmit = async e => {
      e.preventDefault(); const g = k => F.elements[k].value.trim();
      if (!g('title')) { $('tqErr').textContent = 'Task is required.'; return }
      if (F.elements.to.value === '__new' && !whoVal(F, 'to')) { $('tqErr').textContent = 'Type the name of the person, or choose one from the list.'; return }
      const status = g('status'), d = { ...(t || {}), tq: 'task', title: g('title'), to: whoVal(F, 'to'), due: g('due'), pri: g('pri'), status, project: g('project'), note: g('note'), checklist: ck.filter(c => c.x.trim()).map(c => ({ x: c.x.trim(), done: !!c.done })) };
      if (status === 'done' && t?.status !== 'done') { d.doneAt = new Date().toISOString(); d.doneBy = ctx.who() } else if (status !== 'done') { delete d.doneAt; delete d.doneBy }
      if (!t) { d.by = ctx.who(); d.at = Date.now(); if (pre?.quote) d.quote = pre.quote } else { d.editedBy = ctx.who(); d.editedAt = Date.now() }
      const changes = t ? [['title', 'task'], ['to', 'assigned to'], ['due', 'due'], ['pri', 'priority'], ['status', 'status'], ['project', 'project']].filter(([k]) => String(t[k] || '') !== String(d[k] || '')).map(([k, l]) => l + ': ' + (k === 'status' ? TSTN[t[k] || 'todo'] : k === 'due' ? showD(t[k]) : t[k] || '–') + ' → ' + (k === 'status' ? TSTN[d[k]] : k === 'due' ? showD(d[k]) : d[k] || '–')) : [];
      const nid = id || 'task-' + newId();
      if (await put(nid, d, ['Tasks', t ? 'Changed task “' + d.title + '”' + (changes.length ? ': ' + changes.join(', ') : '') : 'Added task “' + d.title + '”' + (d.to ? ' for ' + d.to : '') + (d.due ? ', due ' + showD(d.due) : '')])) { closeDlg(); taskNotify(t, d); if (!t) waMsg(d) }
    };
  }
  // WhatsApp: a ready-written message about the task. The number comes from the HR employee's Mobile, if there is one.
  function waNum(name) {
    try { const n = String(name || '').trim().toLowerCase(); if (!n || typeof PCHR === 'undefined' || !PCHR.S) return '';
      const e = Object.values(PCHR.S.emp || {}).find(x => x && String(x.name || '').trim().toLowerCase() === n); let d = String((e && e.mobile) || '').replace(/\D/g, '');
      if (!d) return ''; if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '971' + d.slice(1); else if (d.length === 9 && d.startsWith('5')) d = '971' + d;
      return d.length >= 10 ? d : '' } catch { return '' }
  }
  function waText(t) {
    const ck = t.checklist || [], st = t.status || 'todo';
    return [(st === 'done' ? 'Task done' : t.to ? 'Task for ' + t.to : 'Task') + ' – Homevy Control', 'Task: ' + t.title, t.due ? 'Due: ' + showD(t.due) + (st !== 'done' ? ' (' + dueTxt(t.due) + ')' : '') : '', 'Priority: ' + (t.pri || 'Medium'), 'Status: ' + TSTN[st],
      t.project ? 'Project: ' + t.project : '', ck.length ? 'Checklist: ' + ck.filter(c => c.done).length + ' of ' + ck.length + ' done\n' + ck.map(c => (c.done ? '✓ ' : '• ') + c.x).join('\n') : '', t.note ? 'Note: ' + t.note : '', 'From: ' + me()].filter(Boolean).join('\n');
  }
  const waLink = t => 'https://wa.me/' + waNum(t.to) + '?text=' + encodeURIComponent(waText(t));
  async function setStatus(id, status) {
    const t = S.tasks[id]; if (!t || (t.status || 'todo') === status) return;
    const d = { ...t, status, editedBy: ctx.who(), editedAt: Date.now() };
    if (status === 'done') { d.doneAt = new Date().toISOString(); d.doneBy = ctx.who() } else { delete d.doneAt; delete d.doneBy }
    if (await put(id, d, ['Tasks', 'Moved task “' + t.title + '”: ' + TSTN[t.status || 'todo'] + ' → ' + TSTN[status]])) taskNotify(t, d);
  }

  /* ---------- quotes ---------- */
  function qStats() {
    const all = quotes(), open = all.filter(q => QOPEN.includes(q.status || 'Draft')), y = todayS().slice(0, 4), wk = addD(todayS(), 7);
    const won = all.filter(q => q.status === 'Won'), lost = all.filter(q => q.status === 'Lost'), wonY = won.filter(q => String(q.decided || '').slice(0, 4) === y);
    const fol = open.filter(q => q.follow && q.follow <= wk);
    const sum = a => a.reduce((s, q) => s + (+q.amount || 0), 0);
    return { all, open, won, lost, wonY, fol, sum };
  }
  function qRows(list, actions) {
    const t = todayS();
    return `<div class="qwrap"><table class="ht qt"><thead><tr><th>Quote no.</th><th>Client / project</th><th>Submitted<br>Valid until</th><th>Status<br>Follow-up</th><th class="n">Amount</th>${actions ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(q => { const op = QOPEN.includes(q.status || 'Draft'), fl = op && q.follow && q.follow < t, exp = op && q.valid && q.valid < t;
      return `<tr><td class="qno"><button class="lnk" type="button" data-quote="${esc(q.id)}"><b>${esc(q.no || '–')}</b></button></td>
      <td class="qcl">${esc(q.client || '–')}${q.project ? `<small title="${esc(q.project)}">${esc(q.project)}</small>` : ''}</td>
      <td>${esc(showD(q.submitted))}<small class="${exp ? 'late' : ''}">${q.valid ? 'valid ' + esc(showD(q.valid)) + (exp ? ' · expired' : '') : 'no valid-until date'}</small></td>
      <td><span class="pill ${qCls(q.status)}">${esc(q.status || 'Draft')}</span>${op ? (q.follow ? `<small class="${fl ? 'late' : ''}">follow-up ${esc(showD(q.follow))} · ${esc(dueTxt(q.follow))}</small>` : '<small>no follow-up date</small>') : q.decided ? '<small>' + esc(showD(q.decided)) + '</small>' : ''}</td>
      <td class="n">${esc(money(q.amount))}</td>${actions ? `<td>${can() && op ? `<div class="qact"><button class="sm pri" type="button" data-qwon="${esc(q.id)}">Won</button><button class="sm" type="button" data-qlost="${esc(q.id)}">Lost</button></div>` : ''}</td>` : ''}</tr>` }).join('') || `<tr><td colspan="${actions ? 6 : 5}" class="note">No quotes.</td></tr>`}
    ${list.length ? `<tr class="tot"><td colspan="4">Total · ${list.length}</td><td class="n">${esc(money(list.reduce((s, q) => s + (+q.amount || 0), 0)))}</td>${actions ? '<td></td>' : ''}</tr>` : ''}</tbody></table></div>`;
  }
  function qOverview() {
    const s = qStats(), dec = s.won.length + s.lost.length, cu = ctx.cur();
    $('tqTitle').textContent = 'Submitted quotes';
    const open = s.open.sort((a, b) => String(a.follow || '9').localeCompare(String(b.follow || '9')));
    const cnt = Object.fromEntries(QST.map(k => [k, s.all.filter(q => (q.status || 'Draft') === k).length])), mx = Math.max(1, ...Object.values(cnt));
    $('tqBody').innerHTML = strip([['Open quotes value', money(s.sum(s.open)), s.open.length + ' quote' + (s.open.length === 1 ? '' : 's') + ' · ' + cu], ['Won this year', money(s.sum(s.wonY)), s.wonY.length + ' quote' + (s.wonY.length === 1 ? '' : 's') + ' · ' + cu], ['Win rate', dec ? Math.round(s.won.length / dec * 100) + '%' : '–', dec ? s.won.length + ' won of ' + dec + ' decided' : 'no decided quotes yet'], ['Follow-ups due', s.fol.length, 'overdue or in the next 7 days']]) +
      `<div class="qgrid"><section class="glass"><div class="hrow"><h2>Open quotes</h2></div>${qRows(open, true)}</section>
      <div><section class="glass"><div class="hrow"><h2>Pipeline</h2></div><div class="funnel">${QST.map(k => `<div><span>${k}</span><i class="f${qCls(k)}" style="width:${Math.max(4, cnt[k] / mx * 100)}%"></i><b>${cnt[k]}</b></div>`).join('')}</div></section>
      <section class="glass"><div class="hrow"><h2>When a quote is won</h2></div><p class="note">Tap <b>Won</b>. The app then offers to add the client to <b>Payments › Collections</b> with the quote amount as the expected amount, and to add a first task.</p></section></div></div>`;
  }
  function qAll() {
    $('tqTitle').textContent = 'All quotes';
    const q = f.qq.toLowerCase(), list = quotes().filter(x => (!f.qs || (x.status || 'Draft') === f.qs) && (!q || [x.no, x.client, x.project, x.note].join(' ').toLowerCase().includes(q))).sort((a, b) => String(b.submitted || b.at || '').localeCompare(String(a.submitted || a.at || '')));
    $('tqBody').innerHTML = `<section class="glass"><div class="hrow"><h2>Quotes</h2><div class="tools"><input id="qQ" type="search" placeholder="Search client, quote no." value="${esc(f.qq)}" aria-label="Search quotes"><select id="qS" aria-label="Status"><option value="">All statuses</option>${QST.map(k => `<option${k === f.qs ? ' selected' : ''}>${k}</option>`).join('')}</select></div></div>${qRows(list, true)}</section>`;
    $('qQ').oninput = e => { f.qq = e.target.value; const p = e.target.selectionStart; qAll(); $('qQ').focus(); $('qQ').setSelectionRange(p, p) };
    $('qS').onchange = e => { f.qs = e.target.value; qAll() };
  }
  function qFollow() {
    $('tqTitle').textContent = 'Follow-ups';
    const t = todayS(), open = quotes().filter(q => QOPEN.includes(q.status || 'Draft'));
    const over = open.filter(q => q.follow && q.follow < t), soon = open.filter(q => q.follow && q.follow >= t && q.follow <= addD(t, 7)), none = open.filter(q => !q.follow);
    const exp = open.filter(q => q.valid && q.valid < t);
    $('tqBody').innerHTML = `<section class="glass"><h3 class="late">Overdue follow-ups (${over.length})</h3>${qRows(over, true)}<h3>In the next 7 days (${soon.length})</h3>${qRows(soon, true)}
      ${none.length ? `<h3>Open quotes with no follow-up date (${none.length})</h3>${qRows(none, true)}` : ''}${exp.length ? `<h3 class="late">Open quotes past their valid-until date (${exp.length})</h3>${qRows(exp, true)}` : ''}</section>`;
  }
  function qReports() {
    $('tqTitle').textContent = 'Quote reports';
    const y = todayS().slice(0, 4);
    $('tqBody').innerHTML = `<section class="glass"><div class="hrow"><h2>Quotes report (PDF)</h2></div>
      <div class="tools"><label>From<input id="rF" type="date" value="${y}-01-01"></label><label>To<input id="rT" type="date" value="${todayS()}"></label><label>Status<select id="rS"><option value="">All statuses</option>${QST.map(k => `<option>${k}</option>`).join('')}</select></label><button class="pri" type="button" id="rGo">Save PDF</button></div>
      <p class="note">Quotes are picked by submitted date (or the date they were added, if there is no submitted date). The PDF has the totals by status and the list.</p><p class="note" id="rMsg"></p></section>`;
    loadLibs().catch(() => {});
    $('rGo').onclick = () => qPdf($('rF').value, $('rT').value, $('rS').value);
  }
  function editQuote(id) {
    const q = id ? S.quotes[id] : null, ro = !can();
    const fl = [['no', 'Quote number', 1], ['client', 'Client', 1], ['project', 'Project'], ['amount', 'Amount (' + ctx.cur() + ')', 1, 'n'], ['submitted', 'Submitted date', 0, 'date'], ['valid', 'Valid until', 0, 'date'], ['follow', 'Next follow-up', 0, 'date']];
    openDlg(`<h2>${q ? 'Quote ' + esc(q.no) : 'New quote'}</h2>${q ? `<div class="note">Added ${esc(showD(new Date(q.at || 0).toISOString().slice(0, 10)))}${q.by ? ' by ' + esc(ctx.nm(q.by)) : ''}${q.clientId ? ' · added to Collections' : ''}</div>` : ''}
      <form id="tqF" class="hrform" novalidate>${fl.map(([k, l, , ty]) => `<label${k === 'project' ? ' class="full"' : ''}>${esc(l)}<input name="${k}" type="${ty === 'date' ? 'date' : 'text'}"${ty === 'n' ? ' inputmode="decimal"' : ''} value="${esc(q ? (k === 'amount' ? q[k] ?? '' : q[k] || '') : k === 'submitted' ? todayS() : '')}" ${ro ? 'disabled' : ''}${k === 'client' ? ' list="tqCl"' : ''}></label>`).join('')}
      <datalist id="tqCl">${[...new Set(quotes().map(x => x.client).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <label>Status<select name="status" ${ro ? 'disabled' : ''}>${QST.map(k => `<option${k === (q?.status || 'Submitted') ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="full">Note<textarea name="note" rows="3" ${ro ? 'disabled' : ''}>${esc(q?.note || '')}</textarea></label>
      <p class="ferr full" id="tqErr" role="alert"></p>
      <div class="btns full">${q && !ro ? '<button type="button" id="tqDel" class="danger">Delete</button>' : ''}<button type="button" data-tqclose>${ro ? 'Close' : 'Cancel'}</button>${ro ? '' : `<button class="pri" type="submit">${q ? 'Save' : 'Add quote'}</button>`}</div></form>`);
    if ($('tqDel')) $('tqDel').onclick = async () => { const b = $('tqDel'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return } if (await put(id, null, ['Quotes', 'Deleted quote ' + q.no + ' (' + q.client + ')'])) closeDlg() };
    const F = $('tqF');
    F.onsubmit = async e => {
      e.preventDefault(); const g = k => F.elements[k].value.trim(), err = $('tqErr');
      for (const [k, l, req, ty] of fl) { if (req && !g(k)) { err.textContent = l + ' is required.'; return } if (ty === 'n' && g(k) && isNaN(num(g(k)))) { err.textContent = l + ' must be a number.'; return } }
      const dup = quotes().find(x => x.id !== id && String(x.no).trim().toLowerCase() === g('no').toLowerCase());
      if (dup && !confirm('Quote number ' + g('no') + ' is already used (' + dup.client + '). Save anyway?')) return;
      const d = { ...(q || {}), tq: 'quote', no: g('no'), client: g('client'), project: g('project'), amount: num(g('amount')), submitted: g('submitted'), valid: g('valid'), follow: g('follow'), status: g('status'), note: g('note') };
      const wasOpen = !q || QOPEN.includes(q.status);
      if (!QOPEN.includes(d.status) && (wasOpen || q.status !== d.status)) d.decided = todayS(); else if (QOPEN.includes(d.status)) delete d.decided;
      if (!q) { d.by = ctx.who(); d.at = Date.now() } else { d.editedBy = ctx.who(); d.editedAt = Date.now() }
      const ch = q ? [['status', 'status'], ['amount', 'amount'], ['follow', 'follow-up'], ['valid', 'valid until'], ['client', 'client'], ['no', 'number'], ['project', 'project'], ['submitted', 'submitted'], ['note', 'note']].filter(([k]) => String(q[k] ?? '') !== String(d[k] ?? '')).map(([k, l]) => l + ': ' + (k === 'amount' ? money(q[k]) : /follow|valid|submitted/.test(k) ? showD(q[k]) : q[k] || '–') + ' → ' + (k === 'amount' ? money(d[k]) : /follow|valid|submitted/.test(k) ? showD(d[k]) : d[k] || '–')) : [];
      const nid = id || 'quote-' + newId();
      if (await put(nid, d, ['Quotes', q ? 'Changed quote ' + d.no + (ch.length ? ': ' + ch.join(', ') : '') : 'Added quote ' + d.no + ' for ' + d.client + ', ' + money(d.amount) + ' (' + d.status + ')'])) { closeDlg(); if (d.status === 'Won' && (!q || q.status !== 'Won')) wonNext(nid) }
    };
  }
  async function markQ(id, status) {
    const q = S.quotes[id]; if (!q) return;
    const d = { ...q, status, decided: todayS(), editedBy: ctx.who(), editedAt: Date.now() };
    if (await put(id, d, ['Quotes', 'Quote ' + q.no + ' (' + q.client + ') marked ' + status])) { if (status === 'Won') wonNext(id); else msg('Quote ' + q.no + ' marked lost.') }
  }
  function wonNext(id) {
    const q = S.quotes[id] || {};
    openDlg(`<h2>Quote ${esc(q.no)} won</h2><div class="note">${esc(q.client)} · ${esc(money(q.amount))} ${esc(ctx.cur())}</div>
      <form id="tqF" class="hrform" novalidate>
      <label class="full wchk"><input type="checkbox" name="col" ${q.clientId ? 'disabled' : 'checked'}> ${q.clientId ? 'Already added to Payments › Collections' : 'Add to Payments › Collections as a client, expected amount ' + esc(money(q.amount))}</label>
      <label>Expected payment date (Collections)<input type="date" name="due" ${q.clientId ? 'disabled' : ''}></label>
      <label class="full wchk"><input type="checkbox" name="task" checked> Add a first task</label>
      <label class="full">Task<input name="title" value="${esc('Start project: ' + (q.project || q.client || ''))}"></label>
      <label>Assigned to${whoPick('to', me(), false)}</label>
      <label>Due date<input type="date" name="tdue" value="${esc(addD(todayS(), 7))}"></label>
      <p class="ferr full" id="tqErr" role="alert"></p><div class="btns full"><button type="button" data-tqclose>Skip</button><button class="pri" type="submit">Do it</button></div></form>`);
    const F = $('tqF');
    F.onsubmit = async e => {
      e.preventDefault(); const done = [];
      if (F.elements.col.checked && !q.clientId) {
        const cid = await ctx.addClient({ name: q.client + (q.project ? ' – ' + q.project : ''), expected: +q.amount || 0, due: F.elements.due.value, note: 'From quote ' + q.no });
        if (!cid) { $('tqErr').textContent = 'Could not add to Collections. Check the connection and try again.'; return }
        await put(id, { ...S.quotes[id], clientId: cid }, ['Quotes', 'Quote ' + q.no + ' added to Collections']); done.push('added to Collections');
      }
      if (F.elements.task.checked && F.elements.title.value.trim()) {
        const t = { tq: 'task', title: F.elements.title.value.trim(), to: whoVal(F, 'to'), due: F.elements.tdue.value, pri: 'Medium', status: 'todo', project: q.project || q.client || '', note: 'From quote ' + q.no, checklist: [], quote: id, by: ctx.who(), at: Date.now() };
        if (await put('task-' + newId(), t, ['Tasks', 'Added task “' + t.title + '” from quote ' + q.no + (t.to ? ' for ' + t.to : '')])) { done.push('task added'); taskNotify(null, t) };
      }
      closeDlg(); msg('Quote ' + q.no + ' won' + (done.length ? ': ' + done.join(', ') + '.' : '.'));
    };
  }
  async function qPdf(from, to, st) {
    const m = $('rMsg');
    try {
      if (!(window.jspdf && window.jspdf.jsPDF.API.autoTable)) { m.textContent = 'Preparing the PDF…'; await loadLibs(); m.textContent = 'Ready: tap Save PDF again.'; return }
      const list = quotes().filter(q => { const d = q.submitted || new Date(q.at || 0).toISOString().slice(0, 10); return (!from || d >= from) && (!to || d <= to) && (!st || (q.status || 'Draft') === st) }).sort((a, b) => String(a.submitted || '').localeCompare(String(b.submitted || '')));
      const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' }), W = 297;
      if (logo) { try { d.addImage(logo, 'PNG', 14, 12, 60, 60 * 240 / 1264) } catch {} }
      d.setFont('helvetica', 'bold'); d.setFontSize(17); d.text('Quotes report', W - 14, 18, { align: 'right' });
      d.setFont('helvetica', 'normal'); d.setFontSize(10); d.text(pt(showD(from) + ' to ' + showD(to) + (st ? ' · ' + st : '') + ' · amounts in ' + ctx.cur()), W - 14, 24, { align: 'right' });
      d.setLineWidth(.8); d.line(14, 29, W - 14, 29);
      const sums = QST.map(k => { const a = list.filter(q => (q.status || 'Draft') === k); return [k, String(a.length), money(a.reduce((s, q) => s + (+q.amount || 0), 0))] });
      d.autoTable({ startY: 34, margin: { left: 14, right: W - 120 }, head: [['Status', 'Quotes', 'Amount']], body: sums.concat([['Total', String(list.length), money(list.reduce((s, q) => s + (+q.amount || 0), 0))]]), theme: 'plain', styles: { fontSize: 9, cellPadding: 1.6 }, headStyles: { fontStyle: 'bold', lineWidth: { bottom: .5 }, lineColor: 0 }, columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } }, didParseCell: c => { if (c.section === 'body' && c.row.index === sums.length) c.cell.styles.fontStyle = 'bold' } });
      d.autoTable({ startY: d.lastAutoTable.finalY + 8, margin: { left: 14, right: 14 }, head: [['Quote no.', 'Client', 'Project', 'Submitted', 'Valid until', 'Status', 'Follow-up', 'Note', 'Amount']], body: list.map(q => [pt(q.no), pt(q.client), pt(q.project || ''), showD(q.submitted), showD(q.valid), pt(q.status || 'Draft') + (q.decided && !QOPEN.includes(q.status) ? ' ' + showD(q.decided) : ''), QOPEN.includes(q.status) ? showD(q.follow) : '', pt(q.note || ''), money(q.amount)]).concat(list.length ? [] : [['No quotes in this period.', '', '', '', '', '', '', '', '']]), theme: 'plain', styles: { fontSize: 8.5, cellPadding: 1.5, lineColor: [225, 225, 225], lineWidth: { bottom: .2 } }, headStyles: { fontStyle: 'bold', lineWidth: { bottom: .5 }, lineColor: 0 }, columnStyles: { 8: { halign: 'right' } } });
      const n = d.getNumberOfPages(), made = 'Made ' + new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + ' by ' + me() + ' · Homevy Control';
      for (let i = 1; i <= n; i++) { d.setPage(i); d.setFontSize(7.5); d.setTextColor(110); d.text(pt(made), 14, 203); d.text('Page ' + i + ' of ' + n, W - 14, 203, { align: 'right' }) }
      await saveFile(d.output('blob'), 'Quotes report ' + showD(from).replace(/\//g, '-') + ' to ' + showD(to).replace(/\//g, '-') + '.pdf');

    } catch (e) { m.textContent = 'Could not make the PDF (' + (e.message || e) + ').' }
  }
  async function saveFile(blob, name) {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); $('rMsg').textContent = 'Done.'; return } catch (e) { if (e && e.name === 'AbortError') return }
    }
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    $('rMsg').textContent = 'Saved as "' + name + '" in your Downloads.';
  }
  function loadLibs() {
    if (!libs) { const add = src => new Promise((res, rej) => { if ([...document.scripts].some(s => s.src.endsWith(src))) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(sc) });
      libs = (window.jspdf ? Promise.resolve() : add('vendor/jspdf.umd.min.js')).then(() => window.jspdf.jsPDF.API.autoTable ? null : add('vendor/jspdf.plugin.autotable.min.js')).catch(e => { libs = null; throw e }) }
    if (!logo) fetch('icons/logo-wide.png').then(r => r.blob()).then(b => new Promise(r => { const fr = new FileReader(); fr.onload = () => { logo = fr.result; r() }; fr.readAsDataURL(b) })).catch(() => {});
    return libs;
  }
  const pt = s => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x00-\xff\u2013\u2014\u2022]/g, '').replace(/\s+/g, ' ').trim();

  /* ---------- activity ---------- */
  function activity(area) {
    $('tqTitle').textContent = area + ' activity';
    const q = f.aq.toLowerCase(), list = Object.values(S.log).filter(l => l.area === area && (!f.aa || l.by === f.aa) && (!q || String(l.text).toLowerCase().includes(q))).sort((a, b) => b.at - a.at);
    const by = [...new Set(Object.values(S.log).filter(l => l.area === area).map(l => l.by))];
    $('tqBody').innerHTML = `<section class="glass"><div class="hrow"><h2>Who did what</h2><div class="tools"><input id="aQ" type="search" placeholder="Search" value="${esc(f.aq)}" aria-label="Search activity"><select id="aA" aria-label="Person"><option value="">Everyone</option>${by.map(b => `<option value="${esc(b)}"${b === f.aa ? ' selected' : ''}>${esc(ctx.nm(b))}</option>`).join('')}</select></div></div>
      <div class="hscroll"><table class="ht act"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${list.slice(0, 300).map(l => `<tr><td>${esc(new Date(l.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(ctx.nm(l.by))}</td><td dir="auto">${esc(l.text)}</td></tr>`).join('') || '<tr><td colspan="3" class="note">Nothing yet.</td></tr>'}</tbody></table></div><p class="note">${list.length > 300 ? 'Latest 300 shown.' : ''}</p></section>`;
    $('aQ').oninput = e => { f.aq = e.target.value; const p = e.target.selectionStart; activity(area); $('aQ').focus(); $('aQ').setSelectionRange(p, p) };
    $('aA').onchange = e => { f.aa = e.target.value; activity(area) };
  }

  /* ---------- dialog ---------- */
  function openDlg(html) { const o = $('tqDlg'); o.querySelector('.dlg').innerHTML = html; o.classList.add('on'); setTimeout(() => { const x = o.querySelector('input:not([disabled]),select:not([disabled])'); if (x) x.focus() }, 30) }
  function closeDlg() { $('tqDlg').classList.remove('on'); draw(); ovBox() }

  /* ---------- notifications (phone / computer), sent by the pc-push function in Supabase ---------- */
  let ownerEmail = '', pushState = 'unknown', pushKey = '';
  const fnUrl = () => (PCAuth.conn().cfg || {}).url + '/functions/v1/pc-push';
  async function callFn(body) {
    const c = PCAuth.conn(); const { data } = await c.sb.auth.getSession(); const tok = data && data.session && data.session.access_token;
    if (!tok) throw new Error('not signed in');
    const r = await fetch(fnUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, apikey: (c.cfg || {}).key }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || j.message || ('HTTP ' + r.status)); e.status = r.status; throw e } return j;
  }
  // A name on a task → the email of that app user ('' for people outside the app).
  function emailOf(name) {
    const n = String(name || '').trim().toLowerCase(); if (!n) return '';
    if (n.includes('@')) return n;
    const map = (ctx && ctx.names()) || {};
    for (const [em, nm] of Object.entries(map)) if (String(nm).trim().toLowerCase() === n) return em.toLowerCase();
    if (ownerEmail && ctx.nm(ownerEmail).toLowerCase() === n) return ownerEmail;
    for (const em of teamEmails) if (ctx.nm(em).toLowerCase() === n) return em.toLowerCase();
    return '';
  }
  // Tell the assignee and the creator (never the person making the change).
  function taskNotify(old, d) {
    const meE = String(ctx.who() || '').toLowerCase(), actor = me(), due = d.due ? ' · due ' + showD(d.due) : '';
    const send = async (to, title, body) => { to = [...new Set(to.filter(e => e && e !== meE))]; if (!to.length) return;
      if (pushState === 'unknown') await checkServer(); if (pushState !== 'on') return;
      callFn({ action: 'send', owner: PCAuth.conn().owner, to, title, body, tag: 'task-' + (d.title || '').slice(0, 40), url: './?go=tasks' }).catch(() => {}) };
    const toE = emailOf(d.to), creator = String(d.by || '').toLowerCase();
    const assigned = d.to && (!old || String(old.to || '') !== String(d.to || ''));
    if (assigned) send([toE], 'New task for you', d.title + due + ' · from ' + actor);
    const stOld = old ? (old.status || 'todo') : null, stNew = d.status || 'todo';
    if (old && stOld !== stNew) send([assigned ? '' : toE, creator], 'Task ' + TSTN[stNew].toLowerCase() + ': ' + d.title, TSTN[stOld] + ' → ' + TSTN[stNew] + ' · by ' + actor);
  }
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)) };
  async function devSub() { try { const r = await Promise.race([navigator.serviceWorker.ready, new Promise((_, x) => setTimeout(() => x(new Error('no sw')), 4000))]); return await r.pushManager.getSubscription() } catch { return null } }
  async function checkServer() {
    try { const j = await callFn({ action: 'key' }); pushKey = j.key; pushState = 'on' }
    catch (e) { const t = String(e.message || e); pushState = /keys table|relation|pc_push/i.test(t) ? 'nosql' : (e.status === 404 || /fetch|Failed|NetworkError|Load failed|not found/i.test(t)) ? 'nofn' : 'err:' + t }
    return pushState;
  }
  async function pushOn() {
    const m = $('nMsg');
    if (!pushOk()) { m.textContent = 'This browser cannot show notifications.'; return }
    if (isIOS() && !standalone()) { m.textContent = 'On iPhone / iPad: open the app from its Home Screen icon first, then tap this again.'; return }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { m.textContent = 'Notifications are blocked for this app. Allow them in the device or browser settings, then tap again.'; return }
    m.textContent = 'Turning on…';
    if (!pushKey && await checkServer() !== 'on') { m.textContent = 'Notifications are not set up in Supabase yet.'; return }
    try {
      const r = await navigator.serviceWorker.ready; let sub = await r.pushManager.getSubscription();
      if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(pushKey) });
      const c = PCAuth.conn(), j = sub.toJSON();
      const { error } = await c.sb.from('pc_push').upsert({ endpoint: j.endpoint, owner: c.owner, email: String(c.email || '').toLowerCase(), sub: j });
      if (error) throw error;
      localStorage.setItem('tq_push', '1'); log('Tasks', 'Turned on notifications on a device'); await tNotify(); $('nMsg').textContent = 'Notifications are on for this device.';
    } catch (e) { m.textContent = 'Could not turn on notifications (' + (e.message || e) + ').' }
  }
  async function pushOff() {
    const sub = await devSub();
    if (sub) { try { await PCAuth.conn().sb.from('pc_push').delete().eq('endpoint', sub.endpoint) } catch {} try { await sub.unsubscribe() } catch {} }
    localStorage.removeItem('tq_push'); await tNotify(); $('nMsg').textContent = 'Notifications are off for this device.';
  }
  async function pushTest() {
    const m = $('nMsg'); m.textContent = 'Sending…';
    try { const j = await callFn({ action: 'send', owner: PCAuth.conn().owner, to: [String(PCAuth.conn().email || '').toLowerCase()], self: true, title: 'Test notification', body: 'Notifications for Tasks work on this device.', tag: 'test', url: './?go=tasks' });
      m.textContent = j.sent ? 'Sent to ' + j.sent + ' of your devices. It should appear in a few seconds.' : 'No device of yours is turned on yet.' }
    catch (e) { m.textContent = 'Could not send (' + (e.message || e) + ').' }
  }
  async function tNotify() {
    if (tabs.tasks !== 'notify' || mode !== 'tasks') return;
    $('tqTitle').textContent = 'Notifications';
    $('tqBody').innerHTML = '<section class="glass"><p class="note">Checking…</p></section>';
    const st = await checkServer(), sub = pushOk() ? await devSub() : null, on = !!sub && localStorage.getItem('tq_push') === '1';
    if (tabs.tasks !== 'notify' || mode !== 'tasks') return;
    const owner = PCAuth.isOwner();
    const ref = ((PCAuth.conn().cfg || {}).url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/), proj = ref ? 'https://supabase.com/dashboard/project/' + ref[1] : 'https://supabase.com/dashboard';
    const setup = st === 'on' ? '' : owner ? `<section class="glass tsetup"><h2>Switch on notifications (one time, about 3 minutes, on a computer)</h2>
      <p class="note">Phone notifications need a small sending service in your Supabase project. You do this once; then everyone can turn notifications on for their own phone. No keys or passwords are needed.</p>
      <ol><li><button class="pri" type="button" id="nCopySql">1. Copy the setup code</button><a class="btnlink" href="${proj}/sql/new" target="_blank" rel="noopener noreferrer">Open Supabase SQL</a><span class="note">Paste it in the empty box and click the green <b>Run</b>. It should say <b>Success</b>.</span></li>
      <li><button class="pri" type="button" id="nCopyFn">2. Copy the sending service</button><a class="btnlink" href="${proj}/functions" target="_blank" rel="noopener noreferrer">Open Supabase Edge Functions</a><span class="note">Click <b>Deploy a new function</b> → <b>Via Editor</b>. Delete the example code, paste, change the name to <b>pc-push</b> (exactly), then click <b>Deploy function</b>.</span></li>
      <li><button type="button" id="nCheck">3. Come back here and tap: Check again</button></li></ol>
      <p class="note">Status now: ${st === 'nofn' ? 'the sending service (pc-push) is not there yet.' : st === 'nosql' ? 'the setup code (step 1) has not been run yet.' : esc(String(st).replace(/^err:/, 'error: '))}</p></section>`
      : `<section class="glass"><p class="note">Notifications are not switched on yet. Ask the owner (Admin) to open Tasks → Notifications and do the one-time setup.</p></section>`;
    $('tqBody').innerHTML = setup + `<section class="glass"><div class="hrow"><h2>This device</h2></div>
      <p class="note">You get a notification when a task is assigned to you, and when a task you created or that is assigned to you changes status. Not for your own changes. People outside the app (typed names) do not get notifications.</p>
      <p><b>${!pushOk() ? 'This browser cannot show notifications.' : on ? '✓ Notifications are on for this device.' : 'Notifications are off for this device.'}</b></p>
      ${isIOS() && !standalone() ? '<p class="note">On iPhone / iPad, notifications work only when the app is opened from its Home Screen icon (iOS 16.4 or newer).</p>' : ''}
      <div class="tools">${st === 'on' && pushOk() ? (on ? '<button type="button" id="nTest" class="pri">Send me a test</button><button type="button" id="nOff">Turn off on this device</button>' : '<button type="button" id="nOn" class="pri">Turn on notifications on this device</button>') : ''}</div>
      <p class="note" id="nMsg"></p><p class="note">Turn it on once on each phone, iPad and computer you use.</p></section>`;
    const cp = async (file, id, okT) => { try { const t = await (await fetch(file, { cache: 'no-store' })).text(); await navigator.clipboard.writeText(t); $(id).textContent = okT } catch { $(id).textContent = 'Copying was blocked: do this on a computer.' } };
    if ($('nCopySql')) $('nCopySql').onclick = () => cp('setup-push.sql', 'nCopySql', '✓ Copied: now Open Supabase SQL');
    if ($('nCopyFn')) $('nCopyFn').onclick = () => cp('push-function.ts', 'nCopyFn', '✓ Copied: now Open Edge Functions');
    if ($('nCheck')) $('nCheck').onclick = () => { pushKey = ''; tNotify() };
    if ($('nOn')) $('nOn').onclick = pushOn; if ($('nOff')) $('nOff').onclick = pushOff; if ($('nTest')) $('nTest').onclick = pushTest;
  }

  /* ---------- overdue tasks on the Payments overview ---------- */
  function ovBox() {
    const box = $('tkBox'); if (!box) return;
    const over = tasks().filter(late).sort((a, b) => String(a.due).localeCompare(String(b.due)) || PRI.indexOf(a.pri) - PRI.indexOf(b.pri));
    box.hidden = !over.length; if (!over.length) { box.innerHTML = ''; return }
    const show = over.slice(0, 6), more = over.length - show.length;
    box.innerHTML = `<div class="hrow"><h2 id="tkH">Overdue tasks <span class="tkn">${over.length}</span></h2><button class="sm" type="button" data-tkgo>Open Tasks ›</button></div>` +
      show.map(t => `<div class="pl over"><div><button class="name" type="button" data-tkopen="${esc(t.id)}">${esc(t.title)}</button><small>${esc(t.to || 'Not assigned')} · due ${esc(showD(t.due))} · ${esc(dueTxt(t.due))}${t.project ? ' · ' + esc(t.project) : ''}</small></div><span class="pill ${priCls(t.pri)}">${esc(t.pri || 'Medium')}</span>${can() ? `<button class="sm pri" type="button" data-tkdone="${esc(t.id)}">Mark done</button>` : '<span></span>'}</div>`).join('') +
      (more ? `<p class="note" style="margin-top:8px">${more} more overdue: <button class="lnk" type="button" data-tkgo>see them in Tasks</button>.</p>` : '');
  }

  /* ---------- switching sections ---------- */
  function setMode(m) {
    mode = m; localStorage.setItem('pc_mod', m);
    document.body.classList.toggle('tqmode', m === 'tasks' || m === 'quotes');
    if (typeof PCHR !== 'undefined' && PCHR.setMode) PCHR.setMode(m === 'hr', true);
    document.querySelectorAll('[data-mod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mod === m));
    if (m === 'tasks' || m === 'quotes') { $('tqApp').dataset.m = ''; draw(); scrollTo(0, 0) }
  }
  function init(pdb, c) {
    db = pdb; ctx = c;
    (async () => { try { const k = PCAuth.conn(); const { data } = await k.sb.from('pc_members').select('email, owner, owner_email'); teamEmails = (data || []).filter(r => r.owner === k.owner).map(r => r.email).filter(Boolean);
      ownerEmail = PCAuth.isOwner() ? String(k.email || '').toLowerCase() : String(((data || []).find(r => r.owner === k.owner) || {}).owner_email || '').toLowerCase() } catch {} })();
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go === 'tasks') { tabs.tasks = 'board'; setMode('tasks') } });
    const sw = $('modSw'); sw.hidden = false;
    const hrB = sw.querySelector('[data-mod=hr]'); if (hrB) hrB.hidden = PCAuth.hrAccess() === 'none';
    sw.addEventListener('click', e => { const b = e.target.closest('[data-mod]'); if (b) setMode(b.dataset.mod) });
    let tm = 0;
    db.collection('settings').onSnapshot(s => {
      S.tasks = {}; S.quotes = {}; S.log = {};
      s.docs.forEach(d => { const id = d.id, v = d.data(); if (id.startsWith('task-')) S.tasks[id] = v; else if (id.startsWith('quote-')) S.quotes[id] = v; else if (id.startsWith('tqlog-')) S.log[id] = v });
      clearTimeout(tm); tm = setTimeout(() => { ovBox(); if (document.body.classList.contains('tqmode') && !$('tqDlg').classList.contains('on')) draw() }, 60);
    }, () => {});
    setInterval(() => { const el = $('tqSync'); if (el && document.body.classList.contains('tqmode')) PCAuth.syncText(db.status(), el) }, 2000);
    const app = $('tqApp');
    app.addEventListener('click', e => {
      const t = e.target.closest('[data-tqtab]'); if (t) { tabs[mode] = t.dataset.tqtab; localStorage.setItem(mode === 'tasks' ? 'tq_ttab' : 'tq_qtab', tabs[mode]); return draw() }
      if (e.target.closest('#tqNew')) return mode === 'tasks' ? editTask(null) : editQuote(null);
      const b = e.target.closest('button');
      if (b?.dataset.tdone) return setStatus(b.dataset.tdone, 'done');
      if (b?.dataset.tstart) return setStatus(b.dataset.tstart, 'doing');
      if (b?.dataset.qwon) return markQ(b.dataset.qwon, 'Won');
      if (b?.dataset.qlost) { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again'; return } return markQ(b.dataset.qlost, 'Lost') }
      const k = e.target.closest('[data-task]'); if (k) return editTask(k.dataset.task);
      const q = e.target.closest('[data-quote]'); if (q) return editQuote(q.dataset.quote);
    });
    app.addEventListener('dragstart', e => { const c = e.target.closest('[data-task]'); if (c && can()) { e.dataTransfer.setData('text/plain', c.dataset.task); c.classList.add('drag') } });
    app.addEventListener('dragend', e => { const c = e.target.closest('[data-task]'); if (c) c.classList.remove('drag') });
    app.addEventListener('dragover', e => { const col = e.target.closest('[data-col]'); if (col && can()) { e.preventDefault(); col.classList.add('over') } });
    app.addEventListener('dragleave', e => { const col = e.target.closest('[data-col]'); if (col) col.classList.remove('over') });
    app.addEventListener('drop', e => { const col = e.target.closest('[data-col]'); if (!col) return; e.preventDefault(); col.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (id) setStatus(id, col.dataset.col) });
    const kb = $('tkBox');
    if (kb) kb.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tkdone) { b.disabled = true; setStatus(b.dataset.tkdone, 'done').then(ovBox); return }
      if (b.dataset.tkopen) return editTask(b.dataset.tkopen);
      if ('tkgo' in b.dataset) { tabs.tasks = 'list'; f.tm = 'late'; setMode('tasks') } });
    const o = $('tqDlg');
    o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-tqclose]')) closeDlg() });
    addEventListener('keydown', e => { if (e.key === 'Escape' && o.classList.contains('on')) closeDlg() });
    if (/[?&]go=tasks/.test(location.search)) { localStorage.setItem('pc_mod', 'tasks'); tabs.tasks = 'board'; history.replaceState(null, '', location.pathname + location.hash) }
    const saved = localStorage.getItem('pc_mod');
    if (saved === 'tasks' || saved === 'quotes') setMode(saved);
  }
  // For the Payments overview: open tasks that are overdue or due soon, and follow-ups.
  return { init, setMode, S, tStats, qStats };
})();
