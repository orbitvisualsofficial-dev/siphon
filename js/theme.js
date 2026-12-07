/* Siphon theme system. Loaded in <head>: applies the saved theme immediately
   (no flash), then builds Settings > Appearance on DOMContentLoaded.
   Public API: window.SiphonTheme. No libraries, no network. */
(function () {
  'use strict';

  var KEY = 'siphon.theme';
  var root = document.documentElement;

  /* ---------- colour helpers ---------- */
  function clamp(n, a, b) { return n < a ? a : (n > b ? b : n); }

  function normHex(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/^\s+|\s+$/g, '').replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return '#' + s.toLowerCase();
  }
  function hexToRgb(h) {
    h = normHex(h) || '#000000';
    return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)];
  }
  function rgbToHex(r, g, b) {
    function p(v) { v = Math.round(clamp(v, 0, 255)); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + p(r) + p(g) + p(b);
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d > 0) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }
  function hexToHsl(hex) { var c = hexToRgb(hex); return rgbToHsl(c[0], c[1], c[2]); }
  function hslToHex(h, s, l) { var c = hslToRgb(h, s, l); return rgbToHex(c[0], c[1], c[2]); }
  /* shift lightness by dl percentage points */
  function lighten(hex, dl) { var h = hexToHsl(hex); return hslToHex(h[0], h[1], clamp(h[2] + dl, 0, 100)); }
  function rgba(hex, a) { var c = hexToRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function luminance(hex) {
    var c = hexToRgb(hex), i, v, o = [];
    for (i = 0; i < 3; i++) { v = c[i] / 255; o[i] = v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2];
  }
  function contrast(a, b) {
    var la = luminance(a), lb = luminance(b), hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  /* ---------- presets ---------- */
  var PRESETS = {
    midnight: { name: 'Midnight', bg: '#101010', accent: '#0a84ff', tone: 50, text: 1 },
    graphite: { name: 'Graphite', bg: '#141414', accent: '#8e8e93', tone: 50, text: 1 },
    forest:   { name: 'Forest',   bg: '#0f1210', accent: '#30d158', tone: 50, text: 1 },
    ember:    { name: 'Ember',    bg: '#14100e', accent: '#ff9f0a', tone: 50, text: 1 },
    rose:     { name: 'Rose',     bg: '#140f12', accent: '#ff375f', tone: 50, text: 1 },
    violet:   { name: 'Violet',   bg: '#110f16', accent: '#bf5af2', tone: 50, text: 1 },
    oled:     { name: 'OLED',     bg: '#000000', accent: '#ffffff', tone: 50, text: 2 }
  };
  var ORDER = ['midnight', 'graphite', 'forest', 'ember', 'rose', 'violet', 'oled'];

  var ROUND = {
    sharp:   [3, 6, 9],
    'default': [6, 10, 14],
    soft:    [16, 20, 24]
  };
  var MOTION = { full: 1, reduced: 0.5, off: 0 };
  /* text brightness steps: t1 colour, alpha of t2, alpha of t3 */
  var TEXT = [
    { t1: '#cfcfd3', a2: 0.60, a3: 0.36 },
    { t1: '#f5f5f7', a2: 0.62, a3: 0.38 },
    { t1: '#ffffff', a2: 0.70, a3: 0.46 }
  ];

  function defaults() {
    var p = PRESETS.midnight;
    return { preset: 'midnight', bg: p.bg, accent: p.accent, tone: p.tone, text: p.text, round: 'default', motion: 'full' };
  }

  function sanitize(t) {
    var d = defaults(), o = {};
    t = t && typeof t === 'object' ? t : {};
    o.preset = (t.preset === 'custom' || PRESETS[t.preset]) ? t.preset : d.preset;
    o.bg = normHex(t.bg) || d.bg;
    o.accent = normHex(t.accent) || d.accent;
    o.tone = typeof t.tone === 'number' && isFinite(t.tone) ? clamp(Math.round(t.tone), 0, 100) : d.tone;
    o.text = (t.text === 0 || t.text === 1 || t.text === 2) ? t.text : d.text;
    o.round = ROUND[t.round] ? t.round : d.round;
    o.motion = MOTION.hasOwnProperty(t.motion) ? t.motion : d.motion;
    return o;
  }

  /* ---------- state ---------- */
  var current = defaults();
  var listeners = [];

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) return sanitize(JSON.parse(raw));
    } catch (e) {}
    return defaults();
  }
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch (e) {}
  }

  /* ---------- apply ---------- */
  function derive(t) {
    var scale = t.tone / 50, tx = TEXT[t.text] || TEXT[1], r = ROUND[t.round] || ROUND['default'];
    var accent = t.accent;
    return {
      '--bg': t.bg,
      '--s1': lighten(t.bg, 4 * scale),
      '--s2': lighten(t.bg, 8 * scale),
      '--s3': lighten(t.bg, 13 * scale),
      '--line': 'rgba(255,255,255,.08)',
      '--line-2': 'rgba(255,255,255,.14)',
      '--t1': tx.t1,
      '--t2': rgba(tx.t1, tx.a2),
      '--t3': rgba(tx.t1, tx.a3),
      '--accent': accent,
      '--accent-hi': lighten(accent, 12),
      '--accent-lo': rgba(accent, 0.16),
      '--on-accent': luminance(accent) > 0.4 ? '#000000' : '#ffffff',
      '--r1': r[0] + 'px',
      '--r2': r[1] + 'px',
      '--r3': r[2] + 'px'
    };
  }

  function applyTheme(theme) {
    var t = sanitize(theme), vars = derive(t), k, st = root.style;
    for (k in vars) if (vars.hasOwnProperty(k)) st.setProperty(k, vars[k]);
    window.SIPHON_MOTION = MOTION[t.motion];
    root.className = root.className.replace(/(^|\s)motion-(reduced|off)(?=\s|$)/g, '').replace(/^\s+|\s+$/g, '');
    if (t.motion !== 'full') root.className += (root.className ? ' ' : '') + 'motion-' + t.motion;
    st.setProperty('--motion-scale', String(MOTION[t.motion]));
    current = t;
    return t;
  }

  function commit(theme, persist) {
    applyTheme(theme);
    if (persist !== false) save();
    syncUI();
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](current); } catch (e) {} }
  }

  function patch(p) {
    var t = sanitize(current), k;
    for (k in p) if (p.hasOwnProperty(k)) t[k] = p[k];
    commit(t);
  }

  function setPreset(id) {
    var p = PRESETS[id];
    if (!p) return;
    patch({ preset: id, bg: p.bg, accent: p.accent, tone: p.tone, text: p.text });
  }

  function reset() { commit(defaults()); }

  /* apply right away so there is no flash */
  applyTheme(load());

  /* ---------- UI ---------- */
  var ui = {};

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function on(node, ev, fn) { node.addEventListener(ev, fn, false); }

  function seg(items, getVal, onPick, label) {
    var wrap = el('div', 'tog seg'), btns = [];
    wrap.setAttribute('role', 'group');
    if (label) wrap.setAttribute('aria-label', label);
    items.forEach(function (it) {
      var b = el('button', '', it[1]);
      b.type = 'button';
      b.setAttribute('data-v', String(it[0]));
      on(b, 'click', function () { onPick(it[0]); });
      wrap.appendChild(b); btns.push(b);
    });
    wrap._sync = function () {
      var v = String(getVal());
      btns.forEach(function (b) {
        var onNow = b.getAttribute('data-v') === v;
        b.className = onNow ? 'on' : '';
        b.setAttribute('aria-pressed', onNow ? 'true' : 'false');
      });
    };
    return wrap;
  }

  function field(label, node) {
    var row = el('div', 'ap-row'), l = el('div', 'ap-label', label);
    row.appendChild(l); row.appendChild(node);
    return row;
  }

  function hexControl(key, label) {
    var box = el('div', 'ap-hex'), txt = el('input', 'ap-hextxt'), col = null;
    txt.type = 'text'; txt.maxLength = 7; txt.spellcheck = false;
    txt.setAttribute('aria-label', label + ' hex');
    box.appendChild(txt);
    try {
      col = el('input', 'ap-color');
      col.type = 'color';
      if (col.type !== 'color') col = null;
    } catch (e) { col = null; }
    if (col) { col.setAttribute('aria-label', label + ' picker'); box.appendChild(col); }
    function tryApply(v) {
      var h = normHex(v);
      if (!h) { txt.className = 'ap-hextxt bad'; showWarn(label + ': enter a hex colour like #0a84ff.'); return; }
      txt.className = 'ap-hextxt';
      var p = { preset: 'custom' }; p[key] = h;
      patch(p);
    }
    on(txt, 'input', function () {
      if (normHex(txt.value)) tryApply(txt.value);
      else { txt.className = 'ap-hextxt bad'; showWarn(label + ': enter a hex colour like #0a84ff.'); }
    });
    on(txt, 'blur', function () { txt.value = current[key]; txt.className = 'ap-hextxt'; checkContrast(); });
    if (col) {
      on(col, 'input', function () { tryApply(col.value); });
    }
    box._sync = function () {
      if (document.activeElement !== txt) { txt.value = current[key]; txt.className = 'ap-hextxt'; }
      if (col) { try { col.value = current[key]; } catch (e) {} }
    };
    return box;
  }

  function showWarn(msg) {
    if (!ui.warn) return;
    ui.warn.textContent = msg || '';
    ui.warn.className = msg ? 'ap-warn' : 'ap-warn hide';
  }
  function checkContrast() {
    var c = contrast(current.accent, current.bg);
    if (c < 3) showWarn('Low contrast: this accent is ' + c.toFixed(1) + ':1 against the background (3:1 recommended). Controls may be hard to see.');
    else showWarn('');
  }

  function buildTiles() {
    var grid = el('div', 'ap-grid');
    ui.tiles = {};
    ORDER.concat(['custom']).forEach(function (id) {
      var p = PRESETS[id], isCustom = id === 'custom';
      var b = el('button', 'ap-tile'); b.type = 'button';
      b.setAttribute('data-preset', id);
      var sw = el('div', 'ap-sw');
      var bg = el('div', 'ap-sw-bg'), card = el('div', 'ap-sw-card'), acc = el('div', 'ap-sw-acc');
      if (isCustom) {
        sw.className = 'ap-sw ap-sw-custom';
        sw.appendChild(el('span', 'ap-plus', '+'));
      } else {
        var d = derive({ bg: p.bg, accent: p.accent, tone: p.tone, text: p.text, round: 'default' });
        bg.style.background = p.bg; card.style.background = d['--s1']; acc.style.background = p.accent;
        card.appendChild(acc); bg.appendChild(card); sw.appendChild(bg);
      }
      b.appendChild(sw);
      b.appendChild(el('div', 'ap-name', isCustom ? 'Custom' : p.name));
      on(b, 'click', function () {
        if (isCustom) patch({ preset: 'custom' }); else setPreset(id);
      });
      ui.tiles[id] = b; grid.appendChild(b);
    });
    return grid;
  }

  function buildCustom() {
    var box = el('div', 'ap-custom hide');
    ui.custom = box;
    ui.ctl = {};
    ui.ctl.accent = hexControl('accent', 'Accent');
    ui.ctl.bg = hexControl('bg', 'Background');
    box.appendChild(field('Accent', ui.ctl.accent));
    box.appendChild(field('Background', ui.ctl.bg));

    var tone = el('input', 'ap-range'); tone.type = 'range'; tone.min = 0; tone.max = 100; tone.step = 1;
    tone.setAttribute('aria-label', 'Surface tone');
    on(tone, 'input', function () { patch({ preset: 'custom', tone: parseInt(tone.value, 10) || 0 }); });
    tone._sync = function () { tone.value = current.tone; };
    ui.ctl.tone = tone;
    box.appendChild(field('Surface tone', tone));

    ui.ctl.text = seg([[0, 'Dim'], [1, 'Normal'], [2, 'Bright']], function () { return current.text; },
      function (v) { patch({ preset: 'custom', text: v }); }, 'Text brightness');
    box.appendChild(field('Text brightness', ui.ctl.text));

    ui.warn = el('div', 'ap-warn hide'); ui.warn.setAttribute('role', 'status');
    box.appendChild(ui.warn);
    return box;
  }

  function buildPreview() {
    var pv = el('div', 'ap-prev');
    var card = el('div', 'ap-prev-card');
    card.appendChild(el('div', 'ap-prev-title', 'Preview'));
    card.appendChild(el('div', 'ap-prev-meta', 'Card text and secondary text'));
    var btn = el('button', 'ap-prev-btn', 'Download'); btn.type = 'button'; btn.tabIndex = -1;
    card.appendChild(btn);
    var tl = el('div', 'ap-prev-tl');
    tl.appendChild(el('div', 'ap-prev-range'));
    tl.appendChild(el('div', 'ap-prev-h ap-prev-h1'));
    tl.appendChild(el('div', 'ap-prev-h ap-prev-h2'));
    pv.appendChild(card); pv.appendChild(tl);
    return pv;
  }

  function syncUI() {
    if (!ui.built) return;
    var id;
    for (id in ui.tiles) if (ui.tiles.hasOwnProperty(id)) {
      var sel = current.preset === id;
      ui.tiles[id].className = 'ap-tile' + (sel ? ' sel' : '');
      ui.tiles[id].setAttribute('aria-pressed', sel ? 'true' : 'false');
    }
    ui.custom.className = 'ap-custom' + (current.preset === 'custom' ? '' : ' hide');
    var k;
    for (k in ui.ctl) if (ui.ctl.hasOwnProperty(k) && ui.ctl[k]._sync) ui.ctl[k]._sync();
    ui.round._sync(); ui.motion._sync();
    if (current.preset === 'custom') checkContrast(); else showWarn('');
  }

  function buildUI() {
    var tabs = document.getElementById('setTabs');
    if (!tabs || ui.built) return;
    var gen = document.getElementById('setGeneral'), app = document.getElementById('setAppearance');
    if (!app) return;

    /* tabs */
    var tog = el('div', 'tog');
    var secs = [['general', 'General', gen], ['appearance', 'Appearance', app], ['shortcuts', 'Shortcuts', document.getElementById('setShortcuts')]];
    var tabBtns = [];
    tog.setAttribute('role', 'group'); tog.setAttribute('aria-label', 'Settings section');
    function setHide(node, hide) {
      if (!node) return;
      node.className = node.className.replace(/(^|\s)hide(?=\s|$)/g, '').replace(/^\s+|\s+$/g, '') + (hide ? ' hide' : '');
    }
    function showTab(which) {
      var i;
      for (i = 0; i < tabBtns.length; i++) {
        var isOn = tabBtns[i][0] === which;
        tabBtns[i][1].className = isOn ? 'seg on' : 'seg';
        tabBtns[i][1].setAttribute('aria-pressed', isOn ? 'true' : 'false');
        setHide(tabBtns[i][2], !isOn);
      }
    }
    secs.forEach(function (s) {
      if (!s[2]) return;
      var b = el('button', s[0] === 'general' ? 'seg on' : 'seg', s[1]);
      b.type = 'button';
      tabBtns.push([s[0], b, s[2]]);
      on(b, 'click', function () { showTab(s[0]); });
      tog.appendChild(b);
    });
    tabs.appendChild(tog);

    /* appearance body */
    app.appendChild(el('div', 'ap-h', 'Presets'));
    app.appendChild(buildTiles());
    app.appendChild(buildCustom());

    ui.round = seg([['sharp', 'Sharp'], ['default', 'Default'], ['soft', 'Soft']], function () { return current.round; },
      function (v) { patch({ round: v }); }, 'Corner roundness');
    ui.motion = seg([['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']], function () { return current.motion; },
      function (v) { patch({ motion: v }); }, 'Motion');
    app.appendChild(field('Corner roundness', ui.round));
    app.appendChild(field('Motion', ui.motion));

    app.appendChild(el('div', 'ap-h', 'Live preview'));
    app.appendChild(buildPreview());

    var rst = el('button', 'ap-reset', 'Reset to Midnight'); rst.type = 'button';
    on(rst, 'click', reset);
    app.appendChild(rst);

    ui.built = true;
    syncUI();
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', buildUI);
  else buildUI();

  /* ---------- public API ---------- */
  window.SiphonTheme = {
    PRESETS: PRESETS,
    applyTheme: function (t) { return applyTheme(t); },   /* apply without saving */
    setTheme: function (t) { commit(t); },                /* apply + save */
    setPreset: setPreset,
    get: function () { return sanitize(current); },
    reset: reset,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    helpers: { normHex: normHex, hexToRgb: hexToRgb, rgbToHex: rgbToHex, hexToHsl: hexToHsl, hslToHex: hslToHex,
               lighten: lighten, rgba: rgba, luminance: luminance, contrast: contrast }
  };
})();
