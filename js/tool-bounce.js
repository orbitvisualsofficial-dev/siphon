/* Siphon Tools: Bounce card (After Effects). Overshoot | Wall toggle, 3 shape sliders, live preview, Bounce button. Calls jsx/t-bounce.jsx. */
(function () {
  'use strict';

  /* Same maths as the expression in jsx/t-bounce.jsx (siphonBnExpr). Returns the offset from the final value as a fraction of the last segment's travel d.
     p = {mode:'overshoot'|'wall', amount:0-100 (% of travel), speed:bounces per second, damp:0-100}; t = seconds after the last key. */
  function bounceCurve(p, t) {
    var amt = Math.max(0, p.amount) / 100, spd = Math.max(0.1, p.speed), dmp = Math.max(0, Math.min(100, p.damp));
    if (t < 0) return 0;
    if (p.mode === 'wall') {
      var r = Math.max(0.05, 0.85 - 0.0075 * dmp), s = 0, dur = 1 / spd, h = amt, k = 0;
      while (k < 14 && t >= s + dur) { s += dur; dur *= r; h *= r * r; k++; }
      if (k < 14 && h > 0.002) { var u = (t - s) / dur; return -(h * 4 * u * (1 - u)); }
      return 0;
    }
    var env = Math.exp(-(1 + dmp * 0.1) * t);
    return env > 0.002 ? amt * env * Math.sin(2 * Math.PI * spd * t) : 0;
  }
  /* seconds until the motion is finished (for the preview window) */
  function bounceSettle(p) {
    var dmp = Math.max(0, Math.min(100, p.damp));
    if (p.mode === 'wall') {
      var r = Math.max(0.05, 0.85 - 0.0075 * dmp), dur = 1 / Math.max(0.1, p.speed), h = Math.max(0, p.amount) / 100, k = 0, s = 0;
      while (k < 14 && h > 0.002) { s += dur; dur *= r; h *= r * r; k++; }
      return s;
    }
    return Math.log(1 / 0.002) / (1 + dmp * 0.1);
  }
  try { window.SiphonBounce = { curve: bounceCurve, settle: bounceSettle }; } catch (e) {}

  if (!window.SiphonTools) return;
  var JSX = 't-bounce.jsx';

  function css(name, fb) {
    var v = '';
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name); } catch (e) {}
    v = String(v || '').replace(/^\s+|\s+$/g, '');
    return v || fb;
  }

  function build(body, api) {
    var st = api.store('bounce.params', null);
    var saved = st.get() || {};
    var P = {
      mode: saved.mode === 'wall' ? 'wall' : 'overshoot',
      amount: isFinite(saved.amount) ? saved.amount : 20,
      speed: isFinite(saved.speed) ? saved.speed : 3,
      damp: isFinite(saved.damp) ? saved.damp : 50
    };
    function save() { st.set(P); }
    var lab = {}, t0 = null;

    /* mode toggle (sliding pill from fluid.js) */
    var sg = api.ui.seg([['overshoot', 'Overshoot'], ['wall', 'Wall']], P.mode, function (v) { P.mode = v; save(); sync(); t0 = null; }, 'bseg');
    var tog = sg.el; tog.classList.add('bcell');
    function sync() { sg.set(P.mode); if (lab.damp) lab.damp.setLabel(P.mode === 'wall' ? 'Bounce' : 'Damping'); }


    var DEFP = { amount: 20, speed: 3, damp: 50 }, sl = {};
    function num(key, text, min, max, step, unit) {
      var s2 = api.ui.num(text, min, max, step, P[key], unit, function (v) { P[key] = v; save(); t0 = null; }, DEFP[key]);
      sl[key] = s2; return s2;
    }
    var sAmt = num('amount', 'Amount', 0, 100, 1, '%');
    var sSpd = num('speed', 'Speed', 0.5, 8, 0.1, '/s');
    var sDmp = num('damp', 'Damping', 0, 100, 1, '');
    api.ui.hint(sAmt.row, 'Amount: how far it overshoots (% of the travel). Drag to change, double-click to type.');
    api.ui.hint(sSpd.row, 'Speed: bounces per second. Drag to change, double-click to type.');
    api.ui.hint(sDmp.row, 'Damping (Wall: less = bouncier). Drag to change, double-click to type.');
    lab.damp = sDmp;
    sync();
    if (api.head) api.head.appendChild(api.ui.iconBtn('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4h4"/>', 'Reset Amount, Speed and Damping', function () {
      P.amount = DEFP.amount; P.speed = DEFP.speed; P.damp = DEFP.damp; sAmt.set(P.amount); sSpd.set(P.speed); sDmp.set(P.damp); save(); t0 = null;
    }));

    var go = api.h('button', 'tgo tint', 'Bounce'); go.type = 'button';
    api.ui.hint(go, 'Needs a keyframed property selected: adds a bounce after its last keyframe');
    go.onclick = function () {
      api.run(go, JSX, 'siphonBounce', 'mode=' + P.mode + ';amount=' + P.amount + ';speed=' + P.speed + ';damp=' + P.damp);
    };

    /* Overshoot | Wall toggle full width, then Amount | Speed | Damping in one row, Bounce button underneath */
    var grid = api.h('div', 'nfgrid bgrid');
    grid.appendChild(sAmt.row); grid.appendChild(sSpd.row); grid.appendChild(sDmp.row);
    body.appendChild(tog);
    body.appendChild(grid);
    body.appendChild(go);

    /* ---------- preview: a rounded box slides left to right with the real bounce motion ---------- */
    var LEAD = 0.4;
    /* approach: starts at rest, arrives at the end value still moving at the speed the bounce starts with, so the move flows into the bounce with no stop */
    function approach() { return P.mode === 'wall' ? 2.2 : Math.min(3, Math.max(0.6, Math.max(0, P.amount) / 100 * 2 * Math.PI * Math.max(0.1, P.speed) * LEAD)); }
    function lead(q) { var m = approach(); return (3 * q * q - 2 * q * q * q) + m * (q * q * q - q * q); }
    function draw(c, w, hh, now) {
      var accent = css('--accent', '#b657f0'), line = css('--s3', '#2a2733'), dim = css('--t3', '#777');
      var total = LEAD + Math.min(3, Math.max(0.5, bounceSettle(P) * 1.05)), loop = total + 0.6, el = now / 1000;
      var mxF = 1, mnF = 0, i, v, N = 160;
      for (i = 0; i <= N; i++) { v = 1 + bounceCurve(P, (total - LEAD) * i / N); if (v > mxF) mxF = v; if (v < mnF) mnF = v; }
      if (t0 === null) t0 = el;
      var lt = (el - t0) % loop; if (lt > total) lt = total;
      function val(t) { return t < LEAD ? lead(t / LEAD) : 1 + bounceCurve(P, t - LEAD); }
      /* top: the value over time (the curve), a dot runs along it */
      var pad = 14, gTop = 30, gH = Math.max(40, hh * 0.52 - gTop), gW = w - pad * 2;
      function gx(t) { return pad + t / total * gW; }
      function gy(f) { return gTop + (1 - (f - mnF) / Math.max(0.001, mxF - mnF)) * gH; }
      c.strokeStyle = line; c.lineWidth = 1; c.setLineDash([3, 4]);
      c.beginPath(); c.moveTo(pad, gy(1)); c.lineTo(pad + gW, gy(1)); c.stroke(); c.setLineDash([]);
      c.strokeStyle = dim; c.globalAlpha = 0.55; c.lineWidth = 2; c.beginPath();
      for (i = 0; i <= N; i++) { var tt = total * i / N; if (i) c.lineTo(gx(tt), gy(val(tt))); else c.moveTo(gx(tt), gy(val(tt))); }
      c.stroke(); c.globalAlpha = 1;
      c.strokeStyle = accent; c.lineWidth = 2.5; c.beginPath();
      for (i = 0; i <= N; i++) { var t2 = total * i / N; if (t2 > lt) break; if (i) c.lineTo(gx(t2), gy(val(t2))); else c.moveTo(gx(t2), gy(val(t2))); }
      c.stroke();
      var f = val(lt);
      c.fillStyle = accent; c.beginPath(); c.arc(gx(lt), gy(f), 4.5, 0, 6.2832); c.fill();
      /* bottom: a rounded box slides with the same motion */
      var by = gTop + gH + 22, bAvail = hh - by - 10, bh = Math.max(14, Math.min(34, bAvail)), bw = bh, cy = by + bh / 2;
      var avail = w - pad * 2 - bw, travel = avail / (mxF - mnF), x0 = pad - travel * mnF, xEnd = x0 + travel, x = x0 + travel * f;
      c.strokeStyle = line; c.lineWidth = 2; c.setLineDash([4, 4]); rr(c, xEnd + 1, cy - bh / 2 + 1, bw - 2, bh - 2, 9); c.stroke(); c.setLineDash([]);
      c.fillStyle = accent; rr(c, x, cy - bh / 2, bw, bh, 9); c.fill();
    }
    function rr(c, x, y, w, h, r) {
      c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
    }
    /* hover this card: the preview plays over the Graph editor plot */
    setTimeout(function () {
      var card = body.closest ? body.closest('.tcard') : null;
      if (!card || !api.ov) return;
      card.addEventListener('mouseenter', function () { t0 = null; api.ov.show(draw, 'Bounce preview'); });
      card.addEventListener('mouseleave', function () { api.ov.hide(); });
    }, 0);
  }

  window.SiphonTools.register({ id: 'bounce', title: 'Bounce', order: 80, hosts: ['AE'], build: build });
})();
