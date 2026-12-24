// Change cells of an Excel 97-2003 (.xls) file without rebuilding it: every other byte stays as it was.
// edits: [{r, c, n: number}] or [{r, c, s: text ('' clears)}]; r, c are 0-based. Formula cells keep
// their formula and only get the new cached result.
var XLSPatch = (() => { // var: visible as window.XLSPatch
  const u16 = (b, o) => b[o] | b[o + 1] << 8, u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
  const w16 = (b, o, v) => { b[o] = v & 255; b[o + 1] = v >> 8 & 255 }, w32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = v >>> 8 & 255; b[o + 2] = v >>> 16 & 255; b[o + 3] = v >>> 24 & 255 };
  const dbl = v => { const a = new Uint8Array(8); new DataView(a.buffer).setFloat64(0, v, true); return a };
  // Excel's compact number form (RK); null when the value does not fit it exactly
  function rk(v) {
    const hi = x => { const a = new DataView(new ArrayBuffer(8)); a.setFloat64(0, x, true); return a.getUint32(4, true) === (a.getUint32(4, true) & 0xFFFFFFFC) && a.getUint32(0, true) === 0 ? a.getUint32(4, true) : null };
    let h = hi(v); if (h != null) return h >>> 0;
    if (Number.isInteger(v) && Math.abs(v) < 2 ** 29) return ((v << 2) | 2) >>> 0;
    const c = Math.round(v * 100); if (Math.abs(c - v * 100) < 1e-9) { h = hi(c); if (h != null && c / 100 === v) return (h | 1) >>> 0; if (Math.abs(c) < 2 ** 29 && c / 100 === v) return ((c << 2) | 3) >>> 0 }
    return null;
  }
  const rec = (t, d) => ({ t, d: d instanceof Uint8Array ? d : new Uint8Array(d) });
  const CELL = new Set([0x203, 0x27E, 0xFD, 0x06, 0x201, 0xBE, 0xBD, 0x204, 0x205]);
  /* ---- compound file (the container around the workbook) ---- */
  function cfb(buf) {
    const b = buf, ss = 1 << u16(b, 0x1E), mss = 1 << u16(b, 0x20), cut = u32(b, 0x38);
    if (u32(b, 0) !== 0xE011CFD0) throw new Error('not an Excel 97-2003 file');
    const off = s => 512 + s * ss, fatS = [];
    for (let i = 0; i < 109; i++) { const s = u32(b, 0x4C + i * 4); if (s < 0xFFFFFFFA) fatS.push(s) }
    let dif = u32(b, 0x44); while (dif < 0xFFFFFFFA) { for (let i = 0; i < ss / 4 - 1; i++) { const s = u32(b, off(dif) + i * 4); if (s < 0xFFFFFFFA) fatS.push(s) } dif = u32(b, off(dif) + ss - 4) }
    const fat = s => { const per = ss / 4; return u32(b, off(fatS[Math.floor(s / per)]) + (s % per) * 4) };
    const chain = s => { const c = []; while (s < 0xFFFFFFFA && c.length < 1e6) { c.push(s); s = fat(s) } return c };
    const dirs = chain(u32(b, 0x30)); let ent = null;
    for (const ds of dirs) for (let i = 0; i < ss / 128; i++) { const o = off(ds) + i * 128, nl = u16(b, o + 64); let n = ''; for (let k = 0; k < nl / 2 - 1; k++) n += String.fromCharCode(u16(b, o + k * 2)); if (n === 'Workbook' || n === 'Book') ent = o }
    if (ent == null) throw new Error('no workbook inside the file');
    const size = u32(b, ent + 120), st = u32(b, ent + 116);
    if (size < cut) throw new Error('workbook too small');
    const secs = chain(st), data = new Uint8Array(size); let p = 0;
    for (const s of secs) { const n = Math.min(ss, size - p); data.set(b.subarray(off(s), off(s) + n), p); p += n; if (p >= size) break }
    const fatAt = s => { const per = ss / 4; const fs = fatS[Math.floor(s / per)]; return fs == null ? -1 : off(fs) + (s % per) * 4 };
    return { data, put: nd => {
      if (nd.length < cut) return null;
      const need = Math.ceil(nd.length / ss) - secs.length; let out = b, list = secs.slice();
      if (need > 0) { // add sectors at the end of the file, using free FAT entries
        const n0 = Math.ceil((b.length - 512) / ss), add = [];
        for (let j = 0; j < need; j++) { const at = fatAt(n0 + j); if (at < 0 || u32(b, at) !== 0xFFFFFFFF) return null; add.push(n0 + j) }
        out = new Uint8Array(512 + (n0 + need) * ss); out.set(b);
        let last = list[list.length - 1]; for (const s of add) { w32(out, fatAt(last), s); last = s } w32(out, fatAt(last), 0xFFFFFFFE); list = list.concat(add);
      } else out = b.slice();
      let q = 0; for (const s of list) { const o = off(s), part = nd.subarray(q, q + ss); out.set(part, o); if (part.length < ss && q + ss > nd.length && nd.length !== size) out.fill(0, o + part.length, o + ss); q += ss; if (q >= nd.length) break }
      w32(out, ent + 120, nd.length); return out } };
  }
  /* ---- workbook records ---- */
  const parse = d => { const r = []; let i = 0; while (i + 4 <= d.length) { const t = u16(d, i), l = u16(d, i + 2); r.push(rec(t, d.slice(i + 4, i + 4 + l))); i += 4 + l } return r };
  function build(rs) {
    // positions, then fix BOUNDSHEET, INDEX and DBCELL pointers
    const pos = []; let p = 0; for (const r of rs) { pos.push(p); p += 4 + r.d.length }
    const bofs = rs.map((r, i) => r.t === 0x809 ? i : -1).filter(i => i >= 0);
    let si = 0; rs.forEach(r => { if (r.t === 0x85) { w32(r.d, 0, pos[bofs[1 + si]]); si++ } });
    for (let i = 0; i < rs.length; i++) if (rs[i].t === 0xD7) {
      let j = i - 1; while (j >= 0 && rs[j].t !== 0x208 && rs[j].t !== 0x20B) j--;
      let k = j; while (k > 0 && rs[k - 1].t === 0x208) k--; // first ROW of the block
      const rows = []; for (let q = k; q <= j; q++) if (rs[q].t === 0x208) rows.push(u16(rs[q].d, 0));
      const first = {}, end = {}; for (let c = j + 1; c < i; c++) if (CELL.has(rs[c].t)) { const rw = u16(rs[c].d, 0); if (!(rw in first)) first[rw] = pos[c]; end[rw] = pos[c] + 4 + rs[c].d.length }
      const d = new Uint8Array(4 + rows.length * 2); w32(d, 0, pos[i] - pos[k]);
      // one entry per ROW: where the row's cells start minus where the previous row's started (the
      // first from the second ROW record); a row with no cells "starts" where the cells so far end
      let prev = pos[Math.min(k + 1, j + 1)], run = pos[j + 1];
      rows.forEach((rw, n) => { const st = rw in first ? first[rw] : run; w16(d, 4 + n * 2, st - prev); prev = st; if (rw in end) run = end[rw] });
      if (rows.length) rs[i].d = d;
    }
    for (let i = 0; i < rs.length; i++) if (rs[i].t === 0x20B) {
      let e = i; while (rs[e].t !== 0x0A) e++;
      const dbs = []; let dc = null; for (let k = i; k < e; k++) { if (rs[k].t === 0xD7) dbs.push(pos[k]); if (rs[k].t === 0x55 && dc == null) dc = pos[k] }
      const d = new Uint8Array(16 + dbs.length * 4); d.set(rs[i].d.subarray(0, 12)); w32(d, 12, u32(rs[i].d, 12) && dc != null ? dc : u32(rs[i].d, 12)); dbs.forEach((v, n) => w32(d, 16 + n * 4, v)); rs[i].d = d;
    }
    const out = new Uint8Array(p); let q = 0; for (const r of rs) { w16(out, q, r.t); w16(out, q + 2, r.d.length); out.set(r.d, q + 4); q += 4 + r.d.length } return out;
  }
  function sstAdd(rs, text) {
    const si = rs.findIndex(r => r.t === 0xFC); const s = rs[si];
    // look for the string first (simple strings only)
    let o = 8, idx = 0; const n = u32(s.d, 4), d = s.d;
    const enc = /^[\x00-\xff]*$/.test(text);
    for (; idx < n && o < d.length; idx++) {
      const cch = u16(d, o), fl = d[o + 2]; let h = 3, rt = 0, ex = 0; if (fl & 8) { rt = u16(d, o + h); h += 2 } if (fl & 4) { ex = u32(d, o + h); h += 4 }
      const bytes = (fl & 1) ? cch * 2 : cch; let str = ''; for (let k = 0; k < cch; k++) str += String.fromCharCode((fl & 1) ? u16(d, o + h + k * 2) : d[o + h + k]);
      if (str === text) return idx;
      o += h + bytes + rt * 4 + ex;
    }
    if (o !== d.length) throw new Error('the shared text table continues in another record'); // not expected for these small templates
    const sb = enc ? [...text].map(ch => ch.charCodeAt(0)) : [...text].flatMap(ch => { const v = ch.charCodeAt(0); return [v & 255, v >> 8] });
    const nd = new Uint8Array(d.length + 3 + sb.length); nd.set(d); w16(nd, d.length, text.length); nd[d.length + 2] = enc ? 0 : 1; nd.set(sb, d.length + 3);
    if (nd.length > 8224) throw new Error('shared text table is full');
    w32(nd, 4, n + 1); s.d = nd; return n;
  }
  function patch(buf, edits) {
    const box = cfb(buf instanceof Uint8Array ? buf : new Uint8Array(buf)), rs = parse(box.data);
    const b2 = rs.findIndex((r, i) => r.t === 0x809 && i > 0); // first sheet
    for (const e of edits) {
      let at = -1, mb = null;
      for (let i = b2; i < rs.length && rs[i].t !== 0x0A; i++) {
        const r = rs[i]; if (!CELL.has(r.t)) continue; const rw = u16(r.d, 0), c0 = u16(r.d, 2);
        if (rw !== e.r) continue;
        if ((r.t === 0xBE || r.t === 0xBD) ) { const last = u16(r.d, r.d.length - 2); if (e.c >= c0 && e.c <= last) { at = i; mb = { c0, last }; break } }
        else if (c0 === e.c) { at = i; break }
      }
      if (at < 0) throw new Error('cell ' + (e.r + 1) + '/' + (e.c + 1) + ' not found in the file');
      let r = rs[at];
      if ('n' in e && r.t === 0xBD && rk(e.n) != null) { w32(r.d, 4 + (e.c - mb.c0) * 6 + 2, rk(e.n)); continue }
      if ('n' in e && r.t === 0x27E && rk(e.n) != null) { w32(r.d, 6, rk(e.n)); continue }
      if (mb) { // split MULBLANK / MULRK around the cell
        const w = r.t === 0xBE ? 2 : 6, k = e.c - mb.c0, items = i2 => r.d.subarray(4 + i2 * w, 4 + i2 * w + w), xf = r.t === 0xBE ? u16(r.d, 4 + k * 2) : u16(r.d, 4 + k * 6);
        const part = (a, z) => { if (z < a) return []; if (z === a) { if (r.t === 0xBE) { const d = new Uint8Array(6); w16(d, 0, e.r); w16(d, 2, a); d.set(items(a - mb.c0), 4); return [rec(0x201, d)] } const d = new Uint8Array(10); w16(d, 0, e.r); w16(d, 2, a); d.set(items(a - mb.c0), 4); return [rec(0x27E, d)] }
          const d = new Uint8Array(6 + (z - a + 1) * w); w16(d, 0, e.r); w16(d, 2, a); for (let c = a; c <= z; c++) d.set(items(c - mb.c0), 4 + (c - a) * w); w16(d, d.length - 2, z); return [rec(r.t, d)] };
        const one = new Uint8Array(6); w16(one, 0, e.r); w16(one, 2, e.c); w16(one, 4, xf);
        rs.splice(at, 1, ...part(mb.c0, e.c - 1), rec(0x201, one), ...part(e.c + 1, mb.last));
        at += part(mb.c0, e.c - 1).length; r = rs[at];
      }
      const xf = u16(r.d, 4);
      if ('n' in e) {
        if (r.t === 0x06) { r.d.set(dbl(e.n), 6) }
        else { const d = new Uint8Array(14); w16(d, 0, e.r); w16(d, 2, e.c); w16(d, 4, xf); d.set(dbl(e.n), 6); rs[at] = rec(0x203, d) }
      } else {
        if (!e.s) { const d = new Uint8Array(6); w16(d, 0, e.r); w16(d, 2, e.c); w16(d, 4, xf); rs[at] = rec(0x201, d) }
        else { const was = r.t === 0xFD, d = new Uint8Array(10); w16(d, 0, e.r); w16(d, 2, e.c); w16(d, 4, xf); w32(d, 6, sstAdd(rs, e.s)); rs[at] = rec(0xFD, d); if (!was) { const t = rs.find(x => x.t === 0xFC); w32(t.d, 0, u32(t.d, 0) + 1) } }
      }
    }
    const nd = build(rs), out = box.put(nd);
    if (!out) throw new Error('the changes do not fit in the file');
    return out;
  }
  return { patch, _t: { cfb, parse, build } };
})();
if (typeof module !== 'undefined') module.exports = XLSPatch;
