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

  /* Card drag-reorder shared by the Captions and Text tabs (same code in both files; first one loaded defines it).
     Drag a card by its header (not its buttons) between .cp-left / .cp-right. Order saved in localStorage siphon.cardorder.<key>. */
  if (!window.SiphonCardDrag) window.SiphonCardDrag = (function () {
    function cid(card) { var a = (card.className || '').split(/\s+/), i; for (i = 0; i < a.length; i++) if (a[i] && a[i] !== 'cp-card') return a[i]; return ''; }
    function cols(root) { return [root.querySelector('.cp-left'), root.querySelector('.cp-right')]; }
    function save(root, key) {
      var o = {}, cs = cols(root), i, k, ch;
      for (i = 0; i < 2; i++) { if (!cs[i]) continue; o[i] = []; ch = cs[i].children; for (k = 0; k < ch.length; k++) if (ch[k].classList.contains('cp-card')) o[i].push(cid(ch[k])); }
      try { window.localStorage.setItem('siphon.cardorder.' + key, JSON.stringify(o)); } catch (e) { }
    }
    function apply(root, key) {
      var o = null, cs = cols(root), all = {}, i, k, j, ch;
      try { o = JSON.parse(window.localStorage.getItem('siphon.cardorder.' + key) || 'null'); } catch (e) { o = null; }
      if (!o) return;
      for (i = 0; i < 2; i++) { if (!cs[i]) continue; ch = cs[i].children; for (k = 0; k < ch.length; k++) all[cid(ch[k])] = ch[k]; }
      for (i = 0; i < 2; i++) {
        if (!cs[i] || !o[i]) continue;
        for (j = 0; j < o[i].length; j++) if (all[o[i][j]]) { cs[i].appendChild(all[o[i][j]]); delete all[o[i][j]]; }
      }
    }
    function setup(root, key) {
      var cs = cols(root); if (!cs[0] || !cs[1]) return;
      apply(root, key);
      var cards = root.querySelectorAll('.cp-card'), n;
      for (n = 0; n < cards.length; n++) (function (card) {
        var hd = card.querySelector('.cp-hd'); if (!hd) return;
        hd.style.cursor = 'grab'; hd.style.touchAction = 'none'; hd.title = hd.title || 'Drag to move this card';
        hd.addEventListener('pointerdown', function (ev) {
          if (ev.button !== 0 || window.innerWidth < 640 || (ev.target.closest && ev.target.closest('button,input,select,textarea,.tog,.seg,.nf'))) return;
          var sx = ev.clientX, sy = ev.clientY, on = false, ph = document.createElement('div'), r0 = card.getBoundingClientRect();
          ph.className = 'cp-dropph';
          try { hd.setPointerCapture(ev.pointerId); } catch (e) { }
          function mv(e) {
            var dx = e.clientX - sx, dy = e.clientY - sy, k, cont = null, kids = [], ref = null, r, i, d, bd = 1e9;
            if (!on) {
              if (Math.abs(dx) + Math.abs(dy) < 6) return;
              on = true; ph.style.height = Math.max(44, r0.height) + 'px';
              card.parentNode.insertBefore(ph, card);
              card.style.cssText += ';position:fixed;z-index:50;pointer-events:none;opacity:.88;box-shadow:0 8px 24px rgba(0,0,0,.5);width:' + r0.width + 'px;height:' + r0.height + 'px;left:' + r0.left + 'px;top:' + r0.top + 'px;margin:0';
              document.body.classList.add('tl-dragging');
            }
            card.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
            for (i = 0; i < 2; i++) {
              r = cs[i].getBoundingClientRect();
              if (e.clientX >= r.left && e.clientX <= r.right) { cont = cs[i]; break; }
              d = Math.abs((r.left + r.right) / 2 - e.clientX); if (d < bd) { bd = d; cont = cs[i]; }
            }
            for (k = 0; k < cont.children.length; k++) if (cont.children[k] !== card && cont.children[k] !== ph && cont.children[k].classList.contains('cp-card')) kids.push(cont.children[k]);
            for (k = 0; k < kids.length; k++) { r = kids[k].getBoundingClientRect(); if (e.clientY < (r.top + r.bottom) / 2) { ref = kids[k]; break; } }
            if (ref) { if (ph.nextSibling !== ref || ph.parentNode !== cont) cont.insertBefore(ph, ref); }
            else if (ph.parentNode !== cont || ph.nextSibling !== null) cont.appendChild(ph);
          }
          function up() {
            hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
            if (!on) return;
            card.style.position = ''; card.style.zIndex = ''; card.style.pointerEvents = ''; card.style.opacity = ''; card.style.boxShadow = '';
            card.style.width = ''; card.style.height = ''; card.style.left = ''; card.style.top = ''; card.style.margin = ''; card.style.transform = '';
            document.body.classList.remove('tl-dragging');
            if (ph.parentNode) { ph.parentNode.insertBefore(card, ph); ph.parentNode.removeChild(ph); }
            save(root, key);
            try { window.dispatchEvent(new Event('resize')); } catch (e) { }
          }
          hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
        });
      })(cards[n]);
    }
    return { setup: setup };
  })();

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
    var note = h('span', 'cp-pvnote', '');
    pc.head.appendChild(note);
    var frame = h('div', 'ta-frame'), stage = h('div', 'ta-stage'); frame.appendChild(stage); pc.el.appendChild(frame);
    var pv = new Preview(stage);
    function cur() { return { unit: S.unit, dur: S.dur, stagger: S.stagger, ease: S.ease, blur: S.blur, scale: S.scale, drift: S.drift, track: S.track, sheen: S.sheen, rot: S.rot, skew: S.skew, pop: S.pop }; }
    /* user presets: localStorage siphon.text.presets = [{id,name,unit,mode,dur,stagger,ease,blur,scale,drift,rot,skew,pop,track,sheen}] */
    var LSKEY = 'siphon.text.presets', FIELDS = ['unit', 'mode', 'dur', 'stagger', 'ease', 'blur', 'scale', 'drift', 'rot', 'skew', 'pop', 'track', 'sheen'];
    function loadUser() {
      var a = [];
      try { a = JSON.parse(window.localStorage.getItem(LSKEY) || '[]'); } catch (e) { a = []; }
      return (a && a.length !== undefined) ? a : [];
    }
    function saveUser() { try { window.localStorage.setItem(LSKEY, JSON.stringify(USER)); } catch (e) { } }
    var USER = loadUser();
    function findUser(id) { var i; for (i = 0; i < USER.length; i++) if (('u:' + USER[i].id) === id) return USER[i]; return null; }
    function find(id) { var i; for (i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]; return findUser(id); }
    function label() {
      var p = find(S.preset), u = S.unit === 'char' ? 'character' : S.unit;
      note.textContent = (p ? p.name : 'Custom') + ' · by ' + u + ' · ' + S.dur + 's';
    }
    function refresh() { pv.set(cur(), S.mode); pv.start(); label(); }
    frame.title = 'Click to replay'; frame.onclick = function () { pv.start(); };

    var inputs = {}, chips = {};

    /* Presets (chips) */
    var prc = card('ta-pr', 'Presets'); left.appendChild(prc.el);
    var saveBtn = h('button', 'cp-hb ta-savebtn', 'Save'); saveBtn.type = 'button'; saveBtn.title = 'Save the current Split, Apply and all control values as a preset';
    prc.head.appendChild(saveBtn);
    var namebar = h('div', 'ta-namebar'); namebar.style.display = 'none'; prc.el.appendChild(namebar);
    var grid = h('div', 'ta-grid'); prc.el.appendChild(grid);
    function pick(p) {
      S.preset = p.chipId || p.id; S.unit = p.unit; S.dur = p.dur; S.stagger = p.stagger; S.ease = p.ease; S.blur = p.blur;
      S.scale = p.scale; S.drift = p.drift; S.track = p.track; S.sheen = p.sheen; S.rot = p.rot || 0; S.skew = p.skew || 0; S.pop = p.pop || 0;
      if (p.mode) S.mode = p.mode;
      save(); sync(); refresh();
    }
    function mkChip(p, user) {
      var c = h('button', 'ta-chip' + (user ? ' ta-user' : ''), p.name); c.type = 'button'; c.title = user ? p.name + ' (right-click or long press: Rename, Delete)' : p.name;
      c.onclick = function () { if (c.suppress) { c.suppress = false; return; } pick(p); };
      c.onmouseenter = function () {
        pv.set({ unit: p.unit, dur: p.dur, stagger: p.stagger, ease: p.ease, blur: p.blur, scale: p.scale, drift: p.drift, track: p.track, sheen: p.sheen, rot: p.rot || 0, skew: p.skew || 0, pop: p.pop || 0 }, p.mode || S.mode); pv.start();
      };
      c.onmouseleave = function () { refresh(); };
      return c;
    }
    PRESETS.forEach(function (p) { var c = mkChip(p, false); c.setAttribute('data-k', p.id); chipDrag(c); chips[p.id] = c; grid.appendChild(c); });

    /* user chips: rebuilt after every change */
    function renderUser() {
      var key, i, c, els = grid.querySelectorAll('.ta-user');
      for (i = els.length - 1; i >= 0; i--) grid.removeChild(els[i]);
      for (key in chips) if (chips.hasOwnProperty(key) && key.indexOf('u:') === 0) delete chips[key];
      USER.forEach(function (u) {
        var rec = {}, f; for (f in u) if (u.hasOwnProperty(f)) rec[f] = u[f];
        rec.chipId = 'u:' + u.id;
        c = mkChip(rec, true);
        c.oncontextmenu = function (ev) { ev.preventDefault(); openMenu(u, c); return false; };
        c.setAttribute('data-k', 'u:' + u.id);
        var x = h('span', 'ta-x', '\u00d7'); x.title = 'Delete preset';
        x.onpointerdown = function (ev) { ev.stopPropagation(); };
        x.onclick = function (ev) { ev.stopPropagation(); ev.preventDefault(); askDelete(u); };
        c.appendChild(x);
        chipDrag(c, u);
        chips['u:' + u.id] = c; grid.appendChild(c);
      });
      applyChipOrder();
      for (key in chips) if (chips.hasOwnProperty(key)) chips[key].classList.toggle('sel', key === S.preset);
    }

    /* chip order (all chips, built-in and user): drag any chip anywhere; saved in localStorage siphon.text.chiporder */
    var ORDKEY = 'siphon.text.chiporder';
    function applyChipOrder() {
      var o = [], i, c, seen = {};
      try { o = JSON.parse(window.localStorage.getItem(ORDKEY) || '[]'); } catch (e) { o = []; }
      for (i = 0; i < o.length; i++) { c = chips[o[i]]; if (c && !seen[o[i]]) { grid.appendChild(c); seen[o[i]] = 1; } }
      for (i in chips) if (chips.hasOwnProperty(i) && !seen[i]) grid.appendChild(chips[i]);
    }
    function saveChipOrder() {
      var o = [], ch = grid.children, i;
      for (i = 0; i < ch.length; i++) if (ch[i].getAttribute('data-k')) o.push(ch[i].getAttribute('data-k'));
      try { window.localStorage.setItem(ORDKEY, JSON.stringify(o)); } catch (e) { }
    }
    function chipDrag(c, u) {
      c.style.touchAction = 'none';
      c.addEventListener('pointerdown', function (ev) {
        if (ev.button !== 0) return;
        var sx = ev.clientX, sy = ev.clientY, on = false, ph = document.createElement('div'), r0 = c.getBoundingClientRect(), lp = 0;
        ph.className = 'ta-ph';
        try { c.setPointerCapture(ev.pointerId); } catch (e) { }
        if (u) lp = setTimeout(function () { lp = 0; c.suppress = true; sx = 1e9; openMenu(u, c); }, 600);
        function mv(e) {
          var dx = e.clientX - sx, dy = e.clientY - sy, t, r, before;
          if (!on) {
            if (Math.abs(dx) + Math.abs(dy) < 6) return;
            if (lp) { clearTimeout(lp); lp = 0; }
            on = true; c.suppress = true;
            grid.insertBefore(ph, c);
            c.style.cssText += ';position:fixed;z-index:50;pointer-events:none;opacity:.85;box-shadow:0 6px 18px rgba(0,0,0,.5);width:' + r0.width + 'px;height:' + r0.height + 'px;left:' + r0.left + 'px;top:' + r0.top + 'px';
            document.body.classList.add('tl-dragging');
          }
          c.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          t = document.elementFromPoint(e.clientX, e.clientY);
          t = t && t.closest ? t.closest('.ta-chip,.ta-ph') : null;
          if (!t || t === ph || t.parentNode !== grid) return;
          r = t.getBoundingClientRect(); before = e.clientX < (r.left + r.right) / 2;
          grid.insertBefore(ph, before ? t : t.nextSibling);
        }
        function up() {
          c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up);
          if (lp) { clearTimeout(lp); lp = 0; }
          if (!on) return;
          c.style.position = ''; c.style.zIndex = ''; c.style.pointerEvents = ''; c.style.opacity = ''; c.style.boxShadow = '';
          c.style.width = ''; c.style.height = ''; c.style.left = ''; c.style.top = ''; c.style.transform = '';
          document.body.classList.remove('tl-dragging');
          if (ph.parentNode) { grid.insertBefore(c, ph); grid.removeChild(ph); }
          saveChipOrder();
          setTimeout(function () { c.suppress = false; }, 0);
        }
        c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      });
    }

    /* inline bar: save / rename / overwrite confirm / delete confirm. No alert(). */
    function closeBar() { namebar.style.display = 'none'; namebar.innerHTML = ''; }
    function barMsg(txt) { var m = h('span', 'ta-barmsg', txt); return m; }
    function nameIndex(name, skipId) {
      var i, n = name.toLowerCase();
      for (i = 0; i < USER.length; i++) if (USER[i].id !== skipId && USER[i].name.toLowerCase() === n) return i;
      return -1;
    }
    function openNameBar(mode, target) {
      closeBar(); namebar.style.display = 'flex';
      var inp = h('input', 'ta-nameinp'); inp.type = 'text'; inp.maxLength = 40; inp.placeholder = 'Preset name';
      if (mode === 'rename') inp.value = target.name;
      var ok = h('button', 'primary ta-barbtn', mode === 'rename' ? 'Rename' : 'Save'); ok.type = 'button';
      var no = h('button', 'ta-barbtn', 'Cancel'); no.type = 'button';
      namebar.appendChild(inp); namebar.appendChild(ok); namebar.appendChild(no);
      no.onclick = closeBar;
      function commit(name, idx) {
        var rec, f;
        if (mode === 'rename') { target.name = name; }
        else {
          rec = { id: (idx >= 0 ? USER[idx].id : String(+new Date()) + Math.floor(Math.random() * 1000)), name: name };
          for (f = 0; f < FIELDS.length; f++) rec[FIELDS[f]] = S[FIELDS[f]];
          if (idx >= 0) USER[idx] = rec; else USER.push(rec);
          S.preset = 'u:' + rec.id; save();
        }
        saveUser(); closeBar(); renderUser(); refresh();
      }
      function attempt() {
        var name = (inp.value || '').replace(/^\s+|\s+$/g, ''), idx;
        if (!name) { inp.focus(); return; }
        idx = nameIndex(name, mode === 'rename' ? target.id : null);
        if (idx < 0) { commit(name, -1); return; }
        /* collision: inline overwrite confirmation */
        namebar.innerHTML = '';
        var y = h('button', 'primary ta-barbtn', 'Overwrite'); y.type = 'button';
        var n = h('button', 'ta-barbtn', 'Back'); n.type = 'button';
        namebar.appendChild(barMsg('"' + USER[idx].name + '" exists. Overwrite?')); namebar.appendChild(y); namebar.appendChild(n);
        y.onclick = function () {
          if (mode === 'rename') { USER.splice(idx, 1); target.name = name; saveUser(); closeBar(); renderUser(); refresh(); }
          else commit(name, idx);
        };
        n.onclick = function () { openNameBar(mode, target); };
      }
      ok.onclick = attempt;
      inp.onkeydown = function (e) { if (e.keyCode === 13) attempt(); else if (e.keyCode === 27) closeBar(); };
      inp.focus();
    }
    saveBtn.onclick = function () { if (namebar.style.display !== 'none') closeBar(); else openNameBar('save', null); };

    /* right-click / long-press menu: Rename, Delete (Delete asks inline) */
    var menu = null;
    function closeMenu() { if (menu && menu.parentNode) menu.parentNode.removeChild(menu); menu = null; }
    function openMenu(u, chip) {
      closeMenu();
      menu = h('div', 'ta-menu');
      var ren = h('button', '', 'Rename'), del = h('button', 'ta-del', 'Delete');
      ren.type = 'button'; del.type = 'button';
      menu.appendChild(ren); menu.appendChild(del);
      prc.el.style.position = 'relative'; prc.el.appendChild(menu);
      var cr = chip.getBoundingClientRect(), pr = prc.el.getBoundingClientRect();
      menu.style.left = Math.max(4, Math.min(cr.left - pr.left, pr.width - 110)) + 'px';
      menu.style.top = (cr.bottom - pr.top + 2) + 'px';
      ren.onclick = function () { closeMenu(); openNameBar('rename', u); };
      del.onclick = function () { closeMenu(); askDelete(u); };
    }
    function askDelete(u) {
      closeBar(); namebar.style.display = 'flex';
      var y = h('button', 'primary ta-barbtn', 'Delete'), n = h('button', 'ta-barbtn', 'Cancel');
      y.type = 'button'; n.type = 'button';
      namebar.appendChild(barMsg('Delete "' + u.name + '"?')); namebar.appendChild(y); namebar.appendChild(n);
      n.onclick = closeBar;
      y.onclick = function () {
        var i; for (i = 0; i < USER.length; i++) if (USER[i] === u) { USER.splice(i, 1); break; }
        if (S.preset === 'u:' + u.id) { S.preset = ''; save(); }
        saveUser(); closeBar(); renderUser(); saveChipOrder(); refresh();
      };
    }
    document.addEventListener('mousedown', function (e) { if (menu && !menu.contains(e.target)) closeMenu(); }, true);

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
    nf('Dur', 'dur', 0.2, 3, 0.1, 'Seconds');
    nf('Stagger', 'stagger', 0, 100, 5, 'Percent');
    nf('Ease', 'ease', 0, 100, 5, 'Percent');
    nf('Blur', 'blur', 0, 80, 1);
    nf('Scale', 'scale', 50, 200, 1, 'Percent');
    nf('Drift', 'drift', -120, 120, 1, 'Pixels');
    nf('Rotate', 'rot', -180, 180, 5, 'Degrees');
    nf('Skew', 'skew', -60, 60, 1, 'Degrees');
    nf('Pop', 'pop', 0, 140, 1, 'Percent');
    nf('Track', 'track', -100, 200, 5);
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

    renderUser(); sync(); refresh();
    try { if (window.SiphonDock) window.SiphonDock.mount(root, 'text2', { fill: 'ta-pv', spec: { d: 'h', r: [1, 1.3], c: [{ d: 'v', r: [0.28, 0.72], c: ['ta-pv', 'ta-pr'] }, 'ta-ctl'] }, narrowSpec: { d: 'v', r: [0.17, 0.35, 0.48], c: ['ta-pv', 'ta-pr', 'ta-ctl'] } }); else window.SiphonCardDrag.setup(root, 'text'); } catch (e) { }
  }

  window.SiphonTextTab = { mount: mount, Preview: Preview };
})();
