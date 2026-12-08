/* Siphon layer wheel (round 3, two-level since round 5). No Tools card any more: the shortcut is bound at load, the settings UI is rendered by
   Settings > Shortcuts via window.SiphonWheelSettings.build(el). No other globals.
   Hold the shortcut: a wheel opens. Null / Adjustment / Solid act on release. Hover Align, Anchor or Precomp for a small grid next to the slice and release on a tile.
   The helper emits "wheel:<slice>" or "wheel:<slice>:<leaf>" (wheel:align:left, wheel:anchor:tl, wheel:precomp:sep).
   - Anywhere in AE/Premiere: via the shortcut helper (window.SiphonKeys). The helper draws the overlay and emits "wheel:<kind>".
   - Fallback: while the panel has focus, a keyboard shortcut opens the panel's own popup wheel. */
(function () {
  'use strict';
  var TOOLS = window.SiphonTools;
  if (!TOOLS || !TOOLS.api) return;
  var api = TOOLS.api;
  var JSX = 't-wheel.jsx';
  var AE_ONLY = ' (After Effects only)';
  var ALIGN = [['left', 'Left'], ['hcenter', 'H centre'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'V centre'], ['bottom', 'Bottom'], ['disth', 'Dist H'], ['distv', 'Dist V']];
  var ANCHOR = [['tl', 'Top left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['ml', 'Middle left'], ['mc', 'Centre'], ['mr', 'Middle right'], ['bl', 'Bottom left'], ['bc', 'Bottom centre'], ['br', 'Bottom right']];
  var PRE = [['precomp', 'Precomp', 'precomp'], ['sep', 'Sep comp', 'sepcomp'], ['uncomp', 'Uncomp', 'uncomp']];
  var ANCH_SHORT = { tl: 'TL', tc: 'TC', tr: 'TR', ml: 'ML', mc: 'C', mr: 'MR', bl: 'BL', bc: 'BC', br: 'BR' };
  function leaves(list, iconFn) {
    return list.map(function (a) { return { id: a[0], label: a[1], icon: iconFn ? iconFn(a) : a[0] }; });
  }
  /* The slices for the current host. Premiere has no adjustment layers, solids, anchor mover or precomp tools: only Align there. */
  function slices() {
    var o = cfg.order, base = baseSlices();
    if (!o) return base;
    base.forEach(function (s) { if (s.leaves && o.leaves && o.leaves[s.id]) s.leaves = byOrder(s.leaves, o.leaves[s.id], 'id'); });
    return byOrder(base, o.slices, 'id');
  }
  function baseSlices() {
    var al = leaves(ppro ? ALIGN.slice(0, 6) : ALIGN, function (a) { return 'al-' + a[0]; });
    if (ppro) return [{ id: 'align', name: 'Align', icon: 'align', layout: 'grid', leaves: al }];
    return [
      { id: 'null', name: 'Null', icon: 'null' },
      { id: 'adj', name: 'Adjustment', icon: 'adj' },
      { id: 'solid', name: 'Solid', icon: 'solid' },
      { id: 'decompose', name: 'Decompose', icon: 'decompose' },
      { id: 'align', name: 'Align', icon: 'align', layout: 'grid', leaves: al },
      { id: 'anchor', name: 'Anchor', icon: 'anchor', layout: 'grid', leaves: leaves(ANCHOR) },
      { id: 'precomp', name: 'Precomp', icon: 'precomp', act: true, leaves: leaves(PRE, function (a) { return a[2]; }) }
    ];
  }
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

  /* Runs a wheel pick: kind = slice id, leaf = leaf id or ''. Same host calls the old Align / Anchor / Comp cards used. */
  function act(kind, leaf) {
    var now = new Date().getTime(), i;
    if (now - lastMake < 400) return; /* helper and panel may both see one release */
    lastMake = now;
    if (kind === 'null' || kind === 'adj' || kind === 'solid') {
      if (ppro) { api.toast('Wheel is After Effects only', 3000); return; }
      api.run(null, JSX, 'siphonWheelMake', 'kind=' + kind + ';color=' + String(cfg.color).replace('#', ''));
    } else if (kind === 'decompose') {
      if (ppro) { api.toast('Decompose' + AE_ONLY, 3000); return; }
      api.run(null, 'decompose.jsx', 'siphonDecAuto', '');
    } else if (kind === 'align') {
      for (i = 0; i < ALIGN.length; i++) if (ALIGN[i][0] === leaf) {
        api.run(null, 'tools.jsx', 'siphonAlign', 'mode=' + leaf + ';to=comp'); return;
      }
    } else if (kind === 'anchor') {
      if (ppro) { api.toast('Anchor' + AE_ONLY, 3000); return; }
      for (i = 0; i < ANCHOR.length; i++) if (ANCHOR[i][0] === leaf) {
        api.run(null, 'tools.jsx', 'siphonAnchor', 'pos=' + leaf); return;
      }
    } else if (kind === 'precomp') {
      if (ppro) { api.toast('Precomp' + AE_ONLY, 3000); return; }
      if (!leaf || leaf === 'precomp') api.run(null, 'comp.jsx', 'siphonPrecomp', 'name=Precomp');
      else if (leaf === 'sep') api.run(null, 'comp.jsx', 'siphonSepComp', '');
      else if (leaf === 'uncomp') api.run(null, 'comp.jsx', 'siphonUncomp', '');    }
  }

  /* ---- popup wheel (panel focus fallback): same two levels, drawn as SVG and redrawn on every change ---- */
  var VB = 170, R0 = 30, R1 = 92, L0 = 98, L1 = 152;
  var leaf = -1, active = -1;
  function lstep(m) { return Math.min(30, 168 / Math.max(1, m)); }
  function langle(n, i, m, j) {
    var a = i * (360 / n), sg = (a > 90 && a < 270) ? -1 : 1;
    return a + sg * (j - (m - 1) / 2) * lstep(m);
  }
  function icon(id) {
    if (id === 'null') return '<rect x="-5" y="-5" width="10" height="10" fill="none" stroke-dasharray="2 2"/>';
    if (id === 'adj') return '<circle r="5" fill="none"/><path d="M0 -5V5"/>';
    if (id === 'solid') return '<rect x="-5" y="-5" width="10" height="10" rx="1.5" fill="none"/>';
    if (id === 'align') return '<path d="M-6 -6V6"/><rect x="-3" y="-5" width="9" height="3.5" fill="none"/><rect x="-3" y="1.5" width="5" height="3.5" fill="none"/>';
    if (id === 'anchor') return '<circle r="3.5" fill="none"/><path d="M-7 0H-4.5M4.5 0H7M0 -7V-4.5M0 4.5V7"/>';
    return '<rect x="-6" y="-5" width="12" height="10" rx="1.5" fill="none"/><rect x="-3" y="-2" width="6" height="4" fill="none"/>';
  }
  function drawPop() {
    if (!popSvg) return;
    var sl = slices(), n = sl.length, step = 360 / n, i, j, g, p, t, m, c, lv, ang, ls;
    while (popSvg.firstChild) popSvg.removeChild(popSvg.firstChild);
    for (i = 0; i < n; i++) {
      g = sv('g', { 'class': 'wh-g' + (i === hot ? ' hot' : '') });
      g.appendChild(sv('path', { 'class': 'wh-sl', d: slicePath(R0, i === hot ? R1 + 5 : R1, i * step - step / 2 + 1, i * step + step / 2 - 1) }));
      m = pt(62, i * step);
      c = sv('g', { 'class': 'wh-ic', transform: 'translate(' + m[0] + ',' + (m[1] - 8) + ')' }); c.innerHTML = icon(sl[i].icon);
      t = sv('text', { 'class': 'wh-t', x: m[0], y: m[1] + 11, 'font-size': n > 1 ? 9 : 11 }); t.textContent = sl[i].name;
      g.appendChild(c); g.appendChild(t); popSvg.appendChild(g);
    }
    if (active >= 0 && sl[active] && sl[active].leaves) {
      lv = sl[active].leaves; ls = lstep(lv.length);
      for (j = 0; j < lv.length; j++) {
        ang = langle(n, active, lv.length, j);
        g = sv('g', { 'class': 'wh-g' + (j === leaf ? ' hot' : '') });
        g.appendChild(sv('path', { 'class': 'wh-sl', d: slicePath(L0, j === leaf ? L1 + 5 : L1, ang - ls / 2 + 1, ang + ls / 2 - 1) }));
        m = pt((L0 + L1) / 2, ang);
        t = sv('text', { 'class': 'wh-t', x: m[0], y: m[1] + 3, 'font-size': 8.5 });
        t.textContent = sl[active].layout === 'grid' ? ANCH_SHORT[lv[j].id] : lv[j].label;
        g.appendChild(t); popSvg.appendChild(g);
      }
    }
    var cc = sv('circle', { 'class': 'wh-c', r: 26 });
    var x = sv('path', { 'class': 'wh-x', d: 'M-6 -6L6 6M6 -6L-6 6' });
    cc.addEventListener('click', function (e) { e.stopPropagation(); closePop(); });
    popSvg.appendChild(cc);
    if (active >= 0 && leaf >= 0 && sl[active] && sl[active].leaves) {
      t = sv('text', { 'class': 'wh-t', x: 0, y: 3, 'font-size': 8 }); t.textContent = sl[active].leaves[leaf].label; popSvg.appendChild(t);
    } else popSvg.appendChild(x);
  }
  /* pointer offset from the centre in svg units -> hot / active / leaf (same rules as the native overlay) */
  function track(dx, dy) {
    var sl = slices(), n = sl.length, d = Math.sqrt(dx * dx + dy * dy), a = Math.atan2(dx, -dy) * 180 / Math.PI, p, lf = -1, k, ls, da, nh = -1, na = active, nl = -1;
    if (a < 0) a += 360;
    if (d < R0) { nh = -1; na = -1; }
    else {
      p = Math.floor(((a + 180 / n) % 360) / (360 / n)); if (p >= n) p = n - 1;
      if (d < L0 - 3) { nh = p; na = sl[p].leaves ? p : -1; }
      else {
        if (active >= 0 && sl[active].leaves && d <= L1 + 6) {
          ls = lstep(sl[active].leaves.length);
          for (k = 0; k < sl[active].leaves.length; k++) {
            da = Math.abs(a - langle(n, active, sl[active].leaves.length, k)) % 360; if (da > 180) da = 360 - da;
            if (da <= ls / 2) { lf = k; break; }
          }
        }
        if (lf >= 0) { nl = lf; nh = active; }
        else if (active >= 0 && p === active) nh = active;
        else if (!sl[p].leaves) { nh = p; na = -1; }
        else nh = -1;
      }
    }
    if (nh !== hot || na !== active || nl !== leaf) { hot = nh; active = na; leaf = nl; drawPop(); }
  }
  /* what a release means now: null | {kind, leaf} */
  function popResult() {
    var sl = slices();
    if (leaf >= 0 && active >= 0 && sl[active] && sl[active].leaves) return { kind: sl[active].id, leaf: sl[active].leaves[leaf].id };
    if (hot >= 0 && sl[hot] && (!sl[hot].leaves || sl[hot].act) && popOnParent) return { kind: sl[hot].id, leaf: '' };
    return null;
  }
  var popOnParent = false;
  function openPop() {
    if (popOpen) return;
    if (!popSvg) { popSvg = sv('svg', { 'class': 'wh-svg', viewBox: '-' + VB + ' -' + VB + ' ' + (2 * VB) + ' ' + (2 * VB) }); box.appendChild(popSvg); }
    popOpen = true; hot = -1; active = -1; leaf = -1; popOnParent = false; drawPop();
    pop.classList.add('on');
  }
  function closePop() { popOpen = false; if (pop) pop.classList.remove('on'); hot = -1; active = -1; leaf = -1; }
  function commitPop() {
    var r = popResult();
    closePop();
    if (r) act(r.kind, r.leaf);
  }
  function initPop() {
    if (pop || !document.body) return;
    pop = api.h('div', 'wh-pop'); box = api.h('div', 'wh-box');
    pop.appendChild(box);
    document.body.appendChild(pop);
    pop.addEventListener('mousemove', function (e) {
      if (!popSvg) return;
      var r = popSvg.getBoundingClientRect(), k = r.width / (2 * VB), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = (e.clientX - cx) / k, dy = (e.clientY - cy) / k;
      popOnParent = Math.sqrt(dx * dx + dy * dy) < L0 - 3;
      track(dx, dy);
    });
    pop.addEventListener('click', function () { if (popOpen) commitPop(); });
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
        slices: slices().map(function (k) { return { id: k.id, label: k.name, icon: k.icon, leaves: k.leaves, layout: k.layout, act: k.act }; }),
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
  /* arrangement dragged in the pinned wheel: "sliceId,sliceId|slice:leaf,leaf;slice:leaf,leaf" -> cfg.order, applied by slices() */
  function saveOrder(str) {
    var p = String(str).split('|'), o = { slices: p[0] ? p[0].split(',') : [], leaves: {} };
    (p[1] || '').split(';').forEach(function (g) {
      var q = g.split(':'); if (q[0] && q[1]) o.leaves[q[0]] = q[1].split(',');
    });
    cfg.order = o; st.set(cfg);
  }
  function byOrder(list, ids, key) {
    if (!ids || !ids.length) return list;
    var out = [], rest = list.slice(), i, j;
    for (i = 0; i < ids.length; i++) for (j = 0; j < rest.length; j++) if (rest[j][key] === ids[i]) { out.push(rest.splice(j, 1)[0]); break; }
    return out.concat(rest);
  }
  function resetOrder() { delete cfg.order; st.set(cfg); pushHelper(); }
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
      if (s.indexOf('wheel:order|') === 0) { saveOrder(s.substring(12)); return; }
      var parts = s.substring(6).split(':');
      if (parts[0] && parts[0] !== 'cancel') act(parts[0], parts[1] || '');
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
    if (!K || !K.captureButton) ui.keyBtn.textContent = cfg.combo || 'Not set';
    ui.warn.textContent = w; ui.warn.style.display = w ? 'block' : 'none';
    ui.how.textContent = cfg.combo
      ? 'Hold the shortcut, hover Align / Anchor / Precomp to open a small grid beside the slice, release on a tile. Double-tap the shortcut to keep the wheel open: click an option to run it, drag one onto another to swap places (saved). Esc closes. ' + (K ? 'Works anywhere in AE while the Siphon shortcut helper is on.' : 'Works while this panel has focus.')
      : 'Set a shortcut on the right. Hold it, hover Align / Anchor / Precomp to open a small grid beside the slice, release on a tile.';
  }

  api.onHost(function (hst) {
    ppro = hst === 'PPRO';
    if (ui) ui.note.style.display = ppro ? 'block' : 'none';
    pushHelper();
  });
  hookEvents(); bindHelper();
  setTimeout(function () { hookEvents(); if (!bound && cfg.combo) bindHelper(); else pushHelper(); }, 1500);

  /* ---- Settings UI ---- */
  function build(el, ctx) {
    var h = api.h;
    ctx = ctx || {};
    var right = ctx.right || el;
    var col = h('input', 'tcol wh-col'); col.type = 'color'; col.value = cfg.color; col.title = 'Solid layer colour';
    var keyBtn = h('button', 'tbtn sc-key wh-key', cfg.combo || 'Not set'); keyBtn.type = 'button';
    keyBtn.title = 'Click, then press a shortcut or a mouse side button';
    right.appendChild(col); right.appendChild(keyBtn);
    if (ctx.menu) ctx.menu(right, [{ label: 'Clear shortcut', fn: function () { setCombo(''); } }, { label: 'Reset wheel layout', fn: function () { resetOrder(); api.toast('Wheel layout reset', 2500); } }]);
    var warn = h('div', 'tnote wh-warn sc-note', ''); warn.style.display = 'none';
    var how = h('div', 'tnote sc-note', '');
    var note = h('div', 'tnote sc-note', 'In Premiere the wheel only has Align (no adjustment layers, solids, anchor or precomp scripting).');
    note.style.display = ppro ? 'block' : 'none';
    el.appendChild(warn);

    col.addEventListener('input', function () { cfg.color = col.value; st.set(cfg); pushHelper(); });

    ui = { keyBtn: keyBtn, warn: warn, how: how, note: note, keyCap: null };

    function hookCapture() {
      var K = window.SiphonKeys;
      if (ui.keyCap) return;
      if (K && K.captureButton) {
        var proxy = { get: function () { return cfg.combo; }, set: function (v) { setCombo(typeof v === 'string' ? v : (v && v.combo) || ''); } };
        try { ui.keyCap = K.captureButton(keyBtn, proxy, { id: 'wheel', empty: 'Not set' }); } catch (e) {}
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
