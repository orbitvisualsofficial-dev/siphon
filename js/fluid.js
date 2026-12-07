/* Siphon fluid motion layer. Self-contained, no globals, no key handlers.
   Enhances: section enter, sliding pill on .tog/.mode, .tcard expand/collapse,
   staggered lists, toast/drawer exit. transform/opacity via Web Animations API.
   Respects window.SIPHON_MOTION (0 off, .5 reduced), html.motion-off and prefers-reduced-motion. */
(function () {
  'use strict';
  var EASE = 'cubic-bezier(.2,.8,.2,1)';
  var SPRING = 'cubic-bezier(.32,.72,0,1)';
  var SECTIONS = { tools: 1, grid: 1, captions: 1, transcribe: 1, images: 1, player: 1, results: 1 };
  var root = document.documentElement;
  var mq = null;
  try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (e) {}

  function scale() {
    if (mq && mq.matches) return 0;
    if (/(^|\s)motion-off(\s|$)/.test(root.className)) return 0;
    var m = window.SIPHON_MOTION;
    if (typeof m === 'number') return m;
    return 1;
  }
  function canAnim(el) { return !!(el && el.animate); }
  function visible(el) { return el.getClientRects().length > 0; }
  function run(el, frames, opts) {
    try { return el.animate(frames, opts); } catch (e) { return null; }
  }

  /* ---------- 1a. section enter ---------- */
  function enterSection(el) {
    var s = scale();
    if (!s || !canAnim(el) || !visible(el)) return;
    run(el, [{ opacity: 0, transform: 'translateY(' + (8 * s) + 'px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 220 * s, easing: EASE });
  }

  /* ---------- 1b. sliding pill (CSS vars drive ::before) ---------- */
  var pills = [];
  var ro = null;
  function placePill(tog, snap) {
    var on = null, i, k = tog.children;
    for (i = 0; i < k.length; i++) { if (k[i].classList.contains('seg') && k[i].classList.contains('on')) { on = k[i]; break; } }
    if (!on || !on.offsetWidth) {
      if (tog.classList.contains('fl-tog')) tog.style.setProperty('--fl-o', '0');
      return;
    }
    var first = !tog.classList.contains('fl-tog');
    if (snap || first) tog.classList.add('fl-snap');
    tog.classList.add('fl-tog');
    tog.style.setProperty('--fl-x', on.offsetLeft + 'px');
    tog.style.setProperty('--fl-y', on.offsetTop + 'px');
    tog.style.setProperty('--fl-w', on.offsetWidth + 'px');
    tog.style.setProperty('--fl-h', on.offsetHeight + 'px');
    tog.style.setProperty('--fl-o', '1');
    if (snap || first) { void tog.offsetWidth; tog.classList.remove('fl-snap'); }
  }
  function initPill(tog) {
    if (tog.__fl) return;
    tog.__fl = 1;
    pills.push(tog);
    if (!ro && window.ResizeObserver) {
      ro = new ResizeObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) placePill(ents[i].target, true);
      });
    }
    if (ro) ro.observe(tog);
    if (visible(tog)) placePill(tog, true);
  }
  function scanPills(node) {
    if (node.nodeType !== 1) return;
    if (node.classList.contains('tog') || node.classList.contains('mode')) initPill(node);
    if (node.classList.contains('card') || node.classList.contains('skel')) return;
    var l = node.querySelectorAll ? node.querySelectorAll('.tog,.mode') : [];
    for (var i = 0; i < l.length; i++) initPill(l[i]);
  }
  function refreshVisiblePills(within) {
    for (var i = 0; i < pills.length; i++) {
      if (within.contains(pills[i])) placePill(pills[i], true);
    }
  }

  /* ---------- 2. card expand / collapse ---------- */
  function slideCard(card, opening) {
    var body = card.querySelector('.tbody');
    var s = scale();
    if (!body || !canAnim(body)) return;
    var prev = body.__flAnim, from = null;
    if (prev) {
      try { from = body.getBoundingClientRect().height; } catch (e) {}
      prev.cancel(); body.__flAnim = null;
    }
    if (!s || !card.offsetWidth) { body.style.display = ''; body.style.overflow = ''; return; }
    body.style.display = 'block'; /* keep visible during collapse (CSS already hid it) */
    body.style.overflow = 'hidden';
    var full = Math.max(body.scrollHeight, body.getBoundingClientRect().height);
    if (from === null) from = opening ? 0 : full;
    var to = opening ? full : 0;
    var k0 = { height: from + 'px', opacity: opening ? 0 : 1 };
    var k1 = { height: to + 'px', opacity: opening ? 1 : 0 };
    if (from === 0) { k0.paddingTop = '0px'; k0.paddingBottom = '0px'; }
    if (to === 0) { k1.paddingTop = '0px'; k1.paddingBottom = '0px'; }
    var a = run(body, [k0, k1], { duration: 260 * s, easing: EASE });
    if (!a) { body.style.display = ''; body.style.overflow = ''; return; }
    body.__flAnim = a;
    a.onfinish = function () {
      if (body.__flAnim !== a) return;
      body.__flAnim = null;
      body.style.overflow = '';
      body.style.display = '';
    };
    a.oncancel = function () { if (body.__flAnim === a) body.__flAnim = null; };
  }

  /* ---------- 4. stagger ---------- */
  var stQueue = [], stTimer = 0;
  function stagger() {
    stTimer = 0;
    var q = stQueue; stQueue = [];
    var s = scale();
    if (!s) return;
    var seen = [], n = 0, i, el, par;
    for (i = 0; i < q.length && n < 14; i++) {
      el = q[i];
      par = el.parentNode;
      if (!par) continue;
      if (seen.indexOf(par) < 0) { seen.push(par); par.__flVis = visible(par); }
      if (!par.__flVis) continue;
      run(el, [{ opacity: 0, transform: 'translateY(' + (8 * s) + 'px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 260 * s, delay: Math.min(n, 11) * 32 * s, easing: EASE, fill: 'backwards' });
      n++;
    }
  }
  function queueStagger(el) {
    if (el.__flSt) return;
    el.__flSt = 1;
    stQueue.push(el);
    if (!stTimer) stTimer = requestAnimationFrame(stagger);
  }
  function isStaggerItem(el) {
    var p = el.parentNode;
    if (!p) return false;
    if (el.classList.contains('card') && !el.classList.contains('skel')) return true;
    return !!(p.classList && p.classList.contains('tcards'));
  }

  /* ---------- 3. exit ghosts (toast / drawers) ---------- */
  var GHOST = { toast: 1, queue: 1, settings: 1 };
  function exitGhost(el) {
    var s = scale();
    if (!s || !canAnim(el)) return;
    var par = el.parentNode;
    if (!par) return;
    var g;
    try { g = el.cloneNode(true); } catch (e) { return; }
    g.classList.remove('hide');
    g.classList.add('fl-ghost');
    g.removeAttribute('id');
    g.setAttribute('aria-hidden', 'true');
    var i, ids = g.querySelectorAll('[id]');
    for (i = 0; i < ids.length; i++) ids[i].removeAttribute('id');
    var f = g.querySelectorAll('button,input,select,textarea,a');
    for (i = 0; i < f.length; i++) f[i].setAttribute('tabindex', '-1');
    par.appendChild(g);
    var isT = el.id === 'toast';
    var a = run(g, isT
      ? [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(8px)' }]
      : [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }],
      { duration: (isT ? 170 : 260) * s, easing: isT ? 'ease-in' : SPRING, fill: 'forwards' });
    var rm = function () { if (g.parentNode) g.parentNode.removeChild(g); };
    if (a) a.onfinish = rm; else rm();
    setTimeout(rm, 600);
  }

  /* ---------- observers ---------- */
  function onAttr(m) {
    var t = m.target, was = ' ' + (m.oldValue || '') + ' ', now = ' ' + t.className + ' ';
    var wasHide = was.indexOf(' hide ') >= 0, isHide = now.indexOf(' hide ') >= 0;
    if (t.id && wasHide !== isHide) {
      if (wasHide && SECTIONS[t.id]) { enterSection(t); refreshVisiblePills(t); }
      else if (wasHide) refreshVisiblePills(t);
      else if (GHOST[t.id]) exitGhost(t);
    }
    var cl = t.classList;
    if (cl.contains('seg')) {
      if ((was.indexOf(' on ') >= 0) !== (now.indexOf(' on ') >= 0)) {
        var tg = t.parentNode;
        if (tg && tg.__fl) placePill(tg, false);
      }
    }
    if (cl.contains('tcard')) {
      var io = now.indexOf(' open ') >= 0;
      if ((was.indexOf(' open ') >= 0) !== io) slideCard(t, io);
    }
  }
  function onMut(list) {
    var i, j, m, n;
    for (i = 0; i < list.length; i++) {
      m = list[i];
      if (m.type === 'attributes') { onAttr(m); continue; }
      for (j = 0; j < m.addedNodes.length; j++) {
        n = m.addedNodes[j];
        if (n.nodeType !== 1 || n.classList.contains('fl-ghost')) continue;
        scanPills(n);
        if (isStaggerItem(n)) queueStagger(n);
        else if (n.classList.contains('tcards')) { for (var c = 0; c < n.children.length; c++) queueStagger(n.children[c]); }
      }
    }
  }

  function repl() { for (var i = 0; i < pills.length; i++) placePill(pills[i], true); }
  function init() {
    var app = document.getElementById('app') || document.body;
    root.classList.add('fl-on');
    new MutationObserver(onMut).observe(app, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    scanPills(app);
    window.addEventListener('load', repl);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(repl);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
