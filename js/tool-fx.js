/* Siphon FX console (round 3). No Tools card any more: the shortcut and the data are bound at load,
   the settings UI is rendered by Settings > Shortcuts via window.SiphonFxSettings.build(el).
   Ranking: js/fxrank.js (window.SiphonFxRank). Shortcut layer: js/hotkeys.js (window.SiphonKeys):
     bind('fx', combo, {down}), captureButton(el, store), send({type:'fx', query, items}), onEvent(fn)
     events: 'fx:open', 'fx:query|text', 'fx:apply|name|kind|key', 'fx:close' */
(function () {
  'use strict';
  var TOOLS = window.SiphonTools;
  if (!TOOLS || !TOOLS.api) return;
  var api = TOOLS.api;
  var JSX = 't-fx.jsx';
  var DEFAULT_COMBO = 'Ctrl+Alt+Space';
  var KIND = { E: 'Effect', P: 'Preset', V: 'Video', A: 'Audio' };
  var KIND_OUT = { E: 'effect', P: 'preset', V: 'Video effect', A: 'Audio effect' };

  function rankFn() { return window.SiphonFxRank && window.SiphonFxRank.rank; }
  function fallbackRank(q, items, ctx, limit) {
    q = String(q || '').toLowerCase();
    var out = [], i;
    if (!q) return out;
    for (i = 0; i < items.length && out.length < limit; i++) if (items[i].l.indexOf(q) >= 0) out.push(items[i]);
    return out;
  }
  function mk(t, n, m, c, f) {
    return { k: t + '|' + (f || m || n), t: t, n: n, m: m || '', c: c || '', f: f || '', l: n.toLowerCase() };
  }
  /* host dump lines: type \t name \t match \t category-or-path (presets: type \t name \t path \t category) */
  function parse(txt) {
    var lines = String(txt || '').split('\n'), out = [], i, p;
    for (i = 0; i < lines.length; i++) {
      p = lines[i].replace(/\r$/, '').split('\t');
      if (p.length < 2 || !p[1]) continue;
      if (p[0] === 'P') out.push(mk('P', p[1], '', p[3], p[2]));
      else if (p[0] === 'E' || p[0] === 'V' || p[0] === 'A') out.push(mk(p[0], p[1], p[2], p[3], ''));
    }
    return out;
  }

  /* ---- node: cache + usage ---- */
  function nodeReq(name) {
    try {
      if (typeof require === 'function') return require(name);
      if (window.cep_node && window.cep_node.require) return window.cep_node.require(name);
    } catch (e) {}
    return null;
  }
  function dataFile(name) {
    var path = nodeReq('path'), env = null;
    try { env = (typeof process !== 'undefined' && process.env) ? process.env.APPDATA : null; } catch (e) {}
    var P = (typeof window !== 'undefined') ? window.SiphonPlatform : null;
    if (P && path) { var dd = P.dataDir(); return dd ? { dir: dd, file: path.join(dd, name) } : null; }
    if (!path || !env) return null;
    return { dir: path.join(env, 'Siphon'), file: path.join(env, 'Siphon', name) };
  }
  function cacheName(host) { return host === 'AE' ? 'fx-cache-ae.json' : 'fx-cache-ppro.json'; }
  function readCache(host) {
    var fs = nodeReq('fs'), c = dataFile(cacheName(host));
    if (!fs || !c) return null;
    try {
      var j = JSON.parse(fs.readFileSync(c.file, 'utf8')), out = [], i, r;
      if (!j || !j.items) return null;
      for (i = 0; i < j.items.length; i++) { r = j.items[i]; out.push(mk(r[0], r[1], r[2], r[3], r[4])); }
      return { items: out, time: j.time || 0 };
    } catch (e) { return null; }
  }
  function writeCache(host, items) {
    var fs = nodeReq('fs'), c = dataFile(cacheName(host)), rows = [], i, it;
    if (!fs || !c) return;
    for (i = 0; i < items.length; i++) { it = items[i]; rows.push([it.t, it.n, it.m, it.c, it.f]); }
    try { try { fs.mkdirSync(c.dir); } catch (e1) {} fs.writeFileSync(c.file, JSON.stringify({ v: 1, host: host, time: Date.now(), items: rows }), 'utf8'); } catch (e) {}
  }
  var usage = null, usageTimer = 0;
  function loadUsage() {
    if (usage) return usage;
    usage = {};
    var fs = nodeReq('fs'), c = dataFile('fx-usage.json');
    if (fs && c) { try { usage = JSON.parse(fs.readFileSync(c.file, 'utf8')) || {}; } catch (e) { usage = {}; } }
    return usage;
  }
  function writeUsageNow() {
    var fs = nodeReq('fs'), c = dataFile('fx-usage.json');
    if (!fs || !c || !usage) return;
    try { try { fs.mkdirSync(c.dir); } catch (e1) {} fs.writeFileSync(c.file, JSON.stringify(usage), 'utf8'); } catch (e) {}
  }
  function saveUsageSoon() { clearTimeout(usageTimer); usageTimer = setTimeout(writeUsageNow, 600); }
  function bump(k) {
    var u = loadUsage(), r = u[k] || { n: 0, t: 0 };
    r.n++; r.t = Date.now(); u[k] = r;
    saveUsageSoon();
  }

  /* ---- shared state (lives for the whole panel session, not tied to any UI) ---- */
  var st = api.store('fx', { fav: [] }), keySt = api.store('fx-key', { combo: DEFAULT_COMBO });
  var cur = st.get() || { fav: [] };
  if (!cur.fav) cur.fav = [];
  var items = [], byKey = {}, host = '', busy = false, shown = [], bound = '', evHooked = false, ui = null;

  function isFav(k) { return cur.fav.indexOf(k) >= 0; }
  function toggleFav(k) {
    var i = cur.fav.indexOf(k);
    if (i >= 0) cur.fav.splice(i, 1); else cur.fav.unshift(k);
    st.set(cur);
  }
  function say(msg) { if (ui) ui.status.textContent = msg; }
  function ctx() { return { usage: loadUsage(), fav: cur.fav, now: Date.now() }; }
  function doRank(q, n) {
    var f = rankFn() || fallbackRank;
    try { return f(q, items, ctx(), n); } catch (e) { return fallbackRank(q, items, ctx(), n); }
  }
  function summary() {
    var e = 0, p = 0, i;
    for (i = 0; i < items.length; i++) { if (items[i].t === 'P') p++; else e++; }
    say(items.length ? (e + ' effects' + (p ? ', ' + p + ' presets' : '') + ' - ' + (host === 'AE' ? 'applies to selected layers' : 'applies to selected clips')) : 'No list yet. Press Refresh effect list');
  }
  function setItems(arr) {
    var i;
    items = arr; byKey = {};
    for (i = 0; i < arr.length; i++) byKey[arr[i].k] = arr[i];
    if (ui) ui.render();
    summary();
  }

  function enc(s) { return encodeURIComponent(s || ''); }
  function apply(it, rowEl) {
    if (!it) return;
    if (it.t === 'P' && host !== 'AE') { api.toast('Presets work in After Effects only', 3500); return; }
    var args = 'kind=' + it.t + ';name=' + enc(it.n) + ';match=' + enc(it.m) + ';path=' + enc(it.f);
    api.run(rowEl || null, JSX, 'siphonFxApply', args, function (ok) {
      if (ok) { bump(it.k); if (ui && !ui.input.value.trim()) ui.render(); }
    });
  }

  /* ---- data load: cache first, rescan in the background when old ---- */
  function load() {
    if (!host) return;
    var c = readCache(host);
    if (c && c.items.length) {
      setItems(c.items);
      if (Date.now() - c.time > 86400000) scan(true);
      return;
    }
    scan(false);
  }
  function scan(quiet) {
    if (busy || !host) return;
    busy = true; if (ui) ui.refresh.classList.add('flash'); if (!quiet) say('Scanning...');
    var h0 = host;
    api.call(JSX, 'siphonFxList', '', function (ok, msg) {
      busy = false; if (ui) ui.refresh.classList.remove('flash');
      if (h0 !== host) return;
      if (!ok) { if (!quiet || !items.length) { say(msg || 'Could not read effects'); api.toast(msg || 'Could not read effects', 4000); } return; }
      var arr = parse(msg);
      if (!arr.length) { if (!items.length) say('Host returned no effects'); return; }
      writeCache(h0, arr);
      setItems(arr);
    });
  }
  function ensureData() {
    if (!items.length && host) { var c = readCache(host); if (c && c.items.length) setItems(c.items); else scan(false); }
  }

  /* ---- pop-up search (drawn by the shortcut helper) ---- */
  function cfg(q, arr) {
    var out = [], i, it;
    for (i = 0; i < arr.length; i++) {
      it = arr[i];
      out.push({ name: it.n, kind: KIND_OUT[it.t] || it.t, match: it.m, path: it.f, cat: it.c, key: it.k, fav: isFav(it.k), rank: i });
    }
    return { type: 'fx', query: q, host: host, items: out };
  }
  function sendList(q) {
    var K = window.SiphonKeys;
    if (!K || !K.send) return;
    shown = doRank(q, 8);
    try { K.send(cfg(q, shown)); } catch (e) {}
  }
  function find(name, kind, key) {
    var i;
    if (key && byKey[key]) return byKey[key];
    for (i = 0; i < shown.length; i++) if (shown[i].n === name) return shown[i];
    for (i = 0; i < items.length; i++) if (items[i].n === name) return items[i];
    return null;
  }
  function onKeyEvent(ev) {
    var cmd, q = '', name = '', kind = '', key = '', parts, it;
    if (ev && typeof ev === 'object') {
      cmd = String(ev.type || ev.cmd || ''); q = ev.query || ev.text || ''; name = ev.name || ''; kind = ev.kind || ''; key = ev.key || '';
    } else {
      parts = String(ev || '').replace(/\r?\n$/, '').split('|');
      cmd = parts[0];
      if (cmd === 'fx:query') q = parts.slice(1).join('|');
      else if (cmd === 'fx:apply') { name = parts[1] || ''; kind = parts[2] || ''; key = parts[3] || ''; }
    }
    if (cmd.indexOf('fx') !== 0) return;
    cmd = cmd.replace(/^fx:?/, '');
    if (cmd === 'open') { ensureData(); sendList(''); }
    else if (cmd === 'query') sendList(q);
    else if (cmd === 'apply') {
      it = find(name, kind, key);
      if (it) apply(it, null); else api.toast('Effect not found. Refresh the list', 3500);
    }
  }
  function openFromKey() { ensureData(); sendList(''); }

  function combo() { var c = keySt.get(); return (c && c.combo) || ''; }
  function keyNoteText() {
    var K = window.SiphonKeys, c = combo(), w = '';
    if (!K || !K.bind) return 'Shortcut helper not loaded.';
    if (!c) return 'No shortcut set. Click the button and press one, or a mouse side button.';
    try { if (K.warnFor) w = K.warnFor(c); } catch (e) {}
    return w || ('Press ' + c + ' in the app, type, Enter to apply.');
  }
  function paintKey() { if (ui) { ui.keyNote.textContent = keyNoteText(); if (ui.keyBtn && !window.SiphonKeys) ui.keyBtn.textContent = combo() || 'Not set'; } }
  function bindKey() {
    var K = window.SiphonKeys, c = combo();
    if (!K || !K.bind) { paintKey(); return false; }
    if (!evHooked && K.onEvent) { evHooked = true; try { K.onEvent(onKeyEvent); } catch (e0) {} }
    if (!c) {
      if (bound && K.unbind) { try { K.unbind('fx'); } catch (e1) {} }
      bound = ''; paintKey(); return true;
    }
    if (c !== bound) {
      try { K.bind('fx', c, { down: openFromKey, up: function () {} }); bound = c; }
      catch (e) { if (ui) ui.keyNote.textContent = 'Could not set that shortcut'; return false; }
    }
    paintKey();
    return true;
  }
  function setCombo(v) {
    keySt.set({ combo: v || '' });
    bindKey();
    if (ui && ui.keyCap && ui.keyCap.refresh) ui.keyCap.refresh();
    else if (ui) ui.keyBtn.textContent = v || 'Not set';
  }

  api.onHost(function (hh) {
    if (hh === host) return;
    host = hh; items = []; byKey = {};
    if (ui) ui.render();
    load();
  });
  bindKey();
  setTimeout(bindKey, 1500);

  /* ---- Settings UI (one row in Settings > Shortcuts; ctx comes from shortcuts.js) ---- */
  function build(el, ctx) {
    var h = api.h;
    ctx = ctx || {};
    var right = ctx.right || el;
    var keyBtn = h('button', 'tbtn sc-key', combo() || 'Not set'); keyBtn.type = 'button';
    keyBtn.title = 'Click, then press a shortcut or a mouse side button';
    right.appendChild(keyBtn);
    var keyNote = h('div', 'tnote sc-note', '');
    var status = h('div', 'tnote sc-note fxstat', '');

    var menuBtn = null;
    if (ctx.menu) {
      menuBtn = ctx.menu(right, [
        { label: 'Refresh effects', fn: function () { scan(false); } },
        { label: 'Clear usage', fn: function () { usage = {}; writeUsageNow(); summary(); api.toast('FX usage cleared'); } },
        { label: 'Clear shortcut', fn: function () { setCombo(''); } },
        { label: 'Reset shortcut', fn: function () { setCombo(DEFAULT_COMBO); } }
      ]);
    }
    /* the list preview is gone; keep the bits the scanner and apply code touch */
    var input = { value: '' };
    ui = { keyBtn: keyBtn, keyNote: keyNote, status: status, refresh: menuBtn || h('span'), input: input, render: function () {}, keyCap: null };

    function hookCapture() {
      var K = window.SiphonKeys;
      if (ui.keyCap || !K || !K.captureButton) return;
      var proxy = { get: function () { return keySt.get(); }, set: function (v) { setCombo(typeof v === 'string' ? v : (v && v.combo) || ''); } };
      try { ui.keyCap = K.captureButton(keyBtn, proxy, { id: 'fx', empty: 'Not set' }); } catch (e) {}
    }
    hookCapture();
    setTimeout(function () { hookCapture(); paintKey(); }, 1500);
    paintKey(); summary();
  }

  window.SiphonFxSettings = { build: build };
  window.SiphonFxSettings.__test = { parse: parse, mk: mk };
})();
