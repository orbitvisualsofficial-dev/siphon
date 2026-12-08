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
  /* Loudness windows (dB, one per hop seconds) -> silences of at least minSec below thr. Same shape as parseSilence's output. */
  function detect(db, hop, thr, minSec, dur) {
    var out = [], i = 0, n = db.length, j;
    while (i < n) {
      if (db[i] < thr) {
        j = i; while (j < n && db[j] < thr) j++;
        var s = i * hop, e = Math.min(dur, j * hop);
        if (e - s >= minSec) out.push({ s: s, e: e });
        i = j;
      } else i++;
    }
    return out;
  }
  /* mono 16-bit samples -> {db: Float32Array of RMS dB per hop window, pk: Float32Array of peak dB per column} */
  function analyse(pcm, rate, hop, cols) {
    var w = Math.max(1, Math.round(rate * hop)), nw = Math.ceil(pcm.length / w), db = new Float32Array(nw), i, k, a, acc, v;
    for (i = 0; i < nw; i++) {
      acc = 0; a = i * w; var b = Math.min(pcm.length, a + w);
      for (k = a; k < b; k++) { v = pcm[k] / 32768; acc += v * v; }
      v = Math.sqrt(acc / Math.max(1, b - a)); db[i] = v > 1e-6 ? 20 * Math.log(v) / Math.LN10 : -120;
    }
    var pk = new Float32Array(cols), per = pcm.length / cols;
    for (i = 0; i < cols; i++) {
      var lo = Math.floor(i * per), hi = Math.min(pcm.length, Math.max(lo + 1, Math.floor((i + 1) * per))), m = 0;
      for (k = lo; k < hi; k++) { v = pcm[k]; if (v < 0) v = -v; if (v > m) m = v; }
      pk[i] = m > 0 ? 20 * Math.log(m / 32768) / Math.LN10 : -120;
    }
    return { db: db, pk: pk };
  }
  try { window.SiphonSilence = { parseSilence: parseSilence, computeCuts: computeCuts, detect: detect, analyse: analyse }; } catch (e0) {}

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
      '.sil-strip{position:relative;flex:1 1 auto;min-height:120px;border-radius:8px;overflow:hidden;background:var(--s2)}' +
      '.sil-pop{position:fixed;left:10px;right:10px;top:132px;height:280px;z-index:400;display:flex;flex-direction:column;gap:6px;padding:12px 12px 10px;border-radius:14px;background:var(--bg,#1c1c1e);border:1px solid var(--line-2,rgba(255,255,255,.12));box-shadow:0 18px 50px rgba(0,0,0,.6);pointer-events:none;opacity:0;transform:translateY(6px) scale(.985);transition:opacity .16s ease,transform .16s ease}' +
      '.sil-pop.on{opacity:1;transform:none}' +
      '.sil-pop .sil-pt{flex:none;font-size:12px;font-weight:600;color:var(--t1)}' +
      '.sil-strip canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block}' +
      '.sil-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:0 14px;text-align:center;font-size:12px;color:var(--t3)}' +
      '.sil-ruler{flex:none;display:flex;justify-content:space-between;margin-top:4px;font-size:11px;color:var(--t3);font-variant-numeric:tabular-nums}' +
      '.sil-sum{flex:none;margin-top:6px;font-size:12.5px;line-height:17px;color:var(--t1);min-height:17px}' +
      '.sil-sum.err{color:var(--accent)}' +
      '.sil-bar{position:relative;flex:none;height:6px;margin-top:8px;border-radius:3px;overflow:hidden;background:rgba(255,69,58,.75)}' +
      '.sil-bar i{position:absolute;top:0;bottom:0;background:var(--accent)}' +
      '.sil-list{flex:0 1 auto;min-height:0;margin-top:8px;max-height:112px;overflow-y:auto;border-radius:8px;background:var(--s2)}' +
      '.sil-list div{display:flex;justify-content:space-between;gap:8px;padding:5px 10px;font-size:12px;color:var(--t2);font-variant-numeric:tabular-nums}' +
      '.sil-list div b{font-weight:600;color:var(--t1)}' +
      '.sil-row{flex:none;display:flex;gap:8px}' +
      '.sil-row .tgo{flex:1 1 0;width:auto;min-width:0}' +
      '.sil-ctl{flex:none;display:flex;flex-direction:column;gap:6px;margin-top:10px}' +
      '.sil-off{opacity:.45;pointer-events:none}' +
      '.sil-later{flex:none;margin-top:8px;font-size:12px;color:var(--t2)}';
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
    var A = null, info = null, lay = null, plan = null, child = null, busy = false, cv = null, cx = null, rafId = 0;

    var ctl = h('div', 'sil-ctl');
    var nThr = api.ui.num('Threshold', -70, -10, 1, P.thr, 'dB', function (v) { P.thr = v; save(); live(); }, -35);
    var nMin = api.ui.num('Min gap', 50, 3000, 10, P.min, 'ms', function (v) { P.min = v; save(); live(); }, 300);
    var nPad = api.ui.num('Padding', 0, 500, 10, P.pad, 'ms', function (v) { P.pad = v; save(); live(); }, 80);
    api.ui.hint(nThr.row, 'Threshold (dB): quieter than this counts as silence (the dashed line on the waveform). Raise it to cut more');
    api.ui.hint(nMin.row, 'Min gap (ms): only silences at least this long are cut. Shorter pauses are kept');
    api.ui.hint(nPad.row, 'Padding (ms): keeps this much silence on each side of speech so words are not clipped');
    ctl.appendChild(nThr.row); ctl.appendChild(nMin.row); ctl.appendChild(nPad.row);
    var sg = api.ui.seg([['ripple', 'Close gaps'], ['gap', 'Leave gaps']], P.ripple ? 'ripple' : 'gap', function (v) { P.ripple = v === 'ripple'; save(); }, '');
    api.ui.hint(sg.el, 'Close gaps moves the kept clips together on the layer\'s row. Other layers are not moved');
    sg.el.style.marginTop = '10px'; sg.el.style.flex = 'none';

    var strip = h('div', 'sil-strip'), ruler = h('div', 'sil-ruler'), sum = h('div', 'sil-sum'), list = h('div', 'sil-list');
    ruler.style.display = 'none'; list.style.display = 'none';
    var ph = h('div', 'sil-ph', 'Select a clip and press Analyze. The waveform shows here, with the parts that will be cut in red'); strip.appendChild(ph);
    var rl = h('span'), rr = h('span'); ruler.appendChild(rl); ruler.appendChild(rr);

    var row = h('div', 'sil-row');
    var bA = h('button', 'tgo', 'Analyze'); bA.type = 'button';
    var bP = h('button', 'tgo tint', 'Cut silence'); bP.type = 'button'; bP.disabled = true;
    api.ui.hint(bA, 'Find the silent parts of the selected layer');
    api.ui.hint(bP, 'Split the layer, delete the silent parts and close the gaps (one undo)');
    row.appendChild(bA); row.appendChild(bP);

    var later = h('div', 'sil-later', 'Premiere support is coming later. Cut silence works in After Effects for now.'); later.style.display = 'none';

    /* live result: a thin bar of the analysed clip, kept time in the accent colour, cut time red (follows the sliders) */
    var bar = h('div', 'sil-bar'); bar.style.display = 'none';
    api.ui.hint(bar, 'Kept (blue) and cut (red) parts of the analysed clip. Hover the card for the waveform');
    body.appendChild(ctl); body.appendChild(sg.el); body.appendChild(row);
    body.appendChild(bar); body.appendChild(sum); body.appendChild(later);
    /* the waveform lives in a large popup that shows while the pointer is over the Cut silence card (it follows the sliders live) */
    var pop = h('div', 'sil-pop'), pt = h('div', 'sil-pt', 'Cut silence preview');
    pop.appendChild(pt); pop.appendChild(strip); pop.appendChild(ruler); document.body.appendChild(pop);
    var popTimer = 0, nat = false, natPk = null;
    /* Windows: the shortcut helper draws the preview in its own window beside the panel (over the AE timeline), like the wheel and the FX console.
       Without a running helper (or on Mac) the in-panel popup below is the fallback. */
    function nativeOK() {
      var K = window.SiphonKeys;
      try { return !!(K && typeof K.send === 'function' && typeof K.status === 'function' && K.status().ready && /win/i.test(navigator.platform || navigator.userAgent || '')); } catch (e) { return false; }
    }
    function sendNative(show) {
      var K = window.SiphonKeys, m = { type: 'wave', show: show ? 1 : 0 }, d = window.devicePixelRatio || 1;
      if (show) {
        if (A && plan && info) {
          m.dur = info.hi - info.lo; m.thr = P.thr; m.sum = sum.textContent || '';
          m.cuts = plan.cuts.map(function (c) { return [Math.round(c.s * 1000) / 1000, Math.round(c.e * 1000) / 1000]; });
          if (natPk !== A) { m.pk = Array.prototype.map.call(A.pk, function (v) { return Math.round(v); }); natPk = A; }
        } else { m.pk = []; m.cuts = []; natPk = null; }
        m.px = Math.round((window.screenX || 0) * d); m.py = Math.round((window.screenY || 0) * d);
        m.pw = Math.round((window.outerWidth || window.innerWidth || 0) * d); m.ph = Math.round((window.outerHeight || window.innerHeight || 0) * d);
      }
      try { K.send(m); } catch (e) {}
    }
    function popShow(on) {
      clearTimeout(popTimer);
      if (on) {
        if (!nat && nativeOK()) { nat = true; natPk = null; pop.classList.remove('on'); sendNative(true); return; }
        if (nat) return;
        pop.classList.add('on'); if (A && plan) drawWave();
      } else {
        if (nat) { nat = false; sendNative(false); return; }
        popTimer = setTimeout(function () { pop.classList.remove('on'); }, 120);
      }
    }
    document.addEventListener('pointerover', function (e) {
      var t = e.target; var c = t && t.closest ? t.closest('[data-id=silence]') : null;
      popShow(!!c && body.isConnected && !!c.contains(body));
    });
    document.addEventListener('pointerleave', function () { popShow(false); });
    window.addEventListener('blur', function () { popShow(false); });

    function say(msg, bad) { sum.textContent = msg || ''; sum.className = 'sil-sum' + (bad ? ' err' : ''); }
    function paintBar() {
      if (!plan || !info) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
      var dur = info.hi - info.lo, k2, html = '';
      for (k2 = 0; k2 < plan.keep.length; k2++) html += '<i style="left:' + (plan.keep[k2].s / dur * 100).toFixed(3) + '%;width:' + Math.max(0.4, (plan.keep[k2].e - plan.keep[k2].s) / dur * 100).toFixed(3) + '%"></i>';
      bar.innerHTML = html; bar.style.display = '';
    }
    function clearView() { plan = null; A = null; paintBar(); ph.style.display = ''; if (cv) cv.style.display = 'none'; ruler.style.display = 'none'; list.style.display = 'none'; bP.disabled = true; }
    function live() { if (!A || rafId) return; rafId = requestAnimationFrame(function () { rafId = 0; render(); }); }

    /* waveform: dB-scaled peaks, red where the plan cuts, dashed lines at the threshold */
    function drawWave() {
      if (nat) { setTimeout(function () { if (nat) sendNative(true); }, 0); return; }   /* the helper window shows the live preview (after the summary text updated) */
      if (!A || !plan) return;
      if (!cv) { cv = document.createElement('canvas'); strip.appendChild(cv); }
      cv.style.display = ''; ph.style.display = 'none';
      var W = strip.clientWidth || 300, H = strip.clientHeight || 72, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      var c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
      var dur = info.hi - info.lo, N = A.pk.length, mid = H / 2, FL = -80, RED = '#ff453a', acc = (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '').replace(/^\s+|\s+$/g, '') || '#0a84ff';
      function fh(d) { return Math.max(0, Math.min(1, (d - FL) / -FL)) * (mid - 2); }
      var i, x, cut = plan.cuts;
      c.fillStyle = 'rgba(255,69,58,0.20)';
      for (i = 0; i < cut.length; i++) c.fillRect(cut[i].s / dur * W, 0, Math.max(1, (cut[i].e - cut[i].s) / dur * W), H);
      var ci = 0;
      for (x = 0; x < W; x++) {
        var t = (x + 0.5) / W * dur, lo = Math.floor(x / W * N), hi = Math.max(lo + 1, Math.floor((x + 1) / W * N)), m = -120, k;
        for (k = lo; k < hi && k < N; k++) if (A.pk[k] > m) m = A.pk[k];
        while (ci < cut.length && cut[ci].e < t) ci++;
        var inCut = ci < cut.length && t >= cut[ci].s && t <= cut[ci].e, hh = Math.max(0.5, fh(m));
        c.fillStyle = inCut ? RED : acc; c.fillRect(x, mid - hh, 1, hh * 2);
      }
      var ty = fh(P.thr);
      c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 1; c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(0, mid - ty); c.lineTo(W, mid - ty); c.moveTo(0, mid + ty); c.lineTo(W, mid + ty); c.stroke(); c.setLineDash([]);
    }
    try { if (window.ResizeObserver) new ResizeObserver(function () { if (A && strip.clientWidth) drawWave(); }).observe(strip); } catch (e5) {}

    function render() {
      if (!A || !info) return;
      var dur = info.hi - info.lo;
      var rawS = detect(A.db, A.hop, P.thr, P.min / 1000, dur);
      plan = computeCuts(rawS, dur, P.pad / 1000);
      list.innerHTML = '';
      var i, k = 0;
      for (i = 0; i < plan.keep.length; i++) k += plan.keep[i].e - plan.keep[i].s;
      for (i = 0; i < plan.cuts.length; i++) {
        var r = h('div'), a = h('span', null, 'Cut ' + (i + 1) + ': ' + fmtT(plan.cuts[i].s) + ' to ' + fmtT(plan.cuts[i].e)), b = h('b', null, fmtD(plan.cuts[i].e - plan.cuts[i].s));
        r.appendChild(a); r.appendChild(b); list.appendChild(r);
      }
      rl.textContent = '0:00.0'; rr.textContent = fmtT(dur);
      var has = plan.cuts.length > 0 && plan.keep.length > 0;
      ruler.style.display = ''; list.style.display = plan.cuts.length ? '' : 'none';
      drawWave(); paintBar();
      bP.disabled = !has;
      if (!plan.cuts.length) say('No silence at ' + P.thr + ' dB. Raise the threshold or shorten the minimum');
      else if (!plan.keep.length) say('Everything would be cut. Lower the threshold');
      else say('Keeps ' + fmtD(k) + ' of ' + fmtD(dur) + ' \u00b7 ' + plan.cuts.length + (plan.cuts.length === 1 ? ' cut' : ' cuts') + ' \u00b7 saves ' + fmtD(dur - k));
    }

    function parseJson(msg) { try { return JSON.parse(msg); } catch (e) { return null; } }

    function analyze() {
      if (busy) { if (child) { child.__cancel = true; try { child.kill(); } catch (e) {} } return; }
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

    /* ffmpeg decodes the used range to mono 8 kHz raw PCM; everything else (levels, silences, cuts, waveform) is computed here so the sliders are live */
    var RATE = 8000, HOP = 0.01;
    function run(ff) {
      var dur = info.hi - info.lo, err = '', chunks = [], got = 0, killed = false, timer, t0 = Date.now(), tick, expect = dur * RATE * 2;
      say('Analyzing ' + fmtD(dur) + ' of audio...');
      var args = ['-hide_banner', '-nostats', '-loglevel', 'error', '-ss', String(info.lo), '-t', String(dur), '-i', info.path, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'];
      try { child = require('child_process').spawn(ff, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { busy = false; child = null; bA.classList.remove('busy'); bA.textContent = 'Analyze'; say('Could not start ffmpeg: ' + e, true); return; }
      var me = child;
      me.stdout.on('data', function (d) { chunks.push(d); got += d.length; });
      me.stderr.on('data', function (d) { err += d.toString(); if (err.length > 20000) err = err.slice(-10000); });
      tick = setInterval(function () { say('Analyzing ' + fmtD(dur) + ' of audio... ' + Math.min(99, Math.round(got / expect * 100)) + '%'); }, 400);
      timer = setTimeout(function () { killed = true; try { me.kill(); } catch (e) {} }, 600000);
      function end(code, spawnErr) {
        clearInterval(tick); clearTimeout(timer);
        if (!busy || child !== me) return;
        busy = false; child = null; bA.classList.remove('busy'); bA.textContent = 'Analyze';
        if (spawnErr) { clearView(); say('Could not run ffmpeg: ' + spawnErr.message, true); return; }
        if (code !== 0 || !got) {
          clearView();
          if (killed) say('Analysis timed out', true); else if (me.__cancel) say('Cancelled'); else say('ffmpeg failed: ' + (err.split('\n').filter(function (x) { return x; }).pop() || ('exit ' + code)), true);
          return;
        }
        var buf = Buffer.concat(chunks, got), pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (got - (got % 2))));
        A = analyse(pcm, RATE, HOP, 2400); A.hop = HOP;
        render();
      }
      me.on('error', function (e) { end(-1, e); });
      me.on('close', function (code) { end(code); });
    }

    function apply() {
      if (!plan || !plan.keep.length || !info || !lay || busy) return;
      var keep = plan.keep.map(function (k) { return (info.lo + k.s).toFixed(4) + '-' + (info.lo + k.e).toFixed(4); }).join(',');
      var a = 'idx=' + lay.idx + ';name=' + encodeURIComponent(lay.name) + ';in=' + lay['in'] + ';keep=' + keep + ';ripple=' + (P.ripple ? 1 : 0);
      api.run(bP, JSX, 'siphonSilApply', a, function (ok, msg) {
        if (ok) { clearView(); say(msg); } else say(msg, true);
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
