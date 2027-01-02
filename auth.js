/* Homevy Control – connection, sign-in, workspaces (own data or shared with you) and the Account screen. */
const PCAuth = (() => {
  const $ = id => document.getElementById(id);
  const CFG_KEY = 'pc_cfg', WS_KEY = 'pc_ws', APP_VER = '49';
  const valid = c => c && typeof c.url === 'string' && /^https:\/\/[^\s/]+\/?$/.test(c.url) && typeof c.key === 'string' && c.key.trim().length > 20;
  let sb = null, cfg = null, db = null, me = null, myEmail = '', shares = [], ws = null, teamReady = false;
  const appLink = () => location.origin + location.pathname;
  // People's names (saved by the owner in Account → Team, stored with the data's settings).
  // The owner of the data is "Admin" unless given another name.
  let names = {};
  const setNames = n => { names = n && typeof n === 'object' ? n : {} };
  const dataOwnerEmail = () => (ws ? (ws.owner === (me && me.id) ? myEmail : (ws.owner_email || '')) : '').toLowerCase();
  const nameOf = em => { em = String(em || '').toLowerCase(); if (!em) return ''; return names[em] || (em === dataOwnerEmail() ? 'Admin' : em) };
  const adminName = () => nameOf(dataOwnerEmail()) || 'Admin';
  // Cleans an email typed or auto-filled: removes spaces and invisible characters
  // (for example direction marks added by Arabic keyboards) and makes it lower case.
  const cleanEmail = v => String(v || '').normalize('NFKC').replace(/[\s\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').toLowerCase();
  const emailProblem = em => !em ? 'Enter your email.' : /[^\x21-\x7E]/.test(em) ? 'The email has a letter that is not English. Switch the keyboard to English and type the email again.' : !/^[^@]+@[^@]+\.[a-z]{2,}$/.test(em) ? 'Check the email: it should look like name@example.com.' : '';

  function readCfg() {
    // A setup link from another device: ...#cfg=<base64 JSON>
    const m = location.hash.match(/[#&]cfg=([^&]+)/);
    if (m) {
      try { const c = JSON.parse(atob(decodeURIComponent(m[1]))); if (valid(c)) localStorage.setItem(CFG_KEY, JSON.stringify(c)) } catch {}
      history.replaceState(null, '', location.pathname + location.search);
    }
    try { const c = JSON.parse(localStorage.getItem(CFG_KEY)); if (valid(c)) return c } catch {}
    return valid(window.PC_CONFIG) ? window.PC_CONFIG : null;
  }

  function step(name, msg) {
    $('gate').classList.add('on');
    for (const s of ['gCfg', 'gIn', 'gNew']) $(s).hidden = s !== name;
    $('gMsg').textContent = msg || '';
  }
  const busy = (b, on) => { b.disabled = on; b.dataset.t ??= b.textContent; b.textContent = on ? 'Please wait…' : b.dataset.t };

  // Which data to show: your own, or data someone shared with you.
  async function loadShares() {
    let { data, error } = await sb.from('pc_members').select('owner,owner_email,role,hr,pc').eq('email', myEmail);
    if (error) ({ data, error } = await sb.from('pc_members').select('owner,owner_email,role,hr').eq('email', myEmail));
    if (error) ({ data, error } = await sb.from('pc_members').select('owner,owner_email,role').eq('email', myEmail));
    if (error) { teamReady = false; return [] }
    teamReady = true;
    return (data || []).filter(r => r.owner !== me.id);
  }
  function pickWorkspace() {
    const saved = localStorage.getItem(WS_KEY);
    const own = { owner: me.id, owner_email: myEmail, role: 'owner' };
    if (saved === me.id) return own;
    return shares.find(s => s.owner === saved) || shares[0] || own;
  }
  function markWorkspace() {
    document.body.classList.toggle('viewonly', ws.role === 'view');
    const b = document.querySelector('.brand');
    let tag = $('wsTag');
    if (ws.role === 'owner') { tag?.remove(); return }
    if (!tag && b) { tag = document.createElement('span'); tag.id = 'wsTag'; tag.className = 'wstag'; b.appendChild(tag) }
    if (tag) tag.textContent = 'Shared by ' + adminName() + (ws.role === 'view' ? ' · view only' : ' · can edit');
  }

  function start() {
    return new Promise(resolve => {
      const go = async () => {
        cfg = readCfg();
        if (!cfg) return step('gCfg');
        if (!window.supabase) return step('gCfg', 'The app could not load its sign-in code. Check your internet connection and reopen the app.');
        // Opened from a "reset your password" email?
        let recovering = /type=recovery/.test(location.hash + location.search);
        sb = window.supabase.createClient(cfg.url.replace(/\/$/, ''), cfg.key.trim(), { auth: { persistSession: true, autoRefreshToken: true } });
        sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') recovering = true });
        let session = null;
        try { session = (await sb.auth.getSession()).data.session } catch {}
        if (!session) {
          if (recovering || /error_code=otp_expired/.test(location.hash)) { history.replaceState(null, '', location.pathname); return step('gIn', 'That reset link has expired or was already used. Tap "Forgot password?" to get a new one.') }
          return step('gIn');
        }
        await new Promise(r => setTimeout(r, 0));
        if (recovering) { history.replaceState(null, '', location.pathname); return askNewPassword(session) }
        enter(session);
      };
      const askNewPassword = session => {
        $('gNewWho').textContent = session.user.email || '';
        step('gNew');
        $('gNewForm').onsubmit = async e => {
          e.preventDefault();
          const p1 = $('gNewPass').value, p2 = $('gNewPass2').value, b = $('gNewBtn');
          if (p1.length < 8) return step('gNew', 'Use at least 8 characters.');
          if (p1 !== p2) return step('gNew', 'The two passwords are not the same.');
          busy(b, true);
          try { const r = await sb.auth.updateUser({ password: p1 }); if (r.error) return step('gNew', r.error.message); enter(session, 'Password changed.') }
          catch (err) { step('gNew', 'Could not reach the server. Check your connection. (' + (err.message || err) + ')') }
          finally { busy(b, false) }
        };
      };
      // The link from a Supabase email (reset password or confirm account), pasted into the app instead of clicked.
      // Works even when the link would open a wrong page (like localhost:3000).
      const useLink = async () => {
        const raw = $('gLink').value.trim(), b = $('gLinkBtn');
        let dec = raw; try { dec = decodeURIComponent(decodeURIComponent(raw)) } catch { try { dec = decodeURIComponent(raw) } catch {} }
        const t = raw + ' ' + dec, g = re => (t.match(re) || [])[1];
        const at = g(/access_token=([^&#\s]+)/), rt = g(/refresh_token=([^&#\s]+)/), tok = g(/[?&]token=([^&#\s]+)/), type = g(/[?&#]type=([a-z_]+)/) || 'recovery';
        if (/error_code=otp_expired|link\+is\+invalid/.test(t)) return step('gIn', 'This link was already used or has expired. Tap "Forgot password?" for a new email, then copy its link WITHOUT clicking it.');
        if (!at && !tok) return step('gIn', 'That is not the link from the email. In the email, right-click the button (or press and hold it on a phone), choose "Copy link", then paste here.');
        busy(b, true);
        try {
          const r = at && rt ? await sb.auth.setSession({ access_token: at, refresh_token: rt }) : await sb.auth.verifyOtp({ token_hash: tok, type });
          if (r.error || !r.data || !r.data.session) return step('gIn', /expired|invalid/i.test((r.error && r.error.message) || '') ? 'This link was already used or has expired. Tap "Forgot password?" for a new email, then copy its link WITHOUT clicking it.' : 'Could not use this link (' + ((r.error && r.error.message) || 'no session') + ').');
          $('gLink').value = '';
          if (type === 'recovery') askNewPassword(r.data.session); else enter(r.data.session);
        } catch (err) { step('gIn', 'Could not reach the server. Check your connection. (' + (err.message || err) + ')') }
        finally { busy(b, false) }
      };
      $('gLinkBtn').addEventListener('click', useLink);
      $('gHave').addEventListener('click', () => { $('gPaste').hidden = false; $('gLink').focus() });
      const enter = async (session, note) => {
        me = session.user; myEmail = (me.email || '').toLowerCase();
        $('gate').classList.remove('on');
        sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload() });
        try { shares = await loadShares() } catch { shares = [] }
        ws = pickWorkspace();
        markWorkspace();
        db = PCDB.make(sb, me.id, ws.owner, ws.role);
        resolve(db);
        autoBackup(); ownCopyNotice(); syncPill(); setInterval(syncPill, 2000);
      };

      $('gCfgForm').addEventListener('submit', e => {
        e.preventDefault();
        const c = { url: $('gUrl').value.trim().replace(/\/$/, ''), key: $('gKey').value.trim() };
        if (!valid(c)) return step('gCfg', 'Check the project URL (it starts with https://) and the key.');
        localStorage.setItem(CFG_KEY, JSON.stringify(c));
        go();
      });
      $('gInForm').addEventListener('submit', async e => {
        e.preventDefault();
        const up = e.submitter?.id === 'gUp';
        const b = e.submitter || $('gSignIn');
        const em = cleanEmail($('gEmail').value), pw = $('gPass').value;
        $('gEmail').value = em;
        if (emailProblem(em)) return step('gIn', emailProblem(em));
        if (pw.length < 8) return step('gIn', 'Enter a password of at least 8 characters.');
        busy(b, true);
        try {
          const r = up ? await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: appLink() } })
                       : await sb.auth.signInWithPassword({ email: em, password: pw });
          if (r.error) return step('gIn', r.error.message);
          if (!r.data.session) $('gPaste').hidden = false;
          if (!r.data.session) return step('gIn', (r.data.user && Array.isArray(r.data.user.identities) && !r.data.user.identities.length) ? 'This email already has an account, so no email was sent. Tap Sign in with your password. Forgot it? Tap "Forgot password?".' : 'Account created. A confirmation email was sent (check spam too). Do NOT click its button: right-click it (or press and hold on a phone), choose "Copy link", paste it in the box above and tap "Use link". If this email already had an account, no email is sent: use Sign in or "Forgot password?" instead.');
          go();
        } catch (err) { step('gIn', 'Could not reach the server. Check your connection. (' + (err.message || err) + ')') }
        finally { busy(b, false) }
      });
      $('gForgot').addEventListener('click', async () => {
        const em = cleanEmail($('gEmail').value); $('gEmail').value = em;
        if (emailProblem(em)) { $('gEmail').focus(); return step('gIn', 'Type your email above first, then tap "Forgot password?".') }
        const b = $('gForgot'); busy(b, true);
        try {
          const r = await sb.auth.resetPasswordForEmail(em, { redirectTo: appLink() });
          if (r.error) return step('gIn', r.error.message);
          $('gPaste').hidden = false;
          step('gIn', 'Email sent to ' + em + ' (check spam too). Do NOT click its button. Right-click it (or press and hold on a phone), choose "Copy link", then paste it in the box above and tap "Use link".');
        } catch (err) { step('gIn', 'Could not reach the server. Check your connection. (' + (err.message || err) + ')') }
        finally { busy(b, false) }
      });
      $('gChange').addEventListener('click', () => {
        const c = readCfg(); $('gUrl').value = c?.url || ''; $('gKey').value = c?.key || ''; step('gCfg');
      });
      go();
    });
  }

  /* ---------- account screen ---------- */
  let pendingFile = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function counts() { const n = db.counts(); $('aNow').textContent = `Saved now: ${n.payees} payees, ${n.clients} clients, ${n.moves} entries.` }

  function openAcct() {
    if (!db) return;
    $('aWho').textContent = 'Signed in as ' + (nameOf(myEmail) !== myEmail ? nameOf(myEmail) + ' (' + myEmail + ')' : myEmail);
    counts();
    $('aPrev').hidden = true; $('aMsg').textContent = ''; pendingFile = null; $('aFile').value = '';
    $('aImp').hidden = ws.role === 'view';
    // workspace switcher: only when someone shared their data with you
    $('aWs').hidden = !shares.length;
    if (shares.length) {
      $('aWsSel').innerHTML = `<option value="${esc(me.id)}">My own data</option>` +
        shares.map(s => `<option value="${esc(s.owner)}">Shared by ${esc(s.owner_email || 'another account')} (${s.role === 'view' ? 'view only' : 'can edit'})</option>`).join('');
      $('aWsSel').value = ws.owner;
    }
    // team: only the owner of the data manages it
    $('aTeam').hidden = ws.role !== 'owner';
    $('aInvited').hidden = true;
    if (ws.role === 'owner') loadTeam();
    listBks();
    $('acct').classList.add('on');
    syncLine(); clearInterval(syncT); syncT = setInterval(() => { if ($('acct').classList.contains('on')) syncLine(); else clearInterval(syncT) }, 2000);
  }
  let syncT = 0;
  function syncLine() {
    const s = db.status(), t = d => d ? d.toLocaleTimeString('en-GB') : 'not yet';
    const live = s.live === 'SUBSCRIBED' ? 'on' : 'off (' + String(s.live).toLowerCase() + ')';
    $('aSync').textContent = `App version ${APP_VER} · Data of: ${ws.owner === me.id ? 'you' : adminName()} (${ws.role}) · Live updates: ${live} · Last check: ${t(s.checked)}${s.err ? ' · Problem: ' + s.err : ''}`;
  }
  const closeAcct = () => $('acct').classList.remove('on');

  // Team access needs a one-time setup in Supabase. Three buttons walk the owner through it.
  let teamSql = '';
  function showTeamSetup() {
    $('aInvForm').hidden = true;
    const ref = (cfg.url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1];
    const editor = ref ? 'https://supabase.com/dashboard/project/' + ref + '/sql/new' : 'https://supabase.com/dashboard';
    $('aMembers').innerHTML = `<div class="tsetup"><p class="note"><b>Switch on team access (one time only, about 1 minute).</b> Best done on a computer.</p>
      <ol><li><button class="pri" type="button" id="tCopy">1. Copy the setup code</button></li>
      <li><a class="btnlink" id="tOpen" href="${editor}" target="_blank" rel="noopener noreferrer">2. Open Supabase</a><span class="note">Sign in if asked. A page with an empty box opens.</span></li>
      <li><span class="note"><b>3.</b> Click in the empty box, paste (Ctrl+V, or Cmd+V on Mac), then click the green <b>Run</b> button. It should say <b>Success</b>.</span></li>
      <li><button type="button" id="tCheck">4. Come back here and tap: Check again</button></li></ol></div>`;
    if (!teamSql) fetch('setup-team.sql', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => { teamSql = t }).catch(() => {});
    $('tCopy').onclick = async () => {
      if (!teamSql) { try { teamSql = await (await fetch('setup-team.sql', { cache: 'no-store' })).text() } catch {} }
      if (!teamSql) { $('aMsg').textContent = 'Could not get the setup code. Check the internet connection and try again.'; return }
      try { await navigator.clipboard.writeText(teamSql); $('aMsg').textContent = 'Setup code copied. Now tap 2. Open Supabase.' }
      catch { $('aMsg').textContent = 'Copying was blocked on this device. Please do this step on a computer.' }
    };
    $('tCheck').onclick = async () => {
      busy($('tCheck'), true);
      try { await loadShares() } catch {}
      busy($('tCheck'), false);
      if (teamReady) { $('aMsg').textContent = 'Team access is on. Now type the team member\'s email below and tap Add.'; loadTeam() }
      else $('aMsg').textContent = 'Not switched on yet. Make sure you clicked Run in Supabase and it said Success, then tap Check again.';
    };
  }

  let hrCol = false, pcCol = false;
  async function loadTeam() {
    if (!teamReady) { showTeamSetup(); return }
    $('aInvForm').hidden = false;
    let { data, error } = await sb.from('pc_members').select('email,role,hr,pc').eq('owner', me.id).order('email');
    pcCol = !error;
    if (error) ({ data, error } = await sb.from('pc_members').select('email,role,hr').eq('owner', me.id).order('email'));
    hrCol = !error;
    if (error) ({ data, error } = await sb.from('pc_members').select('email,role').eq('owner', me.id).order('email'));
    if (error) { $('aMembers').innerHTML = '<p class="note">Could not load your team (' + esc(error.message) + ').</p>'; return }
    // Repair emails saved earlier with hidden characters, so the person's sign-in matches.
    let fixed = 0;
    for (const m of data) {
      const c = cleanEmail(m.email);
      if (c === m.email || emailProblem(c)) continue;
      const up = await sb.from('pc_members').upsert({ owner: me.id, owner_email: myEmail, email: c, role: m.role });
      if (up.error) continue;
      await sb.from('pc_members').delete().eq('owner', me.id).eq('email', m.email);
      m.email = c; fixed++;
    }
    if (fixed) $('aMsg').textContent = 'Fixed ' + fixed + ' team email(s) that had hidden characters. Ask them to close and reopen the app.';
    $('aMembers').innerHTML = `<div class="mrow"><span><b>${esc(nameOf(myEmail))}</b><small>${esc(myEmail)} · you, owner</small></span><input class="nm" data-name="${esc(myEmail)}" value="${esc(names[myEmail] || '')}" placeholder="Admin" aria-label="Your name"></div>` + (data.length ? data.map(m => `<div class="mrow"><span title="${esc(m.email)}"><b>${esc(names[m.email] || 'No name yet')}</b><small>${esc(m.email)}</small></span><input class="nm" data-name="${esc(m.email)}" value="${esc(names[m.email] || '')}" placeholder="Name" aria-label="Name for ${esc(m.email)}">
      <select data-role="${esc(m.email)}" aria-label="Access for ${esc(m.email)}"><option value="view"${m.role === 'view' ? ' selected' : ''}>View only</option><option value="edit"${m.role === 'edit' ? ' selected' : ''}>Can edit</option></select>
      ${hrCol ? `<select data-hr="${esc(m.email)}" aria-label="HR access for ${esc(m.email)}"><option value="none"${(m.hr || 'none') === 'none' ? ' selected' : ''}>HR: no access</option><option value="view"${m.hr === 'view' ? ' selected' : ''}>HR: view</option><option value="edit"${m.hr === 'edit' ? ' selected' : ''}>HR: edit</option></select>` : ''}
      ${pcCol ? `<select data-pcx="${esc(m.email)}" aria-label="Petty cash access for ${esc(m.email)}"><option value="none"${(m.pc || 'none') === 'none' ? ' selected' : ''}>Petty cash: no access</option><option value="view"${m.pc === 'view' ? ' selected' : ''}>Petty cash: view</option><option value="edit"${m.pc === 'edit' ? ' selected' : ''}>Petty cash: edit</option></select>` : ''}
      <button class="sm" type="button" data-rm="${esc(m.email)}">Remove</button></div>`).join('')
      : '<p class="note">Nobody else has access yet.</p>');
  }

  function inviteText(email, role) {
    return `You're invited to Homevy Control.\n\n1. Open: ${appLink()}\n2. Tap "Create account" using this email: ${email}\n3. Confirm the email from Supabase, then sign in.\n\nYou'll ${role === 'view' ? 'be able to view' : 'be able to view and edit'} the payment data.`;
  }

  function wireAcct() {
    $('bAcct').addEventListener('click', openAcct);
    $('aClose').addEventListener('click', closeAcct);
    $('acct').addEventListener('click', e => { if (e.target === $('acct')) closeAcct() });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('acct').classList.contains('on')) closeAcct() });
    $('aWsSel').addEventListener('change', () => { localStorage.setItem(WS_KEY, $('aWsSel').value); location.reload() });

    $('aInvForm').addEventListener('submit', async e => {
      e.preventDefault();
      const email = cleanEmail($('aInvEmail').value), role = $('aInvRole').value, nm = $('aInvName').value.trim();
      if (emailProblem(email)) { $('aMsg').textContent = emailProblem(email); return }
      if (email === myEmail) { $('aMsg').textContent = 'That is your own email.'; return }
      const b = $('aInvBtn'); busy(b, true);
      try {
        const { error } = await sb.from('pc_members').upsert({ owner: me.id, owner_email: myEmail, email, role });
        if (error) { $('aMsg').textContent = 'Could not add this person (' + error.message + ').'; return }
        $('aInvEmail').value = ''; $('aInvName').value = ''; $('aMsg').textContent = '';
        if (nm) await saveName(email, nm);
        const txt = inviteText(email, role);
        $('aInvWho').textContent = (nm ? nm + ' (' + email + ')' : email) + ' now has access (' + (role === 'view' ? 'view only' : 'can edit') + '). Send them the invitation:';
        $('aWa').href = 'https://wa.me/?text=' + encodeURIComponent(txt);
        $('aCopyInv').dataset.txt = txt;
        $('aInvited').hidden = false;
        loadTeam();
      } finally { busy(b, false) }
    });
    $('aCopyInv').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('aCopyInv').dataset.txt || ''); $('aMsg').textContent = 'Invitation copied. Paste it in any message.' }
      catch { $('aMsg').textContent = $('aCopyInv').dataset.txt || '' }
    });
    $('aMembers').addEventListener('change', async e => {
      const ni = e.target.closest('input[data-name]');
      if (ni) { const r = await saveName(ni.dataset.name, ni.value); $('aMsg').textContent = r; return }
      const h = e.target.closest('select[data-hr]');
      const px = e.target.closest('select[data-pcx]');
      if (px) { const { error } = await sb.from('pc_members').update({ pc: px.value }).eq('owner', me.id).eq('email', px.dataset.pcx); $('aMsg').textContent = error ? 'Could not change petty cash access (' + error.message + ').' : nameOf(px.dataset.pcx) + ': petty cash access is now “' + ({ none: 'no access', view: 'view', edit: 'edit' }[px.value]) + '”. They see it after reopening the app.'; return }
      if (h) { const { error } = await sb.from('pc_members').update({ hr: h.value }).eq('owner', me.id).eq('email', h.dataset.hr); $('aMsg').textContent = error ? 'Could not change HR access (' + error.message + ').' : nameOf(h.dataset.hr) + ': HR access is now “' + ({ none: 'no access', view: 'view', edit: 'edit' }[h.value]) + '”. They see it after reopening the app.'; return }
      const s = e.target.closest('select[data-role]'); if (!s) return;
      const { error } = await sb.from('pc_members').upsert({ owner: me.id, owner_email: myEmail, email: s.dataset.role, role: s.value });
      $('aMsg').textContent = error ? 'Could not change access (' + error.message + ').' : 'Access changed for ' + s.dataset.role + '.';
    });
    $('aMembers').addEventListener('click', async e => {
      const b = e.target.closest('button[data-rm]'); if (!b) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Remove' } }, 4000); return }
      const { error } = await sb.from('pc_members').delete().eq('owner', me.id).eq('email', b.dataset.rm);
      $('aMsg').textContent = error ? 'Could not remove (' + error.message + ').' : b.dataset.rm + ' no longer has access.';
      loadTeam();
    });

    $('aFile').addEventListener('change', async () => {
      const f = $('aFile').files[0]; if (!f) return;
      try {
        pendingFile = PCDB.parseFile(await f.text());
        const c = pendingFile.collections, k = x => Object.keys(c[x] || {}).length;
        $('aPrevTxt').textContent = `This file has ${k('payees')} payees, ${k('clients')} clients and ${k('moves')} entries. ` +
          `Anything already saved with the same ID is replaced by the file's version; nothing else is deleted.`;
        $('aPrev').hidden = false; $('aMsg').textContent = '';
      } catch (e) { pendingFile = null; $('aPrev').hidden = true; $('aMsg').textContent = e.message }
    });
    $('aDoImport').addEventListener('click', async () => {
      if (!pendingFile) return;
      busy($('aDoImport'), true);
      try { const n = await db.importAll(pendingFile); $('aMsg').textContent = `Imported ${n} items.`; $('aPrev').hidden = true; pendingFile = null; counts() }
      catch (e) { $('aMsg').textContent = 'Import failed: ' + e.message }
      finally { busy($('aDoImport'), false) }
    });
    $('aNoImport').addEventListener('click', () => { pendingFile = null; $('aPrev').hidden = true; $('aFile').value = '' });
    $('aBackup').addEventListener('click', async () => { const r = await saveFile(); if (r) $('aMsg').textContent = r });
    $('aBks').addEventListener('click', async e => {
      const b = e.target.closest('button[data-rs]'); if (!b) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to restore'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Restore' } }, 5000); return }
      busy(b, true);
      try { const n = await db.restoreBackup(b.dataset.rs, myEmail); $('aMsg').textContent = `Restored: the data is now as it was in that copy (${n} items). The data as it was just before is kept as a copy marked “before restore”.`; counts(); listBks() }
      catch (err) { $('aMsg').textContent = 'Restore failed: ' + (err.message || err) }
      finally { if (b.isConnected) busy(b, false) }
    });
    $('bkSave').addEventListener('click', async () => { const r = await saveFile(); if (r) { localStorage.setItem(fileKey(), db.today()); $('bkB').hidden = true } });
    $('bkNo').addEventListener('click', () => { localStorage.setItem(fileKey(), db.today()); $('bkB').hidden = true });
    $('aLink').addEventListener('click', async () => {
      const link = appLink() + '#cfg=' + encodeURIComponent(btoa(JSON.stringify(cfg)));
      try { await navigator.clipboard.writeText(link); $('aMsg').textContent = 'Setup link copied. Open it once on your other device; then sign in there.' }
      catch { $('aMsg').textContent = link }
    });
    $('aOut').addEventListener('click', async () => { busy($('aOut'), true); try { await sb.auth.signOut() } finally { location.reload() } });
  }

  // ---- Backups ----
  const fileKey = () => 'pc_filebk_' + (ws ? ws.owner : '');
  // Saves the backup file. On phones and tablets it opens the share sheet ("Save to Files"); on computers it downloads.
  async function saveFile() {
    const name = 'payment-control-backup-' + db.today() + '.json';
    const blob = new Blob([JSON.stringify(db.exportAll(), null, 1)], { type: 'application/json' });
    const file = new File([blob], name, { type: 'application/json' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return 'Backup file saved.' }
      catch (e) { if (e && e.name === 'AbortError') return ''; }
    }
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    return 'Saved as “' + name + '” in your Downloads.';
  }
  function listBks() {
    const own = ws.role === 'owner'; $('aBk').hidden = !own; if (!own) return;
    const l = db.listBackups(), f = s => { try { return new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) } catch { return s } };
    $('aBks').innerHTML = l.length ? l.map(b => `<div class="mrow"><span>${esc(f(b.at))}${/before-restore/.test(b.id) ? ' (before restore)' : ''}<small>${b.n.payees} payees · ${b.n.clients} clients · ${b.n.moves} entries${b.by ? ' · by ' + esc(b.by) : ''}</small></span><button type="button" data-rs="${esc(b.id)}">Restore</button></div>`).join('')
      : '<p class="note">No copies yet. The first one is made today.</p>';
  }
  // Once a day, for the owner and editors: an online copy, then the backup file on this device.
  async function autoBackup() {
    if (!db || ws.role === 'view') return;
    for (let i = 0; i < 120 && !db.isReady(); i++) await new Promise(r => setTimeout(r, 500));
    if (!db.isReady()) return;
    const n = db.counts(); if (!n.payees && !n.clients && !n.moves) return;
    const day = db.today();
    if (!db.listBackups().some(b => b.id === 'backup-' + day)) { try { await db.saveBackup(myEmail) } catch (e) { console.warn('Online backup failed', e) } }
    // No automatic file download: the online copy is enough. "Download backup" in Account still saves a file.
  }
  // Invited, but looking at your own separate copy? Say so, with a one-tap switch.
  function ownCopyNotice() {
    const sh = shares[0];
    if (!sh || ws.owner !== me.id) { $('wsB').hidden = true; return }
    $('wsTxt').textContent = 'You are looking at your OWN separate copy. Entries made here do not reach the shared data of ' + (sh.owner_email || 'the admin') + ', and theirs do not show here.';
    $('wsGo').textContent = 'Switch to the shared data';
    $('wsGo').onclick = () => { localStorage.setItem(WS_KEY, sh.owner); location.reload() };
    $('wsB').hidden = false;
  }
  // Small line on the main screen: is syncing working?
  // The "Synced 10:00:00 · v23" line. Used for Payments here and for HR (hr.js, with its own data status).
  function syncText(s, el) {
    const t = s.checked ? s.checked.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    const whose = !ws || ws.owner === me.id ? '' : ' · ' + adminName() + '\'s data';
    el.className = 'syncp' + (s.err ? ' bad' : '');
    el.textContent = s.err ? '⚠ Not syncing: ' + s.err : (t ? 'Synced ' + t : 'Connecting…') + whose + ' · v' + APP_VER;
  }
  function syncPill() {
    const p = $('syncP'); if (!p || !db) return;
    syncText(db.status(), p);
  }

  async function saveName(em, v) {
    const n = { ...names }, t = String(v || '').trim().slice(0, 40);
    if (t) n[em] = t; else delete n[em];
    try { await db.doc('settings/main').update({ names: n }); names = n; loadTeam(); return t ? 'Saved: ' + em + ' shows as “' + t + '”.' : 'Name removed for ' + em + '.' }
    catch (err) { return 'Could not save the name (' + (err.message || err) + ').' }
  }

  function openImport() { openAcct(); setTimeout(() => { $('aImp').scrollIntoView({ block: 'center' }); $('aFile').click() }, 50) }
  const isOwner = () => !!ws && ws.role === 'owner';
  const email = () => (me && me.email) || '';
  // For the HR section: who may see it, and the connection to use.
  const hrAccess = () => {
    if (!ws) return 'none';
    if (ws.role === 'owner') return 'owner';
    const sh = shares.find(x => x.owner === ws.owner);
    return sh && (sh.hr === 'view' || sh.hr === 'edit') ? sh.hr : 'none';
  };
  const pcAccess = () => {
    if (!ws) return 'none';
    if (ws.role === 'owner') return 'owner';
    const sh = shares.find(x => x.owner === ws.owner);
    return sh && (sh.pc === 'view' || sh.pc === 'edit') ? sh.pc : 'none';
  };
  const conn = () => ({ sb, uid: me && me.id, owner: ws && ws.owner, email: myEmail, cfg });
  return { start, wireAcct, openImport, isOwner, email, setNames, nameOf, hrAccess, pcAccess, conn, syncText };
})();
