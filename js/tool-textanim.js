/* Siphon Text tab (After Effects): text animation presets. tools.js calls window.SiphonTextTab.mount(#textBody) once.
   Layout: Preview + Presets (chips) on the left, Controls (scrub fields) on the right, same as Captions. Host call: jsx/t-textanim.jsx siphonTextAnim */
(function () {
  'use strict';
  var PRESETS = [
    { id: 'softrise', name: 'Soft Rise', unit: 'word', dur: 0.9, stagger: 60, ease: 65, blur: 10, scale: 94, drift: 22, track: 0, sheen: 0 },
    { id: 'bloom', name: 'Bloom', unit: 'line', dur: 0.8, stagger: 0, ease: 70, blur: 12, scale: 68, drift: 0, track: 0, sheen: 0 },
    { id: 'focus', name: 'Focus Pull', unit: 'word', dur: 1.0, stagger: 45, ease: 70, blur: 30, scale: 108, drift: 0, track: 0, sheen: 0 },
    { id: 'lift', name: 'Line Lift', unit: 'line', dur: 0.9, stagger: 70, ease: 80, blur: 6, scale: 100, drift: 40, track: 0, sheen: 0 },
    { id: 'pop', name: 'Pop In', unit: 'word', dur: 0.8, stagger: 55, ease: 60, blur: 8, scale: 70, drift: 0, track: 0, sheen: 0, pop: 114 },
    { id: 'spring', name: 'Word Spring', unit: 'word', dur: 1.0, stagger: 60, ease: 55, blur: 0, scale: 60, drift: 18, track: 0, sheen: 0, pop: 110 },
    { id: 'springup', name: 'Spring Rise', unit: 'char', dur: 1.0, stagger: 80, ease: 55, blur: 0, scale: 100, drift: 40, track: 0, sheen: 0, pop: 112 },
    { id: 'cascade', name: 'Cascade', unit: 'char', dur: 0.9, stagger: 90, ease: 50, blur: 0, scale: 100, drift: 0, track: 0, sheen: 0 },
    { id: 'drizzle', name: 'Drizzle', unit: 'char', dur: 1.0, stagger: 85, ease: 60, blur: 4, scale: 100, drift: 30, track: 0, sheen: 0 },
    { id: 'settle', name: 'Settle', unit: 'char', dur: 0.9, stagger: 70, ease: 60, blur: 12, scale: 140, drift: 0, track: 0, sheen: 0 },
    { id: 'tighten', name: 'Tighten', unit: 'word', dur: 1.1, stagger: 40, ease: 75, blur: 6, scale: 100, drift: 0, track: 60, sheen: 0 },
    { id: 'glint', name: 'Glint', unit: 'word', dur: 1.0, stagger: 55, ease: 65, blur: 8, scale: 97, drift: 14, track: 0, sheen: 70 },
    { id: 'twirl', name: 'Twirl In', unit: 'char', dur: 1.0, stagger: 75, ease: 60, blur: 4, scale: 80, drift: 0, track: 0, sheen: 0, rot: -70 },
    { id: 'slant', name: 'Slant Slide', unit: 'word', dur: 0.9, stagger: 55, ease: 70, blur: 6, scale: 100, drift: 24, track: 0, sheen: 0, skew: 25 },
    { id: 'flare', name: 'Flare', unit: 'word', dur: 0.9, stagger: 50, ease: 65, blur: 22, scale: 150, drift: 0, track: 0, sheen: 0 },
    { id: 'typeon', name: 'Type On', unit: 'char', dur: 1.2, stagger: 100, ease: 0, blur: 0, scale: 100, drift: 0, track: 0, sheen: 0 },
    { id: 'mist', name: 'Mist', unit: 'char', dur: 1.1, stagger: 70, ease: 60, blur: 16, scale: 100, drift: 0, track: 0, sheen: 0 }
  ];
  var SAMPLE = 'Think different about\nevery single word';
  var DEF = { preset: 'softrise', unit: 'word', mode: 'in', dur: 0.9, stagger: 60, ease: 65, blur: 10, scale: 94, drift: 22, track: 0, sheen: 0, rot: 0, skew: 0, pop: 0 };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeOut(t, e) { var p = 1 + e * 0.04; return 1 - Math.pow(1 - t, p); }
  function now() { return (window.performance && performance.now) ? performance.now() : +new Date(); }

  /* preview: splits text into units, rAF drives per-unit progress. pure DOM */
  function Preview(stage) { this.stage = stage; this.raf = 0; this.units = []; this.p = null; this.mode = 'in'; }
  Preview.prototype.set = function (p, mode) { this.p = p; this.mode = mode; this.build(); };
  Preview.prototype.build = function () {
    var st = this.stage, p = this.p, lines = SAMPLE.split('\n'), li, wi, ci, words, w, span, ln, un = [], idx = 0, nw = 0, widx = 0, i;
    for (li = 0; li < lines.length; li++) nw += lines[li].split(' ').length;
    st.innerHTML = '';
    for (li = 0; li < lines.length; li++) {
      ln = document.createElement('div'); ln.className = 'ta-ln';
      words = lines[li].split(' ');
      for (wi = 0; wi < words.length; wi++) {
        w = document.createElement('span'); w.className = 'ta-w';
        if (p.unit === 'char') {
          for (ci = 0; ci < words[wi].length; ci++) { span = document.createElement('span'); span.className = 'ta-u'; span.textContent = words[wi].charAt(ci); span.xpos = (idx + 0.5) / SAMPLE.length * 100; idx++; w.appendChild(span); un.push(span); }
        } else if (p.unit === 'word') {
          span = document.createElement('span'); span.className = 'ta-u'; span.textContent = words[wi]; span.xpos = (widx + 0.5) / nw * 100; w.appendChild(span); un.push(span);
        } else { w.textContent = words[wi]; }
        widx++;
        ln.appendChild(w);
        if (wi < words.length - 1) { ln.appendChild(document.createTextNode(' ')); idx++; }
      }
      idx++;
      if (p.unit === 'line') { ln.className += ' ta-u'; ln.xpos = (li + 0.5) / lines.length * 100; un.push(ln); }
      st.appendChild(ln);
    }
    this.units = un;
  };
  /* The preview replays the maths of jsx/t-textanim.jsx so the panel shows what After Effects will render:
     a range selector window [0,W] with a Ramp shape sweeps via Offset -W -> 100 over dur; each unit's amount a = clamp((x - off) / W) (Ramp Up, In)
     or 1 - that (Ramp Down, Out); Ease Low/High bends it with exponent 1 + 0.02 * ease (fitted against AE renders). */
  function rampW(stagger) { var s = stagger * 0.007, w = 100 * (1 - s) / (s + 0.0001); return w > 100 ? 100 : (w < 12 ? 12 : w); }
  function amt(x, off, W, isIn, ease) {
    var a = clamp((x - off) / W, 0, 1), k = 1 + ease * 0.02;
    return isIn ? Math.pow(a, k) : 1 - Math.pow(1 - clamp(1 - a, 0, 1), k) * 1;
  }
  Preview.prototype.frame = function (t) {
    var p = this.p, n = this.units.length, i, u, cyc = 4.4, mode = this.mode;
    if (!n) return;
    var T = clamp(p.dur, 0.1, 6), W = rampW(p.stagger), tt = t % cyc;
    var tin0 = 0.25, tout0 = (mode === 'out') ? 0.8 : 2.6;
    var offIn = -W + (100 + W) * clamp((tt - tin0) / T, 0, 1);
    var offOut = -W + (100 + W) * clamp((tt - tout0) / T, 0, 1);
    var pf = Math.min(1, 0.5 + p.blur * 0), so = Math.max(10, 200 - p.scale);
    for (i = 0; i < n; i++) {
      u = this.units[i];
      var x = u.xpos, hIn = 0, hOut = 0;
      if (mode !== 'out') hIn = amt(x, offIn, W, true, p.ease);
      if (mode !== 'in') { var ao = clamp((offOut - x + W) / W, 0, 1); hOut = 1 - Math.pow(1 - ao, 1 + p.ease * 0.02); }
      if (mode === 'out') hIn = 0;
      if (mode === 'in') hOut = 0;
      var hid = Math.min(1, hIn + hOut);
      var sc = 1 + (p.scale / 100 - 1) * hIn + (so / 100 - 1) * hOut;
      var y = p.drift * 0.5 * (hIn - hOut);
      u.style.opacity = String(Math.max(0, (1 - hIn) * (1 - hOut)));
      if (p.pop > 100 && mode !== 'out') {
        var pu = (x - offIn) / 40, tri = (pu > 0 && pu < 1) ? 1 - Math.abs(2 * pu - 1) : 0;
        sc += (p.pop / 100 - 1) * tri;
      }
      u.style.transform = 'translateY(' + y.toFixed(2) + 'px) scale(' + sc.toFixed(3) + ')' +
        (p.rot ? ' rotate(' + (p.rot * (hIn - hOut)).toFixed(1) + 'deg)' : '') + (p.skew ? ' skewX(' + (-p.skew * (hIn - hOut)).toFixed(1) + 'deg)' : '');
      u.style.filter = p.blur > 0.5 ? 'blur(' + (p.blur * 0.25 * hid).toFixed(2) + 'px)' : 'none';
      u.style.letterSpacing = p.track ? (p.track * 0.08 * (hIn + hOut)).toFixed(2) + 'px' : '0';
      if (p.sheen > 0 && mode !== 'out') {
        var soff = -40 + 140 * clamp((tt - (tin0 + T * 0.35)) / (T * 1.25), 0, 1);
        var g = clamp(1 - Math.abs(x - (soff + 15)) / 30, 0, 1) * (p.sheen / 100);
        u.style.textShadow = g > 0.02 ? '0 0 ' + (10 * g).toFixed(1) + 'px rgba(255,255,255,' + (0.9 * g).toFixed(2) + ')' : 'none';
      } else { u.style.textShadow = 'none'; }
    }
  };
  Preview.prototype.start = function () {
    var me = this, t0 = now();
    this.stop();
    function loop() {
      try { me.frame((now() - t0) / 1000); }
      catch (err) { me.showAll(); me.raf = 0; if (window.console) console.log('[Siphon text preview] ' + err); return; }
      me.raf = window.requestAnimationFrame(loop);
    }
    this.showAll();
    loop();
  };
  /* static, fully visible state (used before the first frame and if a frame ever throws) */
  Preview.prototype.showAll = function () {
    var i, u;
    for (i = 0; i < this.units.length; i++) { u = this.units[i]; u.style.opacity = '1'; u.style.transform = 'none'; u.style.filter = 'none'; u.style.letterSpacing = '0'; u.style.textShadow = 'none'; }
  };
  Preview.prototype.stop = function () { if (this.raf) { window.cancelAnimationFrame(this.raf); this.raf = 0; } };

  function mount(root) {
    var T = window.SiphonTools, api = T && T.api;
    if (!api) { root.textContent = 'Siphon toolkit did not load.'; return; }
    var h = api.h, ui = api.ui, st = api.store('textanim', DEF), S = st.get(), k;
    for (k in DEF) { if (S[k] === undefined) S[k] = DEF[k]; }
    function save() { st.set(S); }
    root.className = 'cpx'; root.id = root.id || 'textBody';
    var left = h('div', 'cp-left'), right = h('div', 'cp-right');
    root.appendChild(left); root.appendChild(right);
    function card(cls, title) {
      var c = h('div', 'cp-card ' + cls), hd = h('div', 'cp-hd'), t = h('span', 'cp-ht'); t.textContent = title;
      hd.appendChild(t); c.appendChild(hd);
      return { el: c, head: hd };
    }

    /* Preview */
    var pc = card('ta-pv', 'Preview'); left.appendChild(pc.el);
    var note = h('span', 'cp-pvnote', ''), replay = h('button', 'cp-hb', 'Replay'); replay.type = 'button';
    pc.head.appendChild(note); pc.head.appendChild(replay);
    var frame = h('div', 'ta-frame'), stage = h('div', 'ta-stage'); frame.appendChild(stage); pc.el.appendChild(frame);
    var pv = new Preview(stage);
    function cur() { return { unit: S.unit, dur: S.dur, stagger: S.stagger, ease: S.ease, blur: S.blur, scale: S.scale, drift: S.drift, track: S.track, sheen: S.sheen, rot: S.rot, skew: S.skew, pop: S.pop }; }
    function find(id) { var i; for (i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]; return null; }
    function label() {
      var p = find(S.preset), u = S.unit === 'char' ? 'character' : S.unit;
      note.textContent = (p ? p.name : 'Custom') + ' · by ' + u + ' · ' + S.dur + 's';
    }
    function refresh() { pv.set(cur(), S.mode); pv.start(); label(); }
    replay.onclick = function () { pv.start(); };

    var inputs = {}, chips = {};

    /* Presets (chips) */
    var prc = card('ta-pr', 'Presets'); left.appendChild(prc.el);
    var grid = h('div', 'ta-grid'); prc.el.appendChild(grid);
    function pick(p) {
      S.preset = p.id; S.unit = p.unit; S.dur = p.dur; S.stagger = p.stagger; S.ease = p.ease; S.blur = p.blur;
      S.scale = p.scale; S.drift = p.drift; S.track = p.track; S.sheen = p.sheen; S.rot = p.rot || 0; S.skew = p.skew || 0; S.pop = p.pop || 0;
      save(); sync(); refresh();
    }
    PRESETS.forEach(function (p) {
      var c = h('button', 'ta-chip', p.name); c.type = 'button'; c.title = p.name;
      c.onclick = function () { pick(p); };
      c.onmouseenter = function () {
        pv.set({ unit: p.unit, dur: p.dur, stagger: p.stagger, ease: p.ease, blur: p.blur, scale: p.scale, drift: p.drift, track: p.track, sheen: p.sheen, rot: p.rot || 0, skew: p.skew || 0, pop: p.pop || 0 }, S.mode); pv.start();
      };
      c.onmouseleave = function () { refresh(); };
      chips[p.id] = c; grid.appendChild(c);
    });

    /* Controls */
    var cc = card('ta-ctl', 'Controls'); right.appendChild(cc.el);
    var cells = h('div', 'ta-cells'); cc.el.appendChild(cells);
    function seg(lab, key, opts) {
      var r = h('div', 'ta-segrow'), l = h('span', 'ta-segl'), s = ui.seg(opts, S[key], function (v) { S[key] = v; save(); sync(); refresh(); }, 'cp-seg');
      l.textContent = lab; r.appendChild(l); r.appendChild(s.el); cells.appendChild(r);
      inputs[key] = function () { s.set(S[key]); };
    }
    function nf(lab, key, min, max, step, tip) {
      var f = ui.num(lab, min, max, step, S[key], '', function (v) { S[key] = v; save(); refresh(); }, DEF[key]);
      if (tip) f.row.title = tip + '. ' + f.row.title;
      cells.appendChild(f.row);
      inputs[key] = function () { f.set(S[key]); };
    }
    seg('Split', 'unit', [['char', 'Character'], ['word', 'Word'], ['line', 'Line']]);
    seg('Apply', 'mode', [['in', 'In'], ['out', 'Out'], ['both', 'Both']]);
    nf('Duration', 'dur', 0.2, 3, 0.1, 'Seconds');
    nf('Stagger', 'stagger', 0, 100, 5, 'Percent');
    nf('Easing', 'ease', 0, 100, 5, 'Percent');
    nf('Blur', 'blur', 0, 80, 1);
    nf('Scale', 'scale', 50, 200, 1, 'Percent');
    nf('Drift', 'drift', -120, 120, 1, 'Pixels');
    nf('Rotate', 'rot', -180, 180, 5, 'Degrees');
    nf('Skew', 'skew', -60, 60, 1, 'Degrees');
    nf('Pop', 'pop', 0, 140, 1, 'Percent');
    nf('Tracking', 'track', -100, 200, 5);
    nf('Glint', 'sheen', 0, 100, 5, 'Percent');

    function sync() {
      var key;
      for (key in inputs) if (inputs.hasOwnProperty(key)) inputs[key]();
      for (key in chips) if (chips.hasOwnProperty(key)) chips[key].classList.toggle('sel', key === S.preset);
    }

    /* bottom: status + primary action */
    var status = h('div', 'cp-status'); cc.el.appendChild(status);
    var arow = h('div', 'cp-arow'); cc.el.appendChild(arow);
    var go = h('button', 'primary cp-add', 'Apply to selected text'); go.type = 'button';
    var rm = h('button', 'cp-srt', 'Remove'); rm.type = 'button'; rm.title = 'Remove Siphon text animations from the selected layers';
    arow.appendChild(go); arow.appendChild(rm);
    function args(clear) {
      if (clear) return 'clear=1';
      return 'unit=' + S.unit + ';mode=' + S.mode + ';dur=' + S.dur + ';stagger=' + S.stagger + ';ease=' + S.ease + ';blur=' + S.blur +
        ';scale=' + S.scale + ';drift=' + S.drift + ';track=' + S.track + ';sheen=' + S.sheen + ';rot=' + S.rot + ';skew=' + S.skew + ';pop=' + S.pop + ';op=1';
    }
    function setStatus(msg, ok) { status.textContent = msg || ''; status.className = 'cp-status' + (ok === true ? ' ok' : (ok === false ? ' bad' : '')); }
    function exec(btn, clear) {
      if (api.host() === 'PPRO') { setStatus('Text animations work in After Effects only.', false); return; }
      setStatus('Working...');
      api.run(btn, 't-textanim.jsx', 'siphonTextAnim', args(clear), function (ok, msg) { setStatus(msg || (ok ? 'Done' : 'Failed'), ok); });
    }
    go.onclick = function () { exec(go, false); };
    rm.onclick = function () { exec(rm, true); };
    api.onHost(function (hst) { if (hst === 'PPRO') setStatus('Text animations work in After Effects only.', false); });

    sync(); refresh();
  }

  window.SiphonTextTab = { mount: mount, Preview: Preview };
})();
