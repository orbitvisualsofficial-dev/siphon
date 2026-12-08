/* Siphon shortcut layer (R0). window.SiphonKeys. ES5, no key hooks.
   Panel side of the helper in helper/siphon-keys.ps1 + helper/overlay.cs (RegisterHotKey only; registered only while After Effects or
   Premiere is the foreground app; the process stops when this panel closes).

   API
     SiphonKeys.bind(id, 'Ctrl+Alt+Space', {down, up}[, {overlay:'wheel'|'fx', mode:'hold'|'press'}])   ids 'wheel' and 'fx' get their overlay automatically
     SiphonKeys.unbind(id)
     SiphonKeys.captureButton(buttonEl, store[, {id, empty}])   click, press a shortcut; store.get()/set() hold a string 'Ctrl+K' or an object {combo:'Ctrl+K'}
     SiphonKeys.send(obj)       {type:'wheel', slices:[{id,label,icon[,leaves:[{id,label,icon}],layout,act]}]}  |  {type:'fx', query, items:[{name,kind,match,path,cat,key,fav,rank}]}
     SiphonKeys.onEvent(fn)     fn('wheel:null') | fn('wheel:align:left') | fn('wheel:cancel') | fn('fx:open') | fn('fx:query|text') | fn('fx:apply|name|kind|key') | fn('fx:close') | fn('key:<id>|down')
     SiphonKeys.setEnabled(bool) / enabled() / status() / onStatus(fn) / refreshTheme() / display(combo)
   Mouse side buttons: combos 'XButton1' (back) and 'XButton2' (forward), also 'Ctrl+XButton1'. The helper polls those two button states
   (no hook) while AE/Premiere is in front, so the click itself still reaches the app.
   Everything is guarded: if the helper cannot start, the panel keeps working (in-panel shortcuts of the tools stay). */
(function () {
  'use strict';
  var KEY_EN = 'siphon.keys.enabled', KEY_ANY = 'siphon.keys.any';
  var HOSTS = ['AfterFX', 'AfterFX (Beta)', 'Adobe Premiere Pro', 'Adobe Premiere Pro (Beta)'];
  var MOD = { alt: 1, ctrl: 2, shift: 4, meta: 8 };
  var NAMED = {
    Space: 32, Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34,
    ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    XButton1: 5, XButton2: 6,
    ',': 188, '.': 190, '/': 191, ';': 186, "'": 222, '[': 219, ']': 221, '\\': 220, '-': 189, '=': 187, '`': 192
  };
  var MODKEYS = { Control: 1, Shift: 1, Alt: 1, Meta: 1, AltGraph: 1 };

  var cp = null, pathm = null, fs = null;
  try { cp = require('child_process'); pathm = require('path'); fs = require('fs'); } catch (e) {}

  var binds = {};          /* id -> {combo, mods, vk, mode, overlay, down, up} */
  var bindState = {};      /* id -> 'pending' | 'ok' | 'fail' */
  var listeners = [], statusListeners = [];
  var child = null, ready = false, stopping = false, restarts = 0, lastErr = '', buf = '';
  var lastWheel = null, fxMap = [], sendBindsT = 0, themeT = 0;
  var capCb = null, capCancelCb = null, capPending = false;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function enabled() { return lsGet(KEY_EN) !== '0'; }

  /* ---------- combos ---------- */
  function keyName(e) {
    var k = e.key, c = e.code || '', m;
    if (k === ' ' || c === 'Space') return 'Space';
    if ((m = /^Key([A-Z])$/.exec(c))) return m[1];
    if ((m = /^Digit(\d)$/.exec(c))) return m[1];
    if (k && k.length === 1) return k.toUpperCase();
    return k || c || '';
  }
  function comboFromEvent(e) {
    var p = [];
    if (e.type && e.type.indexOf('mouse') === 0) {
      if (e.button !== 3 && e.button !== 4) return '';
      if (e.ctrlKey) p.push('Ctrl');
      if (e.altKey) p.push('Alt');
      if (e.shiftKey) p.push('Shift');
      if (e.metaKey) p.push('Meta');
      p.push(e.button === 3 ? 'XButton1' : 'XButton2');
      return p.join('+');
    }
    if (e.ctrlKey) p.push('Ctrl');
    if (e.altKey) p.push('Alt');
    if (e.shiftKey) p.push('Shift');
    if (e.metaKey) p.push('Meta');
    p.push(keyName(e));
    return p.join('+');
  }
  function vkOf(name) {
    var m;
    if (NAMED[name]) return NAMED[name];
    if (name.length === 1) {
      var c = name.toUpperCase().charCodeAt(0);
      if ((c >= 65 && c <= 90) || (c >= 48 && c <= 57)) return c;
      return 0;
    }
    if ((m = /^F(\d{1,2})$/.exec(name))) { var n = parseInt(m[1], 10); if (n >= 1 && n <= 24) return 111 + n; }
    return 0;
  }
  function parseCombo(s) {
    if (!s) return null;
    var parts = String(s).split('+'), mods = 0, key = '', i, q;
    if (String(s).slice(-2) === '++') { parts = String(s).slice(0, -2).split('+'); parts.push('+'); }
    for (i = 0; i < parts.length; i++) {
      q = parts[i];
      if (q === 'Ctrl') mods |= MOD.ctrl; else if (q === 'Alt') mods |= MOD.alt; else if (q === 'Shift') mods |= MOD.shift; else if (q === 'Meta') mods |= MOD.meta;
      else key = q;
    }
    var vk = key ? vkOf(key) : 0;
    if (!vk) return null;
    return { mods: mods, vk: vk, key: key, label: String(s), mouse: key === 'XButton1' ? 1 : (key === 'XButton2' ? 2 : 0) };
  }
  function warnFor(combo) {
    var c = parseCombo(combo);
    if (!c) return '';
    if (c.mouse) return '';
    if (!(c.mods & (MOD.ctrl | MOD.alt | MOD.meta)) && (c.key.length === 1 || c.key === 'Space'))
      return 'A plain key can clash with After Effects or Premiere shortcuts. A Ctrl or Alt combo is safer.';
    return '';
  }

  function display(combo) {
    var c = parseCombo(combo);
    if (!c || !c.mouse) return String(combo || '');
    var pre = String(combo).slice(0, String(combo).lastIndexOf(c.key));
    return pre + (c.mouse === 1 ? 'Mouse 4' : 'Mouse 5');
  }

  /* ---------- helper process ---------- */
  function helperPath() {
    var d = '';
    try { d = window.SiphonTools && window.SiphonTools.api && window.SiphonTools.api.extDir ? window.SiphonTools.api.extDir() : ''; } catch (e) {}
    if (!d) return '';
    return pathm ? pathm.join(d, 'helper', 'siphon-keys.ps1') : d + '/helper/siphon-keys.ps1';
  }
  function hasBinds() { for (var k in binds) if (binds.hasOwnProperty(k)) return true; return false; }
  function notifyStatus() { for (var i = 0; i < statusListeners.length; i++) { try { statusListeners[i](status()); } catch (e) {} } }
  function status() {
    var b = {}, k;
    for (k in binds) if (binds.hasOwnProperty(k)) b[k] = bindState[k] || 'pending';
    return { enabled: enabled(), running: !!child, ready: ready, error: lastErr, binds: b };
  }
  function write(obj) {
    if (!child || !child.stdin || !ready) return false;
    try { child.stdin.write(JSON.stringify(obj) + '\n', 'utf8'); return true; } catch (e) { return false; }
  }
  function toHex(v) {
    v = String(v || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v;
    if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    var m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(v);
    if (m) { var h = function (n) { n = Math.max(0, Math.min(255, +n)); return (n < 16 ? '0' : '') + n.toString(16); }; return '#' + h(m[1]) + h(m[2]) + h(m[3]); }
    return '';
  }
  function themeMsg() {
    var cs = null, o = { type: 'theme' }, map = { accent: '--accent', bg: '--bg', panel: '--s2', text: '--t1' }, k, v;
    try { cs = getComputedStyle(document.documentElement); } catch (e) {}
    if (!cs) return null;
    for (k in map) { v = toHex(cs.getPropertyValue(map[k])); if (v) o[k] = v; }
    return o;
  }
  function pushTheme() { var t = themeMsg(); if (t) write(t); }
  function refreshTheme() { clearTimeout(themeT); themeT = setTimeout(pushTheme, 300); }
  function sendBinds() {
    clearTimeout(sendBindsT);
    sendBindsT = setTimeout(function () {
      var list = [], k, b;
      for (k in binds) if (binds.hasOwnProperty(k)) {
        b = binds[k];
        list.push({ id: k, mods: b.mods, vk: b.vk, mouse: b.mouse || 0, mode: b.mode, overlay: b.overlay });
        bindState[k] = 'pending';
      }
      write({ type: 'bind', hosts: lsGet(KEY_ANY) === '1' ? ['*'] : HOSTS, binds: list });
      notifyStatus();
    }, 40);
  }
  function flush() {
    pushTheme();
    if (lastWheel) write(lastWheel);
    sendBinds();
    if (capPending) write({ type: 'capture' });
  }
  function ensure() {
    if (process.platform !== 'win32') return;   /* RegisterHotKey helper is Windows only */
    if (child || stopping || !cp || !enabled() || (!hasBinds() && !capPending)) return;
    var ps1 = helperPath();
    if (!ps1) { lastErr = 'Panel folder not found'; notifyStatus(); return; }
    try { if (fs && !fs.existsSync(ps1)) { lastErr = 'helper/siphon-keys.ps1 is missing'; notifyStatus(); return; } } catch (e0) {}
    var args = ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-OwnerPid', String(process.pid)];
    var c;
    try { c = cp.spawn('powershell.exe', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { lastErr = 'Could not start the helper: ' + (e && e.message || e); notifyStatus(); return; }
    child = c; ready = false; buf = ''; lastErr = '';
    var errBuf = '';
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', function (d) {
      buf += d;
      var i;
      while ((i = buf.indexOf('\n')) >= 0) { var line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (line) handleLine(line); }
    });
    c.stderr.setEncoding('utf8');
    c.stderr.on('data', function (d) { errBuf = (errBuf + d).slice(-400); });
    c.on('error', function (e) { lastErr = 'Helper error: ' + (e && e.message || e); });
    c.on('exit', function (code) {
      if (child === c) { child = null; ready = false; }
      if (!stopping) {
        if (errBuf) lastErr = errBuf.replace(/\s+/g, ' ').trim().slice(0, 160);
        else if (code) lastErr = 'Helper stopped (code ' + code + ')';
        restarts++;
        if (restarts <= 3 && enabled() && hasBinds()) setTimeout(ensure, 1200 * restarts);
      }
      notifyStatus();
    });
    try { c.stdin.on('error', function () {}); } catch (e2) {}
    notifyStatus();
  }
  function stop() {
    stopping = true;
    var c = child;
    if (c) {
      try { c.stdin.write(JSON.stringify({ type: 'quit' }) + '\n'); } catch (e) {}
      try { c.stdin.end(); } catch (e1) {}
      setTimeout(function () { try { c.kill(); } catch (e2) {} }, 600);
    }
    child = null; ready = false;
    setTimeout(function () { stopping = false; }, 800);
    notifyStatus();
  }

  /* ---------- events from the helper ---------- */
  function dispatch(ev) { for (var i = 0; i < listeners.length; i++) { try { listeners[i](ev); } catch (e) {} } }
  function handleLine(line) {
    var p = line.split('|'), t = p[0], b, it;
    if (t === 'ready') { ready = true; restarts = 0; flush(); notifyStatus(); return; }
    if (t === 'captured' || (t === 'capture' && p[1] === 'cancel')) {
      var cb = capCb, ccb = capCancelCb;
      capPending = false; capCb = null; capCancelCb = null;
      if (!hasBinds() && child) stop();
      if (t === 'captured' && p[1] && cb) { try { cb(p.slice(1).join('|')); } catch (e) {} }
      else if (t === 'captured' && !p[1] && cb) { try { cb(''); } catch (e1) {} }
      else if (ccb) { try { ccb(); } catch (e2) {} }
      return;
    }
    if (t === 'bound') { bindState[p[1]] = p[2] === 'ok' ? 'ok' : 'fail'; notifyStatus(); return; }
    if (t === 'key') {
      b = binds[p[1]];
      try { if (b) { if (p[2] === 'down' && b.down) b.down(); else if (p[2] === 'up' && b.up) b.up(); } } catch (e) {}
      dispatch('key:' + p[1] + '|' + p[2]);
      return;
    }
    if (t === 'wheel') { dispatch('wheel:' + p.slice(1).join('|')); return; }
    if (t === 'fx') {
      if (p[1] === 'open') dispatch('fx:open');
      else if (p[1] === 'q') dispatch('fx:query|' + p.slice(2).join('|'));
      else if (p[1] === 'apply') {
        it = fxMap[parseInt(p[2], 10)];
        if (it) dispatch('fx:apply|' + (it.name || '') + '|' + (it.kind || '') + '|' + (it.key || ''));
      } else if (p[1] === 'close') dispatch('fx:close');
      return;
    }
    if (t === 'log') { try { console.log('[siphon-keys] ' + p.slice(1).join('|')); } catch (e) {} }
  }

  /* ---------- public ---------- */
  function bind(id, combo, handlers, opts) {
    opts = opts || {};
    var c = parseCombo(combo);
    if (!c) throw new Error('Unknown shortcut: ' + combo);
    var overlay = opts.overlay !== undefined ? opts.overlay : (id === 'wheel' || id === 'fx' ? id : '');
    var mode = opts.mode || (overlay === 'wheel' ? 'hold' : 'press');
    handlers = handlers || {};
    binds[id] = { combo: combo, mods: c.mods, vk: c.vk, mouse: c.mouse, mode: mode, overlay: overlay, down: handlers.down, up: handlers.up };
    bindState[id] = 'pending';
    if (!child) ensure(); else sendBinds();
    notifyStatus();
    return true;
  }
  function unbind(id) {
    delete binds[id]; delete bindState[id];
    if (child && hasBinds()) sendBinds();
    else if (child && !hasBinds()) stop();
    notifyStatus();
  }
  function send(obj) {
    if (!obj || typeof obj !== 'object') return false;
    var items, i, out;
    if (obj.type === 'fx') {
      items = obj.items || []; fxMap = items; out = [];
      for (i = 0; i < items.length; i++) out.push({ id: String(i), name: items[i].name || '', tag: items[i].kind === 'preset' ? 'Preset' : (items[i].kind === 'effect' ? (items[i].cat || 'Effect') : (items[i].kind || items[i].cat || '')) });
      return write({ type: 'fxresults', items: out });
    }
    if (obj.type === 'wheel') {
      var sl = [], s, lv, k, o;
      for (i = 0; i < (obj.slices || []).length; i++) {
        s = obj.slices[i]; o = { id: s.id, label: s.label || s.id, icon: s.icon || s.id };
        if (s.leaves && s.leaves.length) {  /* second ring: leaves [{id,label,icon}], layout 'ring'|'grid', act = releasing on the slice itself runs it */
          lv = [];
          for (k = 0; k < s.leaves.length; k++) lv.push({ id: s.leaves[k].id, label: s.leaves[k].label || s.leaves[k].id, icon: s.leaves[k].icon || s.leaves[k].id });
          o.leaves = lv; o.layout = s.layout || 'ring'; if (s.act) o.act = true;
        }
        sl.push(o);
      }
      lastWheel = { type: 'wheel', slices: sl };
      return write(lastWheel);
    }
    return write(obj);
  }
  function onEvent(fn) { if (typeof fn === 'function') listeners.push(fn); }
  function onStatus(fn) { if (typeof fn === 'function') statusListeners.push(fn); }
  function setEnabled(on) {
    lsSet(KEY_EN, on ? '1' : '0');
    if (!on) stop(); else { restarts = 0; ensure(); }
    notifyStatus();
  }

  /* ---------- capture through the helper (side buttons / keys the panel does not receive) ---------- */
  function helperCapture(onCombo, onCancel) {
    if (!enabled() || !cp) return false;
    capCb = onCombo; capCancelCb = onCancel; capPending = true;
    if (child) { if (ready) write({ type: 'capture' }); } else ensure();
    return true;
  }
  function cancelHelperCapture() {
    var was = capPending;
    capPending = false; capCb = null; capCancelCb = null;
    if (was) { write({ type: 'capturecancel' }); if (!hasBinds() && child) stop(); }
  }

  /* ---------- "press a shortcut" button ---------- */
  function captureButton(el, store, opts) {
    opts = opts || {};
    if (!el || !store || el.__skCap) return null;
    el.__skCap = 1; el.classList.add('sk-cap');
    var capturing = false;
    function cur() { var v = store.get(); return typeof v === 'string' ? v : ((v && v.combo) || ''); }
    function show() {
      el.textContent = cur() ? display(cur()) : (opts.empty || 'Not set');
      var st = opts.id ? bindState[opts.id] : '';
      el.classList.toggle('bad', st === 'fail');
      el.title = st === 'fail' ? 'Another program already uses this shortcut. Pick a different one.' : (warnFor(cur()) || 'Click, then press a shortcut');
    }
    var MEV = ['mousedown', 'mouseup', 'auxclick', 'click'];
    function stopCap() {
      if (!capturing) return;
      capturing = false; el.classList.remove('cap');
      document.removeEventListener('keydown', onKey, true);
      for (var i = 0; i < MEV.length; i++) document.removeEventListener(MEV[i], onMouse, true);
      window.removeEventListener('blur', stopCap);
      cancelHelperCapture();
      show();
    }
    function onMouse(e) {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault(); e.stopPropagation();
      if (e.type === 'mousedown') { commit(comboFromEvent(e)); stopCap(); }
    }
    function commit(combo) {
      var v = store.get(), nv, k;
      if (v && typeof v === 'object') { nv = {}; for (k in v) if (v.hasOwnProperty(k)) nv[k] = v[k]; nv.combo = combo; } else nv = combo;
      store.set(nv);
    }
    function onKey(e) {
      if (MODKEYS[e.key]) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stopCap(); return; }
      commit((e.key === 'Backspace' || e.key === 'Delete') ? '' : comboFromEvent(e));
      stopCap();
    }
    el.addEventListener('click', function () {
      if (capturing) { stopCap(); return; }
      capturing = true; el.classList.add('cap'); el.textContent = 'Press a key or mouse button (Esc cancels, Backspace clears)';
      document.addEventListener('keydown', onKey, true);
      for (var i = 0; i < MEV.length; i++) document.addEventListener(MEV[i], onMouse, true);
      /* the helper also listens while capturing: it sees the side buttons even when the panel does not get them */
      helperCapture(function (combo) { if (!capturing) return; commit(combo); stopCap(); }, function () { /* Esc: the keydown handler above ends it */ });
    });
    onStatus(function () { if (!capturing) show(); });
    show();
    return { refresh: show };
  }

  /* ---------- settings switch (Settings > General) ---------- */
  function mountSettings() {
    var host = document.getElementById('setGeneral'), save = document.getElementById('sSave');
    if (!host || document.getElementById('skEnable')) return;
    var grp = document.createElement('div');
    grp.className = 'grp';
    grp.innerHTML = '<label class="chk"><span>Siphon shortcut helper</span><input type="checkbox" id="skEnable" class="sw"></label>' +
      '<p class="note sk-note" id="skNote"></p>';
    if (save && save.parentNode === host) host.insertBefore(grp, save); else host.appendChild(grp);
    var cb = document.getElementById('skEnable'), note = document.getElementById('skNote');
    cb.checked = enabled();
    cb.onchange = function () { setEnabled(cb.checked); };
    function paint() {
      var s = status(), t;
      if (process.platform !== 'win32') t = 'Windows only. Global shortcuts and mouse side buttons are not available on Mac; tool shortcuts work while this panel has focus.';
      else if (!s.enabled) t = 'Off. Tool shortcuts only work while this panel has focus.';
      else if (s.error) t = 'Problem: ' + s.error;
      else if (!hasBinds()) t = 'On. Set a shortcut in Settings > Shortcuts.';
      else if (s.ready) { var bad = [], k; for (k in s.binds) if (s.binds[k] === 'fail') bad.push(k); t = bad.length ? 'Running. Shortcut in use elsewhere: ' + bad.join(', ') : 'Running. Shortcuts work anywhere in After Effects and Premiere.'; }
      else t = s.running ? 'Starting...' : 'On';
      note.textContent = t;
    }
    onStatus(paint); paint();
  }

  window.SiphonKeys = {
    bind: bind, unbind: unbind, send: send, onEvent: onEvent, onStatus: onStatus, captureButton: captureButton,
    setEnabled: setEnabled, enabled: enabled, status: status, refreshTheme: refreshTheme, warnFor: warnFor, parseCombo: parseCombo, comboFromEvent: comboFromEvent,
    stop: stop, display: display,
    _t: { handleLine: handleLine, vkOf: vkOf, toHex: toHex, binds: binds, fxMap: function () { return fxMap; } }
  };

  function init() {
    mountSettings();
    try {
      new MutationObserver(refreshTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    } catch (e) {}
    window.addEventListener('beforeunload', stop);
    window.addEventListener('unload', stop);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
