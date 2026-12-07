/* Siphon Carousel card (After Effects), round 2. Registers with SiphonTools; no globals.
   Layouts: Column, Row, Circle, Ring 3D, Sphere 3D. Controls: Radius, Scale, Offset. Layers stay upright (only position/scale change). */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 't-carousel.jsx';
  var DEF = { style: 2, radius: 400, scale: 100, offset: 0 };
  var STYLES = ['Column', 'Row', 'Circle', 'Ring 3D', 'Sphere 3D'];

  /* SAME maths as the AE expression in jsx/t-carousel.jsx (offset in degrees, controller at the origin, y down, z away). */
  function pos(style, i, N, R, off) {
    var x = 0, y = 0, z = 0, d, a, yy, r, phi;
    if (style === 0 || style === 1) {
      d = i - (N - 1) / 2 - off / 360 * N;
      d = d - N * Math.round(d / N);
      if (style === 0) y = d * R; else x = d * R;
    } else if (style === 2) {
      a = (i * 360 / N + off) * Math.PI / 180; x = Math.sin(a) * R; y = -Math.cos(a) * R;
    } else if (style === 3) {
      a = (i * 360 / N + off) * Math.PI / 180; x = Math.sin(a) * R; z = -Math.cos(a) * R;
    } else {
      yy = 1 - 2 * (i + 0.5) / N; r = Math.sqrt(Math.max(0, 1 - yy * yy));
      phi = i * 2.399963229728653 + off * Math.PI / 180;
      x = Math.cos(phi) * r * R; y = -yy * R; z = Math.sin(phi) * r * R;
    }
    return { x: x, y: y, z: z };
  }

  function css(name, fb) {
    var v = '';
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name); } catch (e) {}
    v = String(v || '').replace(/^\s+|\s+$/g, '');
    return v || fb;
  }

  SiphonTools.register({
    id: 'carousel', title: 'Carousel', order: 60, hosts: ['AE'], _pos: pos,
    build: function (body, api) {
      var h = api.h, st = api.store('carousel2', DEF), S = st.get() || {}, k, spin = 0, last = 0, timer = null;
      for (k in DEF) if (DEF.hasOwnProperty(k) && typeof S[k] !== 'number') S[k] = DEF[k];

      /* five layout chips, one glyph each; the active one is named in the status bar on hover */
      var GL = [
        '<rect x="9" y="4" width="6" height="3.5" rx="1"/><rect x="9" y="10.2" width="6" height="3.5" rx="1"/><rect x="9" y="16.5" width="6" height="3.5" rx="1"/>',
        '<rect x="4" y="9" width="3.5" height="6" rx="1"/><rect x="10.2" y="9" width="3.5" height="6" rx="1"/><rect x="16.5" y="9" width="3.5" height="6" rx="1"/>',
        '<circle cx="12" cy="12" r="7.5" stroke-dasharray="2.2 2.6"/><circle cx="12" cy="4.5" r="1.4"/>',
        '<ellipse cx="12" cy="12" rx="8.5" ry="3.6"/><circle cx="3.8" cy="12" r="1.3"/><circle cx="20.2" cy="12" r="1.3"/>',
        '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="8" ry="3"/><path d="M12 4v16"/>'
      ];
      var HINTS = ['Column: layers stacked vertically', 'Row: layers side by side', 'Circle: layers on a flat circle', 'Ring (3D): a ring in 3D space', 'Sphere (3D): layers spread over a sphere'];
      var tg = h('div', 'carseg'), segs = [];
      STYLES.forEach(function (name, i) {
        var b = h('button', 'cchip', api.svg(GL[i], 16)); b.type = 'button'; b.setAttribute('aria-label', name);
        if (api.ui) api.ui.hint(b, HINTS[i]);
        b.addEventListener('click', function () { S.style = i; st.set(S); sync(); push(); });
        tg.appendChild(b); segs.push(b);
      });
      body.appendChild(tg);

      /* hover preview: animated layout drawn over the Graph editor plot while the pointer is on this card (hovering a chip shows that layout) */
      var hovChip = null, shown = false;
      function drawCar(c, W, H, now) {
        var dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now; spin += dt * 30;
        var style = hovChip === null ? S.style : hovChip;
        var N = style === 4 ? 26 : (style >= 2 ? 8 : 6), items = [], i, p, R = S.radius, off = S.offset + spin;
        for (i = 0; i < N; i++) { p = pos(style, i, N, R, off); items.push(p); }
        var ext = 1, f;
        for (i = 0; i < N; i++) ext = Math.max(ext, Math.abs(items[i].x) / (W / 2 - 30), Math.abs(items[i].y) / (H / 2 - 24));
        for (i = 0; i < N; i++) { f = style >= 3 ? 1 / (1 + items[i].z / (2.5 * Math.max(R, 1))) : 1; items[i].f = f; }
        items.sort(function (a2, b2) { return b2.z - a2.z; });
        var accent = css('--accent', '#0a84ff'), sc = 1 / ext * S.scale / 100;
        for (i = 0; i < N; i++) {
          p = items[i];
          var w = 40 * p.f * sc, hh = 27 * p.f * sc;
          c.globalAlpha = style >= 3 ? Math.max(0.25, Math.min(1, 0.55 + 0.45 * (p.f - 0.7) / 0.9)) : 1;
          c.fillStyle = accent; c.beginPath();
          if (c.roundRect) c.roundRect(W / 2 + p.x / ext * p.f - w / 2, H / 2 + p.y / ext * p.f - hh / 2, w, hh, 4); else c.rect(W / 2 + p.x / ext * p.f - w / 2, H / 2 + p.y / ext * p.f - hh / 2, w, hh);
          c.fill();
        }
        c.globalAlpha = 1;
      }
      function showPv() { if (api.ov) api.ov.show(drawCar, 'Carousel preview'); }
      segs.forEach(function (b, i) { b.addEventListener('mouseenter', function () { hovChip = i; }); b.addEventListener('mouseleave', function () { hovChip = null; }); });
      setTimeout(function () {
        var card = body.closest ? body.closest('.tcard') : null;
        if (!card) return;
        card.addEventListener('mouseenter', showPv);
        card.addEventListener('mouseleave', function () { hovChip = null; if (api.ov) api.ov.hide(); });
      }, 0);

      var FIELDS = [
        ['radius', 'Radius', 20, 2000, 1, 'px', 400],
        ['scale', 'Scale', 10, 300, 1, '%', 100],
        ['offset', 'Offset', -360, 360, 1, '\u00b0', 0]
      ];
      var sls = [], fg = h('div', 'nfgrid');
      FIELDS.forEach(function (f) {
        var sl = api.ui.num(f[1], f[2], f[3], f[4], S[f[0]], f[5], function (v) { S[f[0]] = v; st.set(S); push(); }, f[6]);
        sls.push(sl); fg.appendChild(sl.row);
      });
      body.appendChild(fg);
      if (api.head) api.head.appendChild(api.ui.iconBtn('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4h4"/>', 'Reset Radius, Scale and Offset', function () {
        FIELDS.forEach(function (f, i) { S[f[0]] = f[6]; sls[i].set(f[6]); }); st.set(S); push();
      }));

      function args() { return 'style=' + S.style + ';radius=' + S.radius + ';scale=' + S.scale + ';offset=' + S.offset; }
      /* slider moves update an existing carousel live (silent if there is none) */
      function push() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { timer = null; api.call(JSX, 'siphonCarSet', args(), function () {}); }, 150);
      }

      var go = h('button', 'tint tgo', 'Create'); go.type = 'button';
      api.ui.hint(go, 'Select 2+ layers, then Create. Offset spins it; layers stay upright. Re-creating replaces the old one.');
      go.addEventListener('click', function () { api.run(go, JSX, 'siphonCarCreate', args()); });
      var rm = h('button', 'tbtn ghost carrm', 'Remove'); rm.type = 'button';
      api.ui.hint(rm, 'Remove from selected layers (whole comp if none selected)');
      rm.addEventListener('click', function () { api.run(rm, JSX, 'siphonCarRemove', ''); });
      var br = h('div', 'carbtns');
      br.appendChild(go); br.appendChild(rm);
      body.appendChild(br);

      function sync() { for (var i = 0; i < segs.length; i++) segs[i].classList.toggle('on', S.style === i); }

      sync();
    }
  });
})();
