/* Siphon toolkit: shared registry + helpers for Tools-tab modules. Loaded BEFORE js/tools.js and every js/tool-*.js. No globals except window.SiphonTools. */
(function () {
  'use strict';
  var defs = [], hostApp = '', hostCbs = [];
  function $(id) { return document.getElementById(id); }
  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function svg(inner, size) { size = size || 20; return '<svg class="ic" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>'; }
  var th;
  var sink = null, hintSink = null;
  function toast(msg, ms) {
    if (sink && sink(msg, ms)) return;
    if (typeof window.toast === 'function') { window.toast(msg, ms); return; }
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.remove('hide');
    clearTimeout(th); th = setTimeout(function () { t.classList.add('hide'); }, ms || 2600);
  }
  function osName() { try { return (window.navigator.platform || '').toLowerCase().indexOf('mac') === 0 ? 'mac' : 'win'; } catch (e) { return 'win'; } }
  /* dataDir(): per-user Siphon data folder. Win %APPDATA%/Siphon, Mac ~/Library/Application Support/Siphon (forward slashes). */
  function dataDir() {
    try {
      var p = String(window.__adobe_cep__.getSystemPath('userData')); p = decodeURI(p).replace(/^file:\/+/, '').split('\\').join('/');
      if (!/^[A-Za-z]:/.test(p)) p = '/' + p.replace(/^\/+/, '');
      return p.replace(/\/+$/, '') + '/Siphon';
    } catch (e) { return ''; }
  }
  function extDir() {
    try {
      var p = window.__adobe_cep__.getSystemPath('extension');
      var s = decodeURI(String(p)).replace(/^file:\/+/, '').split('\\').join('/'); return /^[A-Za-z]:/.test(s) ? s : '/' + s.replace(/^\/+/, '');
    } catch (e) { return ''; }
  }
  /* ev(jsxFile, script, cb): AE drops globals between evalScript calls, so the jsx file is evaluated in the SAME call as `script`.
     jsxFile is relative to the jsx/ folder, e.g. 'tools.jsx'. script is an ExtendScript expression, e.g. 'siphonAlign("mode=left;to=comp")'. cb gets the string result. */
  function ev(jsxFile, script, cb) {
    var d = extDir();
    if (!d) { cb('ERR|Could not find the panel folder'); return; }
    var f = d.replace(/"/g, '') + '/jsx/' + jsxFile;
    CS.eval('(function(){try{$.evalFile(new File("' + f + '"));}catch(e){return "ERR|Script failed: "+e.toString()+" (line "+e.line+")";}return ' + script + ';})()', cb);
  }
  /* call(jsxFile, fn, argString, cb): string-arg convention "key=value;key=value" -> "OK|message" or "ERR|message" */
  function call(jsxFile, fn, args, cb) {
    ev(jsxFile, fn + '(' + JSON.stringify(String(args == null ? '' : args)) + ')', function (r) {
      r = String(r || '');
      if (r.indexOf('EvalScript error') === 0 || r === 'undefined' || r === '') { cb(false, 'Host returned: ' + JSON.stringify(r).slice(0, 120)); return; }
      var i = r.indexOf('|'), tag = i < 0 ? r : r.slice(0, i), msg = i < 0 ? r : r.slice(i + 1);
      cb(tag === 'OK', msg, tag);
    });
  }
  /* run(btn, jsxFile, fn, args, done): call + button flash + toast */
  function run(btn, jsxFile, fn, args, done) {
    if (btn) { btn.classList.add('flash'); setTimeout(function () { btn.classList.remove('flash'); }, 260); btn.classList.add('busy'); }
    call(jsxFile, fn, args, function (ok, msg, tag) {
      if (btn) { btn.classList.remove('busy'); if (ok) { btn.classList.add('done'); setTimeout(function () { btn.classList.remove('done'); }, 600); } }
      if (ok) toast(msg || 'Done'); else toast(msg || 'Failed', 4500);
      if (done) done(ok, msg, tag);
    });
  }
  function store(key, def) {
    var k = 'siphon.' + key;
    return {
      get: function () { try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
      set: function (v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    };
  }

  /* ---------- shared UI primitives (Tools redesign): slider row, segmented toggle, icon button, hover hints ---------- */
  function hint(el, text) {
    if (!el) return el;
    el.title = text;
    el.addEventListener('mouseenter', function () { if (hintSink) hintSink(text); });
    el.addEventListener('mouseleave', function () { if (hintSink) hintSink(null); });
    return el;
  }
  function slider(label, min, max, step, val, fmt, onChange, def) {
    var row = h('div', 'sl'), lab = h('span', 'sl-l', label), inp = h('input'), out = h('output', 'sl-v');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
    inp.setAttribute('aria-label', label);
    function paint() { inp.style.setProperty('--p', ((inp.value - inp.min) / (inp.max - inp.min) * 100) + '%'); out.textContent = fmt(parseFloat(inp.value)); }
    function setv(v, fire) { v = Math.max(parseFloat(inp.min), Math.min(parseFloat(inp.max), v)); inp.value = v; paint(); if (fire) onChange(parseFloat(inp.value)); }
    inp.oninput = function () { paint(); onChange(parseFloat(inp.value)); };
    if (def !== undefined && def !== null) { inp.ondblclick = function () { setv(def, true); }; row.title = 'Double-click to reset'; }
    out.onclick = function () {
      var n = h('input', 'sl-n'); n.type = 'number'; n.step = step; n.value = inp.value;
      var done = false;
      function fin(ok) { if (done) return; done = true; if (ok && !isNaN(parseFloat(n.value))) setv(parseFloat(n.value), true); if (n.parentNode) row.replaceChild(out, n); }
      n.onkeydown = function (e) { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); };
      n.onblur = function () { fin(true); };
      row.replaceChild(n, out); n.focus(); n.select();
    };
    row.appendChild(lab); row.appendChild(inp); row.appendChild(out); paint();
    return { row: row, inp: inp, set: function (v) { setv(v, false); }, get: function () { return parseFloat(inp.value); }, setLabel: function (t) { lab.textContent = t; }, setRange: function (mn, mx, st) { inp.min = mn; inp.max = mx; inp.step = st; paint(); } };
  }

  /* After-Effects style scrub field: the value is plain accent text; drag it left/right to change it (Shift = x10, Ctrl = fine), click without dragging to type,
     double-click the row to reset, Up/Down keys step. A faint fill shows where the value sits in its range. */
  function num(label, min, max, step, val, unit, onChange, def) {
    var ss = String(step), dec = ss.indexOf('.') >= 0 ? ss.split('.')[1].length : 0, v = val, fv = val;
    var row = h('div', 'nf'), lab = h('span', 'nf-l', label), valEl = h('span', 'nf-v'), u = h('span', 'nf-u', unit || '');
    row.tabIndex = 0; row.setAttribute('role', 'spinbutton'); row.setAttribute('aria-label', label);
    function fmt(x) { return (Math.round(x) === x && !dec) ? String(x) : (Math.round(x * 10) / 10 === x && dec === 0 ? x.toFixed(1) : (dec ? x.toFixed(dec) : String(x))); }
    function paint() { valEl.textContent = fmt(v); row.style.setProperty('--p', Math.max(0, Math.min(100, (v - min) / (max - min) * 100)) + '%'); row.setAttribute('aria-valuenow', v); }
    function setv(x, fire, fine) {
      x = Math.max(min, Math.min(max, x));
      var q = fine ? 10 : Math.pow(10, dec); x = Math.round(x * q) / q;
      if (x === v) return; v = x; fv = x; paint(); if (fire) onChange(x);
    }
    function edit() {
      var inp = h('input', 'nf-i'); inp.type = 'text'; inp.setAttribute('inputmode', 'decimal'); inp.value = String(v);
      var done = false;
      function fin(ok) { if (done) return; done = true; if (ok) { var x = parseFloat(String(inp.value).replace(',', '.')); if (!isNaN(x)) setv(x, true, true); } if (inp.parentNode) row.replaceChild(valEl, inp); row.classList.remove('editing'); }
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); fin(true); row.focus(); } else if (e.key === 'Escape') { fin(false); row.focus(); } e.stopPropagation(); };
      inp.onblur = function () { fin(true); };
      row.classList.add('editing'); row.replaceChild(inp, valEl); inp.focus(); inp.select();
    }
    /* thin track under the label/value (shown by the Tools tab css): press on it to jump there and drag (absolute); anywhere else drags relative like AE */
    var trk = h('span', 'nf-t', '<i></i>');
    function fromTrack(cx) { var r = trk.getBoundingClientRect(); if (!(r.width > 0)) return; setv(min + Math.max(0, Math.min(1, (cx - r.left) / r.width)) * (max - min), true); fv = v; }
    row.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.tagName === 'INPUT') return;
      e.preventDefault();
      try { row.focus({ preventScroll: true }); } catch (er0) {}
      var x0 = e.clientX, last = e.clientX, moved = false, abs = !!(trk.offsetParent && (e.target === trk || trk.contains(e.target)));
      try { row.setPointerCapture(e.pointerId); } catch (er) {}
      if (abs) { row.classList.add('scrub'); fromTrack(e.clientX); }
      function mv(ev) {
        if (abs) { moved = true; fromTrack(ev.clientX); return; }
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        moved = true; document.body.classList.add('tl-dragging'); row.classList.add('scrub');
        var mult = ev.shiftKey ? 10 : (ev.ctrlKey ? 0.1 : 1);
        fv += (ev.clientX - last) / 3 * step * mult; last = ev.clientX;
        var fine = ev.ctrlKey; var keep = fv; setv(fv, true, fine); fv = keep;
      }
      function end() {
        row.removeEventListener('pointermove', mv); row.removeEventListener('pointerup', end); row.removeEventListener('pointercancel', end);
        document.body.classList.remove('tl-dragging'); row.classList.remove('scrub');
      }
      row.addEventListener('pointermove', mv); row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end);
    });
    row.addEventListener('keydown', function (e) {
      if (e.target !== row) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setv(v + step * (e.shiftKey ? 10 : 1), true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setv(v - step * (e.shiftKey ? 10 : 1), true); }
      else if (e.key === 'Enter') { e.preventDefault(); edit(); }
    });
    /* double-click types a value (AE style); Alt+click resets to the default */
    row.addEventListener('dblclick', function (e) { if (e.target.tagName === 'INPUT' || row.classList.contains('editing')) return; edit(); });
    if (def !== undefined && def !== null) row.addEventListener('click', function (e) { if (e.altKey && e.target.tagName !== 'INPUT') setv(def, true); });
    row.title = 'Drag to change (Shift x10, Ctrl fine), double-click to type' + (def !== undefined && def !== null ? ', Alt+click resets' : '');
    row.appendChild(lab); row.appendChild(valEl); if (unit) row.appendChild(u); row.appendChild(trk);
    paint();
    return { row: row, inp: null, set: function (x) { setv(x, false, true); }, get: function () { return v; }, setLabel: function (t) { lab.textContent = t; } };
  }
  function seg(items, cur, onChange, cls) {
    var w = h('div', 'tog ' + (cls || '')), bs = [];
    function sync() { for (var i = 0; i < bs.length; i++) bs[i].b.classList.toggle('on', bs[i].v === cur); }
    items.forEach(function (it) {
      var b = h('button', 'seg', it[1]); b.type = 'button';
      b.onclick = function () { cur = it[0]; sync(); onChange(cur); };
      bs.push({ b: b, v: it[0] }); w.appendChild(b);
    });
    sync();
    return { el: w, set: function (v) { cur = v; sync(); }, buttons: bs };
  }
  function iconBtn(inner, title, fn) {
    var b = h('button', 'ib', svg(inner, 16)); b.type = 'button'; b.setAttribute('aria-label', title); hint(b, title);
    if (fn) b.onclick = function () { fn(b); };
    return b;
  }

  /* temporary preview drawn over the Graph editor's plot (hover a card to show, leave to hide). draw(ctx, W, H, nowMs) runs every frame while shown. */
  var ovEl = null, ovCv = null, ovFn = null, ovRaf = 0, ovLab = null;
  function ovFrame(now) {
    ovRaf = 0;
    if (!ovFn || !ovCv) return;
    var dpr = window.devicePixelRatio || 1, W = ovCv.clientWidth || 200, H = ovCv.clientHeight || 120;
    if (ovCv.width !== Math.round(W * dpr) || ovCv.height !== Math.round(H * dpr)) { ovCv.width = Math.round(W * dpr); ovCv.height = Math.round(H * dpr); }
    var c = ovCv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    try { ovFn(c, W, H, now); } catch (e) {}
    ovRaf = requestAnimationFrame(ovFrame);
  }
  var ov = {
    show: function (draw, label) {
      var card = document.querySelector('[data-id=graph]'), wrap = card && card.querySelector('.gr-wrap');
      if (!card || !wrap || !card.offsetParent) return;
      if (!ovEl) { ovEl = h('div', 'gov'); ovCv = h('canvas'); ovLab = h('span', 'govl'); ovEl.appendChild(ovCv); ovEl.appendChild(ovLab); }
      if (ovEl.parentNode !== card) card.appendChild(ovEl);
      ovEl.style.left = wrap.offsetLeft + 'px'; ovEl.style.top = wrap.offsetTop + 'px'; ovEl.style.width = wrap.offsetWidth + 'px'; ovEl.style.height = wrap.offsetHeight + 'px';
      ovLab.textContent = label || '';
      ovFn = draw; ovEl.classList.add('on');
      if (!ovRaf) ovRaf = requestAnimationFrame(ovFrame);
    },
    hide: function () { ovFn = null; if (ovEl) ovEl.classList.remove('on'); }
  };
  window.SiphonTools = {
    /* register({id, title, order, hosts:['AE','PPRO'], build: function (bodyEl, api) {}}). tools.js renders every registered def as a collapsible card in the Tools tab, sorted by order. */
    register: function (def) { if (def && def.id && typeof def.build === 'function') defs.push(def); },
    list: function () { return defs.slice().sort(function (a, b) { return (a.order || 100) - (b.order || 100); }); },
    api: { ov: ov, ui: { num: num, slider: slider, seg: seg, iconBtn: iconBtn, hint: hint }, head: null, h: h, svg: svg, toast: toast, ev: ev, call: call, run: run, store: store, extDir: extDir, os: osName, dataDir: dataDir, host: function () { return hostApp; }, onHost: function (fn) { hostCbs.push(fn); if (hostApp) fn(hostApp); } },
    setSink: function (fn) { sink = fn; }, setHintSink: function (fn) { hintSink = fn; },
    /* called by tools.js poll when the host app is known: 'AE' or 'PPRO' */
    setHost: function (app) { if (app === hostApp) return; hostApp = app; for (var i = 0; i < hostCbs.length; i++) { try { hostCbs[i](app); } catch (e) {} } }
  };
})();
