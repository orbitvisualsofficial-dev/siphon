/* SiphonStoryboard - YouTube storyboard (sb0..sb3) parser + sprite lookup.
 * Old-JS (ES3/ES5 style, no let/const/arrows). Browser + Node safe. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') { window.SiphonStoryboard = api; }
  else if (root && !root.SiphonStoryboard) { root.SiphonStoryboard = api; }
})(this, function (root) {
  var current = null;   // last parsed result
  var images = {};      // url -> Image (kept so cache stays warm)

  function num(v, d) { v = Number(v); return (v === v && v > 0) ? v : d; }

  function parse(info) {
    var out = { levels: [], duration: info && info.duration ? Number(info.duration) : 0 };
    var fmts = (info && info.formats) || [];
    var i, j, f, frags, t, sheets, fr, d, cols, rows, lvl;
    for (i = 0; i < fmts.length; i++) {
      f = fmts[i];
      if (!f || f.format_note !== 'storyboard' || !f.fragments || !f.fragments.length) { continue; }
      cols = num(f.columns, 1); rows = num(f.rows, 1);
      frags = f.fragments; sheets = []; t = 0;
      for (j = 0; j < frags.length; j++) {
        fr = frags[j]; d = num(fr.duration, 0);
        sheets.push({ url: fr.url, startSec: t, endSec: t + d });
        t += d;
      }
      lvl = {
        id: f.format_id, w: num(f.width, 0), h: num(f.height, 0), cols: cols, rows: rows,
        frameInterval: (frags[0].duration && num(frags[0].duration, 0) ? num(frags[0].duration, 0) : t) / (cols * rows),
        sheets: sheets
      };
      out.levels.push(lvl);
    }
    // ascending by frame width: sb3 (smallest) ... sb0 (largest)
    out.levels.sort(function (a, b) { return a.w - b.w; });
    if (!out.duration && out.levels.length) {
      out.duration = out.levels[0].sheets[out.levels[0].sheets.length - 1].endSec;
    }
    current = out;
    return out;
  }

  function getLevel(l) {
    if (l && typeof l === 'object') { return l; }
    return current && current.levels[l] ? current.levels[l] : null;
  }

  function frameAt(levelIdx, tSec) {
    var lvl = getLevel(levelIdx);
    if (!lvl) { return null; }
    var last = lvl.sheets[lvl.sheets.length - 1];
    var t = Number(tSec) || 0;
    if (t < 0) { t = 0; }
    if (t >= last.endSec) { t = last.endSec - 0.0001; if (t < 0) { t = 0; } }
    var per = lvl.cols * lvl.rows;
    var sheetDur = lvl.frameInterval * per;
    var si = Math.floor(t / sheetDur);
    if (si >= lvl.sheets.length) { si = lvl.sheets.length - 1; }
    if (si < 0) { si = 0; }
    var sh = lvl.sheets[si];
    var k = Math.floor((t - sh.startSec) / lvl.frameInterval);
    var inSheet = Math.ceil((sh.endSec - sh.startSec) / lvl.frameInterval - 1e-6); // partial last sheet
    if (k > inSheet - 1) { k = inSheet - 1; }
    if (k > per - 1) { k = per - 1; }
    if (k < 0) { k = 0; }
    return { sheetUrl: sh.url, x: (k % lvl.cols) * lvl.w, y: Math.floor(k / lvl.cols) * lvl.h, w: lvl.w, h: lvl.h };
  }

  // preload(levelIdx, onProgress): levelIdx a number loads that level only;
  // null/undefined/'all' loads the 80px level first, then the largest (sb2 then sb0).
  // onProgress(done, total, url). Returns {cancel:fn}.
  function preload(levelIdx, onProgress) {
    var order = [], cancelled = false, done = 0, total = 0, i, j;
    if (!current) { return { cancel: function () {} }; }
    if (typeof levelIdx === 'number') { order = [levelIdx]; }
    else {
      var lv = current.levels, mid = -1, big = -1, bw = -1;
      for (i = 0; i < lv.length; i++) {
        if (lv[i].w === 80) { mid = i; }
        if (lv[i].w > bw) { bw = lv[i].w; big = i; }
      }
      if (mid >= 0) { order.push(mid); }
      if (big >= 0 && big !== mid) { order.push(big); }
    }
    var urls = [];
    for (i = 0; i < order.length; i++) {
      var s = current.levels[order[i]] && current.levels[order[i]].sheets || [];
      for (j = 0; j < s.length; j++) { urls.push(s[j].url); }
    }
    total = urls.length;
    if (typeof Image === 'undefined') { return { cancel: function () {} }; }
    var idx = 0, active = 0, MAX = 4;
    function fin(u) {
      active--; done++;
      if (onProgress) { try { onProgress(done, total, u); } catch (e) {} }
      pump();
    }
    function pump() {
      while (!cancelled && active < MAX && idx < urls.length) {
        (function (u) {
          if (images[u]) { done++; if (onProgress) { try { onProgress(done, total, u); } catch (e) {} } return; }
          var im = new Image();
          images[u] = im; active++;
          im.onload = function () { fin(u); };
          im.onerror = function () { delete images[u]; fin(u); };
          im.src = u;
        })(urls[idx++]);
      }
    }
    pump();
    return { cancel: function () { cancelled = true; } };
  }

  // applyTo(el, level, t): level = index or level object. el should be level.w x level.h
  // (or scaled; pass opts.scale not needed - we size the sprite by el scale if el has width set).
  function applyTo(el, level, t) {
    var lvl = getLevel(level), fr = frameAt(level, t);
    if (!lvl || !fr || !el) { return null; }
    var st = el.style;
    st.backgroundImage = 'url("' + fr.sheetUrl + '")';
    st.backgroundRepeat = 'no-repeat';
    st.backgroundSize = (lvl.cols * lvl.w) + 'px ' + (lvl.rows * lvl.h) + 'px';
    st.backgroundPosition = (-fr.x) + 'px ' + (-fr.y) + 'px';
    st.width = lvl.w + 'px';
    st.height = lvl.h + 'px';
    return fr;
  }

  return { parse: parse, frameAt: frameAt, preload: preload, applyTo: applyTo };
});
