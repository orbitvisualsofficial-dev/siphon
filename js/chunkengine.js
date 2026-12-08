// chunkengine.js - standalone chunked YouTube preview fetcher (CommonJS, no deps)
// API: chunkInfo(url, cb), fetchChunk(info, startSec, [opts], cb) -> handle{cancel()}, pruneCache([maxBytes], [keepPath], [cb]), chunkPath(id,start)
var cp = require('child_process');
var fs = require('fs');
var path = require('path');

var APPDATA = process.env.APPDATA || path.join(process.env.USERPROFILE || '.', 'AppData', 'Roaming');
var P = (typeof window !== 'undefined' && window.SiphonPlatform) || null;
var CACHE_DIR = P ? path.join(P.dataDir(), 'preview', 'chunks') : path.join(APPDATA, 'Siphon', 'preview', 'chunks');
var CHUNK_SEC = 30;
var PART_SEC = 10;
var MAX_FFMPEG = 4;
var CACHE_CAP = 300 * 1024 * 1024;
var FF_TIMEOUT_MS = 120000;
var DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

var CFG = { ytdlp: 'yt-dlp', ffmpeg: 'ffmpeg' };
function configure(o) { if (o && o.ytdlp) CFG.ytdlp = o.ytdlp; if (o && o.ffmpeg) CFG.ffmpeg = o.ffmpeg; }

function mkdirp(d) {
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------- chunkInfo
function pickAudio(formats) {
  var i, f, j;
  // 140 family: prefer the ORIGINAL language track (not dubbed, not drc)
  var fam = formats.filter(function (x) { return x.url && /^140(-[0-9]+)?$/.test(x.format_id || ''); });
  for (j = 0; j < fam.length; j++) if (/acont%3Doriginal/.test(fam[j].url) && !/drc/.test(fam[j].url)) return fam[j];
  for (j = 0; j < fam.length; j++) if (fam[j].format_id === '140') return fam[j];
  if (fam.length) return fam[0];
  var best = null;
  for (i = 0; i < formats.length; i++) {
    f = formats[i];
    if (!f.url || !f.acodec || f.acodec === 'none' || (f.vcodec && f.vcodec !== 'none')) continue;
    if (/drc/.test(f.format_id || '')) continue;
    if (!/^mp4a/.test(f.acodec)) continue;
    if (!best || (f.abr || 0) < (best.abr || 0) || !best.abr) best = f;
  }
  return best;
}

function pickVideo(formats) {
  var i, f;
  for (i = 0; i < formats.length; i++) if (formats[i].format_id === '133' && formats[i].url) return formats[i];
  var best = null;
  for (i = 0; i < formats.length; i++) {
    f = formats[i];
    if (!f.url || !f.vcodec || !/^avc1/.test(f.vcodec) || (f.acodec && f.acodec !== 'none')) continue;
    if (!f.height || f.height > 240) continue;
    if (!best || f.height > best.height || (f.height === best.height && (f.tbr || 0) > (best.tbr || 0))) best = f;
  }
  return best;
}

function chunkInfo(url, cb) {
  var done = false;
  function fin(e, r) { if (done) return; done = true; cb(e, r); }
  var args = ['--no-warnings', '--js-runtimes', 'node', '--no-playlist', '-j', url];
  cp.execFile(CFG.ytdlp, args, { maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 90000, env: P ? P.env() : process.env }, function (err, stdout, stderr) {
    if (err) return fin(new Error('yt-dlp failed: ' + (String(stderr || err.message).split('\n').filter(Boolean).pop() || err.message)));
    var j;
    try { j = JSON.parse(stdout); } catch (e) { return fin(new Error('yt-dlp JSON parse failed')); }
    var formats = j.formats || [];
    var v = pickVideo(formats), a = pickAudio(formats);
    if (!v) return fin(new Error('no <=240p avc1 video format'));
    if (!a) return fin(new Error('no m4a audio format'));
    var ua = (v.http_headers && v.http_headers['User-Agent']) || (j.http_headers && j.http_headers['User-Agent']) || DEFAULT_UA;
    var sbs = [];
    for (var i = 0; i < formats.length; i++) {
      var f = formats[i];
      if (/^sb\d+$/.test(f.format_id || '') && f.fragments) {
        sbs.push({
          id: f.format_id, w: f.width, h: f.height, cols: f.columns, rows: f.rows,
          fragments: f.fragments.map(function (fr) { return { url: fr.url, duration: fr.duration }; })
        });
      }
    }
    sbs.sort(function (x, y) { return x.id < y.id ? -1 : 1; });
    fin(null, {
      id: j.id, title: j.title, duration: j.duration,
      videoUrl: v.url, audioUrl: a.url, ua: ua,
      storyboards: sbs, fetchedAt: Date.now(),
      url: url, videoFormat: v.format_id, audioFormat: a.format_id
    });
  });
}

// refresh an info object in place (deduped per id)
var refreshing = {};
function refreshInfo(info, cb) {
  var key = info.id;
  if (refreshing[key]) { refreshing[key].push(cb); return; }
  refreshing[key] = [cb];
  chunkInfo(info.url || ('https://www.youtube.com/watch?v=' + info.id), function (err, fresh) {
    var cbs = refreshing[key]; delete refreshing[key];
    if (!err) {
      info.videoUrl = fresh.videoUrl; info.audioUrl = fresh.audioUrl; info.ua = fresh.ua;
      info.storyboards = fresh.storyboards; info.fetchedAt = fresh.fetchedAt;
    }
    for (var i = 0; i < cbs.length; i++) cbs[i](err);
  });
}

// ------------------------------------------------------- ffmpeg scheduler
var running = 0;
var queue = [];

function pump() {
  while (running < MAX_FFMPEG && queue.length) {
    var job = queue.shift();
    if (job.cancelled) continue;
    startJob(job);
  }
}

// enqueue ffmpeg run. returns job {cancel()}
function runFfmpeg(args, cb) {
  var job = { args: args, cb: cb, cancelled: false, child: null };
  job.cancel = function () {
    if (job.cancelled) return;
    job.cancelled = true;
    if (job.child) { try { job.child.kill(); } catch (e) { /* ignore */ } }
    else { var k = queue.indexOf(job); if (k >= 0) queue.splice(k, 1); }
  };
  queue.push(job);
  pump();
  return job;
}

function startJob(job) {
  running++;
  var finished = false;
  var timer;
  function fin(err) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    running--;
    job.cb(job.cancelled ? cancelledErr() : err);
    pump();
  }
  var child = cp.spawn(CFG.ffmpeg, job.args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: P ? P.env() : process.env });
  job.child = child;
  var errText = '';
  child.stderr.on('data', function (d) { if (errText.length < 4000) errText += d; });
  child.on('error', function (e) { fin(e); });
  child.on('close', function (code) {
    if (code === 0) fin(null);
    else fin(Object.assign(new Error('ffmpeg exit ' + code + ': ' + errText.trim().split('\n').pop()), { ffmpeg: errText }));
  });
  timer = setTimeout(function () { try { child.kill(); } catch (e) { /* ignore */ } }, FF_TIMEOUT_MS);
  if (job.cancelled) { try { child.kill(); } catch (e) { /* ignore */ } }
}

function cancelledErr() {
  var e = new Error('cancelled'); e.cancelled = true; return e;
}

// ------------------------------------------------------------ fetchChunk
var inflight = {}; // key id|start -> req

function chunkPath(id, start) { return path.join(CACHE_DIR, id, String(start) + '.mp4'); }

function fileOk(p) {
  try { var st = fs.statSync(p); return st.isFile() && st.size > 1024; } catch (e) { return false; }
}

function rmQuiet(p) { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } }

function fetchChunk(info, startSec, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  opts = opts || {};
  var start = Math.floor(Math.max(0, startSec) / CHUNK_SEC) * CHUNK_SEC;
  var out = chunkPath(info.id, start);
  var key = info.id + '|' + start;

  if (info.duration && start >= info.duration) {
    process.nextTick(function () { cb(new Error('start beyond duration')); });
    return { cancel: function () {} };
  }
  if (fileOk(out)) {
    var now = new Date();
    try { fs.utimesSync(out, now, now); } catch (e) { /* ignore */ }
    process.nextTick(function () { cb(null, out); });
    return { cancel: function () {}, cached: true };
  }

  // join identical in-flight request
  var req = inflight[key];
  if (req && !req.cancelled) {
    var sub = { cb: cb, dead: false };
    req.subs.push(sub);
    if (!opts.prefetch) req.prefetch = false;
    return { cancel: function () { sub.dead = true; sub.cb = null; maybeAbort(req); } };
  }

  req = { key: key, id: info.id, start: start, prefetch: !!opts.prefetch, subs: [{ cb: cb, dead: false }], jobs: [], cancelled: false };
  inflight[key] = req;

  // cancel stale non-prefetch requests of the same video for other start times
  if (!req.prefetch) {
    Object.keys(inflight).forEach(function (k) {
      var r = inflight[k];
      if (r !== req && r.id === req.id && !r.prefetch) abortReq(r);
    });
  }

  mkdirp(path.dirname(out));
  attempt(req, info, out, false);
  return { cancel: function () { var me = req.subs[0]; if (me) { me.dead = true; me.cb = null; } maybeAbort(req); } };
}

function maybeAbort(req) {
  for (var i = 0; i < req.subs.length; i++) if (!req.subs[i].dead) return;
  abortReq(req);
}

function abortReq(req) {
  if (req.cancelled) return;
  req.cancelled = true;
  for (var i = 0; i < req.jobs.length; i++) req.jobs[i].cancel();
  // callbacks fire from job completion; if no job is active, finish now
  if (!req.active) finish(req, cancelledErr());
}

function finish(req, err, p) {
  if (req.finished) return;
  req.finished = true;
  if (inflight[req.key] === req) delete inflight[req.key];
  var subs = req.subs;
  for (var i = 0; i < subs.length; i++) {
    if (subs[i].cb && !subs[i].dead) { var f = subs[i].cb; subs[i].cb = null; f(err, p); }
  }
  if (!err) pruneCache(CACHE_CAP, p);
}

// fresh googlevideo URLs answer 403 for the first ~3 s; wait until they are warm
var WARMUP_MS = 4000;

function attempt(req, info, out, isRetry) {
  req.active = true;
  var wait = WARMUP_MS - (Date.now() - (info.fetchedAt || 0));
  if (wait > 0) return setTimeout(function () { if (req.cancelled) { req.active = false; return finish(req, cancelledErr()); } launch(req, info, out, isRetry); }, wait);
  launch(req, info, out, isRetry);
}

function launch(req, info, out, isRetry) {
  var dur = info.duration || (req.start + CHUNK_SEC);
  var parts = [];
  for (var s = req.start; s < req.start + CHUNK_SEC && s < dur; s += PART_SEC) {
    parts.push({ s: s, d: Math.min(PART_SEC, dur - s), file: out.replace(/\.mp4$/, '.p' + s + '.tmp.mp4') });
  }
  var pending = parts.length, failed = null;
  req.jobs = [];

  function cleanup() { for (var i = 0; i < parts.length; i++) rmQuiet(parts[i].file); }

  function partDone(err) {
    if (err && !failed) {
      failed = err;
      // stop siblings
      for (var i = 0; i < req.jobs.length; i++) req.jobs[i].cancel();
    }
    if (--pending > 0) return;
    req.active = false;
    if (req.cancelled || (failed && failed.cancelled)) { cleanup(); return finish(req, cancelledErr()); }
    if (failed) {
      cleanup();
      if (isRetry) return finish(req, failed);
      return refreshInfo(info, function (rerr) {
        if (rerr) return finish(req, failed);
        if (req.cancelled) return finish(req, cancelledErr());
        attempt(req, info, out, true);
      });
    }
    concat(parts, out, req, function (cerr) {
      cleanup();
      if (req.cancelled) { rmQuiet(out + '.tmp'); return finish(req, cancelledErr()); }
      if (cerr) { rmQuiet(out + '.tmp'); return finish(req, cerr); }
      try { fs.renameSync(out + '.tmp', out); } catch (e) { return finish(req, e); }
      finish(req, null, out);
    });
  }

  parts.forEach(function (p) {
    var args = ['-v', 'error', '-y',
      '-user_agent', info.ua || DEFAULT_UA, '-ss', String(p.s), '-i', info.videoUrl,
      '-user_agent', info.ua || DEFAULT_UA, '-ss', String(p.s), '-i', info.audioUrl,
      '-map', '0:v:0', '-map', '1:a:0',
      '-t', String(p.d), '-c', 'copy', '-movflags', '+faststart', p.file];
    req.jobs.push(runFfmpeg(args, function (err) {
      if (!err && !fileOk(p.file)) err = new Error('empty part output');
      partDone(err);
    }));
  });
  if (!parts.length) { req.active = false; finish(req, new Error('no parts')); }
}

function concat(parts, out, req, cb) {
  if (parts.length === 1) { // nothing to join
    try { fs.copyFileSync(parts[0].file, out + '.tmp'); } catch (e) { return cb(e); }
    return cb(null);
  }
  var list = out.replace(/\.mp4$/, '.list.tmp.txt');
  var txt = parts.map(function (p) { return "file '" + p.file.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'"; }).join('\n') + '\n';
  try { fs.writeFileSync(list, txt); } catch (e) { return cb(e); }
  req.active = true;
  var job = runFfmpeg(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', out + '.tmp'], function (err) {
    rmQuiet(list);
    req.active = false;
    cb(err);
  });
  req.jobs.push(job);
}

// ------------------------------------------------------------ pruneCache
function pruneCache(maxBytes, keepPath, cb) {
  if (typeof maxBytes === 'function') { cb = maxBytes; maxBytes = CACHE_CAP; keepPath = null; }
  if (typeof keepPath === 'function') { cb = keepPath; keepPath = null; }
  if (maxBytes == null) maxBytes = CACHE_CAP;
  var files = [], total = 0, dirs;
  try { dirs = fs.readdirSync(CACHE_DIR); } catch (e) { if (cb) cb(null, 0); return; }
  dirs.forEach(function (d) {
    var dp = path.join(CACHE_DIR, d), names;
    try { names = fs.readdirSync(dp); } catch (e) { return; }
    names.forEach(function (n) {
      var fp = path.join(dp, n), st;
      try { st = fs.statSync(fp); } catch (e) { return; }
      if (!st.isFile()) return;
      if (/\.tmp/.test(n)) { if (Date.now() - st.mtimeMs > 10 * 60 * 1000) rmQuiet(fp); return; } // stale temp
      total += st.size;
      files.push({ p: fp, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) });
    });
  });
  var removed = 0;
  if (total > maxBytes) {
    files.sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < files.length && total > maxBytes; i++) {
      if (keepPath && files[i].p === keepPath) continue;
      var key = files[i].p;
      var live = false;
      for (var k in inflight) if (chunkPath(inflight[k].id, inflight[k].start) === key) live = true;
      if (live) continue;
      rmQuiet(files[i].p); total -= files[i].size; removed++;
    }
  }
  if (cb) cb(null, removed, total);
}

module.exports = {
  configure: configure,
  chunkInfo: chunkInfo,
  fetchChunk: fetchChunk,
  pruneCache: pruneCache,
  chunkPath: chunkPath,
  CACHE_DIR: CACHE_DIR
};
