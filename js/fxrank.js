/* Siphon FX ranking: pure functions, no DOM. Browser: window.SiphonFxRank. Node: module.exports.
   Item shape: {k, t:'E'|'P'|'V'|'A', n:name, m:matchName, c:category, f:path}. Query is any string. */
(function (root) {
  'use strict';
  var DAY = 86400000;

  function words(n) {
    var s = String(n || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2');
    var parts = s.toLowerCase().split(/[^a-z0-9]+/), out = [], i;
    for (i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return out;
  }
  function prep(it) {
    if (it._w) return it;
    it._l = String(it.n || '').toLowerCase();
    it._w = words(it.n);
    var a = '', i;
    for (i = 0; i < it._w.length; i++) a += it._w[i].charAt(0);
    it._a = a;
    it._h = ((it.c || '') + ' ' + (it.m || '')).toLowerCase();
    return it;
  }
  /* can t be written as consecutive word prefixes starting at word wi (each piece >= 1 char, all words used in order)? */
  function chain(w, wi, t, ti) {
    var word, k, max;
    if (ti >= t.length) return true;
    if (wi >= w.length) return false;
    word = w[wi];
    max = Math.min(word.length, t.length - ti);
    for (k = max; k >= 1; k--) {
      if (word.substr(0, k) === t.substr(ti, k) && chain(w, wi + 1, t, ti + k)) return true;
    }
    return false;
  }
  function chainAny(w, t) {
    var i;
    for (i = 0; i < w.length; i++) if (w[i].charAt(0) === t.charAt(0) && chain(w, i, t, 0)) return true;
    return false;
  }
  function subseq(t, s) {
    var p = 0, k, run = 0, last = -2, sc = 0, b;
    for (k = 0; k < s.length && p < t.length; k++) {
      if (s.charAt(k) === t.charAt(p)) {
        b = 6;
        if (k === last + 1) { run++; b += run * 4; } else run = 0;
        if (k === 0 || /[\s\-_\/\.\(\)]/.test(s.charAt(k - 1))) b += 8;
        sc += b; last = k; p++;
      }
    }
    if (p < t.length) return -1;
    return Math.min(300, 100 + sc - (s.length - t.length) * 0.3);
  }

  /* score of one lowercase token against item name; -1 = no match */
  function tokenScore(t, it) {
    var l = it._l, w = it._w, i, ix, sc;
    if (l === t) return 1000;
    if (l.indexOf(t) === 0) return Math.max(700, 800 - (l.length - t.length) * 1.5);
    for (i = 1; i < w.length; i++) if (w[i].indexOf(t) === 0) return 650 - i * 15;
    if (t.length >= 2) {
      if (it._a === t) return 720;
      if (it._a.indexOf(t) === 0) return 640 - (it._a.length - t.length) * 5;
      if (chainAny(w, t)) return 540;
    }
    ix = l.indexOf(t);
    if (ix >= 0) return Math.max(200, 420 - ix * 2 - (l.length - t.length) * 0.5);
    if (t.length >= 2) {
      sc = subseq(t, l);
      if (sc >= 0) return sc;
    }
    if (it._h.indexOf(t) >= 0) return 120;
    return -1;
  }

  function boost(it, ctx, base) {
    var u = ctx && ctx.usage ? ctx.usage[it.k] : null, b = 0, age, now = (ctx && ctx.now) || Date.now(), i;
    if (u && u.n) {
      b += Math.min(120, 30 * Math.log(1 + u.n) / Math.LN2);
      age = now - (u.t || 0);
      if (age < 7 * DAY) b += 40 * (1 - Math.max(0, age) / (7 * DAY));
    }
    if (ctx && ctx.fav) {
      for (i = 0; i < ctx.fav.length; i++) if (ctx.fav[i] === it.k) { b += 60; break; }
    }
    if (base >= 0 && base < 300) b *= 0.5;
    return b;
  }

  function scoreItem(q, toks, it, ctx) {
    var i, s, tot = 0, base;
    prep(it);
    if (toks.length > 1) {
      if (it._l === q) base = 1000;
      else if (it._l.indexOf(q) === 0) base = 820;
      else base = -1;
    } else base = -1;
    if (base < 0) {
      for (i = 0; i < toks.length; i++) {
        s = tokenScore(toks[i], it);
        if (s < 0) return -1;
        tot += s;
      }
      base = tot / toks.length;
    }
    if (it.t === 'P') base -= 4;
    return base + boost(it, ctx, base);
  }

  /* rank(query, items, ctx{usage, fav, now}, limit) -> array of items, best first */
  function rank(query, items, ctx, limit) {
    var q = String(query || '').toLowerCase().replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' '), toks, out = [], i, s, it, k;
    limit = limit || 12;
    if (!q) {
      for (i = 0; i < items.length; i++) {
        it = items[i];
        s = boost(it, ctx, -1);
        if (s > 0) out.push([s, it]);
      }
    } else {
      toks = q.split(' ');
      for (i = 0; i < items.length; i++) {
        it = items[i];
        s = scoreItem(q, toks, it, ctx);
        if (s >= 0) out.push([s, it]);
      }
    }
    out.sort(function (a, b) {
      if (b[0] !== a[0]) return b[0] - a[0];
      var an = String(a[1].n), bn = String(b[1].n);
      if (an.length !== bn.length) return an.length - bn.length;
      return an < bn ? -1 : (an > bn ? 1 : 0);
    });
    if (out.length > limit) out.length = limit;
    k = [];
    for (i = 0; i < out.length; i++) k.push(out[i][1]);
    return k;
  }

  var API = { rank: rank, tokenScore: tokenScore, words: words, prep: prep };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (root) root.SiphonFxRank = API;
})(typeof window !== 'undefined' ? window : null);
