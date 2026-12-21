/* Payment Control – connection, sign-in, workspaces (own data or shared with you) and the Account screen. */
const PCAuth = (() => {
  const $ = id => document.getElementById(id);
  const CFG_KEY = 'pc_cfg', WS_KEY = 'pc_ws';
  const valid = c => c && typeof c.url === 'string' && /^https:\/\/[^\s/]+\/?$/.test(c.url) && typeof c.key === 'string' && c.key.trim().length > 20;
  let sb = null, cfg = null, db = null, me = null, myEmail = '', shares = [], ws = null, teamReady = false;
  const appLink = () => location.origin + location.pathname;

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
    const { data, error } = await sb.from('pc_members').select('owner,owner_email,role').eq('email', myEmail);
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
    if (tag) tag.textContent = 'Shared by ' + (ws.owner_email || 'another account') + (ws.role === 'view' ? ' · view only' : ' · can edit');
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
        if (recovering) {
          history.replaceState(null, '', location.pathname);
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
          return;
        }
        enter(session);
      };
      const enter = async (session, note) => {
        me = session.user; myEmail = (me.email || '').toLowerCase();
        $('gate').classList.remove('on');
        sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload() });
        try { shares = await loadShares() } catch { shares = [] }
        ws = pickWorkspace();
        markWorkspace();
        db = PCDB.make(sb, me.id, ws.owner, ws.role);
        resolve(db);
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
        const em = $('gEmail').value.trim(), pw = $('gPass').value;
        if (!em || pw.length < 8) return step('gIn', 'Enter your email and a password of at least 8 characters.');
        busy(b, true);
        try {
          const r = up ? await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: appLink() } })
                       : await sb.auth.signInWithPassword({ email: em, password: pw });
          if (r.error) return step('gIn', r.error.message);
          if (!r.data.session) return step('gIn', 'Account created. Open the confirmation email Supabase sent you, then sign in here.');
          go();
        } catch (err) { step('gIn', 'Could not reach the server. Check your connection. (' + (err.message || err) + ')') }
        finally { busy(b, false) }
      });
      $('gForgot').addEventListener('click', async () => {
        const em = $('gEmail').value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { $('gEmail').focus(); return step('gIn', 'Type your email above first, then tap "Forgot password?".') }
        const b = $('gForgot'); busy(b, true);
        try {
          const r = await sb.auth.resetPasswordForEmail(em, { redirectTo: appLink() });
          if (r.error) return step('gIn', r.error.message);
          step('gIn', 'If an account exists for ' + em + ', an email with a reset link is on its way. Open it on this device, then choose a new password. Check your spam folder too.');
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
    $('aWho').textContent = 'Signed in as ' + (me.email || '');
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
    $('acct').classList.add('on');
  }
  const closeAcct = () => $('acct').classList.remove('on');

  async function loadTeam() {
    if (!teamReady) { $('aMembers').innerHTML = '<p class="note">Team access is not switched on yet: run setup-team.sql once in Supabase, then reopen the app.</p>'; $('aInvForm').hidden = true; return }
    $('aInvForm').hidden = false;
    const { data, error } = await sb.from('pc_members').select('email,role').eq('owner', me.id).order('email');
    if (error) { $('aMembers').innerHTML = '<p class="note">Could not load your team (' + esc(error.message) + ').</p>'; return }
    $('aMembers').innerHTML = data.length ? data.map(m => `<div class="mrow"><span title="${esc(m.email)}">${esc(m.email)}</span>
      <select data-role="${esc(m.email)}" aria-label="Access for ${esc(m.email)}"><option value="view"${m.role === 'view' ? ' selected' : ''}>View only</option><option value="edit"${m.role === 'edit' ? ' selected' : ''}>Can edit</option></select>
      <button class="sm" type="button" data-rm="${esc(m.email)}">Remove</button></div>`).join('')
      : '<p class="note">Nobody else has access yet.</p>';
  }

  function inviteText(email, role) {
    return `You're invited to Payment Control.\n\n1. Open: ${appLink()}\n2. Tap "Create account" using this email: ${email}\n3. Confirm the email from Supabase, then sign in.\n\nYou'll ${role === 'view' ? 'be able to view' : 'be able to view and edit'} the payment data.`;
  }

  function wireAcct() {
    $('bAcct').addEventListener('click', openAcct);
    $('aClose').addEventListener('click', closeAcct);
    $('acct').addEventListener('click', e => { if (e.target === $('acct')) closeAcct() });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('acct').classList.contains('on')) closeAcct() });
    $('aWsSel').addEventListener('change', () => { localStorage.setItem(WS_KEY, $('aWsSel').value); location.reload() });

    $('aInvForm').addEventListener('submit', async e => {
      e.preventDefault();
      const email = $('aInvEmail').value.trim().toLowerCase(), role = $('aInvRole').value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('aMsg').textContent = 'Enter a valid email address.'; return }
      if (email === myEmail) { $('aMsg').textContent = 'That is your own email.'; return }
      const b = $('aInvBtn'); busy(b, true);
      try {
        const { error } = await sb.from('pc_members').upsert({ owner: me.id, owner_email: myEmail, email, role });
        if (error) { $('aMsg').textContent = 'Could not add this person (' + error.message + ').'; return }
        $('aInvEmail').value = ''; $('aMsg').textContent = '';
        const txt = inviteText(email, role);
        $('aInvWho').textContent = email + ' now has access (' + (role === 'view' ? 'view only' : 'can edit') + '). Send them the invitation:';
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
    $('aBackup').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(db.exportAll(), null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = 'payment-control-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
    $('aLink').addEventListener('click', async () => {
      const link = appLink() + '#cfg=' + encodeURIComponent(btoa(JSON.stringify(cfg)));
      try { await navigator.clipboard.writeText(link); $('aMsg').textContent = 'Setup link copied. Open it once on your other device; then sign in there.' }
      catch { $('aMsg').textContent = link }
    });
    $('aOut').addEventListener('click', async () => { busy($('aOut'), true); try { await sb.auth.signOut() } finally { location.reload() } });
  }

  function openImport() { openAcct(); setTimeout(() => { $('aImp').scrollIntoView({ block: 'center' }); $('aFile').click() }, 50) }
  const isOwner = () => !!ws && ws.role === 'owner';
  const email = () => (me && me.email) || '';
  return { start, wireAcct, openImport, isOwner, email };
})();
