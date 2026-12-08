/* Siphon docking: After Effects style panels for a tab (Captions, Text, Grid ...).
   SiphonDock.mount(root, key): root is the tab body (class cpx) that holds .cp-left / .cp-right columns of .cp-card cards.
   The cards become dockable panels:
     - drag a card by its header (not its buttons) and drop it on the left / right / top / bottom edge of any panel to split there,
       on the middle of a panel to stack it as a tab, or on the outer edge of the tab to span the whole tab
     - drag the dividers to resize (double-click a divider to even out the two panels)
     - double-click a panel title to reset the whole layout
   The layout (a tree of splits) is saved per tab in localStorage siphon.dock2.<key>.
   Sizing: in a vertical split a child with weight 0 is AUTO (sized to its content, no inner scroll box); at most one sibling (the FILL panel, weight > 0) takes the rest of the height.
   In a narrow panel (<640px) a spec with only positive weights is converted to auto sizing: the fill panel is opts.fill, else a card with data-dock="fill", else the per-tab default (FILL below), else the heaviest / last child.
   The Layout button is ONE global button in the main header (click = Reset, hold = menu), acting on the dock that is visible.
   Works at every width. A panel narrower than 640px gets its own default (tall stack) and its own saved layout (key ends in .n); controls get denser per panel width (.dk-w2 / .dk-w1, css/vertical.css).
   Old CEP Chromium: no :has, no container queries, no color-mix. */
(function () {
  if (window.SiphonDock) return;
  var NARROW = 640, MINPX = 64, EDGE = 14, DIV = 6, docks = [], FILL = { download: 'dl-results', tools: 'graph', grid: 'none', captions: 'cp-ctl', text: 'ta-ctl', assets: 'as-lib' };

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
  function cid(card) { var a = (card.className || '').split(/\s+/), i; for (i = 0; i < a.length; i++) if (a[i] && a[i] !== 'cp-card' && a[i].indexOf('dk-') !== 0) return a[i]; return ''; }
  function leaf(ids) { return { k: 'leaf', p: ids, a: 0 }; }
  function split(d, c, r) { return { k: 'split', d: d, c: c, r: r }; }
  function norm(r) { var s = 0, i; for (i = 0; i < r.length; i++) s += r[i]; if (!(s > 0)) s = 1; return r.map(function (v) { return v / s; }); }

  /* ---- tree helpers ---- */
  function leaves(n, out) { out = out || []; if (n.k === 'leaf') out.push(n); else for (var i = 0; i < n.c.length; i++) leaves(n.c[i], out); return out; }
  function findLeaf(n, id) { var ls = leaves(n), i; for (i = 0; i < ls.length; i++) if (ls[i].p.indexOf(id) >= 0) return ls[i]; return null; }
  function parentOf(n, t) { var i, r; if (n.k !== 'split') return null; for (i = 0; i < n.c.length; i++) { if (n.c[i] === t) return n; r = parentOf(n.c[i], t); if (r) return r; } return null; }
  /* removes empty leaves, collapses single-child splits, merges splits of the same direction */
  function clean(n) {
    var i, c, kids = [], rs = [], j, sub;
    if (n.k === 'leaf') return n.p.length ? n : null;
    for (i = 0; i < n.c.length; i++) {
      c = clean(n.c[i]); if (!c) continue;
      if (c.k === 'split' && c.d === n.d) { for (j = 0; j < c.c.length; j++) { kids.push(c.c[j]); rs.push(n.r[i] * c.r[j]); } }
      else { kids.push(c); rs.push(n.r[i]); }
    }
    if (!kids.length) return null;
    if (kids.length === 1) return kids[0];
    n.c = kids; n.r = norm(rs); return n;
  }
  function valid(n, ids) {
    var ls = leaves(n), seen = {}, i, k, cnt = 0, bad = false;
    (function chk(x) { if (x.k === 'split') { if (!x.c || !x.r || x.c.length !== x.r.length || x.c.length < 2) bad = true; else for (var q = 0; q < x.r.length; q++) { if (!(x.r[q] >= 0)) bad = true; chk(x.c[q]); } } else if (!x.p || !x.p.length) bad = true; })(n);
    if (bad) return false;
    for (i = 0; i < ls.length; i++) for (k = 0; k < ls[i].p.length; k++) { if (seen[ls[i].p[k]] || ids.indexOf(ls[i].p[k]) < 0) return false; seen[ls[i].p[k]] = 1; cnt++; }
    return cnt === ids.length;
  }
  function hasZero(n) { return n.k === 'split' && (n.r.indexOf(0) >= 0 || n.c.some(hasZero)); }
  function has(n, id) { return leaves(n).some(function (l) { return l.p.indexOf(id) >= 0; }); }
  /* narrow / legacy ratio layouts -> content-sized: in each vertical split one child fills (the one holding fillId, else the heaviest, ties -> last), the others get weight 0 (auto). mode 'auto' = everything sized to content. */
  function autoize(n, fillId, mode) {
    var i, f = -1, best = -1;
    if (n.k === 'leaf') return;
    if (n.d === 'v') {
      if (mode !== 'auto') {
        for (i = 0; i < n.c.length; i++) if (fillId && has(n.c[i], fillId)) f = i;
        if (f < 0) for (i = 0; i < n.c.length; i++) if (n.r[i] >= best) { best = n.r[i]; f = i; }
      }
      for (i = 0; i < n.c.length; i++) { if (i !== f) n.r[i] = 0; else if (!(n.r[i] > 0)) n.r[i] = 1; autoize(n.c[i], fillId, i === f ? 'fill' : 'auto'); }
    } else for (i = 0; i < n.c.length; i++) autoize(n.c[i], fillId, mode);
  }
  /* opts.content (Tools tab): every panel is sized to its content, only the fill panel (fillId) grows; the tab scrolls as one page if it is taller than the panel */
  function contentize(n, fillId) {
    var i;
    if (n.k === 'leaf') return;
    if (n.d === 'v') for (i = 0; i < n.c.length; i++) n.r[i] = (fillId && has(n.c[i], fillId)) ? 1 : 0;
    for (i = 0; i < n.c.length; i++) contentize(n.c[i], fillId);
  }
  function clone(n) { return JSON.parse(JSON.stringify(n, function (k, v) { return k.charAt(0) === '_' ? undefined : v; })); }

  /* opts (all optional): cards [{id, el, title}] instead of discovering .cp-left/.cp-right; spec = default layout (id | {d:'h'|'v', c:[spec], r:[weights]} | {tabs:[ids]});
     hidden(id) = true for panels that must not show now (for example host-only tools): they are left out of the layout, each set of visible panels saves its own layout; call dock.refresh() when that changes. */
  function mount(root, key, opts) {
    opts = opts || {};
    var i, cards = {}, allIds = [], ids = [], cols, colTrees = [], tree, narrow = null, dock, rafSz = 0, hostEl = null, lsKey = '', isN = false;
    for (i = 0; i < docks.length; i++) if (docks[i].root === root) { docks[i].render(true); return docks[i]; }
    if (opts.cards) {
      opts.cards.forEach(function (c) { cards[c.id] = { id: c.id, el: c.el, title: c.title || c.id, pv: false }; allIds.push(c.id); });
    }
    cols = opts.cards ? [] : [root.querySelector('.cp-left'), root.querySelector('.cp-right')];
    cols.forEach(function (col) {
      var cs = [];
      if (!col) return;
      [].slice.call(col.children).forEach(function (ch) {
        if (!ch.classList.contains('cp-card')) return;
        var id = cid(ch), t = ch.querySelector('.cp-ht');
        cards[id] = { id: id, el: ch, title: t ? t.textContent : id, pv: /(^|\s)(cp-pv|ta-pv|g-pv)(\s|$)/.test(ch.className) };
        allIds.push(id); cs.push(id);
      });
      if (cs.length) colTrees.push(cs);
    });
    if (!allIds.length) return null;
    function vw() { return window.innerWidth || document.documentElement.clientWidth || 1000; }
    function isNarrow() { return vw() < NARROW; }
    /* opts.oneCol: below this width the tab is one column (its own saved layout, key ends in .n1) */
    function isOneCol() { return !!(opts.oneCol && opts.oneSpec && vw() < opts.oneCol); }
    var isOne = false;
    function keyOf() { return 'siphon.dock2.' + key + (opts.hidden ? '.' + sig() : '') + (isOne ? '.n1' : (isN ? '.n' : '')); }
    function visible() { return allIds.filter(function (id) { return !(opts.hidden && opts.hidden(id)); }); }
    function sig() { return ids.join(',').replace(/[^a-z0-9,]/gi, '').slice(0, 120); }
    function fromSpec(sp) {
      var kids, r, i, n;
      if (typeof sp === 'string') return ids.indexOf(sp) >= 0 ? leaf([sp]) : null;
      if (sp.tabs) { var t = sp.tabs.filter(function (x) { return ids.indexOf(x) >= 0; }); return t.length ? leaf(t) : null; }
      kids = []; r = [];
      for (i = 0; i < sp.c.length; i++) { n = fromSpec(sp.c[i]); if (n) { kids.push(n); r.push(sp.r ? sp.r[i] : 1); } }
      if (!kids.length) return null;
      return clean(split(sp.d, kids, norm(r)));
    }

    function userDef() {
      var t = null;
      try { t = JSON.parse(window.localStorage.getItem(keyOf() + '.def') || 'null'); } catch (e) { t = null; }
      return t && valid(t, ids) ? t : null;
    }
    function defaultTree() {
      var t, seen = {}, rest = [], ud = userDef();
      if (ud) return ud;
      return factoryTree();
    }
    /* the fill panel: opts.fill, else a card marked data-dock="fill", else this tab's default */
    function fillId() {
      var i, a = opts.fill ? [opts.fill] : [];
      for (i = 0; i < ids.length; i++) if (cards[ids[i]].el.getAttribute('data-dock') === 'fill') a.push(ids[i]);
      a.push(FILL[key]);
      for (i = 0; i < a.length; i++) { if (a[i] === 'none') return 'none'; if (ids.indexOf(a[i]) >= 0) return a[i]; }
      return null;
    }
    function autoTree(t) { var f = fillId(); autoize(t, f === 'none' ? null : f, f === 'none' ? 'auto' : 'fill'); }
    function factoryTree() {
      var t, seen = {}, rest = [];
      if (isOne) t = fromSpec(opts.oneSpec);
      else if (isN && opts.narrowSpec) t = fromSpec(opts.narrowSpec);
      else if (opts.spec) t = fromSpec(opts.spec);
      if (isN && !opts.narrowSpec && !opts.spec) {
        /* narrow panel: one tall column, every card sized to its content, one fill card */
        if (ids.length === 1) return leaf(ids.slice());
        t = split('v', ids.map(function (id) { return leaf([id]); }), ids.map(function () { return 1; }));
        autoTree(t); return t;
      }
      if (opts.spec || (isN && opts.narrowSpec) || isOne) {
        if (t) { leaves(t).forEach(function (l) { l.p.forEach(function (p) { seen[p] = 1; }); }); ids.forEach(function (id) { if (!seen[id]) rest.push(id); }); }
        else rest = ids.slice();
        if (rest.length) { var rl = leaf(rest); t = t ? clean(split('h', [t, rl], [0.75, 0.25])) : rl; }
        if (isN && t && !hasZero(t)) autoTree(t);
        return t;
      }
      function col(cs) {
        if (cs.length === 1) return leaf(cs.slice());
        var w = cs.map(function (id) { return cards[id].pv ? 0.45 : 1; });
        return split('v', cs.map(function (id) { return leaf([id]); }), norm(w));
      }
      t = colTrees.length === 1 ? col(colTrees[0]) : split('h', colTrees.map(col), norm([1, 1.5]));
      if (isN) autoTree(t);
      return t;
    }
    function load() {
      var t = null;
      try { t = JSON.parse(window.localStorage.getItem(lsKey) || 'null'); } catch (e) { t = null; }
      if (t && valid(t, ids)) return t;
      return defaultTree();
    }
    function persist() { try { window.localStorage.setItem(lsKey, JSON.stringify(clone(tree))); } catch (e) { } }
    ids = visible(); isN = isNarrow(); isOne = isOneCol(); lsKey = keyOf();
    tree = load();

    function fire() { try { window.dispatchEvent(new Event('resize')); } catch (e) { } }

    /* ---- build the DOM for the current tree ---- */
    function buildNode(n, auto) {
      var d, i, c, tabs, body, b, id, a, dv, ca, sumPos = 0;
      if (n.k === 'leaf') {
        d = el('div', 'dk-leaf dk-node' + (auto ? ' dk-auto' : '')); n._el = d;
        if (n.a >= n.p.length) n.a = 0;
        if (n.p.length > 1) {
          tabs = el('div', 'dk-tabs');
          n.p.forEach(function (pid, ix) {
            b = el('button', 'dk-tab' + (ix === n.a ? ' on' : ''), cards[pid].title); b.type = 'button';
            b.onpointerdown = function (ev) { startDrag(ev, pid, b, function () { n.a = ix; render(); }); };
            tabs.appendChild(b);
          });
          d.appendChild(tabs);
        }
        body = el('div', 'dk-body'); id = n.p[n.a]; cards[id].el.classList.add('dk-card'); body.appendChild(cards[id].el); d.appendChild(body);
        return d;
      }
      d = el('div', 'dk-split dk-node dk-' + n.d + (auto ? ' dk-auto' : '')); n._el = d;
      for (i = 0, sumPos = 0; i < n.r.length; i++) if (n.r[i] > 0) sumPos += n.r[i];
      for (i = 0; i < n.c.length; i++) {
        /* vertical split: weight 0 = size to content; inside a content-sized panel everything is content-sized */
        ca = auto || (n.d === 'v' && !(n.r[i] > 0));
        c = buildNode(n.c[i], ca);
        if (n.d === 'v' && ca) c.style.flex = '0 0 auto';
        else if (opts.content && n.d === 'v') { c.style.flex = '1 0 auto'; c.classList.add('dk-fill'); }
        else { c.style.flex = (n.r[i] > 0 ? (n.r[i] / sumPos) : 1) + ' 1 0%'; if (n.d === 'v') c.classList.add('dk-fill'); }
        d.appendChild(c);
        if (opts.content && n.d === 'v') { if (i < n.c.length - 1) d.appendChild(el('div', 'dk-gap')); continue; }
        if (i < n.c.length - 1) (function (ix) { dv = el('div', 'dk-div'); dv.title = 'Drag to resize. Double-click to even out'; dv.onpointerdown = function (ev) { startResize(ev, n, ix); }; dv.ondblclick = function () { if (!(n.r[ix] > 0 && n.r[ix + 1] > 0)) return; var s = (n.r[ix] + n.r[ix + 1]) / 2; n.r[ix] = s; n.r[ix + 1] = s; persist(); render(); }; d.appendChild(dv); })(i);
      }
      return d;
    }
    function flat(n, out) { if (n.k === 'leaf') n.p.forEach(function (p) { out.push(p); }); else n.c.forEach(function (c) { flat(c, out); }); return out; }

    function render() {
      while (root.firstChild) root.removeChild(root.firstChild);
      root.classList.add('dk-on');
      if (opts.content) { var fi = fillId(); contentize(tree, fi === 'none' ? null : fi); root.classList.add('dk-cmode'); }
      hostEl = buildNode(tree, false); hostEl.classList.add('dk-root'); if (opts.content) hostEl.classList.add('dk-content'); root.appendChild(hostEl);
      sizes(); fire();
    }
    /* width classes on each panel so css can use denser controls in a narrow panel */
    function sizes() {
      leaves(tree).forEach(function (l) {
        if (!l._el) return;
        var w = l._el.clientWidth;
        l._el.classList.toggle('dk-w1', w > 0 && w < 250);
        l._el.classList.toggle('dk-w2', w > 0 && w < 400);
      });
    }
    function sizesSoon() { if (rafSz) return; rafSz = requestAnimationFrame(function () { rafSz = 0; sizes(); fire(); }); }

    /* ---- resize by dividers ---- (document-level listeners: the first real move converts content-sized neighbours to ratio weights and re-renders) */
    function startResize(ev, n, ix) {
      if (ev.button !== 0) return;
      var horiz = n.d === 'h', p0 = horiz ? ev.clientX : ev.clientY, a0 = 0, b0 = 0, mn = 0.05, total = 1, started = false;
      ev.preventDefault();
      function begin() {
        var k, hs = [], sum = 0, host;
        started = true;
        if (n.r.some(function (v) { return !(v > 0); })) {
          for (k = 0; k < n.c.length; k++) { hs[k] = Math.max(1, n.c[k]._el[horiz ? 'offsetWidth' : 'offsetHeight']); sum += hs[k]; }
          for (k = 0; k < n.c.length; k++) n.r[k] = hs[k] / sum;
          render();
        }
        host = n._el; total = (horiz ? host.clientWidth : host.clientHeight) - DIV * (n.c.length - 1);
        mn = Math.min(0.4, MINPX / Math.max(total, 1)); a0 = n.r[ix]; b0 = n.r[ix + 1];
        document.body.classList.add('dk-resizing', horiz ? 'dk-rz-h' : 'dk-rz-v');
      }
      function mv(e) {
        if (!started) { if (Math.abs((horiz ? e.clientX : e.clientY) - p0) < 3) return; begin(); }
        var d = ((horiz ? e.clientX : e.clientY) - p0) / Math.max(total, 1), na = Math.max(mn, Math.min(a0 + b0 - mn, a0 + d));
        n.r[ix] = na; n.r[ix + 1] = a0 + b0 - na;
        n.c[ix]._el.style.flex = n.r[ix] + ' 1 0%'; n.c[ix + 1]._el.style.flex = n.r[ix + 1] + ' 1 0%';
        sizesSoon();
      }
      function up() {
        document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true);
        document.body.classList.remove('dk-resizing', 'dk-rz-h', 'dk-rz-v');
        if (started) { persist(); sizes(); fire(); }
      }
      document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true);
    }

    /* ---- drag a panel ---- */
    function zoneAt(x, y) {
      var rr = hostEl.getBoundingClientRect(), ls = leaves(tree), i, r, rx, ry, m, z, ov;
      if (x < rr.left || x > rr.right || y < rr.top || y > rr.bottom) return null;
      /* outer edge of the whole tab */
      if (x - rr.left < EDGE) return { root: true, side: 'left', rect: { l: rr.left, t: rr.top, w: rr.width * 0.3, h: rr.height } };
      if (rr.right - x < EDGE) return { root: true, side: 'right', rect: { l: rr.right - rr.width * 0.3, t: rr.top, w: rr.width * 0.3, h: rr.height } };
      if (y - rr.top < EDGE) return { root: true, side: 'top', rect: { l: rr.left, t: rr.top, w: rr.width, h: rr.height * 0.3 } };
      if (rr.bottom - y < EDGE) return { root: true, side: 'bottom', rect: { l: rr.left, t: rr.bottom - rr.height * 0.3, w: rr.width, h: rr.height * 0.3 } };
      for (i = 0; i < ls.length; i++) {
        if (!ls[i]._el) continue;
        r = ls[i]._el.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
        rx = (x - r.left) / r.width; ry = (y - r.top) / r.height;
        if (rx > 0.28 && rx < 0.72 && ry > 0.28 && ry < 0.72) return { leaf: ls[i], side: 'center', rect: { l: r.left, t: r.top, w: r.width, h: r.height } };
        m = Math.min(rx, 1 - rx, ry, 1 - ry);
        if (m === rx) z = 'left'; else if (m === 1 - rx) z = 'right'; else if (m === ry) z = 'top'; else z = 'bottom';
        return { leaf: ls[i], side: z, rect: z === 'left' ? { l: r.left, t: r.top, w: r.width / 2, h: r.height } : z === 'right' ? { l: r.left + r.width / 2, t: r.top, w: r.width / 2, h: r.height } : z === 'top' ? { l: r.left, t: r.top, w: r.width, h: r.height / 2 } : { l: r.left, t: r.bottom - r.height / 2, w: r.width, h: r.height / 2 } };
      }
      return null;
    }
    function drop(id, z) {
      var src = findLeaf(tree, id), d, before, nl, par, ix, share;
      if (!src) return;
      if (z.leaf === src && (z.side === 'center' || src.p.length === 1)) return;   /* onto itself: nothing to do */
      if (z.root) {
        src.p.splice(src.p.indexOf(id), 1); tree = clean(tree) || leaf(ids.slice());
        d = (z.side === 'left' || z.side === 'right') ? 'h' : 'v'; before = (z.side === 'left' || z.side === 'top'); nl = leaf([id]);
        tree = split(d, before ? [nl, tree] : [tree, nl], before ? [0.3, 0.7] : [0.7, 0.3]);
        tree = clean(tree); persist(); render(); return;
      }
      var tgt = z.leaf;
      src.p.splice(src.p.indexOf(id), 1); if (src.a >= src.p.length) src.a = 0;
      if (z.side === 'center') { tgt.p.push(id); tgt.a = tgt.p.length - 1; }
      else {
        d = (z.side === 'left' || z.side === 'right') ? 'h' : 'v'; before = (z.side === 'left' || z.side === 'top'); nl = leaf([id]);
        par = parentOf(tree, tgt);
        if (par && par.d === d) {
          ix = par.c.indexOf(tgt); share = par.r[ix];
          par.c.splice(before ? ix : ix + 1, 0, nl);
          par.r[ix] = share / 2; par.r.splice(before ? ix : ix + 1, 0, share / 2);
        } else {
          var ns = split(d, before ? [nl, tgt] : [tgt, nl], [0.5, 0.5]);
          if (par) par.c[par.c.indexOf(tgt)] = ns; else tree = ns;
        }
      }
      tree = clean(tree) || leaf(ids.slice());
      persist(); render();
    }
    function startDrag(ev, id, handle, onClick) {
      if (ev.button !== 0) return;
      var sx = ev.clientX, sy = ev.clientY, on = false, ghost = null, ov = null, zone = null;
      try { handle.setPointerCapture(ev.pointerId); } catch (e) { }
      function mv(e) {
        if (!on) {
          if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 6) return;
          on = true; ghost = el('div', 'dk-ghost', cards[id].title); ov = el('div', 'dk-drop'); document.body.appendChild(ghost); document.body.appendChild(ov);
          document.body.classList.add('tl-dragging');
        }
        ghost.style.left = (e.clientX + 12) + 'px'; ghost.style.top = (e.clientY + 12) + 'px';
        zone = zoneAt(e.clientX, e.clientY);
        if (zone) { ov.style.display = 'block'; ov.style.left = zone.rect.l + 'px'; ov.style.top = zone.rect.t + 'px'; ov.style.width = zone.rect.w + 'px'; ov.style.height = zone.rect.h + 'px'; ov.className = 'dk-drop ' + (zone.side === 'center' ? 'dk-tab-drop' : ''); }
        else ov.style.display = 'none';
      }
      function up() {
        handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
        document.body.classList.remove('tl-dragging');
        if (!on) { if (onClick) onClick(); return; }
        if (zone) drop(id, zone);
      }
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    }

    /* header drag + double-click reset on every card */
    allIds.forEach(function (id) {
      var hd = cards[id].el.querySelector('.cp-hd,.thead'); if (!hd) return;
      hd.style.touchAction = 'none'; hd.title = hd.title || 'Drag to move this panel. Double-click to reset the layout';
      hd.addEventListener('pointerdown', function (ev) {
        if (ev.target.closest && ev.target.closest('button,input,select,textarea,.tog,.seg,.nf,.tact')) return;
        startDrag(ev, id, hd, null);
      });
      hd.addEventListener('dblclick', function (ev) {
        if (ev.target.closest && ev.target.closest('button,input,select,textarea,.tog,.seg,.nf,.tact')) return;
        tree = defaultTree(); persist(); render();
      });
    });

    function menuItems() {
      var it = [
        ['Reset layout', function () { tree = defaultTree(); persist(); render(); }],
        ['Set current as default', function () { try { window.localStorage.setItem(keyOf() + '.def', JSON.stringify(clone(tree))); } catch (e) { } }]
      ];
      if (userDef()) it.push(['Clear default', function () { try { window.localStorage.removeItem(keyOf() + '.def'); } catch (e) { } tree = factoryTree(); persist(); render(); }]);
      it.push(['Factory layout', function () { tree = factoryTree(); persist(); render(); }]);
      return it;
    }
    dock = { root: root, key: key, render: render, items: menuItems, reset: function () { tree = defaultTree(); persist(); render(); },
      refresh: function () {
        var nv = visible();
        if (nv.join(',') === ids.join(',')) return;
        ids = nv; lsKey = keyOf(); tree = load(); render();
      } };
    docks.push(dock);
    window.addEventListener('resize', function () { var nr = isNarrow(), no = isOneCol(); if (nr !== isN || no !== isOne) { isN = nr; isOne = no; lsKey = keyOf(); tree = load(); render(); } else sizes(); });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { sizes(); }).observe(root); } catch (e) { } }
    render();
    return dock;
  }

  /* ---- ONE global layout button in the main header: click = Reset, hold ~350ms = menu, drag onto an item and release to run it. Acts on the dock that is visible. ---- */
  function activeDock() { var i; for (i = 0; i < docks.length; i++) if (docks[i].root.offsetWidth > 0 && docks[i].root.offsetHeight > 0) return docks[i]; return null; }
  function buildGlobalBtn() {
    var host = document.querySelector('.hbtns'), btn, menu = null, holdT = 0, opened = false, hi = null, pid = null, target = null;
    if (!host || document.getElementById('dkLayBtn')) return;
    btn = el('button', 'dk-gbtn'); btn.id = 'dkLayBtn'; btn.type = 'button'; btn.setAttribute('aria-label', 'Layout');
    btn.title = 'Layout: click to reset the panels. Hold for more options';
    btn.innerHTML = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.7" y="1.7" width="12.6" height="12.6" rx="2"/><path d="M6.5 1.7v12.6M6.5 8h7.8"/></svg><span>Layout</span>';
    host.insertBefore(btn, host.firstChild);
    function refresh() { var on = !!activeDock(); btn.classList.toggle('off', !on); btn.disabled = !on; }
    function close() {
      if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
      menu = null; opened = false; hi = null; clearTimeout(holdT);
      document.removeEventListener('keydown', onKey, true);
    }
    function onKey(e) { if (e.key === 'Escape') { close(); cancelled = true; } }
    var cancelled = false;
    function open() {
      var r = btn.getBoundingClientRect(), W = window.innerWidth || 600, Hh = window.innerHeight || 800, left, top;
      target = activeDock(); if (!target) return;
      opened = true; menu = el('div', 'dk-menu');
      target.items().forEach(function (x) { var m = el('div', 'dk-mi', x[0]); m._fn = x[1]; menu.appendChild(m); });
      document.body.appendChild(menu);
      left = Math.max(4, Math.min(r.right - menu.offsetWidth, W - menu.offsetWidth - 4));
      top = Math.max(4, Math.min(r.bottom + 4, Hh - menu.offsetHeight - 4));
      menu.style.left = left + 'px'; menu.style.top = top + 'px';
      document.addEventListener('keydown', onKey, true);
    }
    function itemAt(x, y) {
      if (!menu) return null;
      var k = menu.children, i, q;
      for (i = 0; i < k.length; i++) { q = k[i].getBoundingClientRect(); if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) return k[i]; }
      return null;
    }
    btn.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || btn.disabled) return;
      ev.preventDefault(); ev.stopPropagation(); pid = ev.pointerId; cancelled = false;
      try { btn.setPointerCapture(pid); } catch (e) { }
      opened = false; clearTimeout(holdT);
      holdT = setTimeout(open, 350);
    });
    btn.addEventListener('pointermove', function (ev) {
      if (!opened) return;
      var m = itemAt(ev.clientX, ev.clientY);
      if (m !== hi) { if (hi) hi.classList.remove('on'); hi = m; if (hi) hi.classList.add('on'); }
    });
    function end(ev, cancel) {
      clearTimeout(holdT);
      try { btn.releasePointerCapture(pid); } catch (e) { }
      if (opened) {
        var m = cancel ? null : itemAt(ev.clientX, ev.clientY), fn = m && m._fn;
        close(); if (fn) fn();
      } else if (!cancel && !cancelled && pid !== null) { var d = activeDock(); if (d) d.reset(); }
      pid = null;
    }
    btn.addEventListener('pointerup', function (ev) { if (pid !== null) end(ev, false); });
    btn.addEventListener('pointercancel', function (ev) { if (pid !== null) end(ev, true); });
    btn.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); var d = activeDock(); if (d) d.reset(); } });
    refresh(); setInterval(refresh, 400);
    window.addEventListener('resize', refresh);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildGlobalBtn); else buildGlobalBtn();

  window.SiphonDock = { mount: mount, reset: function (root) { var i; for (i = 0; i < docks.length; i++) if (docks[i].root === root) docks[i].reset(); } };
})();
