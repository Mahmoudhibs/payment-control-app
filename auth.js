/* Payment Control – connection, sign-in and account screen. */
const PCAuth = (() => {
  const $ = id => document.getElementById(id);
  const CFG_KEY = 'pc_cfg';
  const valid = c => c && typeof c.url === 'string' && /^https:\/\/[^\s/]+\/?$/.test(c.url) && typeof c.key === 'string' && c.key.trim().length > 20;
  let sb = null, cfg = null, db = null, email = '';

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
    for (const s of ['gCfg', 'gIn']) $(s).hidden = s !== name;
    $('gMsg').textContent = msg || '';
  }
  const busy = (b, on) => { b.disabled = on; b.dataset.t ??= b.textContent; b.textContent = on ? 'Please wait…' : b.dataset.t };

  function start() {
    return new Promise(resolve => {
      const go = async () => {
        cfg = readCfg();
        if (!cfg) return step('gCfg');
        if (!window.supabase) return step('gCfg', 'The app could not load its sign-in code. Check your internet connection and reopen the app.');
        sb = window.supabase.createClient(cfg.url.replace(/\/$/, ''), cfg.key.trim(), { auth: { persistSession: true, autoRefreshToken: true } });
        let session = null;
        try { session = (await sb.auth.getSession()).data.session } catch {}
        if (!session) return step('gIn');
        email = session.user.email || '';
        $('gate').classList.remove('on');
        sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload() });
        db = PCDB.make(sb, session.user.id);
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
          const r = up ? await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: location.origin + location.pathname } })
                       : await sb.auth.signInWithPassword({ email: em, password: pw });
          if (r.error) return step('gIn', r.error.message);
          if (!r.data.session) return step('gIn', 'Account created. Open the confirmation email Supabase sent you, then sign in here.');
          go();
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
  function openAcct() {
    if (!db) return;
    const n = db.counts();
    $('aWho').textContent = email ? 'Signed in as ' + email : 'Signed in';
    $('aNow').textContent = `Saved now: ${n.payees} payees, ${n.clients} clients, ${n.moves} entries.`;
    $('aPrev').hidden = true; $('aMsg').textContent = ''; pendingFile = null; $('aFile').value = '';
    $('acct').classList.add('on');
  }
  const closeAcct = () => $('acct').classList.remove('on');

  function wireAcct() {
    $('bAcct').addEventListener('click', openAcct);
    $('aClose').addEventListener('click', closeAcct);
    $('acct').addEventListener('click', e => { if (e.target === $('acct')) closeAcct() });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('acct').classList.contains('on')) closeAcct() });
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
      try { const n = await db.importAll(pendingFile); $('aMsg').textContent = `Imported ${n} items.`; $('aPrev').hidden = true; pendingFile = null; openAcctCounts() }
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
      const link = location.origin + location.pathname + '#cfg=' + encodeURIComponent(btoa(JSON.stringify(cfg)));
      try { await navigator.clipboard.writeText(link); $('aMsg').textContent = 'Setup link copied. Open it once on your other device; then sign in there.' }
      catch { $('aMsg').textContent = link }
    });
    $('aOut').addEventListener('click', async () => { busy($('aOut'), true); try { await sb.auth.signOut() } finally { location.reload() } });
  }
  function openAcctCounts() { const n = db.counts(); $('aNow').textContent = `Saved now: ${n.payees} payees, ${n.clients} clients, ${n.moves} entries.` }

  return { start, wireAcct };
})();
