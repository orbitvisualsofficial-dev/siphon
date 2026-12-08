/* Siphon Transcribe mode: Vaani (local Whisper transcriber) inside the panel.
   Vaani stays the engine (a local LocalTranscriber install, read-only here). This file starts/reuses/stops its server on
   127.0.0.1:8765 and re-creates Vaani's UI on top of its /api/jobs API. Plain ES5, no globals, no global key handlers.
   All server calls go through node's http (no Origin header): the server answers 403 to a file:// page's fetch/XHR. */
(function () {
  'use strict';
  var cp = require('child_process'), fs = require('fs'), path = require('path'), http = require('http');

  var HOST = '127.0.0.1', PORT = 8765;
  try { var tp = parseInt(process.env.SIPHON_TRANSCRIBE_TEST_PORT, 10); if (tp > 1024 && tp < 65536) PORT = tp; } catch (e) {}   /* smoke tests only; never set in normal use */
  var DEFAULT_DIR = (function () { try { return require('path').join(require('os').homedir(), 'LocalTranscriber'); } catch (e) { return 'LocalTranscriber'; } })();
  var START_TIMEOUT_MS = 60000;          // wait for /api/health after starting the engine
  var IDLE_MS = 10 * 60 * 1000;          // stop an engine Siphon started after this long with no job and the tab unused
  var KEY_TR = 'siphon.transcribe';
  var DEFAULT_HINT = 'Haan bhai, aaj hum video editing seekhenge. Sabse pehle effect lagayenge, phir preview dekhenge, toh chalo shuru karte hain.';

  /* ================= low level http (node) ================= */
  function parse(buf) { try { return JSON.parse(buf.toString('utf8')); } catch (e) { return {}; } }

  /* rq(method, urlPath, jsonBodyString|null, timeoutMs, cb(err, status, buffer, headers)) */
  function rq(method, p, body, ms, cb) {
    var done = false;
    function fin(a, b, c, d) { if (done) return; done = true; cb(a, b, c, d); }
    var headers = {}, buf = null;
    if (body !== null && body !== undefined) { buf = Buffer.from(body, 'utf8'); headers['Content-Type'] = 'application/json'; headers['Content-Length'] = buf.length; }
    else if (method === 'POST') headers['Content-Length'] = 0;
    var req;
    try {
      req = http.request({ host: HOST, port: PORT, method: method, path: p, headers: headers, agent: false }, function (res) {
        var chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () { fin(null, res.statusCode, Buffer.concat(chunks), res.headers); });
        res.on('error', function (e) { fin(e); });
      });
    } catch (e) { fin(e); return null; }
    req.on('error', function (e) { fin(e); });
    if (ms) req.setTimeout(ms, function () { req.destroy(); fin(new Error('timeout')); });
    if (buf) req.write(buf);
    req.end();
    return req;
  }

  /* ================= server manager ================= */
  var SV = (function () {
    var child = null, ours = false, starting = null, lastErr = '', state = 'unknown', listener = null;

    function setState(s) { state = s; if (listener) { try { listener(s); } catch (e) {} } }
    function pyPath(dir) { if (P && !P.isWin) return path.join(dir, '.venv', 'bin', 'python'); return path.join(dir, '.venv', 'Scripts', 'pythonw.exe'); }

    /* returns '' when the install looks usable, otherwise a message for the tab */
    function check(dir) {
      dir = String(dir || '').trim();
      if (!dir) return 'No Vaani folder is set. Enter the folder of Vaani (Local Transcriber) below.';
      try { if (!fs.statSync(dir).isDirectory()) throw new Error('x'); } catch (e) { return 'Vaani folder not found: ' + dir; }
      if (!fs.existsSync(path.join(dir, 'app', 'main.py'))) return 'This does not look like Vaani (app\\main.py is missing in ' + dir + ').';
      if (!fs.existsSync(pyPath(dir))) return 'Vaani\'s Python is missing: ' + pyPath(dir);
      return '';
    }

    function health(cb) {
      rq('GET', '/api/health', null, 2500, function (err, st, buf) {
        var other = new Error('Port ' + PORT + ' is used by another program (it answers, but it is not Vaani). Close that program and try again.');
        other.other = true;
        if (err) { cb(err); return; }
        if (st !== 200) { cb(other); return; }
        var d = parse(buf);
        if (!d || !d.app) { cb(other); return; }
        cb(null, d);
      });
    }

    function killTree(c) {
      try {
        if (!c) return;
        if (process.platform === 'win32' && c.pid) cp.spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else { if (P && c.pid) P.killTree(c.pid); c.kill(); }
      } catch (e) { try { c.kill(); } catch (x) {} }
    }

    /* Crash-proof cleanup. The engine we start is recorded in %APPDATA%\Siphon\vaani-engine.json together with the panel process that owns it,
       and a tiny hidden PowerShell watcher kills exactly that engine tree when the owner process disappears (panel closed, host quit or crashed).
       Only a process we started, still named pythonw, is ever touched. */
    var PIDFILE = P ? path.join(P.dataDir(), 'vaani-engine.json') : path.join(process.env.APPDATA || '', 'Siphon', 'vaani-engine.json');
    function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
    function isPythonw(pid) {
      if (P && !P.isWin) return P.procNameHas(pid, 'python');
      try {
        var r = cp.spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8', timeout: 4000 });
        return /pythonw/i.test(String(r.stdout || ''));
      } catch (e) { return false; }
    }
    function writePid(pid) {
      try { fs.mkdirSync(path.dirname(PIDFILE), { recursive: true }); fs.writeFileSync(PIDFILE, JSON.stringify({ pid: pid, owner: process.pid, t: Date.now() })); } catch (e) {}
    }
    function clearPid(pid) {
      try { var j = JSON.parse(fs.readFileSync(PIDFILE, 'utf8')); if (!pid || j.pid === pid) fs.unlinkSync(PIDFILE); } catch (e) {}
    }
    function watch(pid) {
      if (process.platform !== 'win32') return;
      try {
        var ps = '$o=' + process.pid + ';$c=' + pid + ';' +
          'while($true){ if(-not (Get-Process -Id $o -ErrorAction SilentlyContinue)){break}; if(-not (Get-Process -Id $c -ErrorAction SilentlyContinue)){exit}; Start-Sleep -Seconds 2 };' +
          "$p=Get-Process -Id $c -ErrorAction SilentlyContinue; if($p -and $p.ProcessName -eq 'pythonw'){ & taskkill /PID $c /T /F | Out-Null }";
        var w = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { detached: true, windowsHide: true, stdio: 'ignore' });
        w.on('error', function () {});
        w.unref();
      } catch (e) {}
    }
    /* at startup: an engine a previous panel started whose owner is gone (watcher died too) is stopped */
    function sweep() {
      try {
        var j = JSON.parse(fs.readFileSync(PIDFILE, 'utf8'));
        if (!j || !j.pid) { fs.unlinkSync(PIDFILE); return; }
        if (j.owner && alive(j.owner) && j.owner !== process.pid) return;   /* another open panel still owns it */
        if (j.owner === process.pid) return;
        if (alive(j.pid) && isPythonw(j.pid)) { if (P && !P.isWin) P.killTree(j.pid); else cp.spawnSync('taskkill', ['/PID', String(j.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 6000 }); }
        fs.unlinkSync(PIDFILE);
      } catch (e) {}
    }

    /* Start (or reuse) the engine. cb(err, healthData). Only a child spawned here is ever killed by us. */
    function ensure(dir, cb) {
      health(function (err, d) {
        if (!err && d) { if (!child) setState('external'); cb(null, d); return; }
        if (starting) { starting.push(cb); return; }
        if (err && err.other) { lastErr = err.message; setState('failed'); cb(err); return; }
        var bad = check(dir);
        if (bad) { lastErr = bad; setState('missing'); cb(new Error(bad)); return; }
        starting = [cb]; setState('starting'); lastErr = '';
        var c, finished = false, deadline = Date.now() + START_TIMEOUT_MS;
        function finish(e, data) {
          if (finished) return; finished = true;
          var q = starting || []; starting = null;
          if (e) { lastErr = e.message || String(e); setState('failed'); if (c && c.exitCode === null) killTree(c); if (child === c) { child = null; ours = false; } }
          else { ours = !!(child && child.exitCode === null); setState(ours ? 'ours' : 'external'); }
          for (var i = 0; i < q.length; i++) { try { q[i](e || null, data); } catch (x) {} }
        }
        try {
          c = cp.spawn(pyPath(dir), ['-m', 'uvicorn', 'app.main:app', '--host', HOST, '--port', String(PORT)],
            { cwd: dir, windowsHide: true, detached: false, stdio: 'ignore' });
        } catch (e) { finish(e); return; }
        child = c;
        if (c.pid) { writePid(c.pid); watch(c.pid); }
        c.on('error', function (e) { finish(e); });
        c.on('exit', function (code) {
          if (child === c) { child = null; ours = false; }
          clearPid(c.pid);
          if (!finished) { setTimeout(function () { if (!finished) finish(new Error('The engine stopped right after starting (exit code ' + code + '). Another copy may be using port ' + PORT + ', or run Vaani by hand to see the error.')); }, 1200); }
          else setState('stopped');
        });
        (function tick() {
          if (finished) return;
          health(function (e2, d2) {
            if (finished) return;
            if (!e2 && d2) { finish(null, d2); return; }
            if (Date.now() > deadline) { finish(new Error('The engine did not answer within ' + Math.round(START_TIMEOUT_MS / 1000) + ' s.')); return; }
            setTimeout(tick, 700);
          });
        })();
      });
    }

    /* Stop only an engine this panel started. cb(stopped) */
    function stop(cb) {
      if (!child || !ours) { if (cb) cb(false); return; }
      var c = child; child = null; ours = false; setState('stopped');
      rq('POST', '/api/quit', null, 2000, function () {
        setTimeout(function () { if (c.exitCode === null) killTree(c); if (cb) cb(true); }, 1500);
      });
    }

    function killNow() { if (child && ours) { var c = child; child = null; ours = false; killTree(c); clearPid(c.pid); } }

    return {
      sweep: sweep, check: check, health: health, ensure: ensure, stop: stop, killNow: killNow, pyPath: pyPath,
      isOurs: function () { return !!(child && ours); },
      isStarting: function () { return !!starting; },
      state: function () { return state; },
      lastError: function () { return lastErr; },
      onState: function (fn) { listener = fn; },
      markDown: function () { if (state === 'external') setState('stopped'); },
      rq: rq, parse: parse, constants: { HOST: HOST, PORT: PORT, START_TIMEOUT_MS: START_TIMEOUT_MS, IDLE_MS: IDLE_MS, DEFAULT_DIR: DEFAULT_DIR }
    };
  })();

  /* plain node (smoke tests): export the server manager and stop here */
  if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports = SV; return; }

  /* ================= settings ================= */
  var $ = function (id) { return document.getElementById(id); };
  var DEF = { dir: DEFAULT_DIR, lang: 'auto', translate: false, vad: true, hint: '', hintTouched: false,
    maxChars: 42, maxLines: 2, maxDur: 6, maxWords: 0, gapClose: 1, fps: '30', optOpen: true, engOpen: false };
  var S = loadSettings();
  function loadSettings() {
    var o = {}, k, j = {};
    for (k in DEF) o[k] = DEF[k];
    try { j = JSON.parse(localStorage.getItem(KEY_TR) || '{}') || {}; } catch (e) { j = {}; }
    for (k in DEF) if (j[k] !== undefined && j[k] !== null && typeof j[k] === typeof DEF[k]) o[k] = j[k];
    return o;
  }
  function save() { try { localStorage.setItem(KEY_TR, JSON.stringify(S)); } catch (e) {} }

  /* ================= small helpers ================= */
  var th;
  function toast(msg, ms) {
    if (typeof window.toast === 'function') { window.toast(msg, ms); return; }
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.remove('hide');
    clearTimeout(th); th = setTimeout(function () { t.classList.add('hide'); }, ms || 2600);
  }
  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function txt(tag, cls, s) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = s; return e; }
  function p2(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(s) { var m = Math.floor(s / 60), r = s - m * 60, t = r.toFixed(1); if (t.length < 4) t = '0' + t; return p2(m) + ':' + t; }
  function fmtSize(b) { return b > 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function fmtElapsed(s) { s = Math.round(s); return Math.floor(s / 60) + 'm ' + p2(s % 60) + 's'; }
  function fileUrl(p) { return 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F'); }
  function detailOf(buf, fallback) { var d = parse(buf); return typeof d.detail === 'string' ? d.detail : fallback; }
  var LANGS = [['auto', 'Auto-detect'], ['hi', 'Hindi'], ['en', 'English'], ['ur', 'Urdu'], ['pa', 'Punjabi'], ['bn', 'Bengali'], ['mr', 'Marathi'], ['gu', 'Gujarati'], ['ta', 'Tamil'], ['te', 'Telugu'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']];
  var FINISHED = { done: 1, error: 1, cancelled: 1 };

  /* ================= state ================= */
  var built = false, active = false, lastUse = Date.now(), seq = 0;
  var file = null;                 /* {name, path, size} chosen but not necessarily submitted */
  var jobs = [], cur = null;       /* all jobs (newest last), the one shown in the editor */
  var extJobs = [];                /* jobs started by other screens through SiphonTranscribe.submitFile (Captions); no UI row here */
  var defaultHint = DEFAULT_HINT, healthTimer = null, idleTimer = null, healthBusy = false, folderMsg = '';
  var els = {};

  function touch() { lastUse = Date.now(); }
  function jobActive(J) { return !FINISHED[J.state]; }
  function anyActive() { var i; for (i = 0; i < jobs.length; i++) if (jobActive(jobs[i])) return true; for (i = 0; i < extJobs.length; i++) if (jobActive(extJobs[i])) return true; return false; }
  function anyResults() { for (var i = 0; i < jobs.length; i++) if (jobs[i].state === 'done' && !jobs[i].gone) return true; return false; }

  /* ================= build UI ================= */
  function field(label, input) { var l = h('label', 'tr-f'); l.appendChild(h('span', '', label)); l.appendChild(input); return l; }
  function numInput(key, min, max, step) {
    var i = h('input'); i.type = 'number'; i.min = min; i.max = max; if (step) i.step = step; i.value = S[key];
    i.onchange = function () { var v = parseFloat(i.value); S[key] = isNaN(v) ? DEF[key] : v; save(); };
    return i;
  }
  function chkRow(label, key) {
    var l = h('label', 'tr-chk'); l.appendChild(h('span', '', label));
    var c = h('input'); c.type = 'checkbox'; c.checked = !!S[key];
    c.onchange = function () { S[key] = c.checked; save(); };
    l.appendChild(c); return l;
  }
  function section(id, title, bodyEl, openKey) {
    var c = h('div', 'tr-card tr-fold' + (S[openKey] ? ' open' : ''));
    var hd = h('button', 'tr-fhead', '<span>' + title + '</span><i class="tr-chev"></i>');
    hd.type = 'button'; hd.setAttribute('aria-expanded', S[openKey] ? 'true' : 'false');
    hd.onclick = function () { var o = !c.classList.contains('open'); c.classList.toggle('open', o); hd.setAttribute('aria-expanded', o ? 'true' : 'false'); S[openKey] = o; save(); touch(); if (o) fitAll(); };
    var bd = h('div', 'tr-fbody'); bd.appendChild(bodyEl);
    c.appendChild(hd); c.appendChild(bd); els[id] = c; return c;
  }

  function build() {
    if (built) return; built = true;
    var body = $('trBody'), sec = $('transcribe');
    /* any use of the tab (not global key handlers: listeners on the section only) keeps the idle timer from stopping the engine */
    ['click', 'input', 'change', 'dragover', 'scroll'].forEach(function (ev) { sec.addEventListener(ev, touch, true); });

    /* engine line */
    var eng = h('div', 'tr-eng');
    els.engText = h('span', 'tr-engtext', 'Engine: checking...');
    els.engBtn = h('button', 'mini tr-engbtn', 'Stop'); els.engBtn.type = 'button'; els.engBtn.classList.add('hide');
    els.engBtn.onclick = onEngBtn;
    eng.appendChild(els.engText); eng.appendChild(els.engBtn); body.appendChild(eng);
    els.health = h('div', 'tr-small tr-health', ''); body.appendChild(els.health);
    els.warn = h('div', 'tr-warn hide'); body.appendChild(els.warn);

    /* drop zone */
    var dz = h('div', 'tr-card');
    els.drop = h('div', 'tr-drop', 'Drop a video or audio file here<small>or click to choose</small>');
    els.drop.tabIndex = 0;
    els.file = h('input'); els.file.type = 'file'; els.file.className = 'hide';
    els.file.accept = 'audio/*,video/*,.mkv,.m4a,.aac,.flac,.opus,.wma,.ts';
    els.fileinfo = h('div', 'tr-fileinfo hide');
    els.drop.onclick = function () { els.file.click(); };
    els.drop.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.file.click(); } };
    els.file.onchange = function () { pickFile(els.file.files && els.file.files[0]); els.file.value = ''; };
    ['dragover', 'dragenter'].forEach(function (ev) { els.drop.addEventListener(ev, function (e) { e.preventDefault(); els.drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { els.drop.addEventListener(ev, function (e) { e.preventDefault(); els.drop.classList.remove('over'); }); });
    els.drop.addEventListener('drop', function (e) {
      var fl = e.dataTransfer && e.dataTransfer.files;
      if (fl && fl.length > 1) toast('Using the first file only');
      pickFile(fl && fl[0]);
    });
    dz.appendChild(els.drop); dz.appendChild(els.file); dz.appendChild(els.fileinfo);
    if (CS.host() === 'PPRO' || CS.host() === 'AEFT') {
      els.useSel = h('button', 'mini tr-usesel', 'Use selected clip'); els.useSel.type = 'button';
      els.useSel.title = CS.host() === 'PPRO' ? 'Use the media of the clip selected in the timeline' : 'Use the file of the selected layer';
      els.useSel.onclick = useSelected; dz.appendChild(els.useSel);
    }
    body.appendChild(dz);

    /* options */
    var ow = h('div');
    var g1 = h('div', 'tr-grid');
    els.lang = h('select'); LANGS.forEach(function (l) { var o = h('option', '', l[1]); o.value = l[0]; els.lang.appendChild(o); });
    els.lang.value = S.lang; els.lang.onchange = function () { S.lang = els.lang.value; save(); };
    g1.appendChild(field('Language', els.lang));
    els.maxChars = numInput('maxChars', 10, 100); g1.appendChild(field('Max characters per line', els.maxChars));
    els.maxLines = numInput('maxLines', 1, 3); g1.appendChild(field('Max lines per caption', els.maxLines));
    els.maxDur = numInput('maxDur', 1, 15, 0.5); g1.appendChild(field('Max seconds per caption', els.maxDur));
    els.maxWords = numInput('maxWords', 0, 20); g1.appendChild(field('Words per line (0 = automatic, 3 = short style)', els.maxWords));
    els.gapClose = numInput('gapClose', 0, 10, 0.1); g1.appendChild(field('Close gaps shorter than (seconds; 0 = keep all)', els.gapClose));
    els.fps = h('select');
    [['30', '30 fps'], ['24', '24 fps'], ['25', '25 fps'], ['50', '50 fps'], ['60', '60 fps'], ['0', 'Off']].forEach(function (f) { var o = h('option', '', f[1]); o.value = f[0]; els.fps.appendChild(o); });
    els.fps.value = S.fps; els.fps.onchange = function () { S.fps = els.fps.value; save(); };
    g1.appendChild(field('Editor frame rate (stops 1-frame gaps in CapCut)', els.fps));
    ow.appendChild(g1);
    var g2 = h('div', 'tr-checks');
    els.translate = chkRow('Translate to English', 'translate'); els.vad = chkRow('Skip silence (VAD)', 'vad');
    g2.appendChild(els.translate); g2.appendChild(els.vad); ow.appendChild(g2);
    els.hint = h('textarea', 'tr-hint'); els.hint.rows = 2;
    els.hint.value = S.hintTouched ? S.hint : defaultHint;
    els.hint.oninput = function () { S.hintTouched = true; S.hint = els.hint.value; save(); };
    ow.appendChild(field('Hint text for Whisper (helps with Hinglish spelling; clear it for none)', els.hint));
    var hr = h('button', 'mini tr-hintreset', 'Reset hint to default'); hr.type = 'button';
    hr.onclick = function () { S.hintTouched = false; S.hint = ''; els.hint.value = defaultHint; save(); };
    ow.appendChild(hr);
    body.appendChild(section('opt', 'Options', ow, 'optOpen'));

    /* actions */
    var act = h('div', 'tr-actions');
    els.start = h('button', 'primary tr-start', 'Transcribe'); els.start.type = 'button'; els.start.disabled = true;
    els.start.onclick = startJob;
    els.cancel = h('button', 'mini tr-cancel hide', 'Cancel'); els.cancel.type = 'button';
    els.cancel.onclick = function () { if (cur) cancelJob(cur); };
    act.appendChild(els.start); act.appendChild(els.cancel); body.appendChild(act);

    /* job queue */
    els.jobsCard = h('div', 'tr-card tr-jobs hide');
    els.jobsCard.appendChild(h('div', 'tr-label', 'Jobs'));
    els.jobsList = h('div', 'tr-joblist'); els.jobsCard.appendChild(els.jobsList); body.appendChild(els.jobsCard);

    /* progress */
    els.prog = h('div', 'tr-card hide');
    var bar = h('div', 'tr-bar'); els.fill = h('i'); bar.appendChild(els.fill); els.prog.appendChild(bar);
    var st = h('div', 'tr-status'); els.statusText = h('span'); els.device = h('span', 'tr-device'); st.appendChild(els.statusText); st.appendChild(els.device);
    els.prog.appendChild(st); els.notice = h('div', 'tr-small'); els.prog.appendChild(els.notice); body.appendChild(els.prog);

    /* result + editor */
    els.result = h('div', 'tr-card hide');
    els.media = h('video', 'tr-media'); els.media.controls = true; els.media.preload = 'metadata'; els.media.setAttribute('playsinline', '');
    els.result.appendChild(els.media);
    var ex = h('div', 'tr-actions tr-exp');
    [['srt', 'Download SRT'], ['vtt', 'VTT'], ['txt', 'TXT'], ['json', 'JSON']].forEach(function (f) {
      var b = h('button', f[0] === 'srt' ? 'primary' : 'mini', f[1]); b.type = 'button'; b.setAttribute('data-fmt', f[0]);
      b.onclick = function () { exportJob(f[0]); }; ex.appendChild(b);
    });
    els.copy = h('button', 'mini', 'Copy text'); els.copy.type = 'button'; els.copy.onclick = copyText; ex.appendChild(els.copy);
    els.impSrt = h('button', 'mini hide', 'Import to Premiere'); els.impSrt.type = 'button'; els.impSrt.onclick = importSrt; ex.appendChild(els.impSrt);
    els.result.appendChild(ex);
    els.saved = h('div', 'tr-small tr-saved hide'); els.result.appendChild(els.saved);
    els.result.appendChild(h('div', 'tr-small', 'Click a time to jump there. Edit any line before downloading; clear a line\'s text to drop it from the captions.'));
    els.list = h('div', 'tr-list'); els.result.appendChild(els.list);
    body.appendChild(els.result);

    /* engine settings */
    var ew = h('div');
    var inl = h('div', 'tr-inl');
    els.dir = h('input'); els.dir.value = S.dir; els.dir.spellcheck = false; els.dir.placeholder = DEFAULT_DIR;
    els.dir.onchange = function () { setDir(els.dir.value); };
    var br = h('button', 'mini', 'Browse'); br.type = 'button';
    br.onclick = function () { var d = CS.pickFolder(); if (d) setDir(d); };
    inl.appendChild(els.dir); inl.appendChild(br);
    ew.appendChild(field('Vaani folder (the engine; its .venv and app folders live here)', inl));
    ew.appendChild(h('div', 'tr-small', 'The engine starts when this tab opens and Siphon stops it again when the panel closes or after ' + Math.round(IDLE_MS / 60000) + ' idle minutes. An engine that was already running is never stopped.'));
    body.appendChild(section('eng', 'Engine', ew, 'engOpen'));
    els.foot = h('div', 'tr-small tr-foot', 'Runs entirely on this PC, nothing is uploaded anywhere');
    body.appendChild(els.foot);

    window.addEventListener('resize', function () { if (active) fitAll(); });
  }

  function setDir(d) {
    d = String(d || '').trim() || DEFAULT_DIR;
    S.dir = d; els.dir.value = d; save(); refresh();
  }

  /* ================= engine status ================= */
  function renderEngine() {
    if (!built) return;
    var s = SV.state(), t, bad = false;
    if (s === 'starting') t = 'Starting engine...';
    else if (s === 'ours') t = 'Engine running (started by Siphon)';
    else if (s === 'external') t = 'Engine running (already open outside Siphon)';
    else if (s === 'stopped') t = 'Engine stopped';
    else if (s === 'missing') { t = 'Engine not available'; bad = true; }
    else if (s === 'failed') { t = 'Engine did not start'; bad = true; }
    else t = 'Engine: checking...';
    els.engText.textContent = t; els.engText.className = 'tr-engtext' + (bad ? ' bad' : '');
    var running = s === 'ours' || s === 'external', canStart = s === 'stopped' || s === 'failed' || s === 'unknown';
    els.engBtn.classList.toggle('hide', !(SV.isOurs() || canStart));
    els.engBtn.textContent = SV.isOurs() ? 'Stop' : 'Start';
    els.engBtn.disabled = SV.isOurs() && anyActive();
    var msg = (s === 'missing' || s === 'failed') ? SV.lastError() : folderMsg;
    els.warn.textContent = msg || ''; els.warn.classList.toggle('hide', !msg);
    if (!running) els.health.textContent = '';
  }
  SV.onState(function () { renderEngine(); });

  function onEngBtn() {
    touch();
    if (SV.isOurs()) { stopEngine(); return; }
    startEngine(function () {});
  }
  function stopEngine() {
    if (anyActive()) { toast('A transcription is still running'); return; }
    for (var i = 0; i < jobs.length; i++) if (jobs[i].state === 'done') jobs[i].gone = true;
    SV.stop(function () { renderEngine(); });
  }
  function startEngine(cb) {
    SV.ensure(S.dir, function (err, d) {
      if (!err && d) applyHealth(d);
      renderEngine(); if (cb) cb(err, d);
    });
    renderEngine();
  }

  function applyHealth(d) {
    defaultHint = d.default_prompt || DEFAULT_HINT;
    if (!S.hintTouched && els.hint) els.hint.value = defaultHint;
    var bits = [d.model_exists ? 'Model OK' : 'Model MISSING', d.ffmpeg ? 'ffmpeg OK' : 'ffmpeg MISSING'];
    if (d.gpu_free_mb !== null && d.gpu_free_mb !== undefined) bits.push('GPU free ' + d.gpu_free_mb + ' MB');
    if (d.engine && d.engine.cpu_only) bits.push('CPU mode');
    els.health.textContent = bits.join(' \u00b7 ');
    if (d.app) els.foot.textContent = d.app.name + ' ' + d.app.version + ' \u00b7 runs entirely on this PC, nothing is uploaded anywhere';
    var w = [];
    if (!d.model_exists) w.push('The Whisper model files were not found in ' + (d.engine && d.engine.model_dir ? d.engine.model_dir : 'the Vaani models folder') + '.');
    if (!d.ffmpeg) w.push('ffmpeg was not found. Install it with: ' + (P ? P.installHint('ffmpeg') : 'winget install Gyan.FFmpeg'));
    if (d.gpu_free_mb !== null && d.gpu_free_mb !== undefined && d.gpu_free_mb < 2500) w.push('Little GPU memory is free (' + d.gpu_free_mb + ' MB). Close games or heavy apps, otherwise transcription may fall back to the slower CPU.');
    folderMsg = w.join(' ');
    var s = SV.state();
    if (s !== 'missing' && s !== 'failed') { els.warn.textContent = folderMsg; els.warn.classList.toggle('hide', !folderMsg); }
  }

  /* open the tab / folder change: reuse the engine if it is up, start it if it is down, explain if it cannot start */
  function refresh() { if (built) startEngine(); }

  function healthTick() {
    if (!active || healthBusy || anyActive() || SV.isStarting()) return;
    healthBusy = true;
    SV.health(function (err, d) {
      healthBusy = false;
      if (!err && d) { applyHealth(d); if (!SV.isOurs() && SV.state() !== 'external') SV.ensure(S.dir, function () { renderEngine(); }); }
      else { SV.markDown(); els.health.textContent = ''; renderEngine(); }
    });
  }

  function idleTick() {
    if (!SV.isOurs() || anyActive() || SV.isStarting()) return;
    if (Date.now() - lastUse < IDLE_MS) return;
    if (active && anyResults()) return;            /* someone is looking at results: they would be lost */
    for (var i = 0; i < jobs.length; i++) if (jobs[i].state === 'done') jobs[i].gone = true;
    SV.stop(function () { renderEngine(); });
  }

  /* ================= file ================= */
  function pickFile(f) {
    if (!f) return;
    var p = f.path || '';
    if (!p) { toast('Could not read the file path. Use the panel inside Premiere or After Effects.', 4000); return; }
    setFilePath(p, f.name);
  }
  /* shared by drop/choose, "Transcribe" on a finished download and "Use selected clip": works from a path alone (the uploader streams from disk) */
  function setFilePath(p, name) {
    var size;
    try { size = fs.statSync(p).size; } catch (e) { toast('Cannot read that file', 3500); return false; }
    file = { name: name || path.basename(p), path: p, size: size };
    els.fileinfo.classList.remove('hide'); els.fileinfo.textContent = file.name + ' \u00b7 ' + fmtSize(file.size);
    els.start.disabled = false;
    return true;
  }

  /* ---- host (Premiere/AE) helpers ---- */
  function extDir() {
    try {
      if (window.SiphonPlatform) return window.SiphonPlatform.extDir(); var p = window.__adobe_cep__.getSystemPath('extension');
      return decodeURI(String(p)).replace(/^file:\/+/, '').split('\\').join('/');
    } catch (e) { return ''; }
  }
  /* same pattern as tools.js ev(): AE drops globals between evalScript calls, so the file is loaded inside the same call */
  function evTr(script, cb) {
    var d = extDir();
    if (!d) { cb('ERR|Could not find the panel folder'); return; }
    var f = d.replace(/"/g, '') + '/jsx/transcribe.jsx';
    CS.eval('(function(){try{$.evalFile(new File("' + f + '"));}catch(e){return "ERR|Transcribe script failed: "+String(e)+" (line "+e.line+")";}return ' + script + ';})()', cb);
  }
  function jsArg(s) { return JSON.stringify(String(s)).replace(/[\u0080-\uFFFF]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); }); }
  function hostReply(r) {
    r = String(r || '');
    if (r.indexOf('EvalScript error') === 0 || r === 'undefined' || r === '') return { ok: false, msg: 'The host did not answer (' + JSON.stringify(r).slice(0, 80) + ')' };
    var i = r.indexOf('|'), tag = i < 0 ? r : r.slice(0, i);
    return { ok: tag === 'OK', msg: i < 0 ? r : r.slice(i + 1) };
  }
  function useSelected() {
    touch();
    if (CS.host() !== 'PPRO' && CS.host() !== 'AEFT') { toast('Use selected clip works inside Premiere or After Effects', 4000); return; }
    evTr('siphonMediaPath()', function (r) {
      var o = hostReply(r);
      if (!o.ok) { toast(o.msg || 'Nothing selected', 4500); return; }
      if (setFilePath(o.msg)) toast('Added: ' + file.name + '. Press Transcribe.', 3500);
    });
  }
  function importSrt() {
    var J = cur; touch();
    if (!J || !J.srtPath) return;
    evTr('siphonImportSrt(' + jsArg(J.srtPath) + ')', function (r) { var o = hostReply(r); toast(o.msg || (o.ok ? 'Done' : 'Failed'), 5000); });
  }

  /* ================= jobs ================= */
  function statusText(J) {
    var d = J.d || {}, el = d.elapsed !== null && d.elapsed !== undefined ? fmtElapsed(d.elapsed) : '', s = J.state;
    if (J.conn) return 'Lost connection to the server, retrying...';
    if (s === 'starting') return 'Starting engine...';
    if (s === 'uploading') return 'Uploading... ' + Math.round(J.up * 100) + '%';
    if (s === 'queued') return 'Waiting in the queue (position ' + (d.queue_position || 1) + ')...';
    if (s === 'preparing') return 'Reading audio...';
    if (s === 'loading_model') return 'Loading the model (a few seconds the first time)...';
    if (s === 'transcribing') return 'Transcribing... ' + Math.round(J.pct * 100) + '%' + (el ? ' \u00b7 ' + el : '');
    if (s === 'done') return 'Done in ' + el + ' \u00b7 ' + (d.total !== undefined ? d.total : J.segments.length) + ' lines';
    if (s === 'cancelled') return 'Cancelled.';
    if (s === 'error') return J.err || 'Something went wrong.';
    return '';
  }

  function jobEl(J) {
    var r = h('div', 'tr-job'), top = h('div', 'tr-jobtop');
    var nm = txt('span', 'tr-jobname', J.name); nm.title = J.name;
    var btns = h('span', 'tr-jobbtns');
    var cb = h('button', 'ghost', 'Cancel'); cb.type = 'button';
    cb.onclick = function (e) { e.stopPropagation(); cancelJob(J); };
    var rb = h('button', 'ghost', 'Remove'); rb.type = 'button';
    rb.onclick = function (e) { e.stopPropagation(); removeJob(J); };
    btns.appendChild(cb); btns.appendChild(rb);
    top.appendChild(nm); top.appendChild(btns);
    var st = h('div', 'tr-jobstat'), bar = h('div', 'tr-bar tr-bar-s'), fill = h('i'); bar.appendChild(fill);
    r.appendChild(top); r.appendChild(st); r.appendChild(bar);
    r.onclick = function () { selectJob(J); };
    J.el = { root: r, stat: st, fill: fill, cancel: cb, remove: rb };
    els.jobsList.appendChild(r);
  }

  function updateJob(J) {
    if (J.ext) extNotify(J);
    var e = J.el; if (!e) return;
    e.stat.textContent = statusText(J);
    e.stat.className = 'tr-jobstat' + ((J.state === 'error' || J.conn) ? ' bad' : J.state === 'done' ? ' ok' : '');
    e.fill.style.width = Math.round((J.state === 'done' ? 1 : (J.state === 'uploading' ? J.up : J.pct)) * 100) + '%';
    var act = jobActive(J);
    e.cancel.classList.toggle('hide', !act); e.remove.classList.toggle('hide', act);
    e.root.classList.toggle('sel', J === cur);
    if (J === cur) renderCur();
    renderEngine();
  }

  function renderCur() {
    var J = cur;
    if (!J) { els.prog.classList.add('hide'); els.result.classList.add('hide'); els.cancel.classList.add('hide'); return; }
    var d = J.d || {};
    els.prog.classList.remove('hide');
    els.statusText.textContent = statusText(J);
    els.statusText.className = (J.state === 'error' || J.conn) ? 'bad' : '';
    els.fill.style.width = Math.round((J.state === 'done' ? 1 : (J.state === 'uploading' ? J.up : J.pct)) * 100) + '%';
    els.device.textContent = d.info ? (d.info.device === 'cuda' ? 'GPU' : 'CPU') + ' \u00b7 language: ' + d.info.language : '';
    els.notice.textContent = d.message || J.notice || '';
    els.result.classList.toggle('hide', J.segments.length === 0 && J.state !== 'done');
    els.cancel.classList.toggle('hide', !jobActive(J));
  }

  function selectJob(J) {
    if (cur === J) { renderCur(); return; }
    var prev = cur; cur = J;
    if (prev && prev.el) prev.el.root.classList.remove('sel');
    if (J.el) J.el.root.classList.add('sel');
    els.saved.classList.add('hide'); syncImp();
    els.list.innerHTML = '';
    var frag = document.createDocumentFragment(), i;
    for (i = 0; i < J.segments.length; i++) frag.appendChild(rowEl(J, i));
    els.list.appendChild(frag);
    var url = fileUrl(J.path);
    if (els.media.getAttribute('data-src') !== url) { els.media.setAttribute('data-src', url); els.media.src = url; }
    renderCur(); fitAll();
  }

  function removeJob(J) {
    if (jobActive(J)) return;
    J.dead = true; clearTimeout(J.timer);
    var i = jobs.indexOf(J); if (i >= 0) jobs.splice(i, 1);
    if (J.el && J.el.root.parentNode) J.el.root.parentNode.removeChild(J.el.root);
    if (cur === J) {
      cur = null; els.list.innerHTML = ''; els.media.removeAttribute('src'); els.media.removeAttribute('data-src');
      if (jobs.length) selectJob(jobs[jobs.length - 1]); else renderCur();
    }
    els.jobsCard.classList.toggle('hide', jobs.length === 0);
  }

  function snapshot() {
    return { language: els.lang.value, task: els.translate.querySelector('input').checked ? 'translate' : 'transcribe',
      hint: els.hint.value, vad: els.vad.querySelector('input').checked };
  }

  function startJob() {
    if (!file) return;
    touch();
    var o = snapshot();
    var J = { cid: ++seq, name: file.name, path: file.path, size: file.size, o: o, state: 'starting', pct: 0, up: 0,
      segments: [], orig: [], epoch: -1, sid: null, d: null, err: '', fails: 0, notice: '', conn: false, req: null, timer: null };
    jobs.push(J);
    els.jobsCard.classList.remove('hide');
    jobEl(J); selectJob(J); updateJob(J);
    runJob(J);
  }

  /* engine up -> upload -> poll; shared by the Transcribe button and SiphonTranscribe.submitFile */
  function runJob(J) {
    startEngine(function (err) {
      if (J.dead || J.state === 'cancelled') return;
      if (err) { failJob(J, err.message || String(err)); return; }
      J.state = 'uploading'; updateJob(J);
      upload(J, function (e2, sid) {
        if (J.dead || J.state === 'cancelled') return;
        if (e2) { failJob(J, e2); return; }
        J.sid = sid; J.state = 'queued'; updateJob(J); pollJob(J);
      });
    });
  }

  /* ---- jobs of other screens (Captions): callbacks instead of rows ---- */
  function extNotify(J) {
    var x = J.ext, i;
    if (!x || x.fin) return;
    if (x.onProgress) { try { x.onProgress(J.state, J.state === 'uploading' ? J.up : J.pct, statusText(J)); } catch (e) {} }
    if (x.onSegments && x.rev !== J.rev) { x.rev = J.rev; try { x.onSegments(J.segments); } catch (e2) {} }
    if (FINISHED[J.state]) {
      x.fin = true; i = extJobs.indexOf(J); if (i >= 0) extJobs.splice(i, 1);
      if (x.onDone) { try { x.onDone(J.state === 'done' ? null : (J.state === 'cancelled' ? 'Cancelled.' : (J.err || 'Something went wrong.')), J.segments, J.state); } catch (e3) {} }
    }
  }
  /* submitFile(path, opts{language,task,hint,vad}, onProgress(state, 0..1, text), onSegments(allSegmentsSoFar), onDone(errMessageOrNull, segments, state)) -> job handle for cancel() */
  function submitFile(p, opts, onProgress, onSegments, onDone) {
    var size;
    build(); touch(); opts = opts || {};
    try { size = fs.statSync(p).size; } catch (e) { if (onDone) onDone('Cannot read the file: ' + p, [], 'error'); return null; }
    var J = { cid: ++seq, name: path.basename(p), path: p, size: size, state: 'starting', pct: 0, up: 0, rev: 0,
      o: { language: opts.language || 'auto', task: opts.task || 'transcribe', hint: opts.hint !== undefined ? String(opts.hint) : (S.hintTouched ? S.hint : defaultHint), vad: opts.vad !== false },
      segments: [], orig: [], epoch: -1, sid: null, d: null, err: '', fails: 0, notice: '', conn: false, req: null, timer: null,
      ext: { onProgress: onProgress, onSegments: onSegments, onDone: onDone, rev: -1, fin: false } };
    extJobs.push(J); updateJob(J); runJob(J);
    return J;
  }

  function failJob(J, msg) { J.state = 'error'; J.err = msg; clearTimeout(J.timer); updateJob(J); }

  /* multipart upload, streamed from disk (the file never sits in memory). cb(errMessage|null, jobId) */
  function upload(J, cb) {
    var size;
    try { size = fs.statSync(J.path).size; } catch (e) { cb('Cannot read the file: ' + J.path); return; }
    var b = '----siphon' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    var parts = '', fields = [['language', J.o.language], ['task', J.o.task], ['initial_prompt', J.o.hint], ['vad_filter', J.o.vad ? 'true' : 'false']], i;
    for (i = 0; i < fields.length; i++) parts += '--' + b + '\r\nContent-Disposition: form-data; name="' + fields[i][0] + '"\r\n\r\n' + fields[i][1] + '\r\n';
    var fname = String(J.name).replace(/[\r\n"\\]/g, '_');
    parts += '--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="' + fname + '"\r\nContent-Type: application/octet-stream\r\n\r\n';
    var head = Buffer.from(parts, 'utf8'), tail = Buffer.from('\r\n--' + b + '--\r\n', 'utf8');
    var req, done = false;
    function fin(e, id) { if (done) return; done = true; J.req = null; cb(e, id); }
    try {
      req = http.request({ host: HOST, port: PORT, method: 'POST', path: '/api/jobs', agent: false,
        headers: { 'Content-Type': 'multipart/form-data; boundary=' + b, 'Content-Length': head.length + size + tail.length } }, function (res) {
        var chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () {
          var buf = Buffer.concat(chunks), d = parse(buf);
          if (res.statusCode !== 200 || !d.id) { fin(typeof d.detail === 'string' ? d.detail : 'Upload failed.'); return; }
          fin(null, d.id);
        });
      });
    } catch (e) { fin('Could not reach the server.'); return; }
    J.req = req;
    req.on('error', function (e) { fin(J.state === 'cancelled' ? 'Cancelled.' : 'Could not reach the server.'); });
    req.write(head);
    var rs = fs.createReadStream(J.path, { highWaterMark: 1048576 }), sent = 0;
    rs.on('data', function (c) {
      sent += c.length; J.up = size ? Math.min(1, sent / size) : 1;
      if (!req.write(c)) { rs.pause(); req.once('drain', function () { rs.resume(); }); }
      if ((J.el || J.ext) && (sent - (J.lastUpd || 0) > 262144 || sent >= size)) { J.lastUpd = sent; updateJob(J); }
    });
    rs.on('end', function () { req.end(tail); });
    rs.on('error', function () { try { req.destroy(); } catch (e) {} fin('Cannot read the file: ' + J.path); });
  }

  function cancelJob(J) {
    touch();
    if (!jobActive(J)) return;
    if (J.state === 'starting') { J.state = 'cancelled'; updateJob(J); return; }
    if (J.state === 'uploading' && !J.sid) { J.state = 'cancelled'; try { if (J.req) J.req.destroy(); } catch (e) {} updateJob(J); return; }
    J.notice = 'Cancelling...'; updateJob(J);
    rq('POST', '/api/jobs/' + J.sid + '/cancel', null, 6000, function () {});
  }

  function pollJob(J) {
    if (J.dead || !J.sid) return;
    rq('GET', '/api/jobs/' + J.sid + '?since=' + J.segments.length + '&epoch=' + J.epoch, null, 6000, function (err, st, buf) {
      if (J.dead) return;
      if (err) {
        J.fails++; J.conn = true;
        if (J.fails > 40) { J.conn = false; failJob(J, 'Lost connection to the engine.'); return; }
        updateJob(J); J.timer = setTimeout(function () { pollJob(J); }, 1000); return;
      }
      J.fails = 0; J.conn = false;
      var d = parse(buf);
      if (st !== 200) { failJob(J, typeof d.detail === 'string' ? d.detail : 'Lost the job.'); return; }
      if (d.reset) { J.segments = []; J.orig = []; J.rev = (J.rev || 0) + 1; if (J === cur) els.list.innerHTML = ''; }
      J.epoch = d.epoch;
      var segs = d.segments || [], i, frag = J === cur ? document.createDocumentFragment() : null;
      if (segs.length) J.rev = (J.rev || 0) + 1;
      for (i = 0; i < segs.length; i++) {
        J.segments.push(segs[i]); J.orig.push(segs[i].text);
        if (frag) frag.appendChild(rowEl(J, J.segments.length - 1));
      }
      if (frag && segs.length) { els.list.appendChild(frag); fitAll(); }
      J.d = d; J.pct = d.progress || 0; J.state = d.state; J.notice = '';
      if (d.state === 'error') J.err = d.error || 'Something went wrong.';
      updateJob(J);
      if (FINISHED[d.state]) return;
      J.timer = setTimeout(function () { pollJob(J); }, 1000);
    });
  }

  /* ================= editor ================= */
  function fitTa(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
  function fitAll() {
    if (!els.list) return;
    var all = els.list.getElementsByTagName('textarea');
    for (var i = 0; i < all.length; i++) fitTa(all[i]);
  }
  function rowEl(J, idx) {
    var s = J.segments[idx], row = h('div', 'tr-row'), t = h('div', 'tr-t', fmtTime(s.start) + ' \u2192 ' + fmtTime(s.end));
    t.title = 'Jump to this time';
    t.onclick = function () { try { els.media.currentTime = s.start; var pr = els.media.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} };
    var ta = h('textarea'); ta.value = s.text; ta.rows = 1; ta.setAttribute('dir', 'auto');
    ta.oninput = function () { s.text = ta.value; row.classList.toggle('edited', ta.value.trim() !== String(J.orig[idx]).trim()); fitTa(ta); };
    row.appendChild(t); row.appendChild(ta);
    return row;
  }

  /* ================= export ================= */
  function exportBody(J) {
    var gv = parseFloat(els.gapClose.value);
    return { segments: J.segments.map(function (s) { return { start: s.start, end: s.end, text: s.text, words: s.words }; }),
      max_chars: +els.maxChars.value || 42, max_lines: +els.maxLines.value || 2, max_duration: +els.maxDur.value || 6,
      max_words: Math.max(0, Math.round(+els.maxWords.value || 0)),
      close_gaps_under: (isFinite(gv) && gv >= 0) ? gv : 1,
      fps: parseFloat(els.fps.value) || 0 };
  }
  function nameFrom(headers, fmt) {
    var cd = String((headers && headers['content-disposition']) || ''), m;
    if ((m = cd.match(/filename\*=UTF-8''([^;]+)/i))) { try { return decodeURIComponent(m[1]); } catch (e) {} }
    if ((m = cd.match(/filename="([^"]+)"/i))) return m[1];
    return 'transcript.' + fmt;
  }
  /* download folder: Siphon's download folder setting, else the folder of the source file, else ask */
  function outFolder(J) {
    var cands = [], i, d;
    try { if (window.Engine && window.Engine.settings && window.Engine.settings.outDir) cands.push(window.Engine.settings.outDir); } catch (e) {}
    cands.push(path.dirname(J.path));
    for (i = 0; i < cands.length; i++) {
      d = cands[i];
      try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); return d; } catch (e) {}
    }
    return CS.pickFolder();
  }
  function uniquePath(dir, name) {
    var ext = path.extname(name), stem = path.basename(name, ext), f = path.join(dir, name), n = 1;
    while (fs.existsSync(f) && n < 1000) { f = path.join(dir, stem + ' (' + n + ')' + ext); n++; }
    return f;
  }
  function exportJob(fmt) {
    var J = cur; if (!J) return;
    touch();
    if (J.gone) { toast('The engine was stopped (idle), so this job is gone. Transcribe the file again.', 5000); return; }
    var body;
    try { body = JSON.stringify(exportBody(J)); } catch (e) { toast('Export failed'); return; }
    rq('POST', '/api/jobs/' + J.sid + '/export?format=' + fmt, body, 30000, function (err, st, buf, headers) {
      if (err) { toast('Could not reach the engine: ' + (err.message || err), 4500); return; }
      if (st !== 200) { toast(detailOf(buf, 'Export failed. Check the option numbers.'), 5000); return; }
      var dir = outFolder(J);
      if (!dir) { toast('No folder chosen, nothing saved'); return; }
      var f = uniquePath(dir, nameFrom(headers, fmt).replace(/[<>:"\/\\|?*\x00-\x1f]/g, '_'));
      try { fs.writeFileSync(f, buf); } catch (e2) { toast('Could not save: ' + e2.message, 5000); return; }
      els.saved.textContent = 'Saved: ' + f; els.saved.classList.remove('hide');
      if (fmt === 'srt') { J.srtPath = f; syncImp(); }
      toast('Saved: ' + f, 6000);
    });
  }
  function syncImp() { if (els.impSrt) els.impSrt.classList.toggle('hide', !(CS.host() === 'PPRO' && cur && cur.srtPath)); }
  function copyText() {
    var J = cur; if (!J) return;
    var text = J.segments.map(function (s) { return s.text.trim(); }).filter(function (t) { return t; }).join('\n'), ok = false;
    try {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { ok = false; }
    els.copy.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(function () { els.copy.textContent = 'Copy text'; }, 1500);
  }

  /* ================= mode hook ================= */
  function onMode(m) {
    var on = m === 'tr';
    if (on === active) return;
    active = on; touch();
    clearInterval(healthTimer); healthTimer = null;
    if (on) {
      build(); renderEngine(); refresh(); fitAll();
      healthTimer = setInterval(healthTick, 15000);
    }
  }

  /* minimal API for main.js ("Transcribe" on a finished download) */
  window.SiphonTranscribe = {
    /* the Captions screen (js/captions.js) takes files now; addFileAdvanced is the old behaviour (Advanced view) */
    addFile: function (p) {
      if (p && window.SiphonCaptions && window.SiphonCaptions.addFile) return window.SiphonCaptions.addFile(String(p));
      return window.SiphonTranscribe.addFileAdvanced(p);
    },
    addFileAdvanced: function (p) {
      if (!p) return false;
      if (window.SiphonModes && window.SiphonModes.sub) window.SiphonModes.sub('adv');
      if (window.SiphonModes) window.SiphonModes.set('tr');
      if (!built) build();
      var ok = setFilePath(String(p));
      if (ok) toast('Added: ' + file.name + '. Press Transcribe.', 3500);
      return ok;
    },
    ensureEngine: function (cb) { build(); touch(); startEngine(cb); },   /* cb(err, health) */
    submitFile: submitFile,
    cancel: function (J) { if (J) cancelJob(J); },
    fit: function () { fitAll(); }
  };

  SV.sweep();
  idleTimer = setInterval(idleTick, 30000);
  function bye() { SV.killNow(); }
  window.addEventListener('unload', bye);
  window.addEventListener('beforeunload', bye);
  try { process.on('exit', bye); } catch (e) {}

  if (window.SiphonModes) {
    window.SiphonModes.onChange(onMode);
    onMode(window.SiphonModes.get());
  }
})();
