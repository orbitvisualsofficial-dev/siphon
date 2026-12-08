/* Siphon Tools: Cut silence card (After Effects). ffmpeg silencedetect on the selected layer's used source range, preview of kept vs cut,
   Apply splits the layer, removes the silences and closes the gaps (jsx/silence.jsx). Premiere: shown greyed ("coming later").
   Pure helpers (parseSilence, computeCuts) are exposed as window.SiphonSilence for headless tests. */
(function () {
  'use strict';

  /* ---------- pure maths ---------- */
  /* ffmpeg stderr -> [{s,e}] in seconds relative to the analysed range start; dur = analysed length. An unfinished silence runs to dur. */
  function parseSilence(txt, dur) {
    var out = [], re = /silence_(start|end): (-?[\d.]+(?:e-?\d+)?)/g, m, open = null;
    while ((m = re.exec(String(txt))) !== null) {
      var v = parseFloat(m[2]);
      if (m[1] === 'start') { open = Math.max(0, v); } else if (open !== null) { out.push({ s: open, e: Math.min(dur, v) }); open = null; }
      else { out.push({ s: 0, e: Math.min(dur, v) }); }
    }
    if (open !== null) out.push({ s: open, e: dur });
    return out;
  }
  /* raw silences + padding (s) -> {cuts:[{s,e}], keep:[{s,e}]}. Padding keeps that much of the silence next to speech; range edges are not padded. */
  function computeCuts(raw, dur, pad) {
    var cuts = [], i, s, e, EDGE = 0.03, MINCUT = 0.03;
    for (i = 0; i < raw.length; i++) {
      s = raw[i].s; e = raw[i].e;
      if (s > EDGE) s += pad; else s = 0;
      if (e < dur - EDGE) e -= pad; else e = dur;
      if (e - s >= MINCUT) cuts.push({ s: s, e: e });
    }
    var keep = [], cur = 0;
    for (i = 0; i < cuts.length; i++) { if (cuts[i].s - cur > 0.01) keep.push({ s: cur, e: cuts[i].s }); cur = Math.max(cur, cuts[i].e); }
    if (dur - cur > 0.01) keep.push({ s: cur, e: dur });
    return { cuts: cuts, keep: keep };
  }
  try { window.SiphonSilence = { parseSilence: parseSilence, computeCuts: computeCuts }; } catch (e0) {}

  if (!window.SiphonTools) return;
  var TR = 'transcribe.jsx', JSX = 'silence.jsx';

  /* ---------- ffmpeg lookup: PATH first, then the usual install spots (a GUI-launched Mac app has no Homebrew on PATH) ---------- */
  function findFfmpeg(api) {
    var fs, path;
    try { fs = require('fs'); path = require('path'); } catch (e) { return ''; }
    var win = api.os() === 'win', exe = win ? 'ffmpeg.exe' : 'ffmpeg', dirs = [], env = process.env || {}, i;
    String(env.PATH || env.Path || '').split(path.delimiter).forEach(function (d) { if (d) dirs.push(d); });
    if (win) {
      if (env.LOCALAPPDATA) dirs.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
      dirs.push('C:/ffmpeg/bin', 'C:/Program Files/ffmpeg/bin', 'C:/ProgramData/chocolatey/bin');
      if (env.USERPROFILE) dirs.push(path.join(env.USERPROFILE, 'scoop', 'shims'));
    } else { dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin'); }
    for (i = 0; i < dirs.length; i++) {
      try { var f = path.join(dirs[i].replace(/^"|"$/g, ''), exe); if (fs.existsSync(f)) return f; } catch (e2) {}
    }
    return '';
  }

  function fmtT(t) { var m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }
  function fmtD(t) { return (Math.round(t * 10) / 10).toFixed(1) + ' s'; }

  var styled = false;
  function addStyle() {
    if (styled) return; styled = true;
    var st = document.createElement('style');
    st.textContent =
      '.sil-strip{position:relative;height:30px;margin-top:12px;border-radius:8px;overflow:hidden;background:var(--s2)}' +
      '.sil-strip i{position:absolute;top:0;bottom:0}' +
      '.sil-strip i.k{background:var(--accent);opacity:.85;border-radius:3px}' +
      '.sil-strip i.c{background:repeating-linear-gradient(135deg,var(--s3) 0 4px,var(--s2) 4px 8px)}' +
      '.sil-ruler{display:flex;justify-content:space-between;margin-top:4px;font-size:11px;color:var(--t3);font-variant-numeric:tabular-nums}' +
      '.sil-sum{margin-top:8px;font-size:12.5px;line-height:17px;color:var(--t1);min-height:17px}' +
      '.sil-sum.err{color:var(--accent)}' +
      '.sil-list{margin-top:8px;max-height:112px;overflow-y:auto;border-radius:8px;background:var(--s2)}' +
      '.sil-list div{display:flex;justify-content:space-between;gap:8px;padding:5px 10px;font-size:12px;color:var(--t2);font-variant-numeric:tabular-nums}' +
      '.sil-list div b{font-weight:600;color:var(--t1)}' +
      '.sil-row{display:flex;gap:8px}' +
      '.sil-row .tgo{flex:1 1 0;width:auto;min-width:0}' +
      '.sil-ctl{display:flex;flex-direction:column;gap:6px;margin-top:10px}' +
      '.sil-off{opacity:.45;pointer-events:none}' +
      '.sil-later{margin-top:8px;font-size:12px;color:var(--t2)}';
    document.head.appendChild(st);
  }

  function build(body, api) {
    addStyle();
    var h = api.h, st = api.store('silence.params', null), saved = st.get() || {};
    var P = {
      thr: isFinite(saved.thr) ? saved.thr : -35,
      min: isFinite(saved.min) ? saved.min : 300,
      pad: isFinite(saved.pad) ? saved.pad : 80,
      ripple: saved.ripple === false ? false : true
    };
    function save() { st.set(P); }
    var raw = null, info = null, lay = null, plan = null, child = null, busy = false, stale = false;

    var ctl = h('div', 'sil-ctl');
    var nThr = api.ui.num('Threshold', -70, -10, 1, P.thr, 'dB', function (v) { P.thr = v; save(); markStale(); }, -35);
    var nMin = api.ui.num('Min silence', 50, 3000, 10, P.min, 'ms', function (v) { P.min = v; save(); markStale(); }, 300);
    var nPad = api.ui.num('Padding', 0, 500, 10, P.pad, 'ms', function (v) { P.pad = v; save(); if (raw) render(); }, 80);
    api.ui.hint(nThr.row, 'Quieter than this counts as silence. Raise it to cut more, lower it to cut less');
    api.ui.hint(nMin.row, 'Only silences at least this long are cut');
    api.ui.hint(nPad.row, 'Keeps this much silence on each side of speech so words are not clipped');
    ctl.appendChild(nThr.row); ctl.appendChild(nMin.row); ctl.appendChild(nPad.row);
    var sg = api.ui.seg([['ripple', 'Close gaps'], ['gap', 'Leave gaps']], P.ripple ? 'ripple' : 'gap', function (v) { P.ripple = v === 'ripple'; save(); }, '');
    api.ui.hint(sg.el, 'Close gaps moves the kept clips together on the layer\'s row. Other layers are not moved');
    sg.el.style.marginTop = '10px';

    var strip = h('div', 'sil-strip'), ruler = h('div', 'sil-ruler'), sum = h('div', 'sil-sum'), list = h('div', 'sil-list');
    strip.style.display = 'none'; ruler.style.display = 'none'; list.style.display = 'none';
    var rl = h('span'), rr = h('span'); ruler.appendChild(rl); ruler.appendChild(rr);

    var row = h('div', 'sil-row');
    var bA = h('button', 'tgo', 'Analyze'); bA.type = 'button';
    var bP = h('button', 'tgo tint', 'Cut silence'); bP.type = 'button'; bP.disabled = true;
    api.ui.hint(bA, 'Find the silent parts of the selected layer');
    api.ui.hint(bP, 'Split the layer, delete the silent parts and close the gaps (one undo)');
    row.appendChild(bA); row.appendChild(bP);

    var later = h('div', 'sil-later', 'Premiere support is coming later. Cut silence works in After Effects for now.'); later.style.display = 'none';

    body.appendChild(ctl); body.appendChild(sg.el); body.appendChild(row);
    body.appendChild(sum); body.appendChild(strip); body.appendChild(ruler); body.appendChild(list); body.appendChild(later);

    function say(msg, bad) { sum.textContent = msg || ''; sum.className = 'sil-sum' + (bad ? ' err' : ''); }
    function clearView() { plan = null; strip.style.display = 'none'; ruler.style.display = 'none'; list.style.display = 'none'; bP.disabled = true; }
    function markStale() { if (!raw) return; stale = true; bP.disabled = true; bA.textContent = 'Analyze again'; say('Settings changed. Analyze again to refresh the preview'); }

    function render() {
      if (!raw || !info) return;
      var dur = info.hi - info.lo;
      plan = computeCuts(raw, dur, P.pad / 1000);
      strip.innerHTML = ''; list.innerHTML = '';
      var i, el, k = 0;
      for (i = 0; i < plan.keep.length; i++) { el = h('i', 'k'); el.style.left = (plan.keep[i].s / dur * 100) + '%'; el.style.width = Math.max(0.3, (plan.keep[i].e - plan.keep[i].s) / dur * 100) + '%'; strip.appendChild(el); k += plan.keep[i].e - plan.keep[i].s; }
      for (i = 0; i < plan.cuts.length; i++) {
        el = h('i', 'c'); el.style.left = (plan.cuts[i].s / dur * 100) + '%'; el.style.width = Math.max(0.3, (plan.cuts[i].e - plan.cuts[i].s) / dur * 100) + '%'; strip.insertBefore(el, strip.firstChild);
        var r = h('div'), a = h('span', null, 'Cut ' + (i + 1) + ': ' + fmtT(plan.cuts[i].s) + ' to ' + fmtT(plan.cuts[i].e)), b = h('b', null, fmtD(plan.cuts[i].e - plan.cuts[i].s));
        r.appendChild(a); r.appendChild(b); list.appendChild(r);
      }
      rl.textContent = '0:00.0'; rr.textContent = fmtT(dur);
      var has = plan.cuts.length > 0 && plan.keep.length > 0;
      strip.style.display = ''; ruler.style.display = ''; list.style.display = plan.cuts.length ? '' : 'none';
      bP.disabled = !has; stale = false; bA.textContent = 'Analyze';
      if (!plan.cuts.length) say('No silence found at ' + P.thr + ' dB. Raise the threshold or shorten the minimum');
      else if (!plan.keep.length) say('Everything would be cut. Lower the threshold');
      else say('Keeps ' + fmtD(k) + ' of ' + fmtD(dur) + ', ' + plan.cuts.length + (plan.cuts.length === 1 ? ' cut' : ' cuts') + ', saves ' + fmtD(dur - k));
    }

    function parseJson(msg) { try { return JSON.parse(msg); } catch (e) { return null; } }

    function analyze() {
      if (busy) { if (child) { try { child.kill(); } catch (e) {} } return; }
      var ff = findFfmpeg(api);
      if (!ff) { clearView(); say('ffmpeg was not found. Install it (Windows: winget install Gyan.FFmpeg, Mac: brew install ffmpeg), then press Analyze again', true); return; }
      busy = true; bA.classList.add('busy'); bA.textContent = 'Cancel'; bP.disabled = true; say('Reading the selected layer...');
      function fail(m) { busy = false; child = null; bA.classList.remove('busy'); bA.textContent = 'Analyze'; clearView(); say(m, true); }
      api.call(TR, 'siphonMediaInfo', '', function (ok, msg) {
        if (!ok) { fail(msg); return; }
        var inf = parseJson(msg);
        if (!inf || !inf.path) { fail('Could not read the layer media'); return; }
        api.call(JSX, 'siphonSilInfo', '', function (ok2, msg2) {
          if (!ok2) { fail(msg2); return; }
          var l = parseJson(msg2);
          if (!l) { fail('Could not read the layer'); return; }
          if (l.remap) { fail('Time remap is on for this layer. Turn it off first'); return; }
          if (!(l.stretch > 0)) { fail('Reversed layers are not supported'); return; }
          if (!l.audio) { fail('This layer has no audio'); return; }
          if (!(inf.hi > inf.lo)) { fail('Could not work out the used part of the clip'); return; }
          try { if (!require('fs').existsSync(inf.path)) { fail('The media file is missing: ' + inf.path); return; } } catch (e) {}
          info = inf; lay = l; run(ff);
        });
      });
    }

    function run(ff) {
      var dur = info.hi - info.lo, err = '', killed = false, timer, t0 = Date.now(), tick;
      say('Analyzing ' + fmtD(dur) + ' of audio...');
      var args = ['-hide_banner', '-nostats', '-ss', String(info.lo), '-t', String(dur), '-i', info.path, '-vn', '-sn', '-dn', '-af', 'silencedetect=noise=' + P.thr + 'dB:d=' + (P.min / 1000), '-f', 'null', '-'];
      try { child = require('child_process').spawn(ff, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); }
      catch (e) { busy = false; child = null; bA.classList.remove('busy'); bA.textContent = 'Analyze'; say('Could not start ffmpeg: ' + e, true); return; }
      var thr = P.thr, mn = P.min;
      child.stderr.on('data', function (d) { err += d.toString(); if (err.length > 400000) err = err.slice(-200000); });
      tick = setInterval(function () { say('Analyzing ' + fmtD(dur) + ' of audio... ' + Math.round((Date.now() - t0) / 1000) + ' s'); }, 1000);
      timer = setTimeout(function () { killed = true; try { child.kill(); } catch (e) {} }, 600000);
      function end(code, spawnErr) {
        clearInterval(tick); clearTimeout(timer);
        if (!busy) return;
        busy = false; var c = child; child = null; bA.classList.remove('busy'); bA.textContent = 'Analyze';
        if (spawnErr) { clearView(); say('Could not run ffmpeg: ' + spawnErr.message, true); return; }
        if (code !== 0) {
          clearView();
          if (killed) say('Analysis timed out', true); else if (c && c.__cancel) say('Cancelled'); else say('ffmpeg failed: ' + (err.split('\n').filter(function (x) { return x; }).pop() || ('exit ' + code)), true);
          return;
        }
        raw = parseSilence(err, dur); P.thr = thr; P.min = mn;
        render();
      }
      child.on('error', function (e) { end(-1, e); });
      child.on('close', function (code) { end(code); });
      var origKill = child.kill; child.kill = function () { child.__cancel = true; return origKill.apply(child, arguments); };
    }

    function apply() {
      if (!plan || !plan.keep.length || !info || !lay || busy) return;
      var keep = plan.keep.map(function (k) { return (info.lo + k.s).toFixed(4) + '-' + (info.lo + k.e).toFixed(4); }).join(',');
      var a = 'idx=' + lay.idx + ';name=' + encodeURIComponent(lay.name) + ';in=' + lay['in'] + ';keep=' + keep + ';ripple=' + (P.ripple ? 1 : 0);
      api.run(bP, JSX, 'siphonSilApply', a, function (ok, msg) {
        if (ok) { raw = null; clearView(); say(msg); bA.textContent = 'Analyze'; } else say(msg, true);
      });
    }
    bA.onclick = analyze; bP.onclick = apply;

    /* Premiere: greyed */
    function hostSync(app) {
      var pp = app === 'PPRO';
      [ctl, sg.el, row].forEach(function (e) { e.classList.toggle('sil-off', pp); });
      bA.disabled = pp; if (pp) bP.disabled = true;
      later.style.display = pp ? '' : 'none';
    }
    api.onHost(hostSync);
  }

  window.SiphonTools.register({ id: 'silence', title: 'Cut silence', order: 90, hosts: ['AE', 'PPRO'], build: build });
})();
