/* Siphon shell: Tools tab (Align, Anchor + every SiphonTools.list() card), Grid tab (Grid Transition), mode switching (window.SiphonModes).
   Needs js/toolkit.js loaded first. Talks to jsx/tools.jsx via SiphonTools.api.ev. No globals, no global key handlers. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var TK = window.SiphonTools || null;
  var API = TK ? TK.api : null;
  var KEY_MODE = 'siphon.mode', KEY_TOOLS = 'siphon.tools';
  var HOLD = 'tl-hold';
  var DEF = {
    open: { align: true, anchor: true, grid: true },
    target: 'comp',
    layout: {},
    grid: { rows: 4, cols: 6, gap: 0, step: 2, per: 1, order: 'reading', dir: 'in', flash: false, color: '#ffffff', seed: 1, trim: true }
  };
  var ORDERS = [
    ['reading', 'Reading'], ['reverse', 'Reverse'], ['columns', 'Columns'], ['rcolumns', 'Reverse columns'],
    ['snake', 'Snake'], ['diagonal', 'Diagonal'], ['spiralin', 'Spiral in'], ['spiralout', 'Spiral out'],
    ['centerout', 'Centre out'], ['edgesin', 'Edges in'], ['random', 'Random']
  ];
  var S = load();
  var built = false, active = false, timer = null, busy = false, hostApp = '', hintShown = false;
  var els = {};

  function load() {
    var o = JSON.parse(JSON.stringify(DEF));
    try {
      var j = JSON.parse(localStorage.getItem(KEY_TOOLS) || '{}');
      var k;
      if (j.open) for (k in j.open) if (typeof j.open[k] === 'boolean') o.open[k] = j.open[k];
      if (j.target === 'comp' || j.target === 'sel') o.target = j.target;
      if (j.layout && typeof j.layout === 'object') o.layout = j.layout;
      if (j.grid) for (k in o.grid) if (j.grid[k] !== undefined && j.grid[k] !== null) o.grid[k] = j.grid[k];
    } catch (e) {}
    return o;
  }
  function save() { try { localStorage.setItem(KEY_TOOLS, JSON.stringify(S)); } catch (e) {} }

  /* toast: mirrors main.js (#toast, classes toast/hide) */
  var th;
  function toast(msg, ms) {
    if (typeof window.toast === 'function') { window.toast(msg, ms); return; }
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.remove('hide');
    clearTimeout(th); th = setTimeout(function () { t.classList.add('hide'); }, ms || 2600);
  }

  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function svg(inner) { return '<svg class="ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>'; }

  var ALIGN_BTNS = [
    ['left', 'Align left', '<path d="M4 4v16"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>'],
    ['hcenter', 'Align horizontal centre', '<path d="M12 4v16"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'],
    ['right', 'Align right', '<path d="M20 4v16"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>'],
    ['top', 'Align top', '<path d="M4 4h16"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>'],
    ['vcenter', 'Align vertical centre', '<path d="M4 12h16"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'],
    ['bottom', 'Align bottom', '<path d="M4 20h16"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>']
  ];
  var DIST_BTNS = [
    ['disth', 'Distribute horizontally', '<path d="M4 4v16M20 4v16"/><rect x="9.5" y="7" width="5" height="10" rx="1"/>'],
    ['distv', 'Distribute vertically', '<path d="M4 4h16M4 20h16"/><rect x="7" y="9.5" width="10" height="5" rx="1"/>']
  ];
  var ANCHORS = [['tl', 'Top left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['ml', 'Middle left'], ['mc', 'Centre'], ['mr', 'Middle right'], ['bl', 'Bottom left'], ['bc', 'Bottom centre'], ['br', 'Bottom right']];

  var cardRecs = [];   /* {id, hosts, el, note} for host greying */
  function card(id, title, bodyEl, hosts, wide, act) {
    /* Always-expanded card: the header is a plain title (no toggle, no chevron), the body is always visible. */
    var c = h('div', 'tcard open' + (wide ? ' wide' : ''));
    c.setAttribute('data-id', id);
    var hd = h('div', 'thead', '<span class="tt">' + title + '</span>'); if (act) hd.appendChild(act);
    var bd = h('div', 'tbody'); bd.appendChild(bodyEl);
    var only = '';
    if (hosts && hosts.length === 1) only = hosts[0] === 'AE' ? 'After Effects only' : 'Premiere only';
    else if (hosts && hosts.length === 0) only = 'Not available in this app';
    var note = h('div', 'tnote hide', only || 'After Effects only'); note.setAttribute('data-note', id);
    bd.appendChild(note);
    c.appendChild(hd); c.appendChild(bd);
    els[id] = c; els[id + 'Note'] = note;
    cardRecs.push({ id: id, hosts: hosts || null, el: c, note: note });
    return c;
  }

  /* AE drops globals between evalScript calls, so tools.jsx is evaluated together with every call (see toolkit ev). */
  function ev(script, cb) {
    if (!API) { cb('ERR|js/toolkit.js is not loaded'); return; }
    API.ev('tools.jsx', script, cb);
  }

  function run(btn, fn, args) {
    if (btn) { btn.classList.add('flash'); setTimeout(function () { btn.classList.remove('flash'); }, 260); }
    ev(fn + '("' + args + '")', function (r) {
      r = String(r || '');
      if (r.indexOf('EvalScript error') === 0 || r === 'undefined' || r === '') { toast('Host not responding', 4500); return; }
      var i = r.indexOf('|'), tag = i < 0 ? r : r.slice(0, i), msg = i < 0 ? r : r.slice(i + 1);
      if (tag === 'OK') toast(msg || 'Done'); else toast(msg || 'Failed', 4500);
      poll();
    });
  }

  /* ---------- Align ---------- */
  function buildAlign() {
    var w = h('div', 'alwrap'), act = h('span', 'tact');
    var tg = h('div', 'tog ttarget');
    var bc = h('button', 'seg', 'Comp'), bs = h('button', 'seg', 'Sel');
    bc.type = bs.type = 'button'; bc.title = 'Align to the composition'; bs.title = 'Align to the selected layers';
    function sync() { bc.classList.toggle('on', S.target === 'comp'); bs.classList.toggle('on', S.target === 'sel'); }
    bc.onclick = function () { S.target = 'comp'; sync(); save(); };
    bs.onclick = function () { if (bs.disabled) return; S.target = 'sel'; sync(); save(); };
    tg.appendChild(bc); tg.appendChild(bs); w.appendChild(tg); els.selSeg = bs; els.syncTarget = sync; sync();
    var row = h('div', 'al6');
    function mk(b, cls) {
      var e = h('button', 'tbtn ' + cls, svg(b[2]));
      e.type = 'button'; e.title = b[1]; e.setAttribute('aria-label', b[1]);
      if (API && API.ui) API.ui.hint(e, b[1]);
      e.onclick = function () { run(e, 'siphonAlign', 'mode=' + b[0] + ';to=' + S.target); };
      return e;
    }
    ALIGN_BTNS.forEach(function (b) { row.appendChild(mk(b, 'al')); });
    w.appendChild(row);
    var row2 = h('div', 'al2'); els.dist = [];
    DIST_BTNS.forEach(function (b) { var e = mk(b, 'dist'); row2.appendChild(e); els.dist.push(e); });
    w.appendChild(row2);
    els.distNote = h('div', 'tnote hide', 'Distribute is not available in Premiere');
    w.appendChild(els.distNote);
    var c = card('align', 'Align', w, ['AE', 'PPRO'], false);
    c.setAttribute('data-need', '1');
    return c;
  }

  /* ---------- Anchor ---------- */
  function buildAnchor() {
    var w = h('div');
    var g = h('div', 'agrid');
    els.anchorBtns = [];
    ANCHORS.forEach(function (a) {
      var e = h('button', 'abtn', '<i></i>');
      e.type = 'button'; e.title = a[1]; e.setAttribute('aria-label', a[1]);
      if (API && API.ui) API.ui.hint(e, 'Anchor: ' + a[1] + ' (the layer stays put)');
      e.onclick = function () { run(e, 'siphonAnchor', 'pos=' + a[0]); };
      g.appendChild(e); els.anchorBtns.push(e);
    });
    w.appendChild(g);
    var c = card('anchor', 'Anchor', w, ['AE']);
    c.setAttribute('data-need', '1');
    return c;
  }

  /* ---------- Grid ---------- */
  function lcg(seed) { var s = (seed >>> 0) || 1; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function ranks(R, C, order, seed) {
    var N = R * C, keys = [], i, r, c, out = [];
    for (i = 0; i < N; i++) {
      r = Math.floor(i / C); c = i % C;
      var k;
      switch (order) {
        case 'reverse': k = N - 1 - i; break;
        case 'columns': k = c * R + r; break;
        case 'rcolumns': k = N - 1 - (c * R + r); break;
        case 'snake': k = r * C + (r % 2 ? C - 1 - c : c); break;
        case 'diagonal': k = (r + c) * 1000 + r; break;
        case 'centerout': k = Math.pow(r - (R - 1) / 2, 2) + Math.pow(c - (C - 1) / 2, 2); break;
        case 'edgesin': k = Math.min(r, c, R - 1 - r, C - 1 - c); break;
        case 'random': k = 0; break;
        default: k = i;
      }
      keys.push(k);
    }
    var idx = [];
    for (i = 0; i < N; i++) idx.push(i);
    if (order === 'spiralin' || order === 'spiralout') {
      var visit = [], t = 0, b = R - 1, l = 0, rr = C - 1, x;
      while (t <= b && l <= rr) {
        for (x = l; x <= rr; x++) visit.push(t * C + x);
        t++;
        for (x = t; x <= b; x++) visit.push(x * C + rr);
        rr--;
        if (t <= b) { for (x = rr; x >= l; x--) visit.push(b * C + x); b--; }
        if (l <= rr) { for (x = b; x >= t; x--) visit.push(x * C + l); l++; }
      }
      if (order === 'spiralout') visit.reverse();
      for (i = 0; i < N; i++) out[visit[i]] = i;
      return out;
    }
    if (order === 'random') {
      var rnd = lcg(seed), j, tmp;
      for (i = N - 1; i > 0; i--) { j = Math.floor(rnd() * (i + 1)); tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp; }
      for (i = 0; i < N; i++) out[idx[i]] = i;
      return out;
    }
    idx.sort(function (a, b2) { return keys[a] - keys[b2] || a - b2; });
    for (i = 0; i < N; i++) out[idx[i]] = i;
    return out;
  }
  function clampInt(v, lo, hi, d) { v = parseInt(v, 10); if (isNaN(v)) v = d; return Math.max(lo, Math.min(hi, v)); }

  function drawPreview() {
    var g = S.grid, R = clampInt(g.rows, 1, 50, 4), C = clampInt(g.cols, 1, 50, 6), gap = clampInt(g.gap, 0, 500, 0);
    var W = 160, H = 90, gx = Math.min(gap * W / 1920, W / (C * 2)), gy = Math.min(gap * W / 1920, H / (R * 2));
    var cw = (W - gx * (C - 1)) / C, ch = (H - gy * (R - 1)) / R;
    var rk = ranks(R, C, g.order, parseInt(g.seed, 10) || 1), N = R * C, s = '', r, c, o;
    if (g.dir === 'out') { for (var q = 0; q < N; q++) rk[q] = N - 1 - rk[q]; }
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      o = 0.16 + 0.84 * (N > 1 ? rk[r * C + c] / (N - 1) : 1);
      s += '<rect x="' + (c * (cw + gx)).toFixed(2) + '" y="' + (r * (ch + gy)).toFixed(2) + '" width="' + cw.toFixed(2) + '" height="' + ch.toFixed(2) + '" rx="1" style="fill:var(--accent);fill-opacity:' + o.toFixed(2) + '"/>';
    }
    els.prev.innerHTML = '<svg viewBox="0 0 160 90" preserveAspectRatio="none" aria-label="Grid preview" style="display:block;width:100%;height:100%">' + s + '</svg>';
  }

  function showSeed() { if (els.seedF) els.seedF.classList.toggle('idle', S.grid.order !== 'random'); }
  function gcard(cls, title) {
    var c = h('div', 'cp-card ' + cls), hd = h('div', 'cp-hd'), t = h('span', 'cp-ht'); t.textContent = title;
    hd.appendChild(t); c.appendChild(hd);
    return { el: c, head: hd };
  }
  /* sizes the 16:9 preview to its card (like Captions) */
  function gridLayout() {
    if (!els.prev || !els.gpv || !els.gleft) return;
    var cw = els.gpv.clientWidth - 18, colH = els.gleft.clientHeight, maxH = Math.max(60, Math.round(colH * 0.38) - 44);
    if (els.gpv.parentNode && els.gpv.parentNode.className.indexOf('dk-body') >= 0) maxH = Math.max(90, els.gpv.clientHeight - 52);   /* docked: the Preview card is the fill panel, the 16:9 preview takes all of it */
    else if (window.innerWidth < 640) maxH = Math.max(60, Math.round((window.innerHeight || 800) * 0.15) - 12);   /* vertical layout: sticky preview */
    if (cw < 40) return;
    var w = Math.max(60, Math.min(cw, maxH * 16 / 9));
    els.prev.style.width = Math.round(w) + 'px'; els.prev.style.height = Math.round(w * 9 / 16) + 'px';
  }

  /* The Grid tab: Preview + Order (chips) on the left, Controls on the right. `body` is #gridBody; it is also the card record that the host code dims. */
  function buildGrid(body) {
    var ui = API.ui, left = h('div', 'cp-left'), right = h('div', 'cp-right'), pc = gcard('g-pv', 'Preview'), oc = gcard('g-or', 'Order'), cc = gcard('g-ctl', 'Grid'), kc = gcard('g-opt', 'Options'), f;
    body.className = 'cpx'; els.gleft = left; els.gpv = pc.el;
    /* preview */
    els.prev = h('div', 'gprev2'); pc.el.appendChild(els.prev); left.appendChild(pc.el);
    /* order chips */
    var og = h('div', 'gx-order'), ochips = {};
    function osync() { var k; for (k in ochips) if (ochips.hasOwnProperty(k)) ochips[k].classList.toggle('sel', k === S.grid.order); }
    ORDERS.forEach(function (o) {
      var b = h('button', 'gx-chip', o[1]); b.type = 'button'; b.title = o[1];
      b.onclick = function () { S.grid.order = o[0]; save(); drawPreview(); showSeed(); osync(); };
      ochips[o[0]] = b; og.appendChild(b);
    });
    oc.el.appendChild(og); left.appendChild(oc.el); osync();
    /* controls */
    var cells = h('div', 'gx-cells');
    function nf(label, key, min, max, step, tip) {
      var n = ui.num(label, min, max, step, clampInt(S.grid[key], min, max, DEF.grid[key]), '', function (v) { S.grid[key] = v; save(); drawPreview(); }, DEF.grid[key]);
      n.row.title = tip + '. ' + n.row.title; cells.appendChild(n.row); return n.row;
    }
    nf('Rows', 'rows', 1, 50, 1, 'Rows of cells'); nf('Columns', 'cols', 1, 50, 1, 'Columns of cells'); nf('Gap', 'gap', 0, 500, 1, 'Gap between cells in px');
    nf('Step', 'step', 0, 120, 1, 'Frames between steps'); nf('Per step', 'per', 1, 2500, 1, 'Cells revealed per step'); els.seedF = nf('Seed', 'seed', 1, 99999, 1, 'Random order seed (Random only)');
    var opts = h('div', 'gx-opts'), dr = h('div', 'gx-dir'), dl = h('span', 'gx-lab'), ds = ui.seg([['in', 'Reveal in'], ['out', 'Reveal out']], S.grid.dir, function (v) { S.grid.dir = v; save(); drawPreview(); }, 'cp-seg');
    dl.textContent = 'Direction'; dr.appendChild(dl); dr.appendChild(ds.el); opts.appendChild(dr);
    var trow = h('div', 'gx-tgs'); opts.appendChild(trow);
    function tog(label, key, span, colorKey) {
      var c = h('div', 'nf cc tg'), col = null;
      c.tabIndex = 0; c.setAttribute('role', 'switch'); c.appendChild(h('i', 'cc-dot'));
      var l = h('span', 'nf-l'); l.textContent = label; c.appendChild(l);
      function paint() { var on = key === 'trim' ? S.grid.trim !== false : !!S.grid[key]; c.classList.toggle('on', on); c.setAttribute('aria-checked', on ? 'true' : 'false'); if (col) col.disabled = !on; }
      if (colorKey) {
        col = h('input', 'cp-col'); col.type = 'color'; col.value = S.grid[colorKey] || '#ffffff'; col.title = 'Flash colour';
        col.oninput = col.onchange = function () { S.grid[colorKey] = col.value; save(); };
        col.onclick = function (e) { e.stopPropagation(); }; col.onpointerdown = function (e) { e.stopPropagation(); };
        c.appendChild(col);
      }
      function flip() { S.grid[key] = key === 'trim' ? !(S.grid.trim !== false) : !S.grid[key]; save(); paint(); }
      c.onclick = flip; c.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
      paint(); trow.appendChild(c);
    }
    tog('Fill colour', 'flash', false, 'color'); tog('Trim', 'trim', true);
    cc.el.appendChild(cells); kc.el.appendChild(opts);

    var note = h('div', 'tnote hide', 'After Effects only'); note.setAttribute('data-note', 'grid'); kc.el.appendChild(note);
    els.gstatus = h('div', 'tstatus', 'Connecting...'); kc.el.appendChild(els.gstatus);
    var arow = h('div', 'cp-arow'), go = h('button', 'primary cp-add', 'Build grid'); go.type = 'button'; els.go = go;
    go.onclick = function () {
      var g = S.grid, color = String(g.color || '#ffffff').replace('#', '');
      if (!/^[0-9a-fA-F]{6}$/.test(color)) color = 'ffffff';
      run(go, 'siphonGrid',
        'rows=' + clampInt(g.rows, 1, 50, 4) + ';cols=' + clampInt(g.cols, 1, 50, 6) + ';gap=' + clampInt(g.gap, 0, 500, 0) +
        ';order=' + g.order + ';step=' + clampInt(g.step, 0, 120, 2) + ';per=' + clampInt(g.per, 1, 2500, 1) +
        ';dir=' + g.dir + ';flash=' + (g.flash ? 1 : 0) + ';color=' + color + ';seed=' + (parseInt(g.seed, 10) || 1) + ';trim=' + (g.trim === false ? 0 : 1) + ';divider=0');
    };
    arow.appendChild(go); kc.el.appendChild(arow); right.appendChild(cc.el); right.appendChild(kc.el);
    body.appendChild(left); body.appendChild(right);
    body.setAttribute('data-id', 'grid');
    els.grid = body; els.gridNote = note;
    cardRecs.push({ id: 'grid', hosts: ['AE'], el: body, note: note });
    showSeed(); gridLayout(); drawPreview();
    window.addEventListener('resize', function () { gridLayout(); });
    if (window.ResizeObserver) { try { var gro = new ResizeObserver(function () { gridLayout(); }); gro.observe(body); gro.observe(pc.el); } catch (e) {} }
    setTimeout(gridLayout, 0);
    try { if (window.SiphonDock) window.SiphonDock.mount(body, 'grid', { fill: 'g-pv', spec: { d: 'h', c: [{ d: 'v', c: ['g-pv', 'g-or'], r: [1, 0] }, { d: 'v', c: ['g-ctl', 'g-opt'], r: [0, 1] }], r: [1, 1] }, narrowSpec: { d: 'v', c: ['g-pv', 'g-or', 'g-ctl', 'g-opt'], r: [1, 1, 1, 1] } }); } catch (e) { }
    return body;
  }


  /* ---------- status + host state ---------- */
  function setDisabled(rec, off) {
    var c = rec.el;
    c.classList.toggle('off', off);
    var bs = c.querySelectorAll('button:not(.thead), input, select, textarea');
    for (var i = 0; i < bs.length; i++) bs[i].disabled = off;
    rec.note.classList.toggle('hide', !off);
  }
  function applyHost(app) {
    var ppro = app === 'PPRO', i, rec, off;
    hostApp = app;
    if (TK && TK.setHost) TK.setHost(app);
    fit();
    for (i = 0; i < cardRecs.length; i++) {
      rec = cardRecs[i];
      off = !!(rec.hosts && rec.hosts.indexOf(app) < 0);
      setDisabled(rec, off);
    }
    if (els.grid && !(els.grid.classList.contains('off'))) { var gcol = els.grid.querySelector('.cp-col'); if (gcol) gcol.disabled = !S.grid.flash; }
    if (els.dist) {
      for (i = 0; i < els.dist.length; i++) els.dist[i].disabled = ppro;
      els.distNote.classList.toggle('hide', !ppro);
      els.selSeg.disabled = ppro;
      if (ppro && S.target === 'sel') { S.target = 'comp'; els.syncTarget(); }
    }
  }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  var baseTxt = 'Connecting...', baseCls = '', msgUntil = 0, msgTimer = null, hintTxt = null;
  function paintStatus() {
    var txt, cls, k, ks = ['status', 'gstatus'], i;
    if (Date.now() < msgUntil) { txt = msgTxt; cls = msgCls; } else if (hintTxt) { txt = hintTxt; cls = ''; } else { txt = baseTxt; cls = baseCls; }
    if (/^Host returned/.test(String(txt))) txt = 'No answer from the host app. Open a comp and try again.';   /* never show the raw debug text */
    var isBase = !(Date.now() < msgUntil) && !hintTxt;
    for (i = 0; i < ks.length; i++) { k = els[ks[i]]; if (k) { k.textContent = txt; k.title = isBase ? (baseTip || txt) : txt; k.style.display = txt ? '' : 'none'; k.className = 'tstatus' + (cls ? ' ' + cls : '') + (isBase && baseTip ? ' tname' : ''); } }
  }
  var msgTxt = '', msgCls = '';
  var baseTip = '';
  function status(txt, cls, tip) { baseTxt = txt; baseCls = cls || ''; baseTip = tip || ''; paintStatus(); }
  /* every toast is shown in the status bar (red for 4 s on errors), never as a floating box that moves cards */
  function sink(msg, ms) {
    if (!active) return false;
    msgTxt = String(msg == null ? '' : msg); msgCls = (ms && ms >= 4000) ? 'bad' : 'ok';
    msgUntil = Date.now() + (msgCls === 'bad' ? 4000 : 2200);
    clearTimeout(msgTimer); msgTimer = setTimeout(paintStatus, (msgCls === 'bad' ? 4000 : 2200) + 30);
    paintStatus(); return true;
  }
  if (TK && TK.setSink) { TK.setSink(sink); TK.setHintSink(function (t) { hintTxt = t; paintStatus(); }); }

  /* cards that need a selection dim (still usable) while nothing is selected */
  function dimIdle(n) {
    var i, rec, need;
    for (i = 0; i < cardRecs.length; i++) {
      rec = cardRecs[i];
      need = rec.el.getAttribute('data-need');
      if (need) rec.el.classList.toggle('idle', n === 0 || (n > 0 && n < parseInt(need, 10)));
    }
  }
  function poll() {
    if (!active || busy) return;
    busy = true;
    ev('siphonToolsInfo()', function (r) {
      busy = false;
      r = String(r || '');
      if (r.indexOf('OK|') !== 0) {
        if (!hintShown || !els.status || els.status.className.indexOf('bad') < 0) { status(r.indexOf('ERR|') === 0 ? r.slice(4) : '', 'bad'); }
        hintShown = true; return;
      }
      hintShown = false;
      var m = {}, parts = r.slice(3).split(';'), i, kv;
      for (i = 0; i < parts.length; i++) { kv = parts[i].indexOf('='); if (kv > 0) m[parts[i].slice(0, kv)] = parts[i].slice(kv + 1); }
      var n = parseInt(m.sel, 10) || 0;
      /* just the comp / sequence name, faded; the full line is the tooltip */
      if (m.app === 'PPRO') {
        status(m.seq || 'No sequence open', '', 'Premiere \u00b7 sequence \'' + (m.seq || '-') + '\' \u00b7 ' + plural(n, 'clip', 'clips') + ' selected');
      } else {
        status(m.comp || 'No comp open', '', 'After Effects \u00b7 comp \'' + (m.comp || '-') + '\' \u00b7 ' + plural(n, 'layer', 'layers') + ' selected');
      }
      if (m.app !== hostApp) applyHost(m.app === 'PPRO' ? 'PPRO' : 'AE');
      dimIdle(m.app === 'PPRO' ? -1 : n);
    });
  }

  var built = false, gbuilt = false;
  function build() {
    if (built) return; built = true;
    var body = $('toolsBody');
    els.status = h('div', 'tstatus', 'Connecting...');
    var strow = h('div', 'tstrow'); strow.appendChild(els.status); body.appendChild(strow);   /* layout reset lives in the header Layout button */
    var cards = h('div', 'tcards');
    /* Align, Anchor and Comp live in the layer wheel now (buildAlign/buildAnchor and tool-comp.js stay for reuse, no cards here) */
    var defs = TK ? TK.list() : [], i;
    for (i = 0; i < defs.length; i++) {
      if (defs[i].id === 'comp') continue;
      (function (def) {
        var bd = h('div'), act = h('span', 'tact');
        if (API) API.head = act;
        try { def.build(bd, API); } catch (e) { bd.appendChild(h('div', 'tnote', 'Failed to load: ' + String(e && e.message || e))); }
        if (API) API.head = null;
        var c = card(def.id, def.title || def.id, bd, def.hosts || ['AE', 'PPRO'], !!def.wide, act);
        if (def.id === 'carousel') c.setAttribute('data-need', '2');
        if (def.id === 'proximity') c.setAttribute('data-need', '1');
      })(defs[i]);
    }
    /* Tools tab layout (see css/tools.css): 3 columns wide, 2 columns medium; Premiere hides the AE-only cards. */
    var C1 = h('div', 'tcol1'), C2 = h('div', 'tcol2'), C3 = h('div', 'tcol3');
    cards.className = 'tcards tgrid'; cards.appendChild(C1); cards.appendChild(C2); cards.appendChild(C3);
    els.cols = [C1, C2, C3]; els.cardsBox = cards;
    $('tools').classList.add('fit');
    body.appendChild(cards);
    if (window.SiphonDock) {
      /* docking (js/dock.js): every card is a panel that can be split, stacked and resized like After Effects panels; host-only cards drop out of the layout */
      var recs = [];
      for (i = 0; i < cardRecs.length; i++) if (cardRecs[i].id !== 'grid') recs.push({ id: cardRecs[i].id, el: cardRecs[i].el, title: (cardRecs[i].el.querySelector('.tt') || {}).textContent || cardRecs[i].id });
      cards.style.display = 'none';
      els.dockBox = h('div', 'tdock tgrid'); body.appendChild(els.dockBox);
      syncGone();
      try {
        els.dk = window.SiphonDock.mount(els.dockBox, 'tools', {
          cards: recs,
          hidden: function (id) { var j; for (j = 0; j < cardRecs.length; j++) if (cardRecs[j].id === id) return cardRecs[j].el.classList.contains('gone'); return false; },
          content: true, oneCol: 440,
          oneSpec: { d: 'v', r: [1, 0, 0, 0, 0, 0], c: ['graph', 'bounce', 'silence', 'carousel', 'proximity', 'compsaver'] },
          narrowSpec: { d: 'h', r: [1, 1], c: [{ d: 'v', r: [1, 0, 0], c: ['graph', 'bounce', 'silence'] }, { d: 'v', r: [0, 0, 0], c: ['carousel', 'proximity', 'compsaver'] }] },
          spec: { d: 'h', r: [1, 1, 1], c: [{ d: 'v', r: [1, 0], c: ['graph', 'bounce'] }, { d: 'v', r: [0, 1], c: ['carousel', 'proximity'] }, { d: 'v', r: [0, 1], c: ['silence', 'compsaver'] }] }
        });
      } catch (e) { els.dk = null; cards.style.display = ''; els.dockBox.parentNode.removeChild(els.dockBox); }
    }
    if (!els.dk) for (i = 0; i < cardRecs.length; i++) { if (cardRecs[i].id !== 'grid') { dragSetup(cardRecs[i].el); gripSetup(cardRecs[i].el, cardRecs[i].id); } }
    fit();
    window.addEventListener('resize', fit);
    if (window.ResizeObserver) { try { new ResizeObserver(fit).observe(body); } catch (e) {} }
    if (hostApp) applyHost(hostApp);
  }
  /* Fit-to-panel: lay the grid out at a virtual size (panel / s), pick the largest scale s whose natural column heights fit, then scale it. Controls keep their sizes relative to each other, nothing clips. */
  var fitRaf = 0, SCALES = [1, 0.94, 0.9, 0.85];   /* floor 0.85: text never renders below ~11px, anything that still does not fit is clipped */
  function fit() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(function () {
      fitRaf = 0; doFit();
    });
  }
  /* host-only cards get .gone (hidden); with the dock they also leave the layout */
  function syncGone() {
    for (var i = 0; i < cardRecs.length; i++) { var rec = cardRecs[i]; rec.el.classList.toggle('gone', !!(rec.hosts && rec.hosts.indexOf(hostApp) < 0 && rec.id !== 'grid' && hostApp)); }
  }
  function doFit() {
    if (els.dk) { syncGone(); els.dk.refresh(); return; }
    var g = els.cardsBox, body = $('toolsBody');
    if (!g || !body || !body.offsetParent) return;
    var availW = body.clientWidth, availH = body.clientHeight - (els.status ? els.status.offsetHeight + 14 : 0), i, s = SCALES[SCALES.length - 1], k, nat, cols = els.cols;
    if (availW < 50 || availH < 50) return;
    g.style.transform = 'none'; g.style.flex = 'none'; g.style.alignItems = 'start';
    for (i = 0; i < SCALES.length; i++) {
      g.style.width = (availW / SCALES[i]) + 'px'; g.style.height = 'auto';
      layout(availW / SCALES[i]);
      nat = 0;
      for (k = 0; k < cols.length; k++) nat = Math.max(nat, cols[k].offsetHeight);
      if (nat <= availH / SCALES[i] + 0.5 || i === SCALES.length - 1) { s = SCALES[i]; break; }
    }
    /* does not fit even at the smallest scale: keep controls full size and let the tab scroll vertically instead of hiding them */
    var overflow = false;   /* no scrolling: what does not fit is clipped (primary actions live in the card headers) */
    g.style.alignItems = ''; g.style.width = (availW / s) + 'px'; g.style.height = ((overflow ? nat : availH / s)) + 'px';
    $('tools').classList.toggle('scrolly', overflow);
    g.style.transformOrigin = '0 0'; g.style.transform = s < 1 ? 'scale(' + s + ')' : 'none';
    els.scale = s;
    placeHandles();
    try { window.dispatchEvent(new Event('siphon-tools-fit')); } catch (e) {}
  }

  /* ---------- user layout: drag cards by their header, resize by the bottom grip / column splitters, saved per panel mode ---------- */
  function Lay() { var m = els.mode || 'w', lay = S.layout || (S.layout = {}); return lay[m] || (lay[m] = { o: null, h: {}, cw: null }); }
  function growMark() {
    var cc, ch, g, vis, q;
    for (cc = 0; cc < 3; cc++) {
      ch = els.cols[cc].children; g = null; vis = null;
      for (q = 0; q < ch.length; q++) {
        ch[q].classList.remove('grow');
        if (ch[q].classList.contains('tcard') && !ch[q].classList.contains('gone')) { vis = ch[q]; if (ch[q].getAttribute('data-id') === 'graph') g = ch[q]; }
      }
      if (g || vis) (g || vis).classList.add('grow');
    }
  }
  function applyLayout() {
    var l = Lay(), c, k, el, list, i, rec;
    if (l.o) {
      for (c = 0; c < 3; c++) {
        list = l.o['c' + c]; if (!list) continue;
        for (k = 0; k < list.length; k++) { el = list[k] === 'pair' ? els.pair : els[list[k]]; if (el && el.classList && (el === els.pair || el.classList.contains('tcard'))) els.cols[c].appendChild(el); }
      }
      list = l.o.pair;
      if (list) for (k = 0; k < list.length; k++) { el = els[list[k]]; if (el && el.classList && el.classList.contains('tcard')) els.pair.appendChild(el); }
    }
    for (i = 0; i < cardRecs.length; i++) {
      rec = cardRecs[i];
      if (l.h && l.h[rec.id]) { rec.el.style.flex = 'none'; rec.el.style.height = l.h[rec.id] + 'px'; } else { rec.el.style.flex = ''; rec.el.style.height = ''; }
    }
    if (els.cardsBox) els.cardsBox.style.gridTemplateColumns = (l.cw && l.cw.length) ? l.cw.map(function (w) { return w + 'fr'; }).join(' ') : '';
    growMark();
  }
  function saveOrder() {
    var o = { pair: [] }, c, k, ch, id;
    for (c = 0; c < 3; c++) {
      o['c' + c] = []; ch = els.cols[c].children;
      for (k = 0; k < ch.length; k++) { id = ch[k] === els.pair ? 'pair' : ch[k].getAttribute('data-id'); if (id) o['c' + c].push(id); }
    }
    for (k = 0; k < els.pair.children.length; k++) { id = els.pair.children[k].getAttribute('data-id'); if (id) o.pair.push(id); }
    Lay().o = o; save();
  }
  function resetLayout() { if (els.dk) { els.dk.reset(); toast('Layout reset'); return; } S.layout = {}; save(); els.mode = null; var i; for (i = 0; i < cardRecs.length; i++) { cardRecs[i].el.style.flex = ''; cardRecs[i].el.style.height = ''; } if (els.cardsBox) els.cardsBox.style.gridTemplateColumns = ''; fit(); toast('Layout reset'); }
  function dragSetup(card) {
    var hd = card.querySelector('.thead'); if (!hd) return;
    hd.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || (ev.target.closest && ev.target.closest('.tact'))) return;
      var sx = ev.clientX, sy = ev.clientY, sc = els.scale || 1, on = false, ph = h('div', 'dropph');
      try { hd.setPointerCapture(ev.pointerId); } catch (e) {}
      function find(x, y) {
        var cs = [els.pair].concat(els.cols), i, r, best = null, bd = 1e9, d;
        for (i = 0; i < cs.length; i++) {
          if (!cs[i].offsetParent) continue;
          r = cs[i].getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return cs[i];
          d = Math.abs((r.left + r.right) / 2 - x); if (i > 0 && d < bd) { bd = d; best = cs[i]; }
        }
        return best;
      }
      function mv(e) {
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (!on) { if (Math.abs(dx) + Math.abs(dy) < 6) return; on = true; card.classList.add('dragging'); document.body.classList.add('tl-dragging'); }
        card.style.transform = 'translate(' + (dx / sc) + 'px,' + (dy / sc) + 'px)';
        var cont = find(e.clientX, e.clientY); if (!cont) return;
        var horiz = cont === els.pair, kids = [], k, ref = null, r;
        for (k = 0; k < cont.children.length; k++) { var c2 = cont.children[k]; if (c2 !== card && c2 !== ph && !c2.classList.contains('gone')) kids.push(c2); }
        for (k = 0; k < kids.length; k++) {
          r = kids[k].getBoundingClientRect();
          if (horiz ? (e.clientX < (r.left + r.right) / 2) : (e.clientY < (r.top + r.bottom) / 2)) { ref = kids[k]; break; }
        }
        if (ref) { if (ph.nextSibling !== ref || ph.parentNode !== cont) cont.insertBefore(ph, ref); } else if (ph.parentNode !== cont || ph.nextSibling) cont.appendChild(ph);
      }
      function up() {
        hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
        card.classList.remove('dragging'); document.body.classList.remove('tl-dragging'); card.style.transform = '';
        if (on && ph.parentNode) { ph.parentNode.insertBefore(card, ph); }
        if (ph.parentNode) ph.parentNode.removeChild(ph);
        if (on) { growMark(); saveOrder(); fit(); }
      }
      hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
    });
  }
  function gripSetup(card, id) {
    var g = h('div', 'rz'); g.title = 'Drag to resize (double-click resets)'; card.appendChild(g);
    g.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      try { g.setPointerCapture(ev.pointerId); } catch (e) {}
      var sy = ev.clientY, sc = els.scale || 1, h0 = card.offsetHeight;
      function mv(e) {
        var nh = Math.max(70, Math.round(h0 + (e.clientY - sy) / sc)), l = Lay();
        l.h[id] = nh; card.style.flex = 'none'; card.style.height = nh + 'px'; placeHandles();
      }
      function up() { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); save(); fit(); }
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    g.addEventListener('dblclick', function () { var l = Lay(); delete l.h[id]; card.style.flex = ''; card.style.height = ''; save(); fit(); });
  }
  /* column splitters (drag left/right) */
  function placeHandles() {
    var g = els.cardsBox, n = els.mode === 'w' ? 3 : 2, i, hnd, c;
    if (!g) return;
    if (!els.rzc) { els.rzc = []; for (i = 0; i < 2; i++) (function (ix) {
      var x = h('div', 'rzc'); x.title = 'Drag to resize columns (double-click resets)'; g.appendChild(x); els.rzc.push(x);
      x.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        try { x.setPointerCapture(ev.pointerId); } catch (e) {}
        var sx = ev.clientX, sc = els.scale || 1, nn = els.mode === 'w' ? 3 : 2, w0 = [], k;
        for (k = 0; k < nn; k++) w0.push(els.cols[k].offsetWidth);
        function mv(e) {
          var d = (e.clientX - sx) / sc, w = w0.slice(), a = Math.max(110, w0[ix] + d), b = Math.max(110, w0[ix + 1] - (a - w0[ix]));
          a = w0[ix] + w0[ix + 1] - b; w[ix] = Math.round(a); w[ix + 1] = Math.round(b);
          Lay().cw = w; g.style.gridTemplateColumns = w.map(function (v) { return v + 'fr'; }).join(' '); placeHandles();
        }
        function up() { x.removeEventListener('pointermove', mv); x.removeEventListener('pointerup', up); x.removeEventListener('pointercancel', up); save(); fit(); }
        x.addEventListener('pointermove', mv); x.addEventListener('pointerup', up); x.addEventListener('pointercancel', up);
      });
      x.addEventListener('dblclick', function () { Lay().cw = null; g.style.gridTemplateColumns = ''; save(); fit(); });
    })(i); }
    for (i = 0; i < 2; i++) {
      hnd = els.rzc[i]; c = els.cols[i];
      if (i >= n - 1) { hnd.style.display = 'none'; continue; }
      hnd.style.display = ''; hnd.style.left = (c.offsetLeft + c.offsetWidth + 5 - 6) + 'px';
    }
  }
  /* which cards live in which column for the current panel width / host */
  function layout(vw) {
    if (!els.cols) return;
    var ppro = hostApp === 'PPRO', w = vw || window.innerWidth || document.documentElement.clientWidth, mode = ppro ? 'p' : (w >= 720 ? 'w' : 'm');
    if (els.mode !== mode) {
      els.mode = mode;
      if (!els.pair) { els.pair = h('div', 'tpair'); els.pair.appendChild(els.align); els.pair.appendChild(els.anchor); }
      var plan = mode === 'w' ? [['graph'], ['pair', 'bounce'], ['carousel', 'proximity']]
        : mode === 'm' ? [['graph', 'pair'], ['bounce', 'carousel', 'proximity'], []]
        : [['graph'], ['pair'], []];
      var c, k, id, seen = { align: 1, anchor: 1 };
      for (c = 0; c < 3; c++) for (k = 0; k < plan[c].length; k++) { id = plan[c][k]; seen[id] = 1; if (els[id]) els.cols[c].appendChild(els[id]); }
      for (id in els) if (els[id] && els[id].getAttribute && els[id].classList.contains('tcard') && !seen[id] && els[id].getAttribute('data-id') !== 'grid' && els[id].parentNode !== els.cols[0]) { if (id !== 'grid') els.cols[1].appendChild(els[id]); }
      applyLayout();
    }
    els.cardsBox.className = 'tcards tgrid m-' + mode;
    for (var i = 0; i < cardRecs.length; i++) { var rec = cardRecs[i]; rec.el.classList.toggle('gone', !!(rec.hosts && rec.hosts.indexOf(hostApp) < 0 && rec.id !== 'grid' && hostApp)); }
    growMark();
  }
  function buildGridTab() {
    if (gbuilt) return; gbuilt = true;
    buildGrid($('gridBody'));
    if (els.status) els.gstatus.textContent = els.status.textContent;
    if (hostApp) applyHost(hostApp);
    gridLayout();
  }
  /* Tool modules register from scripts loaded after this one, so build only once the page has fully loaded. */
  function whenReady(fn) {
    if (document.readyState === 'complete') fn();
    else window.addEventListener('load', fn);
  }

  /* ---------- Download tab as dockable panels: Search + Results (js/dock.js) ---------- */
  function mountDownload() {
    var sr = document.querySelector('.searchrow'), rs = $('results'), root, c1, c2;
    if (!window.SiphonDock || !sr || !rs || $('dlDock')) return;
    function mk(cls, title, el) { var c = h('div', 'cp-card ' + cls), hd = h('div', 'cp-hd'), t = h('span', 'cp-ht'); t.textContent = title; hd.appendChild(t); c.appendChild(hd); c.appendChild(el); return c; }
    try {
      root = h('div', 'dldock'); root.id = 'dlDock'; rs.parentNode.insertBefore(root, rs);
      c1 = mk('dl-search', 'Search', sr); c2 = mk('dl-results', 'Results', rs);
      window.SiphonDock.mount(root, 'download', { cards: [{ id: 'dl-search', el: c1, title: 'Search' }, { id: 'dl-results', el: c2, title: 'Results' }], spec: { d: 'v', r: [0.2, 0.8], c: ['dl-search', 'dl-results'] } });
    } catch (e) { }
  }

  /* ---------- mode switching ---------- */
  /* Modes: 'dl' (Download), 'tools', 'grid', 'tr' (Captions, js/captions.js; its Advanced view is js/transcribe.js, see sub()). Other scripts use window.SiphonModes
     (get / set / sub / onChange) instead of touching this switch. */
  var mode = 'dl', modeListeners = [], trSub = 'cap';   /* 'tr' has two views: 'cap' (Captions, js/captions.js) and 'adv' (Advanced = the Vaani tab, js/transcribe.js) */
  var assetsMounted = false;
  var MODE_BTN = { dl: 'mDl', tools: 'mTools', grid: 'mGrid', tr: 'mTr', text: 'mText', assets: 'mAssets' };
  var textMounted = false;
  function setMode(m) {
    if (!MODE_BTN[m]) m = 'dl';
    var tools = m === 'tools', grid = m === 'grid', other = m !== 'dl';
    var k;
    for (k in MODE_BTN) if ($(MODE_BTN[k])) $(MODE_BTN[k]).classList.toggle('on', k === m);
    var hold = [document.querySelector('.searchrow'), $('results'), $('images'), $('player'), $('dlDock')], i;
    for (i = 0; i < hold.length; i++) if (hold[i]) hold[i].classList.toggle(HOLD, other);
    $('tools').classList.toggle('hide', !tools);
    if ($('grid')) $('grid').classList.toggle('hide', !grid);
    if ($('transcribe')) $('transcribe').classList.toggle('hide', m !== 'tr' || trSub !== 'adv');
    if ($('captions')) $('captions').classList.toggle('hide', m !== 'tr' || trSub !== 'cap');
    if ($('text')) $('text').classList.toggle('hide', m !== 'text');
    if ($('assets')) $('assets').classList.toggle('hide', m !== 'assets');
    if (m === 'assets' && !assetsMounted && window.SiphonAssetsTab && typeof window.SiphonAssetsTab.mount === 'function') { assetsMounted = true; try { window.SiphonAssetsTab.mount($('assetsBody')); } catch (e) { assetsMounted = false; } }
    if (m === 'text' && !textMounted && window.SiphonTextTab && typeof window.SiphonTextTab.mount === 'function') { textMounted = true; try { window.SiphonTextTab.mount($('textBody')); } catch (e) { textMounted = false; } }
    try { localStorage.setItem(KEY_MODE, m); } catch (e) {}
    active = tools || grid;
    clearInterval(timer); timer = null;
    if (active) {
      whenReady(function () {
        if (!active) return;
        if (tools) build(); else buildGridTab();
        poll();
        if (!timer) timer = setInterval(poll, 2000);
      });
    }
    mode = m;
    for (i = 0; i < modeListeners.length; i++) { try { modeListeners[i](m); } catch (e) {} }
  }
  window.SiphonModes = {
    get: function () { return mode; },
    set: setMode,
    sub: function (v) { if (v) { trSub = v === 'adv' ? 'adv' : 'cap'; setMode(mode); } return trSub; },
    onChange: function (fn) { if (typeof fn === 'function') modeListeners.push(fn); }
  };

  $('mDl').onclick = function () { setMode('dl'); };
  $('mTools').onclick = function () { setMode('tools'); };
  mountDownload();
  if ($('mGrid')) $('mGrid').onclick = function () { setMode('grid'); };
  if ($('mTr')) $('mTr').onclick = function () { setMode('tr'); };
  if ($('mText')) $('mText').onclick = function () { setMode('text'); };
  if ($('mAssets')) $('mAssets').onclick = function () { setMode('assets'); };
  var saved = ''; try { saved = localStorage.getItem(KEY_MODE) || ''; } catch (e) {}
  if (saved === 'tools' || saved === 'grid' || saved === 'tr' || saved === 'text' || saved === 'assets') {
    setMode(saved);
    /* tab modules (text, assets) load after this script: once every script is in, mount a restored tab that was skipped */
    if ((saved === 'text' && !textMounted) || (saved === 'assets' && !assetsMounted)) window.addEventListener('load', function () { if (mode === saved) setMode(saved); });
  }
})();
