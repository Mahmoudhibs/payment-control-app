/* Payment Control – cloud storage on Supabase.
   Gives the screens the same small API they used before:
   db.collection(name).onSnapshot(cb, onError), db.doc('coll/id').set/update/delete/onSnapshot.
   All rows live in one table, pc_docs, and Row Level Security keeps each person's rows to themselves. */
const PCDB = (() => {
  const T0 = 'pc_docs';
  const COLLS0 = ['payees', 'clients', 'moves', 'settings'];
  // Automatic online copies live in "settings" with ids like backup-2026-12-21.
  const KEEP = 14;
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) };

  const wrapErr = e => {
    const m = (e && (e.message || e.error_description)) || String(e);
    const x = new Error(m);
    x.code = /fetch|network|timeout|offline|load failed/i.test(m) ? 'unavailable' : (e && e.code) || 'error';
    return x;
  };

  // uid = the signed-in person; owner = whose data is shown; role = 'owner' | 'edit' | 'view'.
  // opt (for other sections, like HR): { table, colls, bk = the collection that holds online copies, format }.
  function make(sb, uid, owner = uid, role = 'owner', opt = {}) {
    const T = opt.table || T0, COLLS = opt.colls || COLLS0, BK = opt.bk || 'settings', FMT = opt.format || 'payment-control-v1';
    const isBk = (c, id) => c === BK && id.startsWith('backup-');
    const ro = role === 'view';
    const denied = () => { const x = new Error('View only'); x.code = 'invalid_argument'; return x };
    const cache = Object.fromEntries(COLLS.map(c => [c, new Map()]));
    const subs = Object.fromEntries(COLLS.map(c => [c, new Set()]));
    const docSubs = new Map();
    let ready = false, loading = null, sig = '';
    const st = { live: 'connecting', checked: null, err: '' };

    const snapOf = c => ({ docs: [...cache[c]].map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: !ready } });
    function emit(c) {
      if (!cache[c]) return;
      const s = snapOf(c);
      subs[c].forEach(l => { try { l.cb(s) } catch (e) { console.error(e) } });
      for (const [p, set] of docSubs) {
        const [pc, id] = p.split('/');
        if (pc !== c) continue;
        const d = cache[c].get(id);
        set.forEach(l => { try { l.cb({ exists: !!d, data: () => d }) } catch (e) { console.error(e) } });
      }
    }
    const put = (c, id, d) => { if (!cache[c]) return; d == null ? cache[c].delete(id) : cache[c].set(id, d) };
    const fail = e => { COLLS.forEach(c => subs[c].forEach(l => l.eb && l.eb(e))); docSubs.forEach(s => s.forEach(l => l.eb && l.eb(e))) };

    async function load() {
      if (loading) return loading;
      loading = (async () => {
        const rows = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await sb.from(T).select('coll,id,data,updated_at').eq('owner', owner).order('coll').order('id').range(from, from + 999);
          if (error) throw wrapErr(error);
          rows.push(...data);
          if (data.length < 1000) break;
        }
        COLLS.forEach(c => cache[c].clear());
        rows.forEach(r => put(r.coll, r.id, r.data));
        sig = rows.map(r => r.coll + '/' + r.id + '@' + r.updated_at).join('|');
        st.checked = new Date(); st.err = '';
        ready = true;
        COLLS.forEach(emit);
      })();
      try { await loading } catch (e) { st.err = e.message || String(e); fail(e) } finally { loading = null }
    }

    // Live changes from other devices. Deletes are listened to without a filter,
    // because Supabase does not filter delete events; their owner is checked here.
    const onChange = p => {
      const del = p.eventType === 'DELETE';
      const r = del ? p.old : p.new;
      if (!r || r.owner !== owner || !cache[r.coll]) return;
      put(r.coll, r.id, del ? null : r.data);
      emit(r.coll);
    };
    let wasLive = false;
    sb.channel(T + '-' + owner)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: T, filter: 'owner=eq.' + owner }, onChange)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: T, filter: 'owner=eq.' + owner }, onChange)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: T }, onChange)
      .subscribe(s => { st.live = s; if (s === 'SUBSCRIBED') { if (wasLive) load(); wasLive = true } });
    // Catch up after the phone was asleep or offline.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ready) load() });
    window.addEventListener('focus', () => { if (ready) load() });
    // Safety net in case live updates do not arrive: every 8 seconds, while the app is on screen,
    // ask only for the list of rows and their change times (small), and reload if anything changed.
    setInterval(async () => {
      if (!ready || loading || document.visibilityState !== 'visible') return;
      try {
        const { data, error } = await sb.from(T).select('coll,id,updated_at').eq('owner', owner).order('coll').order('id').range(0, 9999);
        if (error || !data) { st.err = error ? error.message : 'no answer'; return }
        st.checked = new Date(); st.err = '';
        const s = data.map(r => r.coll + '/' + r.id + '@' + r.updated_at).join('|');
        if (s !== sig) load();
      } catch (e) { st.err = (e && e.message) || String(e) }
    }, 8000);
    window.addEventListener('online', () => { if (ready) load() });

    load();

    async function upsert(c, id, d) {
      if (ro) throw denied();
      const { error } = await sb.from(T).upsert({ owner, coll: c, id, data: d, updated_at: new Date().toISOString() });
      if (error) throw wrapErr(error);
      put(c, id, d); emit(c);
    }
    const split = path => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)] };

    return {
      collection(c) {
        return {
          onSnapshot(cb, eb) {
            const l = { cb, eb }; subs[c].add(l);
            if (ready) cb(snapOf(c));
            return () => subs[c].delete(l);
          }
        };
      },
      doc(path) {
        const [c, id] = split(path);
        return {
          set: d => upsert(c, id, d),
          update: p => upsert(c, id, { ...(cache[c].get(id) || {}), ...p }),
          async delete() {
            if (ro) throw denied();
            const { data, error } = await sb.from(T).delete().eq('owner', owner).eq('coll', c).eq('id', id).select('id');
            if (error) throw wrapErr(error);
            if (!data || !data.length) { if (cache[c].has(id)) { const x = new Error('Not allowed'); x.code = 'permission_denied'; throw x } }
            put(c, id, null); emit(c);
          },
          onSnapshot(cb, eb) {
            const l = { cb, eb };
            if (!docSubs.has(path)) docSubs.set(path, new Set());
            docSubs.get(path).add(l);
            if (ready) { const d = cache[c].get(id); cb({ exists: !!d, data: () => d }) }
            return () => docSubs.get(path).delete(l);
          }
        };
      },
      // Backup and import, in the same file format as payment-control-start-data.json.
      exportAll() {
        return { format: FMT, exported: new Date().toISOString(),
          collections: Object.fromEntries(COLLS.map(c => [c, Object.fromEntries([...cache[c]].filter(([id]) => !isBk(c, id)))])) };
      },
      counts() { return Object.fromEntries(COLLS.map(c => [c, [...cache[c].keys()].filter(id => !isBk(c, id)).length])) },
      today,
      listBackups() {
        return [...cache[BK]].filter(([id]) => isBk(BK, id)).map(([id, d]) => ({ id, at: d.at, by: d.by || '',
          n: Object.fromEntries(COLLS.filter(c => c !== BK).map(c => [c, Object.keys((d.collections || {})[c] || {}).length])) }))
          .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      },
      // Saves today's online copy (or the copy named by id) and keeps the newest KEEP copies.
      async saveBackup(by, id = 'backup-' + today()) {
        if (ro) throw denied();
        await upsert(BK, id, { at: new Date().toISOString(), by, collections: this.exportAll().collections });
        for (const old of this.listBackups().slice(KEEP)) {
          const { error } = await sb.from(T).delete().eq('owner', owner).eq('coll', BK).eq('id', old.id);
          if (!error) { put(BK, old.id, null) }
        }
        emit(BK);
      },
      // Makes the data exactly like an online copy. A copy of the data as it is now is saved first.
      async restoreBackup(id, by) {
        if (ro) throw denied();
        const snap = cache[BK].get(id);
        if (!snap || !snap.collections) throw new Error('That backup copy was not found.');
        const now = new Date(), t = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
        await this.saveBackup(by, 'backup-' + today() + '-before-restore-' + t);
        const rows = [];
        for (const c of COLLS) for (const [rid, d] of Object.entries(snap.collections[c] || {}))
          if (!isBk(c, rid)) rows.push({ owner, coll: c, id: rid, data: d, updated_at: new Date().toISOString() });
        for (let i = 0; i < rows.length; i += 500) {
          const { error } = await sb.from(T).upsert(rows.slice(i, i + 500));
          if (error) throw wrapErr(error);
        }
        for (const c of COLLS) for (const rid of [...cache[c].keys()]) {
          if (isBk(c, rid) || (snap.collections[c] || {})[rid]) continue;
          const { error } = await sb.from(T).delete().eq('owner', owner).eq('coll', c).eq('id', rid);
          if (error) throw wrapErr(error);
        }
        await load();
        return rows.length;
      },
      isReady() { return ready },
      status() { return { ...st, owner } },
      async importAll(file) {
        if (ro) throw denied();
        const rows = [];
        for (const c of COLLS) for (const [id, d] of Object.entries(file.collections[c] || {}))
          rows.push({ owner, coll: c, id, data: d, updated_at: new Date().toISOString() });
        for (let i = 0; i < rows.length; i += 500) {
          const { error } = await sb.from(T).upsert(rows.slice(i, i + 500));
          if (error) throw wrapErr(error);
        }
        await load();
        return rows.length;
      }
    };
  }

  // Reads and checks a file made by exportAll (or the starting-data file).
  function parseFile(text, fmt = 'payment-control-v1', colls = COLLS0) {
    let f;
    try { f = JSON.parse(text) } catch { throw new Error('This file is not the right data file.') }
    if (!f || f.format !== fmt || typeof f.collections !== 'object') throw new Error('This file is not the right data file.');
    for (const c of Object.keys(f.collections)) {
      if (!colls.includes(c)) throw new Error('Unknown section in file: ' + c);
      for (const [id, d] of Object.entries(f.collections[c])) {
        if (!/^[\w-]{1,64}$/.test(id) || !d || typeof d !== 'object') throw new Error('Damaged entry in file (' + c + ').');
      }
    }
    return f;
  }

  return { make, parseFile, COLLS: COLLS0 };
})();
