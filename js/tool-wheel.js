/* Siphon layer wheel (round 3). No Tools card any more: the shortcut is bound at load, the settings UI is rendered by
   Settings > Shortcuts via window.SiphonWheelSettings.build(el). No other globals.
   Hold the shortcut: a wheel opens, hover a slice, release to create.
   - Anywhere in AE/Premiere: via the shortcut helper (window.SiphonKeys). The helper draws the overlay and emits "wheel:<kind>".
   - Fallback: while the panel has focus, a keyboard shortcut opens the panel's own popup wheel. */
(function () {
  'use strict';
  var TOOLS = window.SiphonTools;
  if (!TOOLS || !TOOLS.api) return;
  var api = TOOLS.api;
  var JSX = 't-wheel.jsx';
  var KINDS = [
    { id: 'null', name: 'Null', ic: '<rect x="-5" y="-5" width="10" height="10" fill="none" stroke-dasharray="2 2"/>' },
    { id: 'adj', name: 'Adjustment', ic: '<circle r="5" fill="none"/><path d="M0 -5V5"/>' },
    { id: 'solid', name: 'Solid', ic: '<rect x="-5" y="-5" width="10" height="10" rx="1.5" fill="none"/>' }
  ];
  var NS = 'http://www.w3.org/2000/svg';
  var MODS = { Control: 1, Shift: 1, Alt: 1, Meta: 1 };
  function pt(r, deg) { var a = (deg - 90) * Math.PI / 180; return [Math.cos(a) * r, Math.sin(a) * r]; }
  function slicePath(r0, r1, d0, d1) {
    var a = pt(r1, d0), b = pt(r1, d1), c = pt(r0, d1), d = pt(r0, d0);
    return 'M' + a[0] + ' ' + a[1] + 'A' + r1 + ' ' + r1 + ' 0 0 1 ' + b[0] + ' ' + b[1] + 'L' + c[0] + ' ' + c[1] + 'A' + r0 + ' ' + r0 + ' 0 0 0 ' + d[0] + ' ' + d[1] + 'Z';
  }
  function sv(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }

  /* keyboard combo helpers for the panel-focus fallback: "Ctrl+Alt+W" */
  function keyName(e) {
    var k = e.key;
    if (k === ' ' || e.code === 'Space') return 'Space';
    if (k && k.length === 1) return k.toUpperCase();
    return k || e.code || '';
  }
  function comboFromEvent(e) {
    var p = [];
    if (e.ctrlKey) p.push('Ctrl');
    if (e.altKey) p.push('Alt');
    if (e.shiftKey) p.push('Shift');
    if (e.metaKey) p.push('Meta');
    p.push(keyName(e));
    return p.join('+');
  }
  function parseCombo(s) {
    if (!s) return null;
    var parts = String(s).split('+'), o = { ctrl: false, alt: false, shift: false, meta: false, key: '' }, i, q;
    for (i = 0; i < parts.length; i++) {
      q = parts[i];
      if (q === 'Ctrl') o.ctrl = true; else if (q === 'Alt') o.alt = true;
      else if (q === 'Shift') o.shift = true; else if (q === 'Meta') o.meta = true;
      else o.key = q;
    }
    return o.key ? o : null;
  }
  function matches(c, e) {
    return c && keyName(e) === c.key && e.ctrlKey === c.ctrl && e.altKey === c.alt && e.shiftKey === c.shift && e.metaKey === c.meta;
  }
  function typing(t) {
    if (!t || !t.tagName) return false;
    var n = t.tagName.toUpperCase();
    return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || !!t.isContentEditable;
  }

  /* ---- shared state ---- */
  var st = api.store('wheel', { color: '#8a8a8f', combo: '' });
  var cfg = st.get(); if (!cfg || typeof cfg !== 'object') cfg = {};
  if (!cfg.color) cfg.color = '#8a8a8f';
  if (typeof cfg.combo !== 'string') cfg.combo = '';
  var ppro = false, lastMake = 0, ui = null, bound = false;
  var popOpen = false, hot = -1, popSvg = null, popGroups = [];
  var combo = parseCombo(cfg.combo);
  var pop = null, box = null;

  function create(kind) {
    var now = new Date().getTime();
    if (now - lastMake < 400) return; /* helper and panel may both see one release */
    lastMake = now;
    if (ppro) { api.toast('Wheel is After Effects only', 3000); return; }
    api.run(null, JSX, 'siphonWheelMake', 'kind=' + kind + ';color=' + String(cfg.color).replace('#', ''));
  }

  /* ---- popup wheel (panel focus fallback) ---- */
  function makeWheel(bind) {
    var s = sv('svg', { 'class': 'wh-svg', viewBox: '-100 -100 200 200' });
    var groups = [], i, g, p, m, c, t;
    for (i = 0; i < 3; i++) {
      g = sv('g', { 'class': 'wh-g' });
      p = sv('path', { 'class': 'wh-sl', d: slicePath(30, 96, i * 120 + 1, i * 120 + 119) });
      m = pt(66, i * 120 + 60);
      c = sv('g', { 'class': 'wh-ic', transform: 'translate(' + m[0] + ',' + (m[1] - 8) + ')' });
      c.innerHTML = KINDS[i].ic;
      t = sv('text', { 'class': 'wh-t', x: m[0], y: m[1] + 12 });
      t.textContent = KINDS[i].name;
      g.appendChild(p); g.appendChild(c); g.appendChild(t);
      (function (k, gg) {
        gg.addEventListener('click', function () {
          gg.classList.add('flash'); setTimeout(function () { gg.classList.remove('flash'); }, 260);
          create(k); closePop();
        });
      })(KINDS[i].id, g);
      s.appendChild(g); groups.push(g);
    }
    var cc = sv('circle', { 'class': 'wh-c', r: 26 });
    var x = sv('path', { 'class': 'wh-x', d: 'M-6 -6L6 6M6 -6L-6 6' });
    cc.addEventListener('click', closePop);
    s.appendChild(cc); s.appendChild(x);
    if (bind) bind(groups);
    return s;
  }
  function setHot(i) {
    var k;
    if (i === hot) return;
    hot = i;
    for (k = 0; k < popGroups.length; k++) { if (k === i) popGroups[k].classList.add('hot'); else popGroups[k].classList.remove('hot'); }
  }
  function openPop() {
    if (popOpen) return;
    if (!popSvg) { popSvg = makeWheel(function (g) { popGroups = g; }); box.appendChild(popSvg); }
    popOpen = true; hot = -1; setHot(-1);
    pop.classList.add('on');
  }
  function closePop() { popOpen = false; if (pop) pop.classList.remove('on'); setHot(-1); }
  function commitPop() {
    var h = hot;
    closePop();
    if (h >= 0 && h < KINDS.length) create(KINDS[h].id);
  }
  function initPop() {
    if (pop || !document.body) return;
    pop = api.h('div', 'wh-pop'); box = api.h('div', 'wh-box');
    pop.appendChild(box);
    document.body.appendChild(pop);
    pop.addEventListener('mousemove', function (e) {
      if (!popSvg) return;
      var r = popSvg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = e.clientX - cx, dy = e.clientY - cy, d = Math.sqrt(dx * dx + dy * dy), a;
      if (d < 26 * r.width / 200) { setHot(-1); return; }
      a = Math.atan2(dx, -dy) * 180 / Math.PI; /* 0 = top, clockwise */
      if (a < 0) a += 360;
      setHot(Math.min(KINDS.length - 1, Math.floor(a / 120)));
    });
    pop.addEventListener('click', function (e) { if (e.target === pop) closePop(); });
  }
  var capturing = false;   /* own fallback capture is active (only when hotkeys.js is missing) */
  document.addEventListener('keydown', function (e) {
    if (capturing || !combo) return;
    if (popOpen && e.key === 'Escape') { e.preventDefault(); closePop(); return; }
    if (e.repeat) { if (popOpen && matches(combo, e)) e.preventDefault(); return; }
    if (typing(e.target) || !matches(combo, e)) return;
    e.preventDefault();
    initPop(); openPop();
  });
  document.addEventListener('keyup', function (e) {
    if (!popOpen || !combo) return;
    if (keyName(e) === combo.key || (e.key === 'Control' && combo.ctrl) || (e.key === 'Alt' && combo.alt) || (e.key === 'Shift' && combo.shift) || (e.key === 'Meta' && combo.meta)) {
      e.preventDefault();
      commitPop();
    }
  });
  window.addEventListener('blur', function () { if (popOpen) closePop(); });

  /* ---- helper contract: bind the combo, send the wheel config, listen for wheel:<kind> ---- */
  function pushHelper() {
    var K = window.SiphonKeys;
    if (!K || typeof K.send !== 'function') return;
    try {
      K.send({
        type: 'wheel',
        slices: KINDS.map(function (k) { return { id: k.id, label: k.name, icon: k.id }; }),
        color: cfg.color
      });
    } catch (e) {}
  }
  function bindHelper() {
    var K = window.SiphonKeys;
    if (!K) return;
    try {
      if (bound && typeof K.unbind === 'function') K.unbind('wheel');
      bound = false;
      if (cfg.combo && typeof K.bind === 'function') {
        K.bind('wheel', cfg.combo, { down: function () {}, up: function () {} });
        bound = true;
      }
      pushHelper();
    } catch (e) {}
  }
  var evHooked = false;
  function hookEvents() {
    var K = window.SiphonKeys;
    if (evHooked || !K || typeof K.onEvent !== 'function') return;
    evHooked = true;
    K.onEvent(function (ev) {
      var s = '';
      try {
        if (typeof ev === 'string') s = ev;
        else if (ev && ev.type === 'wheel' && ev.id) s = 'wheel:' + ev.id;
        else if (ev && typeof ev.name === 'string') s = ev.name;
      } catch (e) {}
      if (s.indexOf('wheel:') !== 0) return;
      var kind = s.substring(6), i;
      for (i = 0; i < KINDS.length; i++) { if (KINDS[i].id === kind) { create(kind); return; } }
    });
  }
  function setCombo(v) {
    cfg.combo = v || '';
    combo = parseCombo(cfg.combo);
    st.set(cfg);
    bindHelper();
    paintKey();
    if (ui && ui.keyCap && ui.keyCap.refresh) ui.keyCap.refresh();
  }
  function warnText() {
    var K = window.SiphonKeys, w = '', c = parseCombo(cfg.combo);
    if (!cfg.combo) return '';
    if (K && K.warnFor) { try { w = K.warnFor(cfg.combo); } catch (e) {} return w; }
    if (c && !c.ctrl && !c.alt && !c.meta) return 'A key with no Ctrl or Alt can clash with After Effects shortcuts. Ctrl or Alt combos are safer.';
    return '';
  }
  function paintKey() {
    if (!ui) return;
    var K = window.SiphonKeys, w = warnText();
    if (!K || !K.captureButton) ui.keyBtn.textContent = cfg.combo || 'Click, then press a key';
    ui.warn.textContent = w; ui.warn.style.display = w ? 'block' : 'none';
    ui.how.textContent = cfg.combo
      ? 'Hold ' + cfg.combo + ', move the mouse onto a slice, release to create. ' + (K ? 'Works anywhere in AE while the Siphon shortcut helper is on.' : 'Works while this panel has focus.')
      : 'Pick a shortcut above. Hold it to open the wheel, release it over a slice to create.';
  }

  api.onHost(function (hst) {
    ppro = hst === 'PPRO';
    if (ui) ui.note.style.display = ppro ? 'block' : 'none';
  });
  hookEvents(); bindHelper();
  setTimeout(function () { hookEvents(); if (!bound && cfg.combo) bindHelper(); else pushHelper(); }, 1500);

  /* ---- Settings UI ---- */
  function build(el) {
    var h = api.h;
    var keyRow = h('div', 'frow sc-keyrow');
    var keyLbl = h('span', 'sc-kl', 'Hold-to-open shortcut');
    var keyBtn = h('button', 'tbtn sc-key wh-key', cfg.combo || 'Click, then press a key'); keyBtn.type = 'button';
    keyBtn.title = 'Click, then press a shortcut or a mouse side button';
    var clr = h('button', 'tbtn sc-mini', 'Clear'); clr.type = 'button';
    var kr = h('div', 'sc-keys'); kr.appendChild(keyBtn); kr.appendChild(clr);
    keyRow.appendChild(keyLbl); keyRow.appendChild(kr);
    var warn = h('div', 'tnote wh-warn sc-note', ''); warn.style.display = 'none';
    var how = h('div', 'tnote sc-note', '');
    var colRow = h('div', 'frow');
    var colLbl = h('span', 'sc-kl', 'Solid colour');
    var col = h('input', 'tcol wh-col'); col.type = 'color'; col.value = cfg.color;
    colRow.appendChild(colLbl); colRow.appendChild(col);
    var tip = h('div', 'tnote sc-note', 'With layers selected, the new layer takes their in and out. A Null sits at the centre of the selection and links all of them. With nothing selected, it runs from the playhead to the comp end.');
    var note = h('div', 'tnote sc-note', 'Premiere has no scripting API for adjustment layers or colour mattes, so the wheel is disabled there.');
    note.style.display = ppro ? 'block' : 'none';
    el.appendChild(keyRow); el.appendChild(warn); el.appendChild(how); el.appendChild(colRow); el.appendChild(tip); el.appendChild(note);

    col.addEventListener('input', function () { cfg.color = col.value; st.set(cfg); pushHelper(); });
    clr.addEventListener('click', function () { setCombo(''); });

    ui = { keyBtn: keyBtn, warn: warn, how: how, note: note, keyCap: null };

    function hookCapture() {
      var K = window.SiphonKeys;
      if (ui.keyCap) return;
      if (K && K.captureButton) {
        var proxy = { get: function () { return cfg.combo; }, set: function (v) { setCombo(typeof v === 'string' ? v : (v && v.combo) || ''); } };
        try { ui.keyCap = K.captureButton(keyBtn, proxy, { id: 'wheel', empty: 'Click, then press a key' }); } catch (e) {}
        return;
      }
      /* fallback capture (keyboard only) when hotkeys.js is not loaded */
      function onCap(e) {
        if (MODS[e.key]) return;
        e.preventDefault(); e.stopPropagation();
        document.removeEventListener('keydown', onCap, true); capturing = false; keyBtn.classList.remove('cap');
        if (e.key === 'Escape') { paintKey(); return; }
        setCombo((e.key === 'Backspace' || e.key === 'Delete') ? '' : comboFromEvent(e));
      }
      keyBtn.addEventListener('click', function () {
        if (capturing) return;
        capturing = true; keyBtn.classList.add('cap'); keyBtn.textContent = 'Press a key... (Esc cancels, Backspace clears)';
        document.addEventListener('keydown', onCap, true);
      });
      ui.keyCap = { refresh: paintKey };
    }
    hookCapture();
    setTimeout(function () { if (ui && !ui.keyCap) hookCapture(); paintKey(); }, 1500);
    paintKey();
  }

  window.SiphonWheelSettings = { build: build };
})();
