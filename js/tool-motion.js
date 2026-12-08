/* Siphon Tools: Proximity card (After Effects). Calls jsx/t-motion.jsx. No globals except SiphonTools registration. */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 't-motion.jsx';
  var previews = [], tickOn = false;

  function css(name, fb) {
    var v = '';
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name); } catch (e) {}
    v = String(v || '').replace(/^\s+|\s+$/g, '');
    return v || fb;
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------- tick: one rAF loop for the preview, idle while hidden ---------- */
  function tick(now) {
    var any = false;
    for (var i = 0; i < previews.length; i++) {
      var p = previews[i];
      if (p.cv.offsetParent && !document.hidden) { any = true; try { p.draw(now / 1000); } catch (e) {} }
    }
    if (any) window.requestAnimationFrame(tick);
    else setTimeout(function () { window.requestAnimationFrame(tick); }, 500);
  }
  function addPreview(cv, draw) {
    previews.push({ cv: cv, draw: draw });
    if (!tickOn) { tickOn = true; window.requestAnimationFrame(tick); }
  }
  function prep(cv) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 300, hh = cv.clientHeight || 92;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, hh);
    return { c: c, w: w, h: hh };
  }

  /* ---------- slider row ---------- */
  function slider(api, label, min, max, step, val, fmt, onChange) {
    var row = api.h('div', 'mrow');
    var lab = api.h('div', 'mlab', '<span>' + label + '</span><b></b>');
    var inp = api.h('input', 'mrng'); inp.type = 'range';
    var out = lab.getElementsByTagName('b')[0];
    function setRange(mn, mx, st) { inp.min = mn; inp.max = mx; inp.step = st; }
    function paint() { var pct = (inp.value - inp.min) / (inp.max - inp.min) * 100; inp.style.setProperty('--p', pct + '%'); out.textContent = fmt(parseFloat(inp.value)); }
    setRange(min, max, step); inp.value = val; paint();
    inp.oninput = function () { paint(); onChange(parseFloat(inp.value)); };
    row.appendChild(lab); row.appendChild(inp);
    return { row: row, inp: inp, setRange: setRange, set: function (v) { inp.value = v; paint(); }, get: function () { return parseFloat(inp.value); } };
  }
  /* segmented toggle (not a dropdown) */
  function seg(api, items, cur, onChange) {
    var w = api.h('div', 'tog mseg'), bs = [];
    function sync() { for (var i = 0; i < bs.length; i++) bs[i].b.classList.toggle('on', bs[i].v === cur); }
    items.forEach(function (it) {
      var b = api.h('button', 'seg', it[1]); b.type = 'button';
      b.onclick = function () { cur = it[0]; sync(); onChange(cur); };
      bs.push({ b: b, v: it[0] }); w.appendChild(b);
    });
    sync();
    return { el: w, set: function (v) { cur = v; sync(); } };
  }
  function lbl(api, t) { return api.h('div', 'tlabel mgap', t); }

  /* ================= PROXIMITY ================= */
  function weight(d, R, pw) { return Math.pow(Math.max(0, 1 - d / R), pw); }

  var RESET = '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4h4"/>';
  function buildProximity(body, api) {
    var st = api.store('motion.prox', { radius: 420, max: 180, min: 100, pow: 1.5, op: 0, lift: 0 });
    var S = st.get();
    var def = { radius: 420, max: 180, min: 100, pow: 1.5, op: 0, lift: 0 };
    for (var k in def) if (typeof S[k] !== 'number') S[k] = def[k];
    /* Tools redesign: the panel shows only Radius + Grow. Min scale, falloff, opacity and lift keep the values saved before (and stay sliders on the "Proximity Controls" null in Effect Controls). */
    function chg(key) { return function (v) { S[key] = v; st.set(S); }; }
    var DEFS = { radius: 420, max: 180, min: 100, pow: 1.5, op: 0, lift: 0 };
    var SPEC = [
      ['radius', 'Radius', 50, 1500, 1, function (v) { return Math.round(v) + ' px'; }, 'How far from the focus layers still react'],
      ['max', 'Max', 100, 300, 1, function (v) { return Math.round(v) + '%'; }, 'Max scale: size of the layer nearest the focus'],
      ['min', 'Min', 20, 150, 1, function (v) { return Math.round(v) + '%'; }, 'Min scale: size of layers outside the radius'],
      ['pow', 'Falloff', 0.3, 4, 0.1, function (v) { return v.toFixed(1); }, 'Falloff curve: higher = sharper drop-off'],
      ['op', 'Opacity', 0, 100, 1, function (v) { return Math.round(v) + '%'; }, 'Opacity boost: how much far layers fade'],
      ['lift', 'Lift Y', 0, 200, 1, function (v) { return Math.round(v) + ' px'; }, 'How far the nearest layer lifts up']
    ];
    var UNITS = { radius: 'px', max: '%', min: '%', pow: '', op: '%', lift: 'px' };
    var grid = api.h('div', 'sgrid'), sls = {};
    SPEC.forEach(function (sp) {
      var sl = api.ui.num(sp[1], sp[2], sp[3], sp[4], S[sp[0]], UNITS[sp[0]], chg(sp[0]), DEFS[sp[0]]);
      api.ui.hint(sl.row, sp[6] + ' (drag to change, double-click to type)');
      sls[sp[0]] = sl; grid.appendChild(sl.row);
    });
    body.appendChild(grid);
    if (api.head) api.head.appendChild(api.ui.iconBtn(RESET, 'Reset all sliders', function () { for (var kk in DEFS) { S[kk] = DEFS[kk]; sls[kk].set(DEFS[kk]); } st.set(S); }));
    var go = api.h('button', 'tgo tint', 'Apply to selection'); go.type = 'button';
    api.ui.hint(go, 'Make the selected layers grow as the Proximity Controls null gets close');
    go.onclick = function () {
      var a = 'action=apply;radius=' + S.radius + ';max=' + S.max + ';min=' + S.min + ';pow=' + S.pow + ';op=' + S.op + ';lift=' + S.lift;
      api.run(go, JSX, 'siphonProxApply', a);
    };
    var rm = api.h('button', 'tbtn ghost mrm', 'Remove'); rm.type = 'button';
    api.ui.hint(rm, 'Remove from selected layers (all layers + the null if none selected)');
    rm.onclick = function () { api.run(rm, JSX, 'siphonProxApply', 'action=remove'); };
    var br = api.h('div', 'mbtns');
    br.appendChild(go); br.appendChild(rm);
    body.appendChild(br);

    var N = 7;
    /* hover preview over the Graph plot: the focus point sweeps across a row of layers, the radius is drawn as a ring around it */
    function proxDraw(c, W, H, now) {
      var t = now / 1000;
      var k = W / 1920, accent = css('--accent', '#0a84ff'), dim = css('--t3', '#666');
      var fx = 960 + Math.sin(t * 1.1) * 760, sp = 1920 / (N + 1), base = 150 * k, fy = H * 0.5 + 22;
      /* radius ring + soft fill */
      var R = S.radius * k;
      c.globalAlpha = 0.10; c.fillStyle = accent; c.beginPath(); c.arc(fx * k, fy, R, 0, 6.2832); c.fill();
      c.globalAlpha = 0.85; c.strokeStyle = accent; c.lineWidth = 1.5; c.setLineDash([5, 4]); c.beginPath(); c.arc(fx * k, fy, R, 0, 6.2832); c.stroke(); c.setLineDash([]);
      c.globalAlpha = 0.9; c.fillStyle = dim; c.font = '11px sans-serif'; c.textAlign = 'center';
      c.fillText(Math.round(S.radius) + ' px', fx * k, Math.max(12, fy - R - 6));
      c.globalAlpha = 1; c.fillStyle = accent; c.beginPath(); c.arc(fx * k, fy, 3.5, 0, 6.2832); c.fill();
      for (var i = 1; i <= N; i++) {
        var x = i * sp, w = weight(Math.abs(x - fx), S.radius, S.pow);
        var s = (S.min + (S.max - S.min) * w) / 100;
        var al = 1 - S.op / 100 * (1 - w), sz = base * s;
        var y = fy - S.lift * k * w;
        c.globalAlpha = clamp(al, 0, 1) * (0.45 + 0.55 * w);
        c.fillStyle = accent;
        var r = sz * 0.28, cx = x * k - sz / 2, cy = y - sz / 2;
        c.beginPath();
        c.moveTo(cx + r, cy); c.arcTo(cx + sz, cy, cx + sz, cy + sz, r); c.arcTo(cx + sz, cy + sz, cx, cy + sz, r);
        c.arcTo(cx, cy + sz, cx, cy, r); c.arcTo(cx, cy, cx + sz, cy, r); c.closePath(); c.fill();
      }
      c.globalAlpha = 1;
    }
    setTimeout(function () {
      var card = body.closest ? body.closest('.tcard') : null;
      if (!card || !api.ov) return;
      card.addEventListener('mouseenter', function () { api.ov.show(proxDraw, 'Proximity preview'); });
      card.addEventListener('mouseleave', function () { api.ov.hide(); });
    }, 0);
  }

  window.SiphonTools.register({ id: 'proximity', title: 'Proximity', order: 70, hosts: ['AE'], build: buildProximity });
})();
