/* Siphon Captions screen (mode 'tr'): transcribe with Vaani (engine code lives in js/transcribe.js, used through
   window.SiphonTranscribe), group the word timestamps into captions, style them with a live preview, then add them to the
   timeline (host jsx/captions.jsx) or export an SRT. Plain ES5, no global key handlers.
   Data model: W = flat word list [{start,end,word}]; parts = captions as [from,to) ranges of W. Text edits change W, merge /
   split change parts, so re-flowing (words per caption) keeps every text edit and only drops merges / splits. */
(function () {
  'use strict';

  /* ================= pure: grouping (also loaded by node tests) ================= */
  var PAUSE = 0.5, GAP_CLOSE = 0.25, MIN_DUR = 0.3;

  function isSentenceEnd(w) { return /[.?!\u0964]["'\u201d\u2019)\]]*$/.test(w); }

  /* segments -> words. A segment without words is split evenly over its time. */
  var rng = null;   /* {off, lo, hi}: times of a cut clip are shifted back to source time; words outside the used part are dropped */
  function flattenR(segs) {
    var w = flatten(segs), out = [], i, x;
    if (!rng) return w;
    for (i = 0; i < w.length; i++) {
      x = w[i]; x = { start: x.start + rng.off, end: x.end + rng.off, word: x.word };
      if (x.end < rng.lo || x.start > rng.hi) continue;
      out.push(x);
    }
    return out;
  }
  function flatten(segs) {
    var out = [], i, j, s, w, t, a, b, toks, n, d;
    segs = segs || [];
    for (i = 0; i < segs.length; i++) {
      s = segs[i]; if (!s) continue;
      if (s.words && s.words.length) {
        for (j = 0; j < s.words.length; j++) {
          w = s.words[j]; t = String(w.word === null || w.word === undefined ? '' : w.word).trim(); if (!t) continue;
          a = +w.start; b = +w.end;
          if (!isFinite(a)) a = isFinite(+s.start) ? +s.start : 0;
          if (!isFinite(b) || b < a) b = a;
          out.push({ start: a, end: b, word: t });
        }
      } else {
        toks = String(s.text || '').trim().split(/\s+/).filter(function (x) { return x; }); n = toks.length; if (!n) continue;
        a = +s.start || 0; d = Math.max(0, (+s.end || a) - a);
        for (j = 0; j < n; j++) out.push({ start: a + d * j / n, end: a + d * (j + 1) / n, word: toks[j] });
      }
    }
    return out;
  }

  /* words -> [from,to) ranges: at most N words, break after a sentence end and at pauses > PAUSE */
  function partition(W, N) {
    var parts = [], a = 0, i;
    N = Math.max(1, N | 0);
    for (i = 0; i < W.length; i++) {
      if (i > a && W[i].start - W[i - 1].end > PAUSE) { parts.push([a, i]); a = i; }
      if (i + 1 - a >= N || isSentenceEnd(W[i].word)) { parts.push([a, i + 1]); a = i + 1; }
    }
    if (a < W.length) parts.push([a, W.length]);
    return parts;
  }

  /* k words on at most L lines, every line 2+ words when possible, balanced (5 words / 2 lines -> 3 + 2) */
  function splitLines(words, L) {
    var k = words.length, n = Math.max(1, Math.min(L | 0 || 1, Math.floor(k / 2))), out = [], p = 0, i, sz;
    for (i = 0; i < n; i++) { sz = Math.floor(k / n) + (i < k % n ? 1 : 0); out.push(words.slice(p, p + sz).join(' ')); p += sz; }
    return out;
  }

  /* ranges -> captions with timing: end = last word end, gaps < GAP_CLOSE closed, min duration MIN_DUR */
  function derive(W, parts, L) {
    var caps = [], i, c, nx, g, ws, tx, lim;
    for (i = 0; i < parts.length; i++) {
      ws = W.slice(parts[i][0], parts[i][1]); if (!ws.length) continue;
      tx = ws.map(function (w) { return w.word; });
      caps.push({ a: parts[i][0], b: parts[i][1], start: ws[0].start, end: ws[ws.length - 1].end, text: tx.join(' '), lines: splitLines(tx, L),
        words: ws.map(function (w) { return { start: w.start, end: w.end, word: w.word }; }) });
    }
    for (i = 0; i < caps.length; i++) {
      c = caps[i]; nx = caps[i + 1];
      if (nx) { g = nx.start - c.end; if (g > 0 && g < GAP_CLOSE) c.end = nx.start; }
      if (c.end - c.start < MIN_DUR) { lim = nx ? nx.start : Infinity; c.end = Math.max(c.end, Math.min(c.start + MIN_DUR, lim)); }
    }
    return caps;
  }

  function group(segs, o) { o = o || {}; var W = flatten(segs); return derive(W, partition(W, o.words || 3), o.lines || 1); }

  function p2(n) { return n < 10 ? '0' + n : String(n); }
  function srtTime(s) {
    var ms = Math.round(Math.max(0, s) * 1000), hh = Math.floor(ms / 3600000), mm, ss;
    ms -= hh * 3600000; mm = Math.floor(ms / 60000); ms -= mm * 60000; ss = Math.floor(ms / 1000); ms -= ss * 1000;
    return p2(hh) + ':' + p2(mm) + ':' + p2(ss) + ',' + ('00' + ms).slice(-3);
  }
  function toSrt(caps) {
    return caps.map(function (c, i) { return (i + 1) + '\r\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\r\n' + c.lines.join('\r\n') + '\r\n'; }).join('\r\n');
  }

  /* text edit of one caption -> its new words. Same word count: in place. Otherwise the unchanged head / tail words keep their
     timing and the changed middle is spread evenly over the time the old middle had (an insertion shares its neighbour's time). */
  function editWords(old, text) {
    var toks = String(text).trim().split(/\s+/).filter(function (x) { return x; }), n = toks.length, m = old.length, out = [], k, pre = 0, suf = 0;
    var s0, e0, mid, i, d, nb, ns, ne, cnt;
    if (!n) return null;
    if (n === m) return old.map(function (w, i2) { return { start: w.start, end: w.end, word: toks[i2] }; });
    while (pre < n && pre < m && toks[pre] === old[pre].word) pre++;
    while (suf < n - pre && suf < m - pre && toks[n - 1 - suf] === old[m - 1 - suf].word) suf++;
    mid = toks.slice(pre, n - suf);
    for (k = 0; k < pre; k++) out.push({ start: old[k].start, end: old[k].end, word: old[k].word });
    cnt = mid.length;
    if (m - pre - suf > 0) {                       /* the old middle is replaced */
      s0 = old[pre].start; e0 = old[m - suf - 1].end;
      for (i = 0; i < cnt; i++) { d = (e0 - s0) / cnt; out.push({ start: s0 + d * i, end: s0 + d * (i + 1), word: mid[i] }); }
    } else if (cnt > 0) {                          /* pure insertion: share a neighbour's time */
      if (suf > 0) {                               /* neighbour = the word after */
        nb = old[pre]; d = (nb.end - nb.start) / (cnt + 1);
        for (i = 0; i < cnt; i++) out.push({ start: nb.start + d * i, end: nb.start + d * (i + 1), word: mid[i] });
        old = old.slice(); old[pre] = { start: nb.start + d * cnt, end: nb.end, word: nb.word };
      } else {                                     /* append: neighbour = the word before */
        nb = out[pre - 1]; d = (nb.end - nb.start) / (cnt + 1); ns = nb.start + d; ne = nb.end;
        out[pre - 1] = { start: nb.start, end: ns, word: nb.word };
        for (i = 0; i < cnt; i++) out.push({ start: ns + d * i, end: ns + d * (i + 1), word: mid[i] });
      }
    }
    for (k = m - suf; k < m; k++) out.push({ start: old[k].start, end: old[k].end, word: old[k].word });
    return out;
  }

  var pure = { flatten: flatten, partition: partition, splitLines: splitLines, derive: derive, group: group, toSrt: toSrt, srtTime: srtTime, editWords: editWords, isSentenceEnd: isSentenceEnd };
  /* plain node (tests): export the pure part and stop */
  if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports = pure; return; }

  /* ================= environment ================= */
  var fs = require('fs'), path = require('path'), os = require('os');
  var $ = function (id) { return document.getElementById(id); };
  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function txt(tag, cls, s) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = s; return e; }
  function btn(cls, label, fn) { var b = h('button', cls, label); b.type = 'button'; if (fn) b.onclick = fn; return b; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fileUrl(p) { return 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F'); }
  function fmtT(s) {
    var hh = Math.floor(s / 3600), m = Math.floor((s - hh * 3600) / 60), r = s - hh * 3600 - m * 60, t = r.toFixed(1);
    if (t.length < 4) t = '0' + t;
    return hh ? hh + ':' + p2(m) + ':' + t : m + ':' + t;
  }
  function fmtDur(s) { s = Math.round(s); var hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (hh ? hh + ':' + p2(m) : m) + ':' + p2(s % 60); }
  var th;
  function toast(msg, ms) {
    if (typeof window.toast === 'function') { window.toast(msg, ms); return; }
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.remove('hide');
    clearTimeout(th); th = setTimeout(function () { t.classList.add('hide'); }, ms || 2600);
  }

  /* ---- host calls (same pattern as tools.js / transcribe.js: the jsx file is loaded inside the same evalScript call) ---- */
  function extDir() {
    try { if (window.SiphonPlatform) return window.SiphonPlatform.extDir(); var p = window.__adobe_cep__.getSystemPath('extension'); return decodeURI(String(p)).replace(/^file:\/+/, '').split('\\').join('/'); } catch (e) { return ''; }
  }
  function evJsx(file, script, cb) {
    var d = extDir();
    if (!d) { cb('ERR|Could not find the panel folder'); return; }
    var f = d.replace(/"/g, '') + '/jsx/' + file;
    CS.eval('(function(){try{$.evalFile(new File("' + f + '"));}catch(e){return "ERR|Script failed: "+String(e)+" (line "+e.line+")";}return ' + script + ';})()', cb);
  }
  function evCap(script, cb) { evJsx('captions.jsx', script, cb); }
  function evTr(script, cb) { evJsx('transcribe.jsx', script, cb); }
  function jsArg(s) { return JSON.stringify(String(s)).replace(/[\u0080-\uFFFF]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); }); }
  function hostReply(r) {
    r = String(r || '');
    if (r.indexOf('EvalScript error') === 0 || r === 'undefined' || r === '') return { ok: false, msg: 'The host did not answer (' + JSON.stringify(r).slice(0, 80) + ')' };
    var i = r.indexOf('|'), tag = i < 0 ? r : r.slice(0, i);
    return { ok: tag === 'OK', msg: i < 0 ? r : r.slice(i + 1) };
  }
  function inHost() { var hs = ''; try { hs = CS.host(); } catch (e) {} return hs === 'PPRO' || hs === 'AEFT'; }

  /* ================= style model ================= */
  var DEF_STYLE = {
    font: 'Arial', fontFamily: 'Arial', size: 80, caps: false, fill: '#ffffff',
    stroke: { on: true, color: '#000000', width: 6 },
    shadow: { on: false, color: '#000000', opacity: 60, blur: 8, distance: 4 },
    box: { on: false, color: '#000000', opacity: 70, padding: 20, radius: 12 },
    position: 'bottom', offsetY: 120, align: 'center', maxWidthPct: 80,
    highlight: { on: false, color: '#FFD60A' },
    anim: { reveal: false }
  };
  var COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  function merge(dst, src) {
    var k;
    if (!src || typeof src !== 'object') return dst;
    for (k in dst) {
      if (src[k] === undefined || src[k] === null) continue;
      if (dst[k] && typeof dst[k] === 'object') merge(dst[k], src[k]);
      else if (typeof dst[k] === typeof src[k]) {
        if (typeof dst[k] === 'string' && /^#/.test(dst[k]) && !COLOR_RE.test(src[k])) continue;
        if (typeof dst[k] === 'number' && !isFinite(src[k])) continue;
        dst[k] = src[k];
      }
    }
    return dst;
  }
  function normStyle(o) {
    var s = merge(clone(DEF_STYLE), o);
    if (['top', 'middle', 'bottom'].indexOf(s.position) < 0) s.position = 'bottom';
    if (['left', 'center', 'right'].indexOf(s.align) < 0) s.align = 'center';
    s.anim = { reveal: s.anim.reveal === true };   /* old in/out/duration/slide fields in saved styles are dropped */
    return s;
  }

  /* built-in presets: font families are tried in order against the installed list */
  var BUILTIN = [
    { name: 'Clean', fams: ['Arial'], bold: true, style: { fill: '#ffffff', stroke: { on: true, color: '#000000', width: 6 }, position: 'bottom', offsetY: 120 } },
    { name: 'Bold Pop', fams: ['Arial Black', 'Impact', 'Arial'], bold: true, style: { caps: true, size: 96, fill: '#ffffff', stroke: { on: true, color: '#000000', width: 8 }, highlight: { on: true, color: '#FFD60A' }, position: 'middle', offsetY: 0 } },
    { name: 'Boxed', fams: ['Arial'], bold: true, style: { fill: '#ffffff', stroke: { on: false }, box: { on: true, color: '#000000', opacity: 70, padding: 20, radius: 12 }, position: 'bottom', offsetY: 120 } },
    { name: 'Minimal', fams: ['Segoe UI', 'Helvetica Neue', 'Arial'], bold: false, style: { size: 60, fill: '#ffffff', stroke: { on: false }, shadow: { on: true, color: '#000000', opacity: 60, blur: 10, distance: 3 }, position: 'bottom', offsetY: 100 } }
  ];
  function isBuiltin(name) { for (var i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].name === name) return true; return false; }

  /* ================= fonts ================= */
  var FALLBACK_FONTS = ['Arial', 'Arial Black', 'Impact', 'Segoe UI', 'Verdana', 'Georgia', 'Montserrat', 'Poppins', 'Bebas Neue'].map(function (f) { return { family: f, style: '', ps: f }; });
  var fonts = FALLBACK_FONTS.slice(), fontsFromHost = false;
  function findFont(ps) { for (var i = 0; i < fonts.length; i++) if (fonts[i].ps === ps) return fonts[i]; return null; }
  function fontWeightStyle(ps) {
    var f = findFont(ps), s = ((f ? f.style : '') + ' ' + ps);
    return { bold: /bold|black|heavy/i.test(s), italic: /italic|oblique/i.test(s) };
  }
  function resolveFont(fams, bold) {
    var i, j, list, pick, re = bold ? /^(bold|black|heavy)/i : /^(regular|normal|roman|book|medium)$/i;
    for (i = 0; i < fams.length; i++) {
      list = fonts.filter(function (f) { return f.family.toLowerCase() === fams[i].toLowerCase(); });
      if (list.length) {
        pick = null;
        for (j = 0; j < list.length; j++) if (re.test(list[j].style || '')) { pick = list[j]; break; }
        if (!pick) pick = list[0];
        return { fontFamily: pick.family, font: pick.ps };
      }
    }
    return { fontFamily: fams[0], font: fams[0] };
  }
  function loadFonts(cb) {
    if (window.SiphonFonts) {   /* js/fonts.js: complete list (AE allFonts, or OS folders), no cap */
      window.SiphonFonts.load(function () {
        var fl = window.SiphonFonts.flat().filter(function (f) { return !f.dup; });
        if (fl.length) { fonts = fl; fontsFromHost = true; }
        if (cb) cb();
      });
      return;
    }
    evCap('siphonCapFonts()', function (r) {
      var o = hostReply(r), list = null, i, seen = {}, out = [];
      if (o.ok) { try { list = JSON.parse(o.msg); } catch (e) { list = null; } }
      if (list && list.length) {
        for (i = 0; i < list.length; i++) {
          var f = list[i]; if (!f || !f.ps || !f.family) continue;
          if (seen[f.ps]) continue; seen[f.ps] = 1;
          out.push({ family: String(f.family), style: String(f.style || ''), ps: String(f.ps) });
        }
        out.sort(function (a, b) {
          var x = a.family.toLowerCase(), y = b.family.toLowerCase();
          if (x !== y) return x < y ? -1 : 1;
          var ra = /^(regular|normal)$/i.test(a.style) ? 0 : 1, rb = /^(regular|normal)$/i.test(b.style) ? 0 : 1;
          return ra !== rb ? ra - rb : (a.style < b.style ? -1 : a.style > b.style ? 1 : 0);
        });
      }
      if (out.length) { fonts = out; fontsFromHost = true; }
      if (cb) cb();
    });
  }

  /* ================= persistence (%APPDATA%\Siphon\caption-styles.json) ================= */
  function storeFile() { if (window.SiphonPlatform) return path.join(window.SiphonPlatform.dataDir(), 'caption-styles.json'); return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Siphon', 'caption-styles.json'); }
  var S = { style: normStyle(null), words: 3, lines: 1, preset: 'Clean', custom: false, user: [] };   /* user: [{name, style}] */
  var snap = '';                    /* JSON of the style when the current preset was applied: differs => "Custom" */
  (function load() {
    var j = null, i;
    try { j = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch (e) { j = null; }
    if (!j || typeof j !== 'object') { snap = JSON.stringify(S.style); return; }
    if (j.last && typeof j.last === 'object') {
      S.style = normStyle(j.last.style);
      if (typeof j.last.words === 'number') S.words = clamp(Math.round(j.last.words), 1, 10);
      if (typeof j.last.lines === 'number') S.lines = clamp(Math.round(j.last.lines), 1, 3);
      if (typeof j.last.preset === 'string') S.preset = j.last.preset;
      S.custom = !!j.last.custom;
    }
    if (j.presets && j.presets.length) for (i = 0; i < j.presets.length; i++) if (j.presets[i] && typeof j.presets[i].name === 'string' && j.presets[i].name && !isBuiltin(j.presets[i].name)) S.user.push({ name: j.presets[i].name, style: normStyle(j.presets[i].style) });
    snap = S.custom ? '' : JSON.stringify(S.style);
  })();
  var saveT = 0;
  function saveSoon() {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      try {
        var f = storeFile(); fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, JSON.stringify({ version: 1, last: { style: S.style, words: S.words, lines: S.lines, preset: S.preset, custom: S.custom }, presets: S.user }, null, 1));
      } catch (e) {}
    }, 300);
  }

  /* ================= state ================= */
  var built = false, visible = false, running = false, job = null;
  var src = { path: '', name: '', mode: 'selected', dur: 0, size: 0 };
  var W = [], parts = [], caps = [], sel = 0, dirty = false, manual = false;
  var info = { width: 1920, height: 1080, fps: 0, name: '', app: '', real: false };
  var frameUrl = '', frameFile = '', frameN = 0, pending = null;
  var els = {}, syncs = [];

  function recompute() { caps = derive(W, parts, S.lines); if (sel >= caps.length) sel = Math.max(0, caps.length - 1); }
  function reflow() { parts = partition(W, S.words); manual = false; recompute(); }

  /* ================= build UI ================= */
  function getp(o, p) { var a = p.split('.'), i; for (i = 0; i < a.length; i++) o = o[a[i]]; return o; }
  function setp(o, p, v) { var a = p.split('.'), i; for (i = 0; i < a.length - 1; i++) o = o[a[i]]; o[a[a.length - 1]] = v; }

  function styleChanged() {
    S.custom = JSON.stringify(S.style) !== snap;
    syncPreset(); renderPreview(); saveSoon();
  }
  /* ---- Tools-tab style controls (js/toolkit.js): scrub number fields, segmented toggles, colour cells ---- */
  function UIk() { return window.SiphonTools && window.SiphonTools.api && window.SiphonTools.api.ui; }
  function nfield(label, p, min, max, step) {
    var f = UIk().num(label, min, max, step, getp(S.style, p), '', function (v) { setp(S.style, p, v); styleChanged(); }, getp(DEF_STYLE, p));
    syncs.push(function () { f.set(getp(S.style, p)); });
    return f.row;
  }
  function segf(label, p, opts, tips) {
    var s = UIk().seg(opts, getp(S.style, p), function (v) { setp(S.style, p, v); styleChanged(); }, 'cp-seg'), i;
    s.el.setAttribute('aria-label', label);
    for (i = 0; i < s.buttons.length; i++) if (tips && tips[i]) s.buttons[i].b.title = tips[i];
    syncs.push(function () { s.set(getp(S.style, p)); });
    return s.el;
  }
  /* colour cell: [dot] label [swatch]. With a toggle path the dot switches the group on / off and dims the group's other fields. */
  function ccell(label, colorPath, togglePath, members) {
    var c = h('div', 'nf cc' + (togglePath ? ' tg' : '')), l = txt('span', 'nf-l', label), col = h('input', 'cp-col');
    col.type = 'color'; col.title = label + ' colour';
    col.oninput = function () { setp(S.style, colorPath, col.value); styleChanged(); };
    col.onclick = function (e) { e.stopPropagation(); };
    col.onpointerdown = function (e) { e.stopPropagation(); };
    if (togglePath) {
      c.appendChild(h('i', 'cc-dot')); c.tabIndex = 0; c.setAttribute('role', 'switch'); c.title = 'Turn ' + label.toLowerCase() + ' on or off';
      var flip = function () { setp(S.style, togglePath, !getp(S.style, togglePath)); sync(); styleChanged(); };
      c.onclick = flip;
      c.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
    }
    c.appendChild(l); c.appendChild(col);
    function sync() {
      col.value = getp(S.style, colorPath);
      if (togglePath) {
        var on = !!getp(S.style, togglePath), i;
        c.classList.toggle('on', on); c.setAttribute('aria-checked', on ? 'true' : 'false');
        for (i = 0; members && i < members.length; i++) members[i].classList.toggle('idle', !on);
      }
    }
    syncs.push(sync);
    return c;
  }
  function stack(kids) { var d = h('div', 'cp-stack'); kids.forEach(function (k) { d.appendChild(k); }); return d; }

  /* searchable font select (a short list popup: there can be hundreds of fonts) */
  function fontPicker() {
    if (window.SiphonFonts) {   /* js/fonts.js picker: grouped by family, search, Recent, virtualised */
      var sfw = window.SiphonFonts.picker({
        getPs: function () { return S.style.font; }, getFamily: function () { return S.style.fontFamily || S.style.font; },
        onPick: function (f) { S.style.font = f.ps; S.style.fontFamily = f.family; styleChanged(); }
      });
      sfw.className += ' cp-font';
      syncs.push(function () { sfw.sync(); });
      return sfw;
    }
    var wrap = h('div', 'cp-font'), inp = h('input', 'cp-fontin'), list = h('div', 'cp-fontlist hide'), items = [], hi = 0, open = false;
    inp.type = 'text'; inp.placeholder = 'Search fonts'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Font');
    function label(f) { return f.family + (f.style && !/^(regular|normal|roman|book)$/i.test(f.style) ? ' · ' + f.style : ''); }
    function curLabel() { var f = findFont(S.style.font); return f ? label(f) : (S.style.fontFamily || S.style.font); }
    function fill(q) {
      var i, k; q = q.trim().toLowerCase(); items = []; list.innerHTML = '';
      for (i = 0; i < fonts.length && items.length < 80; i++) if (!q || (fonts[i].family + ' ' + fonts[i].style).toLowerCase().indexOf(q) >= 0) items.push(fonts[i]);
      if (hi >= items.length) hi = 0;
      for (k = 0; k < items.length; k++) (function (f, kk) {
        var d = txt('div', 'cp-fopt' + (kk === hi ? ' hi' : ''), label(f));
        d.onmousedown = function (e) { e.preventDefault(); pick(f); };
        list.appendChild(d);
      })(items[k], k);
      if (!items.length) list.appendChild(txt('div', 'cp-fopt dim', 'No match'));
    }
    function show() { open = true; hi = 0; fill(''); list.classList.remove('hide'); }
    function close() { open = false; list.classList.add('hide'); inp.value = curLabel(); }
    function pick(f) { S.style.font = f.ps; S.style.fontFamily = f.family; close(); styleChanged(); }
    inp.onfocus = function () { show(); try { inp.select(); } catch (e) {} };
    inp.onblur = function () { setTimeout(close, 0); };
    inp.oninput = function () { hi = 0; fill(inp.value); };
    inp.onkeydown = function (e) {
      if (e.key === 'ArrowDown') { hi = Math.min(items.length - 1, hi + 1); fill(inp.value); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); fill(inp.value); e.preventDefault(); }
      else if (e.key === 'Enter') { if (items[hi]) pick(items[hi]); e.preventDefault(); inp.blur(); }
      else if (e.key === 'Escape') { inp.blur(); }
    };
    wrap.appendChild(inp); wrap.appendChild(list);
    syncs.push(function () { if (!open) inp.value = curLabel(); });
    return wrap;
  }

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

  function card(cls, title) {
    var c = h('div', 'cp-card ' + cls), hd = h('div', 'cp-hd'), t = txt('span', 'cp-ht', title);
    hd.appendChild(t); c.appendChild(hd);
    return { el: c, head: hd, title: t };
  }

  /* Three cards (sketch): left column = Preview over Transcript, right = Controls. No scrolling; only the transcript list scrolls inside its card. */
  function build() {
    if (built) return; built = true;
    var body = $('capBody'), pv, tr, ct, bar, r, i;
    body.className = 'cpx';
    els.left = h('div', 'cp-left'); els.right = h('div', 'cp-right');

    /* ---- Preview ---- */
    pv = card('cp-pv', 'Preview'); els.pvCard = pv.el;
    els.pvNote = h('span', 'cp-pvnote', '');
    els.clearFrame = btn('cp-hb hide', 'Clear', function () { frameUrl = ''; renderPreview(); els.clearFrame.classList.add('hide'); });
    els.grab = btn('cp-hb', 'Grab frame', grabFrame); els.grab.title = 'Use the current frame of the timeline as the preview background';
    pv.head.appendChild(els.pvNote); pv.head.appendChild(els.clearFrame); pv.head.appendChild(els.grab);
    els.pvWrap = h('div', 'cp-pvwrap');
    els.frame = h('div', 'cp-frame'); els.pvBlock = h('div', 'cp-pvblock'); els.frame.appendChild(els.pvBlock); els.pvWrap.appendChild(els.frame);
    pv.el.appendChild(els.pvWrap);
    els.left.appendChild(pv.el);

    /* ---- Transcript ---- */
    tr = card('cp-tr', 'Transcript'); els.count = tr.title;
    var sw = h('div', 'tog cp-srcseg');
    els.useSel = btn('seg', 'Clip', function () { useSelected(false); }); els.useSel.title = 'Use the selected timeline clip';
    els.choose = btn('seg', 'File', chooseFile); els.choose.title = 'Choose a video or audio file';
    sw.appendChild(els.useSel); sw.appendChild(els.choose);
    tr.head.appendChild(sw);
    els.file = h('div', 'cp-file'); tr.el.appendChild(els.file);
    els.prog = h('div', 'cp-prog hide');
    bar = h('div', 'tr-bar'); els.fill = h('i'); bar.appendChild(els.fill); els.prog.appendChild(bar);
    els.pstat = h('div', 'cp-pstat'); els.prog.appendChild(els.pstat);
    tr.el.appendChild(els.prog);
    els.list = h('div', 'cp-list'); tr.el.appendChild(els.list);
    els.confirm = h('div', 'cp-confirm hide'); tr.el.appendChild(els.confirm);
    els.gen = btn('primary cp-gen', 'Generate', generate); tr.el.appendChild(els.gen);
    els.left.appendChild(tr.el);
    paintSource();

    /* ---- Controls ---- */
    ct = card('cp-ctl', 'Controls');
    els.cwrap = h('div', 'cp-cwrap'); els.cin = h('div', 'cp-cin');

    /* presets row (chips) and its inline name editor */
    els.prow = h('div', 'cp-prow');
    els.chips = h('div', 'cp-chips'); els.prow.appendChild(els.chips);
    els.pacts = h('div', 'cp-pacts');
    els.pSave = btn('cp-hb', 'Save', function () { presetEdit('save'); }); els.pSave.title = 'Save the current look as a preset';
    els.pRen = btn('cp-hb', 'Rename', function () { presetEdit('rename'); });
    els.pDel = btn('cp-hb', 'Delete', function () { presetEdit('delete'); });
    els.pacts.appendChild(els.pSave); els.pacts.appendChild(els.pRen); els.pacts.appendChild(els.pDel); els.prow.appendChild(els.pacts);
    els.pEdit = h('div', 'cp-pedit hide');
    els.cin.appendChild(els.prow); els.cin.appendChild(els.pEdit);

    /* font + size */
    r = h('div', 'cp-g3'); var fp = fontPicker(); fp.className += ' span2'; r.appendChild(fp); r.appendChild(nfield('Size', 'size', 20, 240, 1));
    els.cin.appendChild(r);

    /* three columns: Text | Outline + Shadow | Box + Layout */
    var outW = nfield('Width', 'stroke.width', 1, 24, 1), shO = nfield('Opacity', 'shadow.opacity', 0, 100, 1), shB = nfield('Blur', 'shadow.blur', 0, 40, 1), shD = nfield('Distance', 'shadow.distance', 0, 40, 1);
    var bxO = nfield('Opacity', 'box.opacity', 0, 100, 1), bxP = nfield('Padding', 'box.padding', 0, 80, 1), bxR = nfield('Radius', 'box.radius', 0, 60, 1);
    els.stW = UIk().num('Words', 1, 10, 1, S.words, '', function (v) { setWords(v); }, 3);
    els.stL = UIk().num('Lines', 1, 3, 1, S.lines, '', function (v) { S.lines = v; recompute(); renderList(); renderPreview(); saveSoon(); }, 1);
    els.stW.row.title = 'Words per caption. ' + els.stW.row.title; els.stL.row.title = 'Lines per caption. ' + els.stL.row.title;
    var hlC = ccell('Highlight', 'highlight.color', 'highlight.on', []);
    hlC.title = 'Colour the word being spoken';
    var colA = stack([
      segf('Case', 'caps', [[false, 'Aa'], [true, 'AA']], ['Normal case', 'UPPERCASE']),
      ccell('Fill', 'fill', null, null),
      hlC,
      segf('Align', 'align', [['left', 'Left'], ['center', 'Mid'], ['right', 'Right']], ['Align left', 'Align centre', 'Align right']),
      segf('Reveal', 'anim.reveal', [[false, 'Whole'], [true, 'Words']], ['Show the whole caption at once', 'Show it word by word']),
      els.stW.row, els.stL.row
    ]);
    var colB = stack([
      ccell('Outline', 'stroke.color', 'stroke.on', [outW]), outW,
      ccell('Shadow', 'shadow.color', 'shadow.on', [shO, shB, shD]), shO, shB, shD
    ]);
    var colC = stack([
      ccell('Box', 'box.color', 'box.on', [bxO, bxP, bxR]), bxO, bxP, bxR,
      segf('Position', 'position', [['top', 'Top'], ['middle', 'Mid'], ['bottom', 'Btm']], ['Top of the frame', 'Middle of the frame', 'Bottom of the frame']),
      nfield('Offset', 'offsetY', -400, 600, 1), nfield('Max width', 'maxWidthPct', 30, 100, 1)
    ]);
    /* vertical layout only (css/vertical.css): section headers that collapse their fields; hidden in the wide layout */
    function secHead(stk, title) { var b = txt('button', 'cp-sec', title); b.type = 'button'; b.onclick = function () { stk.classList.toggle('shut'); relayout(); }; stk.insertBefore(b, stk.firstChild); }
    secHead(colA, 'Text'); secHead(colB, 'Outline and shadow'); secHead(colC, 'Box and position');
    r = h('div', 'cp-g3 cp-cols'); r.appendChild(colA); r.appendChild(colB); r.appendChild(colC);
    els.cin.appendChild(r);
    els.cwrap.appendChild(els.cin); ct.el.appendChild(els.cwrap);

    /* bottom: status + primary action */
    els.status = h('div', 'cp-status'); ct.el.appendChild(els.status);
    bar = h('div', 'cp-arow');
    els.add = btn('primary cp-add', 'Add to timeline', addToTimeline);
    els.srt = btn('cp-srt', 'SRT', exportSrt); els.srt.title = 'Export an .srt subtitle file';
    bar.appendChild(els.add); bar.appendChild(els.srt); ct.el.appendChild(bar);
    els.right.appendChild(ct.el);

    body.appendChild(els.left); body.appendChild(els.right);
    try { if (window.SiphonDock) window.SiphonDock.mount(body, 'captions2', { fill: 'cp-pv' }); else window.SiphonCardDrag.setup(body, 'captions'); } catch (e) { }

    syncAll(); renderList(); renderPreview(); paintButtons();
    window.addEventListener('resize', relayout);
    if (window.ResizeObserver) { try { new ResizeObserver(relayout).observe(body); } catch (e) {} }
    setTimeout(relayout, 0);
  }

  /* sizes: the preview frame fits its card, the Controls content scales down a little if the panel is short (never below 0.88) */
  var lay = 0, SC = [1, 0.94, 0.88];
  function relayout() {
    if (lay) return;
    lay = requestAnimationFrame(function () { lay = 0; if (!built || !visible) return; renderPreview(); fitControls(); fitAll(); });
  }
  function fitControls() {
    var wrap = els.cwrap, cin = els.cin, W = wrap.clientWidth, H = wrap.clientHeight, i, s = SC[SC.length - 1], last = true;
    var flow = false, pn = wrap.parentNode;
    while (pn && pn !== document.body) { if (pn.className && String(pn.className).indexOf('dk-auto') >= 0) { flow = true; break; } pn = pn.parentNode; }
    wrap.classList.toggle('flow', flow); cin.classList.toggle('flow', flow);
    if (flow) {   /* docked as a content-sized panel: natural height, no scaling, 3 columns when wide enough */
      W = wrap.clientWidth; if (W < 50) return;
      cin.classList.toggle('c1', W < 400); cin.classList.toggle('c2', W >= 400 && W < 500); cin.classList.toggle('c3', W >= 500);
      cin.style.transform = 'none'; cin.style.width = ''; cin.classList.remove('roomy'); wrap.classList.remove('clip');
      return;
    }
    if (W < 50 || H < 50) return;
    cin.classList.toggle('c1', W < 400); cin.classList.toggle('c2', W >= 400 && W < 720); cin.classList.toggle('c3', W >= 720);   /* 1 / 2 / 3 control columns by card width */
    cin.style.transform = 'none'; cin.classList.add('roomy'); cin.style.width = W + 'px';
    if (cin.offsetHeight <= H) { cin.style.transformOrigin = '0 0'; wrap.classList.remove('clip'); return; }   /* plenty of room: roomier rows */
    cin.classList.remove('roomy');
    for (i = 0; i < SC.length; i++) {
      cin.style.width = (W / SC[i]) + 'px';
      if (cin.offsetHeight <= H / SC[i] + 0.5) { s = SC[i]; last = false; break; }
    }
    cin.style.width = (W / s) + 'px'; cin.style.transformOrigin = '0 0'; cin.style.transform = s < 1 ? 'scale(' + s + ')' : 'none';
    wrap.classList.toggle('clip', last);
  }

  function syncAll() { for (var i = 0; i < syncs.length; i++) syncs[i](); syncPreset(); if (els.stW) { els.stW.set(S.words); els.stL.set(S.lines); } }

  /* ================= presets ================= */
  function presetStyle(name) {
    var i, b, s, f;
    for (i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].name === name) {
      b = BUILTIN[i]; s = normStyle(b.style); f = resolveFont(b.fams, b.bold); s.fontFamily = f.fontFamily; s.font = f.font; return s;
    }
    for (i = 0; i < S.user.length; i++) if (S.user[i].name === name) return normStyle(S.user[i].style);
    return null;
  }
  function applyPreset(name) {
    var s = presetStyle(name); if (!s) return;
    S.style = s; S.preset = name; S.custom = false; snap = JSON.stringify(s);
    syncAll(); renderPreview(); saveSoon();
  }
  function syncPreset() {
    if (!els.chips) return;
    var ch = els.chips, i, cur = S.custom ? '' : S.preset, names = [], sel = els.psel, o;
    BUILTIN.forEach(function (b) { names.push(b.name); });
    S.user.forEach(function (u) { names.push(u.name); });
    if (!sel) {
      sel = els.psel = document.createElement('select'); sel.className = 'cp-psel'; sel.title = 'Caption preset';
      sel.onchange = function () { if (sel.value) applyPreset(sel.value); };
      ch.appendChild(sel);
    }
    sel.innerHTML = '';
    if (S.custom) { o = document.createElement('option'); o.value = ''; o.textContent = 'Custom'; sel.appendChild(o); }
    names.forEach(function (n) { o = document.createElement('option'); o.value = n; o.textContent = (isBuiltin(n) ? '' : '★ ') + n; sel.appendChild(o); });
    sel.value = S.custom ? '' : cur;
    var userSel = !S.custom && !isBuiltin(S.preset) && !!presetStyle(S.preset);
    els.pRen.classList.toggle('hide', !userSel); els.pDel.classList.toggle('hide', !userSel);
  }
  function presetEdit(kind) {
    var box = els.pEdit, inp, ok;
    box.innerHTML = ''; box.classList.remove('hide'); els.prow.classList.add('hide');
    function done() { box.classList.add('hide'); box.innerHTML = ''; els.prow.classList.remove('hide'); relayout(); }
    if (kind === 'delete') {
      box.appendChild(txt('span', 'cp-pmsg', 'Delete \u201c' + S.preset + '\u201d?'));
      box.appendChild(btn('cp-hb', 'Delete', function () {
        S.user = S.user.filter(function (u) { return u.name !== S.preset; });
        S.preset = 'Clean'; S.custom = true; done(); syncPreset(); saveSoon();
      }));
      box.appendChild(btn('cp-hb', 'Cancel', done));
      return;
    }
    inp = h('input', 'cp-pname'); inp.type = 'text'; inp.placeholder = 'Preset name'; inp.maxLength = 40;
    inp.value = (kind === 'rename' || !isBuiltin(S.preset)) && !S.custom ? S.preset : '';
    if (kind === 'save' && S.custom) inp.value = '';
    ok = btn('cp-hb', kind === 'rename' ? 'Rename' : 'Save', function () {
      var n = inp.value.trim().replace(/\s+/g, ' '), k, found = -1;
      if (!n) { toast('Type a name first'); return; }
      if (isBuiltin(n)) { toast('That name belongs to a built-in preset'); return; }
      for (k = 0; k < S.user.length; k++) if (S.user[k].name === n) found = k;
      if (kind === 'rename') {
        for (k = 0; k < S.user.length; k++) if (S.user[k].name === S.preset) { if (found >= 0 && found !== k) { toast('A preset with that name exists'); return; } S.user[k].name = n; }
        S.preset = n;
      } else {
        if (found >= 0) S.user[found].style = clone(S.style); else S.user.push({ name: n, style: clone(S.style) });
        S.preset = n; S.custom = false; snap = JSON.stringify(S.style);
      }
      done(); syncPreset(); saveSoon();
    });
    inp.onkeydown = function (e) { if (e.key === 'Enter') ok.onclick(); else if (e.key === 'Escape') done(); };
    box.appendChild(inp); box.appendChild(ok); box.appendChild(btn('cp-hb', 'Cancel', done));
    try { inp.focus(); inp.select(); } catch (e) {}
  }

  /* ================= preview ================= */
  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + clamp(a, 0, 1) + ')';
  }
  function ring(r, color) {
    var n, out = [], i, a;
    if (r <= 0) return out;
    n = Math.min(48, Math.max(12, Math.ceil(r * 4)));
    for (i = 0; i < n; i++) { a = 2 * Math.PI * i / n; out.push((r * Math.cos(a)).toFixed(2) + 'px ' + (r * Math.sin(a)).toFixed(2) + 'px 0 ' + color); }
    if (r > 3) for (i = 0; i < n; i++) { a = 2 * Math.PI * i / n; out.push((r * 0.5 * Math.cos(a)).toFixed(2) + 'px ' + (r * 0.5 * Math.sin(a)).toFixed(2) + 'px 0 ' + color); }
    return out;
  }
  function previewCaption() {
    if (caps.length) return caps[clamp(sel, 0, caps.length - 1)];
    return { lines: ['Your captions look like this'] };
  }
  function renderPreview() {
    if (!els.frame) return;
    var st = S.style, fw = info.width || 1920, fh = info.height || 1080;
    var cw = els.pvCard.clientWidth - 16, colH = els.left.clientHeight, maxH = Math.max(60, Math.round(colH * 0.4) - 44);
    if (els.pvCard.parentNode && els.pvCard.parentNode.className.indexOf('dk-body') >= 0) maxH = Math.max(40, els.pvCard.clientHeight - 50);   /* docked: fit the panel */
    else if (window.innerWidth < 640) maxH = Math.max(60, Math.round((window.innerHeight || 800) * 0.17) - 12);   /* vertical layout: sticky preview ~17% of the panel height */
    if (cw < 40) return;
    var pw = Math.max(60, Math.min(cw, maxH * fw / fh)), ph = Math.round(pw * fh / fw), sc = pw / fw;
    var fr = els.frame; fr.style.width = Math.round(pw) + 'px'; fr.style.height = ph + 'px'; els.pvWrap.style.height = ph + 'px';
    fr.style.backgroundImage = frameUrl ? 'url("' + frameUrl + '")' : ''; fr.style.backgroundSize = frameUrl ? '100% 100%' : '';
    fr.classList.toggle('img', !!frameUrl);
    els.pvNote.textContent = (info.real ? (info.app === 'ppro' ? 'Premiere' : 'After Effects') + ' \u00b7 ' : 'Default \u00b7 ') + fw + '\u00d7' + fh + (info.fps ? ' \u00b7 ' + (Math.round(info.fps * 100) / 100) + ' fps' : '');
    var c = previewCaption(), lines = c.lines, blk = els.pvBlock, inner, box, lay, shadows = [], li, wi, k = 0, total = 0, mid, ws, sp;
    for (li = 0; li < lines.length; li++) total += lines[li].split(' ').length;
    mid = Math.floor((total - 1) / 2);
    blk.innerHTML = '';
    blk.style.left = ((100 - st.maxWidthPct) / 2) + '%'; blk.style.width = st.maxWidthPct + '%'; blk.style.textAlign = st.align;
    blk.style.top = ''; blk.style.bottom = ''; blk.style.webkitTransform = '';
    if (st.position === 'bottom') blk.style.bottom = (st.offsetY * sc) + 'px';
    else if (st.position === 'top') blk.style.top = (st.offsetY * sc) + 'px';
    else { blk.style.top = 'calc(50% + ' + (st.offsetY * sc) + 'px)'; blk.style.webkitTransform = 'translateY(-50%)'; }
    box = h('div', 'cp-pvbox');
    if (st.box.on) { box.style.background = hexA(st.box.color, st.box.opacity / 100); box.style.padding = (st.box.padding * sc) + 'px'; box.style.borderRadius = (st.box.radius * sc) + 'px'; }
    lay = h('div', 'cp-pvtxt');
    var wt = fontWeightStyle(st.font);
    lay.style.fontFamily = '"' + String(st.fontFamily).replace(/"/g, '') + '", "Segoe UI", sans-serif';
    lay.style.fontSize = (st.size * sc) + 'px'; lay.style.lineHeight = '1.2';
    lay.style.fontWeight = wt.bold ? '700' : '400'; lay.style.fontStyle = wt.italic ? 'italic' : 'normal';
    lay.style.textTransform = st.caps ? 'uppercase' : 'none'; lay.style.color = st.fill;
    if (st.stroke.on) shadows = shadows.concat(ring(st.stroke.width * sc, st.stroke.color));
    if (st.shadow.on) { var d = st.shadow.distance * sc * 0.7071; shadows.push(d.toFixed(2) + 'px ' + d.toFixed(2) + 'px ' + (st.shadow.blur * sc).toFixed(2) + 'px ' + hexA(st.shadow.color, st.shadow.opacity / 100)); }
    lay.style.textShadow = shadows.join(',');
    for (li = 0; li < lines.length; li++) {
      if (li) lay.appendChild(document.createElement('br'));
      ws = lines[li].split(' ');
      for (wi = 0; wi < ws.length; wi++) {
        sp = txt('span', '', ws[wi]);
        if (st.highlight.on && k === mid) sp.style.color = st.highlight.color;
        lay.appendChild(sp); if (wi < ws.length - 1) lay.appendChild(document.createTextNode(' '));
        k++;
      }
    }
    box.appendChild(lay); blk.appendChild(box);
  }

  function refreshInfo(cb) {
    evCap('siphonCapInfo()', function (r) {
      var o = hostReply(r), j = null;
      if (o.ok) { try { j = JSON.parse(o.msg); } catch (e) { j = null; } }
      if (j && j.ok !== false && +j.width > 0 && +j.height > 0) {
        info = { width: +j.width, height: +j.height, fps: +j.fps || 0, name: j.name || '', app: j.app || '', real: true };
      } else info = { width: 1920, height: 1080, fps: 0, name: '', app: '', real: false };
      renderPreview(); if (cb) cb();
    });
  }
  function grabFrame() {
    els.grab.disabled = true;
    refreshInfo(function () {
      try { if (frameFile) fs.unlinkSync(frameFile); } catch (e) {}
      frameFile = path.join(os.tmpdir(), 'siphon-capframe-' + process.pid + '-' + (++frameN) + '.png');
      evCap('siphonCapGrabFrame(' + jsArg(frameFile) + ')', function (r) {
        var o = hostReply(r), p, im;
        els.grab.disabled = false;
        if (!o.ok) { toast(o.msg || 'Could not grab a frame', 5000); return; }
        p = String(o.msg).trim();     /* hostReply already stripped the OK| tag */
        if (!/\.png$/i.test(p) || !fs.existsSync(p)) p = frameFile;
        if (!fs.existsSync(p)) { toast('The host did not write a frame', 5000); return; }
        im = new Image();
        im.onload = function () { frameUrl = fileUrl(p) + '?t=' + Date.now(); els.clearFrame.classList.remove('hide'); renderPreview(); };
        im.onerror = function () { toast('Could not load the grabbed frame', 5000); };
        im.src = fileUrl(p) + '?t=' + Date.now();
      });
    });
  }

  /* ================= source ================= */
  function paintSource() {
    if (!els.file) return;
    els.useSel.classList.toggle('on', src.mode === 'selected');
    els.choose.classList.toggle('on', src.mode === 'file');
    if (!src.path) { els.file.textContent = inHost() ? 'Select a clip in the timeline, then press Generate.' : 'Choose a video or audio file.'; els.file.className = 'cp-file dim'; return; }
    els.file.className = 'cp-file';
    els.file.textContent = src.name + (src.trim ? ' \u00b7 used part ' + fmtDur(src.trim.lo) + ' \u2013 ' + fmtDur(src.trim.hi) : (src.dur ? ' \u00b7 ' + fmtDur(src.dur) : ''));
    els.file.title = src.path;
  }
  function setSource(p, mode) {
    var size = 0;
    try { size = fs.statSync(p).size; } catch (e) { toast('Cannot read that file', 3500); return false; }
    src.path = String(p); src.name = path.basename(p); src.mode = mode; src.dur = 0; src.size = size; src.trim = null;
    paintSource();
    try {
      var v = document.createElement('video'), mine = src.path;
      v.preload = 'metadata';
      v.onloadedmetadata = function () { if (src.path === mine && isFinite(v.duration)) { src.dur = v.duration; paintSource(); } v.removeAttribute('src'); };
      v.onerror = function () { v.removeAttribute('src'); };
      v.src = fileUrl(p);
    } catch (e2) {}
    return true;
  }
  /* quiet: no toast when nothing is selected (used when the screen opens) */
  function useSelected(quiet, cb) {
    if (!inHost()) { if (!quiet) toast('Use selected clip works inside Premiere or After Effects', 4000); if (cb) cb(false); return; }
    evTr('siphonMediaInfo()', function (r) {
      var o = hostReply(r), j = null;
      if (!o.ok) { if (!quiet) toast(o.msg || 'Nothing selected', 4500); if (cb) cb(false, o.msg); return; }
      try { j = JSON.parse(o.msg); } catch (e0) { j = null; }
      if (!j || !j.path) { if (!quiet) toast('Could not read the selected clip', 4500); if (cb) cb(false); return; }
      if (j.path !== src.path || src.mode !== 'selected') setSource(j.path, 'selected'); else { src.mode = 'selected'; }
      src.trim = (+j.hi > +j.lo) ? { lo: +j.lo, hi: +j.hi } : null;
      paintSource();
      if (cb) cb(true);
    });
  }
  function chooseFile() {
    var p = CS.pickFile();
    if (!p) { if (!inHost()) toast('The file dialog works inside Premiere or After Effects', 4000); return; }
    setSource(p, 'file');
  }

  /* ================= generate ================= */
  function status(msg, kind, ms) {
    els.status.textContent = msg || ''; els.status.className = 'cp-status' + (kind ? ' ' + kind : '');
    if (msg && kind === 'bad') toast(msg, ms || 5000);
  }
  function paintButtons() {
    if (!els.gen) return;
    els.gen.textContent = running ? 'Cancel' : 'Generate';
    els.gen.classList.toggle('cp-cancel', running);
    els.add.disabled = running || !caps.length || !!els.add.busy; els.srt.disabled = running || !caps.length;
    els.useSel.disabled = running; els.choose.disabled = running;
  }
  function generate() {
    if (running) {
      if (job && job.ff) { job.cancelled = true; try { job.ff.kill(); } catch (e0) {} job = null; running = false; els.prog.classList.add('hide'); paintButtons(); status('Cancelled'); return; }
      if (job && window.SiphonTranscribe) window.SiphonTranscribe.cancel(job);
      return;
    }
    if (W.length && dirty) { ask('Generate again and replace the current captions? Your edits are lost.', 'Replace', function () { dirty = false; generate(); }); return; }
    var go = function () { if (!src.path) { status('Pick a clip or a file first.', 'bad'); return; } start(); };
    if (src.mode === 'selected' && inHost()) useSelected(true, function (ok) { if (!ok && !src.path) { status('Select a clip in the timeline (or choose a file) first.', 'bad'); return; } go(); });
    else go();
  }
  function start() {
    var T = window.SiphonTranscribe;
    if (!T || !T.submitFile) { status('The transcriber is not loaded.', 'bad'); return; }
    status(''); running = true; dirty = false; W = []; parts = []; caps = []; sel = 0; manual = false;
    els.prog.classList.remove('hide'); els.fill.style.width = '0%'; els.pstat.textContent = 'Starting...'; els.pstat.className = 'cp-pstat';
    renderList(); renderPreview(); paintButtons();
    rng = null;
    if (src.mode === 'selected' && src.trim && src.trim.hi - src.trim.lo > 0.05) { startTrimmed(T); return; }
    job = T.submitFile(src.path, { language: 'auto' }, onProg, onSegs, onDone);
  }
  /* only the part of the source the clip uses: cut it with ffmpeg, transcribe the cut, shift the times back to source time */
  function startTrimmed(T) {
    var lo = src.trim.lo, hi = src.trim.hi, pad = 0.3, a = Math.max(0, lo - pad), dur = hi + pad - a;
    var tmp = path.join(os.tmpdir(), 'siphon-cap-clip-' + process.pid + '-' + Date.now() + '.wav'), proc, handle = { ff: null, cancelled: false }, errTxt = '';
    rng = { off: a, lo: lo - 0.05, hi: hi + 0.05 };
    els.pstat.textContent = 'Cutting the part of the clip you used (' + fmtDur(lo) + ' - ' + fmtDur(hi) + ')...';
    function whole(why) {
      rng = { off: 0, lo: lo - 0.05, hi: hi + 0.05 };
      els.pstat.textContent = why + ' Transcribing the whole file and keeping only the used part.';
      job = T.submitFile(src.path, { language: 'auto' }, onProg, onSegs, onDone);
    }
    try {
      proc = require('child_process').spawn(window.SiphonPlatform ? window.SiphonPlatform.bin('ffmpeg') : 'ffmpeg', ['-y', '-ss', String(a), '-t', String(dur), '-i', src.path, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', tmp], { windowsHide: true });
    } catch (e) { whole('ffmpeg could not start.'); return; }
    handle.ff = proc; job = handle;
    proc.stderr.on('data', function (d) { errTxt = (errTxt + d).slice(-400); });
    proc.on('error', function () { if (handle.cancelled) return; whole('ffmpeg was not found.'); });
    proc.on('close', function (code) {
      if (handle.cancelled) { try { fs.unlinkSync(tmp); } catch (e1) {} return; }
      if (code !== 0 || !fs.existsSync(tmp)) { whole('Could not cut the clip.'); return; }
      var done = function (err, segs, state) { try { fs.unlinkSync(tmp); } catch (e2) {} onDone(err, segs, state); };
      job = T.submitFile(tmp, { language: 'auto' }, onProg, onSegs, done);
    });
  }
  function onProg(state, pct, text) {
    var f = state === 'uploading' ? 0.08 * pct : state === 'transcribing' ? 0.1 + 0.9 * pct : state === 'done' ? 1 : 0.1;
    els.fill.style.width = Math.round(f * 100) + '%';
    els.pstat.textContent = text || ''; els.pstat.className = 'cp-pstat' + (state === 'error' ? ' bad' : '');
  }
  function onSegs(segs) {
    W = flattenR(segs); parts = partition(W, S.words); manual = false; recompute();
    renderList(); renderPreview(); paintButtons();
    els.list.scrollTop = els.list.scrollHeight;
  }
  function onDone(err, segs, state) {
    running = false; job = null;
    if (state !== 'cancelled' && segs) { W = flattenR(segs); parts = partition(W, S.words); manual = false; recompute(); }
    renderList(); renderPreview(); paintButtons();
    if (err) { status(err, state === 'cancelled' ? '' : 'bad'); els.pstat.textContent = err; els.pstat.className = 'cp-pstat' + (state === 'cancelled' ? '' : ' bad'); return; }
    els.fill.style.width = '100%'; if (caps.length) els.prog.classList.add('hide');
    els.pstat.textContent = caps.length ? 'Done \u00b7 ' + caps.length + (caps.length === 1 ? ' caption' : ' captions') : 'Done, but no speech was found.';
    status(caps.length ? '' : 'No speech was found in this file.', caps.length ? '' : 'bad');
    els.list.scrollTop = 0;
  }

  /* ================= confirm bar ================= */
  function ask(msg, yesLabel, onYes, onNo) {
    var b = els.confirm; b.innerHTML = ''; b.classList.remove('hide');
    b.appendChild(txt('span', 'cp-cmsg', msg));
    b.appendChild(btn('cp-hb', yesLabel, function () { b.classList.add('hide'); onYes(); }));
    b.appendChild(btn('cp-hb', 'Cancel', function () { b.classList.add('hide'); if (onNo) onNo(); }));
  }
  function setWords(v) {
    if (v === S.words) return;
    var apply = function () { S.words = v; reflow(); renderList(); renderPreview(); els.stW.set(S.words); saveSoon(); };
    if (manual && W.length) {
      ask('Changing this regroups the captions and undoes your merges and splits (text edits are kept).', 'Regroup', apply, function () { els.stW.set(S.words); });
    } else apply();
  }

  /* ================= list ================= */
  function fitTa(ta) { ta.style.height = 'auto'; ta.style.height = Math.max(32, ta.scrollHeight) + 'px'; }
  function fitAll() { var all = els.list ? els.list.getElementsByTagName('textarea') : [], i; for (i = 0; i < all.length; i++) fitTa(all[i]); }
  var ICON_MERGE = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 4v7m0 0l-3.5-3.5M12 11l3.5-3.5M5 20h14M12 20v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_SPLIT = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3v18M4 8h5M4 16h5M15 8h5M15 16h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  function paintSel() {
    var rows = els.list.children, i;
    for (i = 0; i < rows.length; i++) rows[i].classList.toggle('sel', i === sel);
  }
  function paintTimes() {
    var rows = els.list.children, i, t;
    for (i = 0; i < rows.length && i < caps.length; i++) {
      t = rows[i].firstChild; t.firstChild.textContent = fmtT(caps[i].start); t.lastChild.textContent = fmtT(caps[i].end);
    }
  }
  function renderList() {
    if (!els.list) return;
    var frag = document.createDocumentFragment(), i;
    els.list.innerHTML = '';
    els.count.textContent = caps.length ? 'Transcript \u00b7 ' + caps.length : 'Transcript';
    if (!caps.length) {
      els.list.appendChild(txt('div', 'cp-empty', running ? 'Listening...' : 'Captions appear here as they are generated.'));
      return;
    }
    for (i = 0; i < caps.length; i++) frag.appendChild(rowEl(i));
    els.list.appendChild(frag); paintSel(); fitAll();
  }
  function rowEl(i) {
    var c = caps[i], r = h('div', 'cp-row'), t = h('div', 'cp-t'), ta = h('textarea'), ac = h('div', 'cp-acts');
    t.appendChild(txt('span', '', fmtT(c.start))); t.appendChild(txt('span', 'cp-te', fmtT(c.end)));
    t.title = 'Preview this caption'; t.onclick = function () { sel = i; paintSel(); renderPreview(); };
    ta.value = c.text; ta.rows = 1; ta.setAttribute('dir', 'auto'); ta.spellcheck = false; ta.readOnly = running;
    ta.onfocus = function () { if (sel !== i) { sel = i; paintSel(); renderPreview(); } };
    ta.oninput = function () {
      if (running) return;
      var nw = editWords(W.slice(parts[i][0], parts[i][1]), ta.value);
      if (nw) { replaceWords(i, nw); dirty = true; recompute(); paintTimes(); renderPreview(); }
      fitTa(ta);
    };
    ta.onblur = function () { if (!running && !ta.value.trim()) removeCaption(i); };
    var mb = btn('cp-ib', ICON_MERGE, function () { mergeNext(i); }), sb = btn('cp-ib', ICON_SPLIT, function () { splitAt(i, ta); });
    mb.title = 'Merge with next caption'; sb.title = 'Split at the text cursor'; mb.setAttribute('aria-label', mb.title); sb.setAttribute('aria-label', sb.title);
    mb.disabled = running || i >= caps.length - 1; sb.disabled = running;
    ac.appendChild(mb); ac.appendChild(sb);
    r.appendChild(t); r.appendChild(ta); r.appendChild(ac);
    return r;
  }
  function replaceWords(i, nw) {
    var a = parts[i][0], b = parts[i][1], delta = nw.length - (b - a), k;
    W.splice.apply(W, [a, b - a].concat(nw));
    parts[i][1] = a + nw.length;
    for (k = i + 1; k < parts.length; k++) { parts[k][0] += delta; parts[k][1] += delta; }
  }
  function removeCaption(i) {
    if (!parts[i]) return;
    var a = parts[i][0], b = parts[i][1], k;
    W.splice(a, b - a); parts.splice(i, 1);
    for (k = i; k < parts.length; k++) { parts[k][0] -= (b - a); parts[k][1] -= (b - a); }
    dirty = true; manual = true; recompute(); renderList(); renderPreview(); paintButtons();
  }
  function mergeNext(i) {
    if (i >= parts.length - 1) return;
    parts[i] = [parts[i][0], parts[i + 1][1]]; parts.splice(i + 1, 1);
    dirty = true; manual = true; sel = i; recompute(); renderList(); renderPreview();
  }
  function splitAt(i, ta) {
    var pos = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
    var before = ta.value.slice(0, pos).trim(), k = before ? before.split(/\s+/).length : 0, n = parts[i][1] - parts[i][0];
    if (ta.value.trim().split(/\s+/).length !== n) { toast('Finish editing the words first, then split'); return; }
    if (k <= 0 || k >= n) { toast('Put the text cursor between two words first'); return; }
    parts.splice(i, 1, [parts[i][0], parts[i][0] + k], [parts[i][0] + k, parts[i][1]]);
    dirty = true; manual = true; sel = i; recompute(); renderList(); renderPreview();
  }

  /* ================= output ================= */
  function uniqueSrt(dir, stem) {
    var f = path.join(dir, stem + '.srt'), n = 0;
    while (fs.existsSync(f) && n < 1000) { n++; f = path.join(dir, stem + '-' + n + '.srt'); }
    return f;
  }
  function exportSrt() {
    if (!caps.length) return;
    var dir = src.path ? path.dirname(src.path) : '', stem = src.path ? path.basename(src.path, path.extname(src.path)) : 'captions', f;
    stem = stem.replace(/[<>:"\/\\|?*\x00-\x1f]/g, '_');
    try {
      if (!dir) throw new Error('no folder');
      f = uniqueSrt(dir, stem); fs.writeFileSync(f, toSrt(caps), 'utf8');
    } catch (e) {
      dir = CS.pickFolder();
      if (!dir) { status('Could not save next to the source file, and no folder was chosen.', 'bad'); return; }
      try { f = uniqueSrt(dir, stem); fs.writeFileSync(f, toSrt(caps), 'utf8'); } catch (e2) { status('Could not save: ' + e2.message, 'bad'); return; }
    }
    status('Saved ' + f, 'ok'); toast('Saved ' + path.basename(f), 4000);
  }
  function addToTimeline() {
    if (!caps.length || running) return;
    var tmp = path.join(os.tmpdir(), 'siphon-captions-' + Date.now() + '.srt').replace(/\\/g, '/'), payload;
    try { fs.writeFileSync(tmp, toSrt(caps), 'utf8'); } catch (e) { status('Could not write the temporary SRT: ' + e.message, 'bad'); return; }
    payload = {
      captions: caps.map(function (c) { return { start: c.start, end: c.end, text: c.text, lines: c.lines, words: c.words }; }),
      style: S.style, sourceStart: 0, sourceMode: src.mode === 'selected' ? 'selected' : 'file', srtPath: tmp,
      mogrtPath: extDir() + '/assets/SiphonCaption.mogrt', layout: 'layers'
    };
    els.add.busy = true; els.add.textContent = 'Adding...'; paintButtons(); status('');
    evCap('siphonCapBuild(' + jsArg(JSON.stringify(payload)) + ')', function (r) {
      var o = hostReply(r), j = null;
      els.add.busy = false; els.add.textContent = 'Add to timeline'; paintButtons();
      if (o.ok) { try { j = JSON.parse(o.msg); } catch (e2) { j = { ok: true, message: o.msg }; } }
      if (!o.ok) { status(o.msg || 'Could not add the captions', 'bad', 6000); return; }
      if (j && j.ok === false) { status(j.message || 'Could not add the captions', 'bad', 6000); return; }
      var m = (j && j.message) || ('Added ' + ((j && j.count) || caps.length) + ' captions');
      status(m, 'ok'); toast(m, 4500);
    });
  }

  /* ================= navigation ================= */
  function goAdvanced() {
    if (window.SiphonModes && window.SiphonModes.sub) window.SiphonModes.sub('adv');
    if (window.SiphonTranscribe && window.SiphonTranscribe.fit) setTimeout(window.SiphonTranscribe.fit, 0);
  }
  function goBack() { if (window.SiphonModes && window.SiphonModes.sub) window.SiphonModes.sub('cap'); }
  function onMode(m) {
    var v = m === 'tr' && (!window.SiphonModes || !window.SiphonModes.sub || window.SiphonModes.sub() === 'cap');
    if (v === visible) return;
    visible = v;
    if (!v) return;
    build();
    if (window.SiphonTranscribe && window.SiphonTranscribe.ensureEngine) window.SiphonTranscribe.ensureEngine(function () {});   /* warm the engine */
    if (src.mode === 'selected' && !running) useSelected(true);
    if (!fontsFromHost) loadFonts(function () { syncAll(); renderPreview(); });
    refreshInfo();
    renderPreview(); fitAll(); relayout();
  }

  window.SiphonCaptions = {
    /* "Transcribe" on a finished download (js/main.js via SiphonTranscribe.addFile): lands in the Captions screen */
    addFile: function (p) {
      if (!p) return false;
      if (window.SiphonModes) { if (window.SiphonModes.sub) window.SiphonModes.sub('cap'); window.SiphonModes.set('tr'); }
      build();
      if (running) { toast('Captions are being generated. Try again when it is done.', 3500); return false; }
      var ok = setSource(String(p), 'file');
      if (ok) toast('Added: ' + src.name + '. Press Generate.', 3500);
      return ok;
    },
    _group: group, _pure: pure
  };

  if ($('capBack')) $('capBack').onclick = goBack;
  if (window.SiphonModes) {
    window.SiphonModes.onChange(onMode);
    onMode(window.SiphonModes.get());
  }
})();
