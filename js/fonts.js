/* Siphon fonts: one font list + one searchable, virtualised font picker (window.SiphonFonts). Plain ES5.
   AE: jsx/fonts.jsx lists app.fonts.allFonts grouped by family (no cap). Premiere / older AE / browser: reads the OS font folders
   (Windows %WINDIR%\Fonts and %LOCALAPPDATA%\Microsoft\Windows\Fonts, Mac /Library/Fonts, /System/Library/Fonts, ~/Library/Fonts) and parses the
   name table of every ttf/otf/ttc. Loaded before captions.js; captions.js and other tabs call SiphonFonts.load() and SiphonFonts.picker(). */
(function () {
  'use strict';
  var RECENT_KEY = 'siphon.fonts.recent', CACHE_KEY = 'siphon.fonts.oscache', RECENT_MAX = 8, ROW_H = 26, LIST_H = 264;
  var state = { flat: [], fams: [], byPs: {}, n: 0, source: 'none', loaded: false, loading: false, waiters: [], listeners: [] };

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function extDir() {
    try { if (window.SiphonPlatform) return window.SiphonPlatform.extDir(); var p = window.__adobe_cep__.getSystemPath('extension'); return decodeURI(String(p)).replace(/^file:\/+/, '').split('\\').join('/'); } catch (e) { return ''; }
  }
  function host() { try { return window.CS ? window.CS.host() : 'BROWSER'; } catch (e) { return 'BROWSER'; } }
  function isRegular(s) { return !s || /^(regular|normal|roman|book)$/i.test(s); }
  function label(f) { return f.family + (isRegular(f.style) ? '' : ' \u00b7 ' + f.style); }

  /* ---------- build the model from [[family,[[style,ps],...]],...] ---------- */
  function build(famList, source) {
    var flat = [], fams = [], byPs = {}, i, j, fam, st, f, seenPs = {};
    famList.sort(function (a, b) { var x = a[0].toLowerCase(), y = b[0].toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    for (i = 0; i < famList.length; i++) {
      fam = { name: famList[i][0], fonts: [] };
      st = famList[i][1].slice().sort(function (a, b) {
        var ra = isRegular(a[0]) ? 0 : 1, rb = isRegular(b[0]) ? 0 : 1;
        if (ra !== rb) return ra - rb; return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
      });
      for (j = 0; j < st.length; j++) {
        /* the same PostScript name can appear twice (system + Adobe Fonts); keep both counted, but only one is selectable */
        f = { family: fam.name, style: st[j][0], ps: st[j][1], dup: !!seenPs[st[j][1]] };
        seenPs[f.ps] = 1; fam.fonts.push(f); flat.push(f); if (!f.dup) byPs[f.ps] = f;
      }
      fams.push(fam);
    }
    state.flat = flat; state.fams = fams; state.byPs = byPs; state.n = flat.length; state.source = source; state.loaded = true; state.loading = false;
  }

  /* ---------- OS fallback: parse sfnt name tables ---------- */
  function osDirs() {
    var out = [], env = process.env, plat = process.platform, home = (env.HOME || env.USERPROFILE || '');
    if (plat === 'win32') {
      out.push((env.WINDIR || 'C:\\Windows') + '\\Fonts');
      out.push((env.LOCALAPPDATA || (home + '\\AppData\\Local')) + '\\Microsoft\\Windows\\Fonts');
    } else if (plat === 'darwin') { out.push('/Library/Fonts', '/System/Library/Fonts', home + '/Library/Fonts'); }
    else { out.push('/usr/share/fonts', home + '/.fonts'); }
    return out;
  }
  function decodeName(buf, rec, strOff) {
    var s = buf.slice(strOff + rec.off, strOff + rec.off + rec.len);
    if (rec.plat === 3 || rec.plat === 0) { var sw = Buffer.alloc(s.length - (s.length % 2)); for (var i = 0; i < sw.length; i += 2) { sw[i] = s[i + 1]; sw[i + 1] = s[i]; } return sw.toString('utf16le'); }
    return s.toString('latin1');
  }
  function readNames(fd, base) {
    var hd = Buffer.alloc(12), n, tb, i, tag, off = 0, len = 0, nm, cnt, so, recs = [], r, best = {}, key;
    if (require('fs').readSync(fd, hd, 0, 12, base) < 12) return null;
    n = hd.readUInt16BE(4); if (n < 1 || n > 80) return null;
    tb = Buffer.alloc(n * 16); require('fs').readSync(fd, tb, 0, tb.length, base + 12);
    for (i = 0; i < n; i++) { tag = tb.toString('latin1', i * 16, i * 16 + 4); if (tag === 'name') { off = tb.readUInt32BE(i * 16 + 8); len = tb.readUInt32BE(i * 16 + 12); break; } }
    if (!off || len < 6 || len > 4000000) return null;
    nm = Buffer.alloc(len); require('fs').readSync(fd, nm, 0, len, off);
    cnt = nm.readUInt16BE(2); so = nm.readUInt16BE(4);
    for (i = 0; i < cnt && 6 + i * 12 + 12 <= len; i++) {
      r = { plat: nm.readUInt16BE(6 + i * 12), enc: nm.readUInt16BE(8 + i * 12), lang: nm.readUInt16BE(10 + i * 12), id: nm.readUInt16BE(12 + i * 12), len: nm.readUInt16BE(14 + i * 12), off: nm.readUInt16BE(16 + i * 12) };
      if (r.id !== 1 && r.id !== 2 && r.id !== 4 && r.id !== 6 && r.id !== 16 && r.id !== 17) continue;
      if (so + r.off + r.len > len) continue;
      var score = (r.plat === 3 && r.lang === 0x409) ? 3 : (r.plat === 3 ? 2 : (r.plat === 1 ? 1 : 0));
      key = r.id; if (!best[key] || best[key].score < score) { r.score = score; best[key] = r; r.text = decodeName(nm, r, so); }
    }
    function g(id) { return best[id] ? best[id].text.replace(/\0/g, '') : ''; }
    var family = g(16) || g(1), style = g(17) || g(2), ps = g(6);
    if (!family) return null;
    if (!ps) ps = (family + '-' + (style || 'Regular')).replace(/\s+/g, '');
    return { family: family, style: style || 'Regular', ps: ps };
  }
  function scanFile(file) {
    var fs = require('fs'), fd, hd = Buffer.alloc(16), out = [], k, num, r;
    try {
      fd = fs.openSync(file, 'r');
      fs.readSync(fd, hd, 0, 16, 0);
      if (hd.toString('latin1', 0, 4) === 'ttcf') {
        num = Math.min(hd.readUInt32BE(8), 64); var ob = Buffer.alloc(num * 4); fs.readSync(fd, ob, 0, ob.length, 12);
        for (k = 0; k < num; k++) { r = readNames(fd, ob.readUInt32BE(k * 4)); if (r) out.push(r); }
      } else { r = readNames(fd, 0); if (r) out.push(r); }
      fs.closeSync(fd);
    } catch (e) { try { if (fd !== undefined) fs.closeSync(fd); } catch (e2) {} }
    return out;
  }
  function loadFromOS(cb) {
    var fs, files = [], sig = 0, dirs = osDirs(), i, j, names, st, full, m;
    try { fs = require('fs'); } catch (e) { cb(false); return; }
    for (i = 0; i < dirs.length; i++) {
      try { names = fs.readdirSync(dirs[i]); } catch (e1) { continue; }
      for (j = 0; j < names.length; j++) {
        if (!/\.(ttf|otf|ttc|otc)$/i.test(names[j])) continue;
        full = dirs[i] + (process.platform === 'win32' ? '\\' : '/') + names[j];
        try { st = fs.statSync(full); sig += st.size + Math.floor(st.mtimeMs / 1000); } catch (e2) { continue; }
        files.push(full);
      }
    }
    sig = files.length + ':' + sig;
    var cache = lsGet(CACHE_KEY, null);
    if (cache && cache.sig === sig && cache.fam && cache.fam.length) { build(cache.fam, 'os-cache'); cb(true); return; }
    var map = {}, order = [], idx = 0, seen = {};
    function add(r) {
      var k = 'f' + r.family; if (seen[r.ps]) return; seen[r.ps] = 1;
      if (!map[k]) { map[k] = [r.family, []]; order.push(k); }
      map[k][1].push([r.style, r.ps]);
    }
    function step() {
      var end = Math.min(files.length, idx + 40), arr, q;
      for (; idx < end; idx++) { arr = scanFile(files[idx]); for (q = 0; q < arr.length; q++) add(arr[q]); }
      if (idx < files.length) { setTimeout(step, 0); return; }
      var fam = []; for (m = 0; m < order.length; m++) fam.push(map[order[m]]);
      if (!fam.length) { cb(false); return; }
      lsSet(CACHE_KEY, { sig: sig, fam: fam }); build(fam, 'os'); cb(true);
    }
    step();
  }

  /* ---------- public load ---------- */
  function finish() {
    var w = state.waiters; state.waiters = []; state.loading = false;
    var i; for (i = 0; i < w.length; i++) { try { w[i](state); } catch (e) {} }
    for (i = 0; i < state.listeners.length; i++) { try { state.listeners[i](state); } catch (e) {} }
  }
  function load(cb, force) {
    if (state.loaded && !force) { if (cb) cb(state); return; }
    if (cb) state.waiters.push(cb);
    if (state.loading) return;
    state.loading = true;
    function osFallback() { loadFromOS(function (ok) { if (!ok) { build([['Arial', [['Regular', 'ArialMT'], ['Bold', 'Arial-BoldMT']]]], 'builtin'); } finish(); }); }
    var d = extDir(), h = host();
    if (h === 'AEFT' && d && window.CS) {
      window.CS.eval('(function(){try{$.evalFile(new File("' + d.replace(/"/g, '') + '/jsx/fonts.jsx"));}catch(e){return "ERR|Script failed: "+String(e);}return siphonFontsList();})()', function (r) {
        var i, o = null; r = String(r || '');
        i = r.indexOf('|');
        if (r.slice(0, i) === 'OK') { try { o = JSON.parse(r.slice(i + 1)); } catch (e) { o = null; } }
        if (o && o.n > 0 && o.fam && o.fam.length) { build(o.fam, 'ae'); finish(); } else osFallback();
      });
    } else osFallback();
  }

  /* ---------- recent ---------- */
  function recent() { var r = lsGet(RECENT_KEY, []), out = [], i, f; for (i = 0; i < r.length; i++) { f = state.byPs[r[i]]; if (f) out.push(f); } return out; }
  function pushRecent(ps) { var r = lsGet(RECENT_KEY, []), i; for (i = r.length - 1; i >= 0; i--) if (r[i] === ps) r.splice(i, 1); r.unshift(ps); lsSet(RECENT_KEY, r.slice(0, RECENT_MAX)); }

  /* ---------- search: all words must appear in "family style" ---------- */
  function search(q) {
    q = String(q || '').trim().toLowerCase(); if (!q) return state.fams;
    var w = q.split(/\s+/), out = [], i, j, k, fam, hit, hay, fonts;
    for (i = 0; i < state.fams.length; i++) {
      fam = state.fams[i]; fonts = [];
      for (j = 0; j < fam.fonts.length; j++) {
        hay = (fam.name + ' ' + fam.fonts[j].style).toLowerCase(); hit = true;
        for (k = 0; k < w.length; k++) if (hay.indexOf(w[k]) < 0) { hit = false; break; }
        if (hit) fonts.push(fam.fonts[j]);
      }
      if (fonts.length) out.push({ name: fam.name, fonts: fonts });
    }
    return out;
  }

  /* ---------- css (own, injected once) ---------- */
  function css() {
    if (document.getElementById('sfCss')) return;
    var s = document.createElement('style'); s.id = 'sfCss';
    s.textContent = '.sf-wrap{position:relative;min-width:0}' +
      '.sf-in{width:100%;height:32px;font-size:12.5px;background:var(--s2);color:var(--t1);border:1px solid var(--line);padding:0 9px;border-radius:8px;outline:none}' +
      '.sf-in:focus{border-color:var(--accent)}' +
      '.sf-pop{position:absolute;left:0;top:100%;margin-top:2px;width:300px;max-width:92vw;background:var(--s3);border:1px solid var(--line-2);border-radius:10px;z-index:20;box-shadow:0 12px 32px var(--shadow);overflow:hidden}' +
      '.sf-pop.hide{display:none}' +
      '.sf-meta{display:flex;justify-content:space-between;padding:6px 10px;font-size:11px;color:var(--t3);border-bottom:1px solid var(--line)}' +
      '.sf-rec{display:flex;flex-wrap:wrap;gap:4px;padding:6px 8px;border-bottom:1px solid var(--line)}' +
      '.sf-chip{max-width:130px;padding:2px 8px;border-radius:999px;background:var(--s2);border:1px solid var(--line);font-size:11px;line-height:16px;color:var(--t1);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.sf-chip:hover{background:var(--accent-lo)}' +
      '.sf-list{position:relative;overflow-y:auto;height:' + LIST_H + 'px}' +
      '.sf-sp{position:relative;width:100%}' +
      '.sf-row{position:absolute;left:0;right:0;height:' + ROW_H + 'px;line-height:' + ROW_H + 'px;padding:0 10px;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;color:var(--t1)}' +
      '.sf-row:hover,.sf-row.hi{background:var(--accent-lo)}' +
      '.sf-row.cur{color:var(--accent-hi)}' +
      '.sf-row.sty{padding-left:22px;font-size:12px;color:var(--t2)}' +
      '.sf-row.fam{font-size:11px;color:var(--t3);cursor:default;text-transform:none}' +
      '.sf-row.fam:hover{background:none}' +
      '.sf-empty{padding:14px 10px;font-size:12px;color:var(--t3)}';
    document.head.appendChild(s);
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  /* ---------- picker ---------- */
  /* opts: getPs() current ps, getFamily() current family (fallback label), onPick(font) , placeholder */
  function picker(opts) {
    opts = opts || {}; css();
    var wrap = el('div', 'sf-wrap'), inp = el('input', 'sf-in'), pop = el('div', 'sf-pop hide'), meta = el('div', 'sf-meta'), rec = el('div', 'sf-rec'),
        list = el('div', 'sf-list'), sp = el('div', 'sf-sp'), rows = [], hi = -1, open = false, q = '', metaL = el('span'), metaR = el('span');
    inp.type = 'text'; inp.placeholder = opts.placeholder || 'Search fonts'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Font');
    meta.appendChild(metaL); meta.appendChild(metaR); list.appendChild(sp); pop.appendChild(meta); pop.appendChild(rec); pop.appendChild(list);
    function curLabel() { var f = state.byPs[opts.getPs ? opts.getPs() : '']; return f ? label(f) : (opts.getFamily ? opts.getFamily() : (opts.getPs ? opts.getPs() : '')); }
    function layout() {   /* flatten search result into rows: single-style families are one row, others get a header + style rows */
      var res = search(q), i, j, fam; rows = [];
      for (i = 0; i < res.length; i++) {
        fam = res[i];
        if (fam.fonts.length === 1) rows.push({ t: 'font', f: fam.fonts[0], text: label(fam.fonts[0]), fam: fam.name });
        else {
          rows.push({ t: 'fam', text: fam.name + '  (' + fam.fonts.length + ')' });
          for (j = 0; j < fam.fonts.length; j++) rows.push({ t: 'font', f: fam.fonts[j], text: fam.fonts[j].style || 'Regular', fam: fam.name, sty: true });
        }
      }
      sp.style.height = (rows.length * ROW_H) + 'px';
      metaL.textContent = q ? (countFonts(res) + ' of ' + state.n + ' fonts') : (state.n + ' fonts');
      metaR.textContent = state.fams.length + ' families';
      if (!state.loaded) { metaL.textContent = 'Loading fonts\u2026'; metaR.textContent = ''; }
      sp.innerHTML = '';
      if (!rows.length) { var em = el('div', 'sf-empty', state.loaded ? 'No match' : 'Loading fonts\u2026'); em.style.position = 'absolute'; sp.appendChild(em); }
      firstFont();
    }
    function countFonts(res) { var n = 0, i; for (i = 0; i < res.length; i++) n += res[i].fonts.length; return n; }
    function firstFont() { hi = -1; for (var i = 0; i < rows.length; i++) if (rows[i].t === 'font') { hi = i; break; } }
    function render() {
      var top = list.scrollTop, a = Math.max(0, Math.floor(top / ROW_H) - 3), b = Math.min(rows.length, Math.ceil((top + LIST_H) / ROW_H) + 3), i, r, d, cur = opts.getPs ? opts.getPs() : '';
      if (!rows.length) return;
      sp.innerHTML = '';
      for (i = a; i < b; i++) {
        r = rows[i]; d = el('div', 'sf-row ' + (r.t === 'fam' ? 'fam' : (r.sty ? 'sty' : '')) + (i === hi ? ' hi' : '') + (r.f && r.f.ps === cur ? ' cur' : ''), r.text);
        d.style.top = (i * ROW_H) + 'px';
        if (r.t === 'font') { (function (f, ix) { d.onmousedown = function (e) { e.preventDefault(); pick(f); }; d.onmouseenter = function () { hi = ix; }; })(r.f, i); if (!r.sty) d.style.fontFamily = '"' + r.fam.replace(/"/g, '') + '", var(--font)'; }
        sp.appendChild(d);
      }
    }
    function renderRecent() {
      var r = recent(), i; rec.innerHTML = '';
      if (!r.length || q) { rec.style.display = 'none'; return; }
      rec.style.display = 'flex';
      for (i = 0; i < r.length; i++) (function (f) { var c = el('div', 'sf-chip', label(f)); c.title = label(f); c.onmousedown = function (e) { e.preventDefault(); pick(f); }; rec.appendChild(c); })(r[i]);
    }
    function refresh() { layout(); renderRecent(); list.scrollTop = 0; render(); }
    function scrollToCur() {
      var cur = opts.getPs ? opts.getPs() : '', i;
      for (i = 0; i < rows.length; i++) if (rows[i].f && rows[i].f.ps === cur) { list.scrollTop = Math.max(0, i * ROW_H - LIST_H / 2); break; }
      render();
    }
    function ensureVisible() { var y = hi * ROW_H; if (y < list.scrollTop) list.scrollTop = y; else if (y + ROW_H > list.scrollTop + LIST_H) list.scrollTop = y + ROW_H - LIST_H; render(); }
    function show() { open = true; q = ''; pop.classList.remove('hide'); layout(); renderRecent(); scrollToCur(); if (!state.loaded) load(function () { if (open) { layout(); renderRecent(); scrollToCur(); } }); }
    function close() { open = false; pop.classList.add('hide'); inp.value = curLabel(); }
    function pick(f) { pushRecent(f.ps); close(); if (opts.onPick) opts.onPick(f); }
    function move(dir) { var i = hi + dir; while (i >= 0 && i < rows.length && rows[i].t !== 'font') i += dir; if (i >= 0 && i < rows.length) { hi = i; ensureVisible(); } }
    list.onscroll = render;
    inp.onfocus = function () { show(); try { inp.select(); } catch (e) {} };
    inp.onblur = function () { setTimeout(close, 0); };
    inp.oninput = function () { q = inp.value; if (!open) show(); layout(); renderRecent(); list.scrollTop = 0; render(); };
    inp.onkeydown = function (e) {
      if (e.key === 'ArrowDown') { move(1); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { move(-1); e.preventDefault(); }
      else if (e.key === 'PageDown') { move(8); e.preventDefault(); }
      else if (e.key === 'PageUp') { move(-8); e.preventDefault(); }
      else if (e.key === 'Enter') { if (hi >= 0 && rows[hi] && rows[hi].f) pick(rows[hi].f); e.preventDefault(); inp.blur(); }
      else if (e.key === 'Escape') { inp.blur(); }
    };
    wrap.appendChild(inp); wrap.appendChild(pop);
    inp.value = curLabel();
    wrap.sync = function () { if (!open) inp.value = curLabel(); };
    state.listeners.push(function () { wrap.sync(); if (open) refresh(); });
    if (!state.loaded) load();
    return wrap;
  }

  window.SiphonFonts = {
    load: load, picker: picker, search: search, label: label, recent: recent, pushRecent: pushRecent,
    find: function (ps) { return state.byPs[ps] || null; },
    flat: function () { return state.flat; },
    families: function () { return state.fams; },
    count: function () { return state.n; },
    familyCount: function () { return state.fams.length; },
    source: function () { return state.source; },
    isLoaded: function () { return state.loaded; },
    onChange: function (fn) { state.listeners.push(fn); }
  };
})();
