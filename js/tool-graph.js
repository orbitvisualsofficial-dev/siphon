/* Siphon Graph editor card (cubic-bezier easing). Curve + your saved curves + Apply. Extras live under "More". Host side: jsx/t-graph.jsx */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  /* SVG viewBox W x H. The unit square (x 0..1, y 0..1) is a U x U box: PADX from the sides, PADY above and below (room for overshoot). */
  var W = 280, H = 300, PADX = 10, PADY = 40, UW = 260, UH = 200, YOV = 0.15, INSET = 6;
  /* plot fills the whole box: x 0..1 spans UW, y -YOV..1+YOV spans the height (overshoot stays inside the box) */
  function dims(w, hh) { W = w; H = hh; PADX = 10; UW = Math.max(20, w - 2 * PADX); UH = Math.max(20, (hh - 2 * INSET) / (1 + 2 * YOV)); PADY = INSET + YOV * UH; }

  function r3(n) { return Math.round(n * 1000) / 1000; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function bez(c, x) {
    var lo = 0, hi = 1, t = x, i, mt;
    for (i = 0; i < 24; i++) {
      mt = 1 - t;
      var bx = 3 * mt * mt * t * c[0] + 3 * mt * t * t * c[2] + t * t * t;
      if (bx < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    mt = 1 - t;
    return 3 * mt * mt * t * c[1] + 3 * mt * t * t * c[3] + t * t * t;
  }
  function same(a, b) { return Math.abs(a[0] - b[0]) < 0.002 && Math.abs(a[1] - b[1]) < 0.002 && Math.abs(a[2] - b[2]) < 0.002 && Math.abs(a[3] - b[3]) < 0.002; }
  /* tiny curve drawing for a saved-curve chip (30x30 viewBox, unit square 4..26) */
  function thumb(v) {
    var s = 22, o = 4, d = 'M' + o + ' ' + (o + s) + ' C' + (o + v[0] * s) + ' ' + (o + (1 - v[1]) * s) + ' ' + (o + v[2] * s) + ' ' + (o + (1 - v[3]) * s) + ' ' + (o + s) + ' ' + o;
    return '<svg viewBox="0 0 30 30" width="100%" height="100%" aria-hidden="true"><path class="gr-tb-base" d="M4 26L26 4"/><path class="gr-tb-curve" fill="none" d="' + d + '"/></svg>';
  }

  window.SiphonTools.register({
    id: 'graph', title: 'Graph editor', order: 50, hosts: ['AE', 'PPRO'],
    build: function (body, api) {
      var h = api.h, st = api.store('graph', { cur: [0.42, 0, 0.58, 1], user: [], easy: true, more: false });
      var S = st.get() || {};
      var cur = (S.cur && S.cur.length === 4) ? S.cur.slice() : [0.42, 0, 0.58, 1];
      var user = S.user instanceof Array ? S.user : [];
      var easy = S.easy !== false, more = S.more === true;
      function save() { st.set({ cur: cur, user: user, easy: easy, more: more }); }
      function isAE() { return api.host() !== 'PPRO'; }
      var YLO = -YOV, YHI = 1 + YOV;

      /* ---------- the curve ---------- */
      var NS = 'http://www.w3.org/2000/svg';
      var wrap = h('div', 'gr-wrap'), box = h('div', 'gr-box');
      box.style.paddingTop = '107%';
      var sv = document.createElementNS(NS, 'svg');
      sv.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      sv.setAttribute('class', 'gr-svg');
      function X(x) { return PADX + x * UW; }
      function Y(y) { return PADY + (1 - y) * UH; }
      function mk(tag, attrs, par) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); (par || sv).appendChild(e); return e; }
      var gs = document.createElementNS(NS, 'g'); sv.appendChild(gs);
      var i;
      function drawStatic() {
        while (gs.firstChild) gs.removeChild(gs.firstChild);
        mk('rect', { x: 0, y: 0, width: W, height: H, class: 'gr-plot', rx: 8 }, gs);
        mk('rect', { x: X(0), y: Y(1), width: UW, height: UH, class: 'gr-unit', rx: 3, fill: 'none' }, gs);
        for (i = 1; i < 4; i++) {
          mk('line', { x1: X(i / 4), y1: Y(1), x2: X(i / 4), y2: Y(0), class: 'gr-grid' }, gs);
          mk('line', { x1: X(0), y1: Y(i / 4), x2: X(1), y2: Y(i / 4), class: 'gr-grid' }, gs);
        }
        mk('line', { x1: X(0), y1: Y(0), x2: X(1), y2: Y(1), class: 'gr-diag' }, gs);
        mk('circle', { cx: X(0), cy: Y(0), r: 3.5, class: 'gr-end' }, gs);
        mk('circle', { cx: X(1), cy: Y(1), r: 3.5, class: 'gr-end' }, gs);
      }
      dims(280, 300); sv.setAttribute('viewBox', '0 0 ' + W + ' ' + H); sv.setAttribute('preserveAspectRatio', 'none'); drawStatic();
      var l1 = mk('line', { class: 'gr-arm' }), l2 = mk('line', { class: 'gr-arm' });
      var path = mk('path', { class: 'gr-curve', fill: 'none' });
      var dot = mk('circle', { r: 4, class: 'gr-dot' });
      var h1 = mk('circle', { r: 6.5, class: 'gr-h' }), h2 = mk('circle', { r: 6.5, class: 'gr-h' });
      h1.style.touchAction = h2.style.touchAction = 'none';
      box.appendChild(sv); wrap.appendChild(box); body.appendChild(wrap);
      /* compact Tools tab: the plot fills the whole space the card gives it (edge to edge, not square); viewBox = real pixels so the pointer maths stay exact */
      function fitBox() {
        var t = document.getElementById('tools');
        if (!t || !/(^|\s)fit(\s|$)/.test(t.className) || !wrap.clientWidth || !wrap.clientHeight) return;
        var w = Math.floor(wrap.clientWidth), hh = Math.floor(wrap.clientHeight);
        if (box.style.width === w + 'px' && box.style.height === hh + 'px') return;
        box.style.paddingTop = '0'; box.style.width = w + 'px'; box.style.height = hh + 'px';
        dims(w, hh); sv.setAttribute('viewBox', '0 0 ' + w + ' ' + hh); drawStatic(); render(false);
      }
      if (window.ResizeObserver) { try { new ResizeObserver(fitBox).observe(wrap); } catch (e) {} }
      window.addEventListener('resize', fitBox); window.addEventListener('siphon-tools-fit', fitBox);

      /* readout: one editable line x1 y1 x2 y2 (click to type) */
      var css = h('input', 'gr-css'); css.type = 'text'; css.setAttribute('aria-label', 'Curve x1 y1 x2 y2'); css.spellcheck = false; css.title = 'x1 y1 x2 y2: click to type';
      body.appendChild(css);

      /* ---------- your saved curves (thumbnails + a Save tile) ---------- */
      var pl = h('div', 'gr-pre');
      body.appendChild(pl);
      function drawSaved() {
        pl.innerHTML = '';
        var add = h('button', 'gr-pb gr-add', '<svg viewBox="0 0 30 30" width="100%" height="100%" aria-hidden="true"><path d="M15 9v12M9 15h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>');
        add.type = 'button'; add.title = 'Save this curve'; add.setAttribute('aria-label', 'Save this curve');
        add.onclick = function () {
          for (var k = 0; k < user.length; k++) if (same(user[k].v, cur)) { api.toast('Already saved'); return; }
          var n = 1, used = {}; user.forEach(function (u) { used[u.n] = 1; });
          while (used['Curve ' + n]) n++;
          user.push({ n: 'Curve ' + n, v: cur.map(r3) }); save(); drawSaved(); api.toast('Saved as Curve ' + n);
        };
        pl.appendChild(add);
        user.forEach(function (u, k) {
          var c = h('span', 'gr-chip'), b = h('button', 'gr-pb' + (same(u.v, cur) ? ' on' : ''), thumb(u.v)), x = h('button', 'gr-x', '&times;');
          b.type = 'button'; b.title = u.n; b.setAttribute('aria-label', u.n);
          b.onclick = function () { setCurve(u.v); if (easy && isAE()) applyNow(true); };
          x.type = 'button'; x.title = 'Delete ' + u.n; x.setAttribute('aria-label', 'Delete ' + u.n);
          x.onclick = function (e) { e.stopPropagation(); user.splice(k, 1); save(); drawSaved(); };
          c.appendChild(b); c.appendChild(x); pl.appendChild(c);
        });
      }
      function markSaved() {
        var bs = pl.querySelectorAll('.gr-chip .gr-pb'), k;
        for (k = 0; k < bs.length; k++) bs[k].classList.toggle('on', same(user[k].v, cur));
      }

      /* ---------- Apply ---------- */
      var go = h('button', 'primary tgo gr-go', 'Apply'); go.type = 'button';
      function argStr() { return 'x1=' + r3(cur[0]) + ';y1=' + r3(cur[1]) + ';x2=' + r3(cur[2]) + ';y2=' + r3(cur[3]); }
      var busy = false;
      /* explicit = saved-curve click: show errors. Handle-drag release stays silent when nothing is selected. */
      function applyNow(explicit) {
        if (busy) return; busy = true;
        api.call('t-graph.jsx', 'siphonGraphApply', argStr(), function (ok, msg) {
          busy = false;
          if (ok) api.toast(msg || 'Done'); else if (explicit) api.toast(msg || 'Failed', 4000);
        });
      }
      go.onclick = function () { api.run(go, 't-graph.jsx', 'siphonGraphApply', argStr()); };
      body.appendChild(go);
      var note = h('div', 'tnote');
      function hostNote(app) {
        if (app === 'PPRO') { note.textContent = 'Premiere cannot script ease curves: this sets the selected clip\'s keyframes to Bezier.'; go.textContent = 'Bezier'; }
        else { note.textContent = easy ? 'Select keyframes, then drag a handle. It applies when you let go.' : 'Select keyframes, then press Apply.'; go.textContent = 'Apply'; }
      }

      /* ---------- readout handlers + header icons (Copy, Paste, Reverse) ---------- */
      function parseCurve(s) {
        var m = String(s || '').match(/-?\d*\.?\d+(?:e-?\d+)?/gi);
        if (!m || m.length < 4) return null;
        var v = [parseFloat(m[0]), parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
        for (var k = 0; k < 4; k++) if (isNaN(v[k])) return null;
        v[0] = clamp(v[0], 0, 1); v[2] = clamp(v[2], 0, 1); v[1] = clamp(v[1], -3, 4); v[3] = clamp(v[3], -3, 4);
        return v;
      }
      function setCurve(v) { cur = v.slice(); render(true); play(); }
      css.onchange = function () { var v = parseCurve(css.value); if (v) setCurve(v); else { api.toast('Not a valid curve', 3000); render(); } };
      function copyText(t) {
        try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(function () { api.toast('Copied'); }, fb); return; } } catch (e) {}
        fb();
        function fb() { css.select(); try { document.execCommand('copy'); api.toast('Copied'); } catch (e) { api.toast('Press Ctrl+C', 3000); } }
      }
      css.onchange = function () { var v = parseCurve(css.value); if (v) setCurve(v); else { api.toast('Not a valid curve', 3000); render(); } };
      function doPaste() {
        function bad() { css.focus(); css.select(); api.toast('Paste into the curve box', 3000); }
        try {
          if (navigator.clipboard && navigator.clipboard.readText) {
            navigator.clipboard.readText().then(function (t) { var v = parseCurve(t); if (v) { setCurve(v); } else bad(); }, bad); return;
          }
        } catch (e) {}
        bad();
      }
      if (api.head) {
        api.head.appendChild(api.ui.iconBtn('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', 'Copy curve', function () { copyText('cubic-bezier(' + cur.map(r3).join(', ') + ')'); }));
        api.head.appendChild(api.ui.iconBtn('<rect x="6" y="5" width="12" height="15" rx="2"/><path d="M9 5V4h6v1M9 12h6M9 16h4"/>', 'Paste curve', doPaste));
        api.head.appendChild(api.ui.iconBtn('<path d="M7 7h11l-3-3M17 17H6l3 3"/>', 'Reverse curve', function () { setCurve([r3(1 - cur[2]), r3(1 - cur[3]), r3(1 - cur[0]), r3(1 - cur[1])]); }));
      }

      /* ---------- render ---------- */
      function render(persist) {
        var y1 = clamp(cur[1], YLO, YHI), y2 = clamp(cur[3], YLO, YHI);
        h1.setAttribute('cx', X(cur[0])); h1.setAttribute('cy', Y(y1));
        h2.setAttribute('cx', X(cur[2])); h2.setAttribute('cy', Y(y2));
        l1.setAttribute('x1', X(0)); l1.setAttribute('y1', Y(0)); l1.setAttribute('x2', X(cur[0])); l1.setAttribute('y2', Y(y1));
        l2.setAttribute('x1', X(1)); l2.setAttribute('y1', Y(1)); l2.setAttribute('x2', X(cur[2])); l2.setAttribute('y2', Y(y2));
        path.setAttribute('d', 'M' + X(0) + ' ' + Y(0) + ' C' + X(cur[0]) + ' ' + Y(cur[1]) + ' ' + X(cur[2]) + ' ' + Y(cur[3]) + ' ' + X(1) + ' ' + Y(1));
        var k;
        if (document.activeElement !== css) css.value = cur.map(function (v) { return (Math.round(v * 100) / 100).toFixed(2); }).join('  ');
        markSaved();
        if (persist) save();
      }

      /* ---------- dragging (applies on release when "Apply as I go" is on) ---------- */
      function drag(handle, ix) {
        handle.addEventListener('pointerdown', function (ev) {
          ev.preventDefault();
          try { handle.setPointerCapture(ev.pointerId); } catch (e) {}
          handle.classList.add('on');
          var offY = 0, locked = false, lockY = 0;
          function rawY(e) { var r = sv.getBoundingClientRect(); return 1 - ((e.clientY - r.top) / r.height * H - PADY) / UH; }
          function mv(e) {
            var r = sv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
            cur[ix] = r3(clamp((px - PADX) / UW, 0, 1));
            /* Shift: snap the handle to 0 degrees (its y equals its anchor's y: 0 for handle 1, 1 for handle 2). Releasing Shift resumes from the locked y without a jump. */
            if (e.shiftKey) {
              if (!locked) { locked = true; lockY = (ix === 0) ? 0 : 1; }
              cur[ix + 1] = lockY;
            } else {
              if (locked) { locked = false; offY = lockY - rawY(e); }
              cur[ix + 1] = r3(clamp(rawY(e) + offY, YLO, YHI));
            }
            render(false);
          }
          function up() {
            handle.classList.remove('on');
            handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
            render(true);
            if (easy && isAE()) applyNow(false);
          }
          handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
        });
      }
      drag(h1, 0); drag(h2, 2);

      /* ---------- looping preview: ball on the track and a dot riding the curve; runs only while visible ---------- */
      var t0 = 0, raf = 0, tmo = 0;
      function frame(now) {
        raf = 0;
        if (!body.offsetParent) { tmo = setTimeout(play, 600); return; }
        if (!t0) t0 = now;
        var T = 1400, HOLD = 450, p = ((now - t0) % (T + HOLD * 2)) - HOLD, x = clamp(p / T, 0, 1), y = bez(cur, x);
        dot.setAttribute('cx', X(x)); dot.setAttribute('cy', Y(y));
        raf = requestAnimationFrame(frame);
      }
      function play() { t0 = 0; clearTimeout(tmo); if (!raf) raf = requestAnimationFrame(frame); }

      drawSaved(); render(false); hostNote(api.host()); api.onHost(hostNote); play();
    }
  });
})();
