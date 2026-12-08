/* Siphon Sounds (sound design library), the "Sounds" section of the Assets tab. assets.js calls window.SiphonSfx.mount(el) once and onShow() whenever it is shown.
   Round 5 browser redesign:
   - ONE search row: dark search field with a Pack / Freesound switch inside it, a save-folder chip (Freesound) and a ... menu for the pack folder actions.
   - Rows: star (favourite), name + meta, mini waveform (click = preview from that spot, playhead while playing), m:ss length, + on hover.
   - Chips: All, Favourites, Recent, Under 2s, Under 10s, then the pack categories.
   - Keyboard like AE's Effects panel: Up/Down move and preview, Space plays/stops, Enter places, F stars, Esc back to search.
   - Double-click / Enter / + places at the playhead above the selected layer (CEP cannot drag a file into the AE timeline).
   Own pack: a root folder laid out Category/Subcategory/file.wav|mp3 (top folder = category, subfolder = tag, file name = title), scanned on open and every few seconds.
   Internet: Freesound API search (CC0 only). The key is set in Settings > API key (localStorage 'siphon.sfx.cfg', never in code). Saving keeps the high-quality MP3 preview
   (the original file needs OAuth) in the pack folder with <file>.json holding the licence.
   Lengths + waveform peaks are cached in <dataDir>/sfx-cache.json. Favourites: 'siphon.sfx.fav', recents (sounds placed): 'siphon.sfx.recent'. */
(function () {
  'use strict';
  var T = window.SiphonTools, api = T && T.api;
  if (!api) return;
  var h = api.h, fs, https, http;
  try { fs = require('fs'); https = require('https'); http = require('http'); } catch (e) { fs = null; }
  var A = function () { return window.SiphonAssets; };
  var AUDIO = { wav: 1, mp3: 1, aif: 1, aiff: 1, flac: 1, ogg: 1, m4a: 1, aac: 1 };
  var CATS = ['Whoosh', 'Hit', 'Riser', 'Transition', 'UI', 'Ambience', 'Glitch', 'Foley', 'Misc'];
  var GUESS = [
    [/whoosh|swoosh|swish|air\b|flyby|fly by/i, 'Whoosh'], [/hit|impact|punch|slam|boom|thud|bang|smash|explosion/i, 'Hit'],
    [/riser|rise|build|swell|uplift|tension/i, 'Riser'], [/transition|swipe|sweep|reverse/i, 'Transition'],
    [/click|button|\bui\b|pop|beep|notification|tap|toggle/i, 'UI'], [/ambien|atmos|room ?tone|wind|rain|forest|crowd|city|ocean|night/i, 'Ambience'],
    [/glitch|static|digital|stutter|distort|data|robot/i, 'Glitch'], [/foley|footstep|cloth|door|paper/i, 'Foley']
  ];
  var cfg = api.store('sfx.cfg', { root: '', key: '', vol: 0.3, hover: true });
  var favS = api.store('sfx.fav', {}), recS = api.store('sfx.recent', []);
  var C = null;
  function conf() { if (!C) { C = cfg.get() || {}; if (C.vol == null) C.vol = 0.3; if (C.hover == null) C.hover = true; } return C; }
  function saveConf() { cfg.set(C); }
  function j(a, b) { return A().j(a, b); }
  function defRoot() { var d = api.dataDir(); return d ? j(d, 'sfx') : ''; }
  function rootDir() { var c = conf(); return c.root ? A().norm(c.root) : defRoot(); }
  function guess(txt) { for (var i = 0; i < GUESS.length; i++) if (GUESS[i][0].test(txt)) return GUESS[i][1]; return ''; }
  function extOf(n) { var m = /\.([A-Za-z0-9]+)$/.exec(n); return m ? m[1].toLowerCase() : ''; }
  function cap(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function title(n) { return n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function esc(s) { return A().esc(s); }
  /* 472.8 -> 7:52, 21.1 -> 0:21, 1.34 -> 0:01.3 */
  function fmtDur(s) {
    if (!(s > 0)) return '';
    if (s < 10) { var t = Math.round(s * 10) / 10; return '0:0' + (t >= 10 ? '9.9' : t.toFixed(1)); }
    s = Math.round(s); var m = Math.floor(s / 60), r = s % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2) + ':' + ('0' + r).slice(-2);
    return m + ':' + ('0' + r).slice(-2);
  }

  /* ---------- one-time factory reset (round 5): forget the test pack, favourites, recents and cache. Deletes only inside Siphon's own data folder. ---------- */
  var RESET_TAG = 'r5-sounds';
  function rmTree(p) {
    var n = 0, st;
    try { st = fs.lstatSync(p); } catch (e) { return 0; }
    if (st.isDirectory()) { var names = []; try { names = fs.readdirSync(p); } catch (e2) {} names.forEach(function (x) { n += rmTree(p + '/' + x); }); try { fs.rmdirSync(p); } catch (e3) {} }
    else { try { fs.unlinkSync(p); n++; } catch (e4) {} }
    return n;
  }
  function factoryReset() {
    var done = ''; try { done = localStorage.getItem('siphon.sfx.reset') || ''; } catch (e) {}
    if (done === RESET_TAG) return null;
    var old = cfg.get() || {}, d = api.dataDir(), dr = defRoot(), info = { removed: 0, custom: '' };
    if (old.root && A().norm(old.root).replace(/\/+$/, '').toLowerCase() !== String(dr).toLowerCase()) info.custom = A().norm(old.root);
    if (d) { info.removed += rmTree(dr); info.removed += rmTree(j(d, 'sfx-cache.json')); }
    cfg.set({ root: '', key: old.key || '', vol: 0.3, hover: true }); C = null;
    favS.set({}); recS.set([]);
    try { localStorage.setItem('siphon.sfx.reset', RESET_TAG); localStorage.removeItem('siphon.sfx.ui'); } catch (e5) {}
    try { fs.appendFileSync(j(d, 'siphon.log'), '[' + new Date().toISOString() + '] INFO Sounds factory reset: removed ' + info.removed + ' files from ' + dr + (info.custom ? '; stopped using pack folder ' + info.custom + ' (left on disk)' : '') + '\n'); } catch (e6) {}
    return info;
  }

  /* ---------- scan ---------- */
  var items = [], sig = '';
  var scanning = false, waiters = [];
  /* async scan: never blocks the UI; cb(changed) when done. Overlapping calls share one scan. */
  function scanAsync(cb) {
    if (cb) waiters.push(cb);
    if (scanning) return;
    var base = rootDir(), out = [], pending = 0;
    function flush(ch) { scanning = false; var w = waiters; waiters = []; w.forEach(function (f) { try { f(ch); } catch (e) {} }); }
    if (!base) { flush(false); return; }
    scanning = true;
    function fin() {
      out.sort(function (a, b) { return a.cat < b.cat ? -1 : a.cat > b.cat ? 1 : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
      var s = out.length + '|' + (out[0] ? out[0].k : '') + '|' + (out.length ? out[out.length - 1].k : '') + '|' + (out[out.length >> 1] ? out[out.length >> 1].k : '');
      var ch = s !== sig; items = out; sig = s; flush(ch); probeAll();
    }
    function done() { if (--pending === 0) fin(); }
    function rec(dir, parts, depth) {
      pending++;
      fs.readdir(dir, function (err, names) {
        if (err) { done(); return; }
        var set = {}, i; for (i = 0; i < names.length; i++) set[names[i]] = 1;
        names.forEach(function (n) {
          if (n.charAt(0) === '.') return;
          var ext = extOf(n);
          if (AUDIO[ext]) {
            var f = j(dir, n);
            out.push({ k: 'p:' + f, src: 'pack', file: f, name: title(n), cat: parts[0] || 'Uncategorized', tag: parts.slice(1).join(' / '), lic: !!set[n + '.json'] });
          } else if ((!ext || ext.length > 5 || !/^(json|txt|md|pdf|jpg|png|nfo|db)$/.test(ext)) && depth < 6) {
            pending++;
            fs.stat(j(dir, n), function (e2, st) { if (!e2 && st.isDirectory()) rec(j(dir, n), parts.concat(n), depth + 1); done(); });
          }
        });
        done();
      });
    }
    fs.exists(base, function (ex) { if (!ex) { var ch = items.length > 0; items = []; sig = ''; flush(ch); return; } rec(base, [], 0); });
  }

  /* ---------- http ---------- */
  function get(url, headers, cb, hops) {
    hops = hops || 0;
    var mod = /^https:/i.test(url) ? https : http, done = false;
    function fin(e, b, r) { if (!done) { done = true; cb(e, b, r); } }
    var req;
    try { req = mod.get(url, { headers: headers || {} }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) { res.resume(); done = true; return get(require('url').resolve(url, res.headers.location), headers, cb, hops + 1); }
      var chunks = []; res.on('data', function (c) { chunks.push(c); }); res.on('end', function () { fin(null, Buffer.concat(chunks), res); }); res.on('error', function (e) { fin(e); });
    }); } catch (e) { fin(e); return; }
    req.setTimeout(25000, function () { req.abort(); fin(new Error('timed out')); });
    req.on('error', function (e) { fin(e); });
  }

  /* ---------- length + waveform cache ---------- */
  var M = null, mSaveT = 0, PK = {};
  function cacheFile() { var d = api.dataDir(); return d ? j(d, 'sfx-cache.json') : ''; }
  function meta() { if (!M) { M = {}; try { M = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')) || {}; } catch (e) { M = {}; } } return M; }
  function saveMeta() {
    clearTimeout(mSaveT);
    mSaveT = setTimeout(function () { try { var f = cacheFile(); if (!f) return; var tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(M)); fs.renameSync(tmp, f); } catch (e) {} }, 1500);
  }
  function durOf(it) { if (it.dur) return it.dur; var m = it.src === 'pack' ? meta()[it.file] : null; return m && m.d ? m.d : 0; }

  function u16(b, o, be) { return be ? (b[o] << 8) | b[o + 1] : b[o] | (b[o + 1] << 8); }
  function u32(b, o, be) { return be ? ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3] : (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + ((b[o + 3] << 24) >>> 0); }
  function str(b, o, n) { var s = '', i; for (i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; }
  /* reads the header bytes of a file and works out its length without decoding. cb(seconds | 0, info) */
  function wavInfo(b) {
    if (str(b, 0, 4) !== 'RIFF' || str(b, 8, 4) !== 'WAVE') return null;
    var o = 12, f = null;
    while (o + 8 <= b.length) {
      var id = str(b, o, 4), sz = u32(b, o + 4);
      if (id === 'fmt ') f = { fmt: u16(b, o + 8), ch: u16(b, o + 10), rate: u32(b, o + 12), byteRate: u32(b, o + 16), align: u16(b, o + 20), bits: u16(b, o + 22) };
      else if (id === 'data') { if (!f) return null; f.dataAt = o + 8; f.dataSize = sz; return f; }
      o += 8 + sz + (sz & 1);
    }
    return null;
  }
  function mp3Dur(b, size) {
    var o = 0;
    if (str(b, 0, 3) === 'ID3') o = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
    if (o >= b.length) return { need: o };
    for (; o + 4 < b.length; o++) if (b[o] === 0xFF && (b[o + 1] & 0xE0) === 0xE0) break;
    if (o + 4 >= b.length) return 0;
    var ver = (b[o + 1] >> 3) & 3, lay = (b[o + 1] >> 1) & 3, bri = b[o + 2] >> 4, sri = (b[o + 2] >> 2) & 3, mono = (b[o + 3] >> 6) === 3;
    if (lay !== 1 || bri === 0 || bri === 15 || sri === 3) return 0; // layer III only
    var v1 = ver === 3, BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    var SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }, rate = (SR[ver] || SR[3])[sri], spf = v1 ? 1152 : 576;
    var x = o + 4 + (v1 ? (mono ? 17 : 32) : (mono ? 9 : 17)), tag = str(b, x, 4);
    if ((tag === 'Xing' || tag === 'Info') && (b[x + 7] & 1)) return u32(b, x + 8, true) * spf / rate;
    if (str(b, o + 36, 4) === 'VBRI') return u32(b, o + 36 + 14, true) * spf / rate;
    return (size - o) * 8 / ((v1 ? BR1 : BR2)[bri] * 1000);
  }
  function headDur(b, size, ext) {
    if (ext === 'wav') { var w = wavInfo(b); return w && w.byteRate ? (w.dataSize && w.dataSize < 0xFFFFFFF0 ? Math.min(w.dataSize, size - w.dataAt) : size - w.dataAt) / w.byteRate : 0; }
    if (ext === 'aif' || ext === 'aiff') {
      if (str(b, 0, 4) !== 'FORM') return 0;
      var o = 12;
      while (o + 8 <= b.length) {
        var id = str(b, o, 4), sz = u32(b, o + 4, true);
        if (id === 'COMM') { var frames = u32(b, o + 10, true), ex = u16(b, o + 16, true) & 0x7FFF, man = u32(b, o + 18, true); var rate = man * Math.pow(2, ex - 16383 - 31); return rate > 0 ? frames / rate : 0; }
        o += 8 + sz + (sz & 1);
      }
      return 0;
    }
    if (ext === 'flac') {
      if (str(b, 0, 4) !== 'fLaC' || b.length < 26) return 0;
      var sr = (b[18] << 12) | (b[19] << 4) | (b[20] >> 4), tot = (b[21] & 15) * 4294967296 + u32(b, 22, true);
      return sr > 0 ? tot / sr : 0;
    }
    if (ext === 'mp3') return mp3Dur(b, size);
    return 0;
  }
  function readAt(fd, pos, len, cb) { var b = Buffer.alloc(len); fs.read(fd, b, 0, len, pos, function (e, n) { cb(e ? null : b.slice(0, n)); }); }
  function probeFile(it, cb) {
    var ext = extOf(it.file);
    fs.open(it.file, 'r', function (e, fd) {
      if (e) { cb(0); return; }
      function close(d, st) { fs.close(fd, function () {}); cb(d || 0, st); }
      fs.fstat(fd, function (e2, st) {
        if (e2) { close(0); return; }
        readAt(fd, 0, 16384, function (b) {
          if (!b) { close(0, st); return; }
          var d = headDur(b, st.size, ext);
          if (d && d.need) { readAt(fd, d.need, 4096, function (b2) { var r = b2 ? mp3Dur(b2, st.size - d.need) : 0; close(r && r.need ? 0 : r, st); }); return; }
          close(d, st);
        });
      });
    });
  }
  /* ogg / m4a / aac: ask Chromium for the length */
  function probeEl(url, cb) {
    var a = new Audio(), done = false, to;
    function fin(d) { if (done) return; done = true; clearTimeout(to); a.removeAttribute('src'); try { a.load(); } catch (e) {} cb(d > 0 && isFinite(d) ? d : 0); }
    a.preload = 'metadata'; a.onloadedmetadata = function () { fin(a.duration); }; a.onerror = function () { fin(0); };
    to = setTimeout(function () { fin(0); }, 5000); a.src = url;
  }
  var pq = [], pbusy = 0, probeRender = 0;
  function probeAll() {
    var m = meta(); pq = items.filter(function (it) { return !(m[it.file] && m[it.file].d); });
    for (var i = 0; i < 4; i++) probeNext();
    paintStatus();
  }
  function probeNext() {
    if (!pq.length) { if (!pbusy) paintStatus(); return; }
    var it = pq.shift(); pbusy++;
    var ext = extOf(it.file), viaEl = !/^(wav|mp3|aif|aiff|flac)$/.test(ext);
    function got(d, st) {
      pbusy--;
      if (d > 0) {
        var m = meta(), r = m[it.file] || (m[it.file] = {}); r.d = Math.round(d * 1000) / 1000; if (st) r.s = st.size; saveMeta();
        paintDur(it);
        if (S.dur && !probeRender) probeRender = setTimeout(function () { probeRender = 0; render(); }, 600);
      }
      setTimeout(probeNext, 0);
    }
    if (viaEl) probeEl(A().fileUrl(it.file), function (d) { got(d, null); }); else probeFile(it, got);
  }

  /* waveform peaks (0..1, NP values). Local: decode files up to 25 MB, sample larger WAVs straight from disk. Freesound: decode the small preview,
     or read the waveform picture Freesound draws for long sounds. */
  var NP = 120, actx = null, wq = [], wbusy = 0;
  function ctx() { if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); } return actx; }
  function bufPeaks(ab) {
    var n = ab.length, chs = Math.min(ab.numberOfChannels, 2), out = [], i, c, k, mx = 0;
    var datas = []; for (c = 0; c < chs; c++) datas.push(ab.getChannelData(c));
    var per = n / NP, step = Math.max(1, Math.floor(per / 300));
    for (i = 0; i < NP; i++) {
      var a = Math.floor(i * per), b = Math.min(n, Math.floor((i + 1) * per)), p = 0;
      for (c = 0; c < chs; c++) for (k = a; k < b; k += step) { var v = datas[c][k]; if (v < 0) v = -v; if (v > p) p = v; }
      out.push(p); if (p > mx) mx = p;
    }
    return norm(out, mx);
  }
  function norm(out, mx) { var s = 1 / Math.max(mx, 0.2); return out.map(function (p) { return Math.round(Math.min(1, p * s) * 100) / 100; }); }
  function decode(buf, cb) {
    var c = ctx(); if (!c) { cb(null); return; }
    var ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), called = false;
    function ok(b) { if (called) return; called = true; cb(b); } function bad() { if (called) return; called = true; cb(null); }
    try { var pr = c.decodeAudioData(ab, ok, bad); if (pr && pr.catch) pr.catch(bad); } catch (e) { bad(); }
  }
  function wavSampled(file, cb) {
    fs.open(file, 'r', function (e, fd) {
      if (e) { cb(null); return; }
      readAt(fd, 0, 16384, function (b) {
        var w = b && wavInfo(b);
        if (!w || (w.fmt !== 1 && w.fmt !== 3 && w.fmt !== 65534) || !w.align) { fs.close(fd, function () {}); cb(null); return; }
        var size = w.dataSize, bps = w.bits / 8, out = [], i = 0, mx = 0, span = Math.floor(size / NP / w.align) * w.align;
        (function next() {
          if (i >= NP) { fs.close(fd, function () {}); cb(norm(out, mx)); return; }
          readAt(fd, w.dataAt + i * span, Math.min(8192, span) - (Math.min(8192, span) % w.align), function (c) {
            var p = 0, k, v;
            if (c) for (k = 0; k + bps <= c.length; k += bps) {
              if (w.bits === 16) { v = c.readInt16LE(k) / 32768; } else if (w.bits === 24) { v = c.readIntLE(k, 3) / 8388608; } else if (w.bits === 32 && w.fmt === 3) { v = c.readFloatLE(k); } else if (w.bits === 32) { v = c.readInt32LE(k) / 2147483648; } else { v = (c[k] - 128) / 128; }
              if (v < 0) v = -v; if (v > p) p = v;
            }
            out.push(p); if (p > mx) mx = p; i++; next();
          });
        })();
      });
    });
  }
  function imgPeaks(url, cb) {
    get(url, { 'User-Agent': 'SiphonPanel' }, function (e, buf, res) {
      if (e || !res || res.statusCode !== 200) { cb(null); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var W = img.naturalWidth, H = img.naturalHeight, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          var g = cv.getContext('2d'); g.drawImage(img, 0, 0); var d = g.getImageData(0, 0, W, H).data, bg = [d[0], d[1], d[2]], out = [], mx = 0, i, x, y;
          for (i = 0; i < NP; i++) {
            x = Math.floor((i + 0.5) * W / NP); var top = H, bot = -1;
            for (y = 0; y < H; y++) { var o = (y * W + x) * 4; if (Math.abs(d[o] - bg[0]) + Math.abs(d[o + 1] - bg[1]) + Math.abs(d[o + 2] - bg[2]) > 60) { if (y < top) top = y; bot = y; } }
            var p = bot >= top ? (bot - top) / H : 0; out.push(p); if (p > mx) mx = p;
          }
          cb(norm(out, mx));
        } catch (er) { cb(null); }
      };
      img.onerror = function () { cb(null); };
      img.src = 'data:image/png;base64,' + buf.toString('base64');
    });
  }
  function loadPeaks(it, cb) {
    if (it.src === 'pack') {
      var m = meta()[it.file];
      if (m && m.p) { cb(m.p); return; }
      fs.stat(it.file, function (e, st) {
        if (e) { cb(null); return; }
        function keep(p, d) { if (!p) { cb(null); return; } var mm = meta(), r = mm[it.file] || (mm[it.file] = {}); r.p = p; r.s = st.size; if (d && !r.d) { r.d = Math.round(d * 1000) / 1000; paintDur(it); } saveMeta(); cb(p); }
        if (st.size <= 25 * 1048576) fs.readFile(it.file, function (e2, buf) { if (e2) { cb(null); return; } decode(buf, function (ab) { if (ab) keep(bufPeaks(ab), ab.duration); else if (extOf(it.file) === 'wav') wavSampled(it.file, function (p) { keep(p); }); else cb(null); }); });
        else if (extOf(it.file) === 'wav') wavSampled(it.file, function (p) { keep(p); });
        else cb(null);
      });
      return;
    }
    if (it.dur && it.dur <= 150 && it.prev) get(it.prev, { 'User-Agent': 'SiphonPanel' }, function (e, buf, res) { if (e || !res || res.statusCode !== 200) { cb(null); return; } decode(buf, function (ab) { cb(ab ? bufPeaks(ab) : null); }); });
    else if (it.img) imgPeaks(it.img, cb);
    else cb(null);
  }
  function wantPeaks(it, cv) {
    if (PK[it.k] !== undefined) { drawRow(it.k); return; }
    if (cv._q) return; cv._q = 1;
    wq.push(it); pumpW();
  }
  function pumpW() {
    while (wbusy < 2 && wq.length) {
      (function (it) {
        wbusy++;
        loadPeaks(it, function (p) { PK[it.k] = p || null; wbusy--; drawRow(it.k); pumpW(); });
      })(wq.shift());
    }
  }

  /* ---------- favourites + recents ---------- */
  function snap(it) { var o = {}, k; for (k in it) if (it.hasOwnProperty(k) && k.charAt(0) !== '_') o[k] = it[k]; o.dur = durOf(it) || it.dur || 0; return o; }
  function isFav(it) { return !!favS.get()[it.k]; }
  function toggleFav(it) { var f = favS.get(); if (f[it.k]) delete f[it.k]; else { f[it.k] = snap(it); f[it.k].t = Date.now(); } favS.set(f); return !!f[it.k]; }
  function addRecent(it) { var r = recS.get().filter(function (x) { return x.k !== it.k; }); r.unshift(snap(it)); recS.set(r.slice(0, 40)); }
  function updateStored(it) { var f = favS.get(); if (f[it.k]) { f[it.k] = snap(it); favS.set(f); } var r = recS.get(), ch = false; r.forEach(function (x, i) { if (x.k === it.k) { r[i] = snap(it); ch = true; } }); if (ch) recS.set(r); }

  /* ---------- state ---------- */
  var E = {}, uiS = api.store('sfx.ui', { src: 'pack' });
  var S = { src: (uiS.get() || {}).src === 'net' ? 'net' : 'pack', scope: 'all', q: '', cat: '', tag: '', dur: 0, limit: 150, selK: '' }, mounted = false, timer = 0;
  var N = { q: '', list: [], next: '', loading: false, err: '', added: {}, cat: '', sub: '', touched: false, ran: '' };
  var cur = [], rowEls = {};

  /* ---------- playback ---------- */
  var P = { k: '', au: null, raf: 0, hov: false };
  function urlOf(it) { return it.src === 'pack' ? A().fileUrl(it.file) : (it.saved ? A().fileUrl(it.saved) : it.prev); }
  function stop() {
    var k = P.k; A().stopAudio(); P.k = ''; P.au = null; P.hov = false; cancelAnimationFrame(P.raf); P.raf = 0;
    if (k) { var r = rowEls[k]; if (r) r.classList.remove('pl'); drawRow(k); }
  }
  function play(it, frac, hov) {
    if (P.k === it.k && P.au && frac != null && P.au.duration > 0) { try { P.au.currentTime = frac * P.au.duration; } catch (e) {} if (P.au.paused) try { P.au.play(); } catch (e2) {} return; }
    stop();
    var au = A().playUrl(urlOf(it), conf().vol, function () { if (P.au === au) stop(); });
    if (!au) return;
    P.k = it.k; P.au = au; P.hov = !!hov;
    if (frac > 0) { var seek = function () { try { au.currentTime = frac * au.duration; } catch (e) {} }; if (au.readyState >= 1) seek(); else au.addEventListener('loadedmetadata', seek); }
    var r = rowEls[it.k]; if (r) r.classList.add('pl');
    (function tick() { if (P.au !== au) return; if (au.paused && !au.seeking) { stop(); return; } drawRow(it.k); P.raf = requestAnimationFrame(tick); })();
  }
  function toggle(it) { if (P.k === it.k) stop(); else play(it, 0); }

  /* ---------- place / save ---------- */
  function save(it, cb) {
    if (it.saved) { cb(it.saved); return; }
    var cat = A().safe(N.cat || 'Misc'), sub = A().safe(N.sub || '').replace(/^file$/, ''), base = rootDir();
    var dir = A().mkdirp(sub ? j(j(base, cat), sub) : j(base, cat)), name = A().safe(it.name.replace(/\.[^.]+$/, '')) + '_' + it.fsid + '.mp3', dest = j(dir, name);
    var src = it.hq || it.prev; if (!src) { api.toast('No downloadable preview for this sound', 4000); cb(''); return; }
    var r = rowEls[it.k]; if (r) r.classList.add('busy');
    get(src, { 'User-Agent': 'SiphonPanel' }, function (e, buf, res) {
      if (r) r.classList.remove('busy');
      if (e || res.statusCode !== 200) { api.toast('Download failed' + (e ? ': ' + e.message : ' (HTTP ' + res.statusCode + ')'), 4500); cb(''); return; }
      try {
        fs.writeFileSync(dest, buf);
        fs.writeFileSync(dest + '.json', JSON.stringify({ source: 'freesound', id: it.fsid, name: it.name, author: it.user, url: it.fsurl, license: 'Creative Commons 0', licenseUrl: it.licurl, note: 'Saved from the Freesound high-quality MP3 preview', saved: new Date().toISOString() }, null, 1));
      } catch (e2) { api.toast('Could not save: ' + e2.message, 4500); cb(''); return; }
      it.saved = dest; N.added[it.fsid] = dest; updateStored(it); paintRowMeta(it);
      api.toast('Saved to ' + cat + (sub ? '/' + sub : '')); scanAsync(); cb(dest);
    });
  }
  function place(it) {
    if (it.src === 'pack') {
      if (!fs.existsSync(it.file)) { api.toast('The file is missing on disk', 4000); return; }
      A().place(it.file, 'audio', function (ok) { if (ok) { addRecent(it); if (S.scope === 'recent') render(); } }); return;
    }
    save(it, function (p) { if (p) A().place(p, 'audio', function (ok) { if (ok) { addRecent(it); if (S.scope === 'recent') render(); } }); });
  }

  /* ---------- list ---------- */
  function matchQ(it, q) { if (!q.length) return true; var hay = (it.name + ' ' + (it.cat || '') + ' ' + (it.tag || '') + ' ' + (it.user || '')).toLowerCase(); for (var i = 0; i < q.length; i++) if (hay.indexOf(q[i]) < 0) return false; return true; }
  function durOk(it) { if (!S.dur) return true; var d = durOf(it); return d > 0 && d < S.dur; }
  function compute() {
    var q = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (S.scope === 'fav') { var f = favS.get(); return Object.keys(f).map(function (k) { return live(f[k]); }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; }).filter(function (it) { return matchQ(it, q) && durOk(it); }); }
    if (S.scope === 'recent') return recS.get().map(live).filter(function (it) { return matchQ(it, q) && durOk(it); });
    if (S.src === 'net') return N.list.filter(durOk);
    return items.filter(function (it) { return (!S.cat || it.cat === S.cat) && (!S.tag || it.tag === S.tag) && matchQ(it, q) && durOk(it); });
  }
  /* stored favourites/recents are snapshots; use the live object when it is on screen elsewhere */
  function live(o) {
    var i; if (o.src === 'pack') { for (i = 0; i < items.length; i++) if (items[i].k === o.k) return items[i]; }
    else { for (i = 0; i < N.list.length; i++) if (N.list[i].k === o.k) return N.list[i]; if (!o.saved && N.added[o.fsid]) o.saved = N.added[o.fsid]; }
    return o;
  }

  var STAR = '<path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z"/>', PLUS = '<path d="M12 6v12M6 12h12"/>';
  var SEARCH = '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', MORE = '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>';
  var FOLDER = '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>', CARET = '<path d="M7 10l5 5 5-5"/>';
  function metaText(it) {
    if (it.src === 'pack') return esc(it.cat) + (it.tag ? ' · ' + esc(it.tag) : '') + (it.lic ? ' · CC0' : '');
    return (S.scope !== 'all' ? 'Freesound · ' : '') + esc(it.user || '') + ' · CC0' + (it.saved ? ' · saved' : '');
  }
  function row(it, idx) {
    var r = h('div', 'sx-row' + (it.k === S.selK ? ' on' : '') + (P.k === it.k ? ' pl' : '')); r._it = it; r._i = idx;
    var fv = h('button', 'sx-fav' + (isFav(it) ? ' on' : ''), api.svg(STAR, 13)); fv.type = 'button'; fv.tabIndex = -1; fv.title = 'Favourite (F)'; fv.setAttribute('aria-label', 'Favourite');
    fv.onclick = function (e) { e.stopPropagation(); var on = toggleFav(it); fv.classList.toggle('on', on); if (S.scope === 'fav') render(); };
    var mid = h('div', 'sx-mid'); mid.appendChild(h('div', 'sx-t', esc(it.name))); mid.appendChild(h('div', 'sx-m', metaText(it)));
    mid.title = it.name + (it.src === 'pack' ? '\n' + it.file : '\nFreesound · ' + (it.user || '') + ' · CC0');
    var cv = h('canvas', 'sx-wv'); cv.title = 'Click to preview from here';
    cv.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); select(it.k, false);
      var rc = cv.getBoundingClientRect(); play(it, Math.max(0, Math.min(0.999, (e.clientX - rc.left) / rc.width)));
    });
    var d = h('span', 'sx-d', fmtDur(durOf(it)));
    var ad = h('button', 'sx-add', api.svg(PLUS, 14)); ad.type = 'button'; ad.tabIndex = -1;
    ad.title = it.src === 'pack' || it.saved ? 'Place at the playhead (double-click / Enter)' : 'Save to the pack and place at the playhead (double-click / Enter)'; ad.setAttribute('aria-label', 'Place');
    ad.onclick = function (e) { e.stopPropagation(); select(it.k, false); place(it); };
    r.appendChild(fv); r.appendChild(mid); r.appendChild(cv); r.appendChild(d); r.appendChild(ad);
    r.onmousedown = function (e) { if (e.button !== 0) return; if (e.target === r || e.target === d || mid.contains(e.target)) select(it.k, false); };
    r.ondblclick = function (e) { if (e.target.closest && e.target.closest('.sx-fav')) return; place(it); };
    r.addEventListener('mouseenter', function () { if (!conf().hover) return; clearTimeout(hovT); hovT = setTimeout(function () { if (P.k !== it.k) play(it, 0, true); }, 260); });
    r.addEventListener('mouseleave', function () { clearTimeout(hovT); if (P.hov && P.k === it.k) stop(); });
    rowEls[it.k] = r; r._cv = cv; r._d = d; r._m = mid.lastChild;
    return r;
  }
  var hovT = 0, io = null;
  function observe(r) {
    if (!io && window.IntersectionObserver) io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); var rr = en.target; if (rr._it) wantPeaks(rr._it, rr._cv); } }); }, { rootMargin: '200px 0px' });
    if (io) io.observe(r); else wantPeaks(r._it, r._cv);
  }
  var css = null;
  function colors() { if (!css) { var cs = getComputedStyle(document.documentElement); css = { base: (cs.getPropertyValue('--t3') || '#666').trim(), dim: (cs.getPropertyValue('--line-2') || '#333').trim(), acc: (cs.getPropertyValue('--accent') || '#0a84ff').trim(), t2: (cs.getPropertyValue('--t2') || '#aaa').trim(), t1: (cs.getPropertyValue('--t1') || '#fff').trim() }; setTimeout(function () { css = null; }, 2000); } return css; }
  function drawRow(k) {
    var r = rowEls[k]; if (!r || !r._cv || !r.isConnected) return;
    var cv = r._cv, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    var dpr = window.devicePixelRatio || 1, cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var c = colors(), pk = PK[k], prog = -1;
    if (P.k === k && P.au && P.au.duration > 0) prog = Math.min(1, P.au.currentTime / P.au.duration);
    var mid = H / 2, n = Math.max(8, Math.floor(W / 3)), i, sel = r.classList.contains('on');
    if (!pk) {
      g.fillStyle = c.dim; g.fillRect(0, mid - 0.5, W, 1);
      if (prog >= 0) { g.fillStyle = c.acc; g.fillRect(0, mid - 0.5, prog * W, 1); }
    } else {
      for (i = 0; i < n; i++) {
        var p = pk[Math.min(pk.length - 1, Math.floor(i / n * pk.length))], bh = Math.max(1, p * (H - 2)), x = i * 3;
        g.fillStyle = prog >= 0 && x <= prog * W ? c.acc : (sel ? c.t2 : c.base);
        g.fillRect(x, mid - bh / 2, 2, bh);
      }
    }
    if (prog >= 0) { g.fillStyle = c.t1; g.fillRect(Math.round(prog * W), 0, 1, H); }
  }
  function paintDur(it) { var r = rowEls[it.k]; if (r && r._it === it) r._d.textContent = fmtDur(durOf(it)); }
  function paintRowMeta(it) { var r = rowEls[it.k]; if (r) { r._m.innerHTML = metaText(it); var ad = r.querySelector('.sx-add'); if (ad) ad.title = 'Place at the playhead (double-click / Enter)'; } }

  function render() {
    if (!mounted) return;
    paintHead(); paintChips();
    cur = compute(); rowEls = {}; if (io) io.disconnect();
    var n = Math.min(cur.length, S.limit), i;
    E.list.innerHTML = '';
    var frag = document.createDocumentFragment(), made = [];
    for (i = 0; i < n; i++) { var r = row(cur[i], i); frag.appendChild(r); made.push(r); }
    E.list.appendChild(frag);
    made.forEach(function (r) { drawRow(r._it.k); observe(r); });
    if (cur.length > n) { var m = h('button', 'mini as-more', 'Show more (' + (cur.length - n) + ')'); m.type = 'button'; m.onclick = function () { S.limit += 150; render(); }; E.list.appendChild(m); }
    if (S.src === 'net' && S.scope === 'all' && N.next && !N.loading && cur.length) { var mr = h('button', 'mini as-more', 'More results'); mr.type = 'button'; mr.onclick = function () { mr.disabled = true; mr.textContent = 'Loading...'; search(true); }; E.list.appendChild(mr); }
    if (!cur.length) E.list.appendChild(empty());
    paintStatus();
  }
  function emptyBtn(box, t, fn, primary) { var b = h('button', primary ? 'primary' : 'mini', t); b.type = 'button'; b.onclick = fn; box.appendChild(b); return b; }
  function empty() {
    var e = h('div', 'sx-empty'), acts = h('div', 'sx-eacts');
    if (S.scope === 'fav') e.innerHTML = '<p>' + (S.q || S.dur ? 'No favourites match.' : 'No favourites yet. Click the star on a sound to keep it here.') + '</p>';
    else if (S.scope === 'recent') e.innerHTML = '<p>' + (S.q || S.dur ? 'No recent sounds match.' : 'Sounds you place show up here.') + '</p>';
    else if (S.src === 'net') {
      if (!(conf().key || '').trim()) { e.innerHTML = '<p>Freesound needs a free API key.</p>'; emptyBtn(acts, 'Add key in Settings', openKeySettings, true); }
      else if (N.loading) e.innerHTML = '<p>Searching Freesound...</p>';
      else if (N.err) e.innerHTML = '<p class="err">' + esc(N.err) + '</p>';
      else if (N.ran && N.list.length && S.dur) e.innerHTML = '<p>None of these are under ' + S.dur + 's.</p>';
      else e.innerHTML = '<p>Search free CC0 sounds on Freesound.<br>Type and press Enter.</p>';
    } else if (items.length) e.innerHTML = '<p>' + (S.dur && pbusy ? 'Checking lengths...' : 'Nothing matches.') + '</p>';
    else { e.innerHTML = '<p>No sounds in your pack yet.</p>'; emptyBtn(acts, 'Choose pack folder', pickRoot, true); emptyBtn(acts, 'Import a pack', importPack); emptyBtn(acts, 'Search Freesound', function () { setSrc('net'); E.q.focus(); }); }
    if (acts.children.length) e.appendChild(acts);
    return e;
  }
  function paintStatus() {
    if (!mounted) return;
    var t = '';
    if (S.src === 'pack' && S.scope === 'all' && S.dur && (pq.length || pbusy)) t = 'Checking lengths... ' + (items.length - pq.length) + ' / ' + items.length;
    else if (E.prog && E.prog._t) t = E.prog._t;
    E.status.textContent = t; E.status.classList.toggle('hide', !t);
  }

  /* ---------- selection + keyboard ---------- */
  function select(k, preview, scroll) {
    S.selK = k;
    var all = E.list.querySelectorAll('.sx-row.on'), i; for (i = 0; i < all.length; i++) { all[i].classList.remove('on'); drawRow(all[i]._it.k); }
    var r = rowEls[k]; if (!r) return;
    r.classList.add('on'); drawRow(k);
    if (scroll) { try { r.scrollIntoView({ block: 'nearest' }); } catch (e) { r.scrollIntoView(false); } }
    if (preview) play(r._it, 0);
  }
  function selIdx() { for (var i = 0; i < cur.length; i++) if (cur[i].k === S.selK) return i; return -1; }
  function move(d) {
    if (!cur.length) return;
    var i = selIdx(), n = Math.min(cur.length, S.limit);
    i = i < 0 ? (d > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, i + d));
    select(cur[i].k, true, true);
  }
  function listKey(e) {
    var it = cur[selIdx()];
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (selIdx() <= 0) { E.q.focus(); return; } move(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); move(10); }
    else if (e.key === 'PageUp') { e.preventDefault(); move(-10); }
    else if (e.key === 'Home') { e.preventDefault(); move(-1e6); }
    else if (e.key === 'End') { e.preventDefault(); move(1e6); }
    else if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); if (it) toggle(it); else move(1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (it) place(it); }
    else if (e.key === 'f' || e.key === 'F') { if (it && !e.ctrlKey && !e.metaKey) { e.preventDefault(); var on = toggleFav(it), r = rowEls[it.k]; if (r) r.querySelector('.sx-fav').classList.toggle('on', on); } }
    else if (e.key === 'Escape') { e.preventDefault(); stop(); E.q.focus(); }
    else return;
    e.stopPropagation();
  }

  /* ---------- head: search row + chips ---------- */
  var MENU = null;
  function closeMenu() { if (MENU) { MENU.remove(); MENU = null; document.removeEventListener('mousedown', outside, true); } }
  function outside(e) { if (MENU && !MENU.contains(e.target) && !(MENU._btn && MENU._btn.contains(e.target))) closeMenu(); }
  function openMenu(btn, build) {
    if (MENU && MENU._btn === btn) { closeMenu(); return; }
    closeMenu();
    var m = h('div', 'sx-menu'); m._btn = btn; build(m);
    E.root.appendChild(m);
    var rr = E.root.getBoundingClientRect(), br = btn.getBoundingClientRect(), mw = m.offsetWidth;
    m.style.top = (br.bottom - rr.top + E.root.scrollTop + 4) + 'px';
    m.style.left = Math.max(4, Math.min(rr.width - mw - 4, br.right - rr.left - mw)) + 'px';
    MENU = m; setTimeout(function () { document.addEventListener('mousedown', outside, true); }, 0);
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeMenu(); btn.focus(); } e.stopPropagation(); });
  }
  function mItem(m, label, fn, sub, cls) {
    var b = h('button', 'sx-mi' + (cls ? ' ' + cls : '')); b.type = 'button';
    b.innerHTML = '<span>' + label + '</span>' + (sub ? '<i>' + sub + '</i>' : '');
    b.onclick = function () { closeMenu(); fn(); }; m.appendChild(b); return b;
  }
  function mSep(m) { m.appendChild(h('div', 'sx-msep')); }
  function packMenu(m) {
    var p = h('div', 'sx-mp'); p.textContent = rootDir() || 'No pack folder'; p.title = rootDir(); m.appendChild(p);
    mItem(m, 'Choose pack folder...', pickRoot);
    mItem(m, 'Show in Explorer', function () { A().mkdirp(rootDir()); A().openDir(rootDir()); });
    mItem(m, 'Rescan', function () { scanAsync(function () { render(); api.toast(items.length + ' sounds'); }); });
    mItem(m, 'Import a pack...', importPack, 'copies + sorts');
    mItem(m, 'Create folder layout', makeStructure);
    mItem(m, 'How sound packs work', function () { E.help.classList.remove('hide'); });
    mSep(m);
    var hl = h('label', 'sx-mrow'), hc = h('input'); hc.type = 'checkbox'; hc.className = 'sw'; hc.checked = !!conf().hover;
    hc.onchange = function () { conf().hover = hc.checked; saveConf(); };
    hl.appendChild(h('span', '', 'Play on hover')); hl.appendChild(hc); m.appendChild(hl);
    var vol = api.ui.num('Preview volume', 0, 50, 1, Math.round(conf().vol * 100), '%', function (v) { conf().vol = v / 100; saveConf(); if (P.au) P.au.volume = conf().vol; }, 30);
    vol.row.classList.add('sx-vol'); m.appendChild(vol.row);
    mSep(m);
    mItem(m, 'Freesound API key...', openKeySettings);
  }
  function folderMenu(m) {
    m.appendChild(h('div', 'sx-mp', 'Save Freesound sounds into'));
    var list = CATS.slice(); Object.keys(catList()).forEach(function (c) { if (list.indexOf(c) < 0 && c !== 'Uncategorized') list.push(c); });
    if (N.cat && list.indexOf(N.cat) < 0) list.push(N.cat);
    list.forEach(function (c) { mItem(m, esc(c), function () { N.cat = c; N.touched = true; paintHead(); }, '', N.cat === c ? 'on' : ''); });
    var sub = h('input', 'sx-msub'); sub.type = 'text'; sub.placeholder = 'Subfolder (optional)'; sub.value = N.sub || ''; sub.spellcheck = false;
    sub.oninput = function () { N.sub = sub.value.trim(); paintHead(); };
    sub.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') closeMenu(); };
    m.appendChild(sub);
  }
  function setSrc(v) {
    if (S.src === v && S.scope === 'all') return;
    S.src = v; S.scope = 'all'; S.cat = ''; S.tag = ''; S.limit = 150; uiS.set({ src: v }); stop();
    if (v === 'net') { if (S.q && S.q !== N.ran) { N.q = S.q; search(false); } }
    render();
  }
  function paintHead() {
    E.bp.classList.toggle('on', S.src === 'pack'); E.bn.classList.toggle('on', S.src === 'net');
    E.q.placeholder = S.scope === 'fav' ? 'Search favourites' : S.scope === 'recent' ? 'Search recent' : S.src === 'net' ? 'Search Freesound, press Enter' : 'Search your pack';
    E.fold.classList.toggle('hide', S.src !== 'net');
    E.foldT.textContent = (N.cat || 'Misc') + (N.sub ? ' / ' + N.sub : '');
    E.fold.title = 'Freesound sounds are saved into ' + (N.cat || 'Misc') + (N.sub ? '/' + N.sub : '') + ' in your pack. Click to change.';
  }
  function catList() { var c = {}; items.forEach(function (it) { c[it.cat] = (c[it.cat] || 0) + 1; }); return c; }
  function paintChips() {
    var box = E.chips; box.innerHTML = '';
    function chip(label, on, fn, cls, ttl) { var b = h('button', 'as-chip' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.tabIndex = -1; if (ttl) b.title = ttl; b.onclick = fn; box.appendChild(b); return b; }
    var cats = S.src === 'pack' ? catList() : {}, names = Object.keys(cats);
    chip(S.src === 'net' ? 'Results' : 'All', S.scope === 'all' && !S.cat, function () { S.scope = 'all'; S.cat = ''; S.tag = ''; S.limit = 150; render(); }, '', S.src === 'pack' ? items.length + ' sounds' : '');
    chip(api.svg(STAR, 12) + 'Favourites', S.scope === 'fav', function () { S.scope = S.scope === 'fav' ? 'all' : 'fav'; S.limit = 150; render(); }, 'sx-cfav');
    chip('Recent', S.scope === 'recent', function () { S.scope = S.scope === 'recent' ? 'all' : 'recent'; S.limit = 150; render(); });
    box.appendChild(h('span', 'sx-csep'));
    chip('Under 2s', S.dur === 2, function () { S.dur = S.dur === 2 ? 0 : 2; durChanged(); });
    chip('Under 10s', S.dur === 10, function () { S.dur = S.dur === 10 ? 0 : 10; durChanged(); });
    if (S.scope === 'all' && names.length) {
      box.appendChild(h('span', 'sx-csep'));
      names.forEach(function (c) { chip(esc(c), S.cat === c, function () { S.cat = S.cat === c ? '' : c; S.tag = ''; S.limit = 150; render(); }, '', cats[c] + ' sounds'); });
    }
    E.tags.innerHTML = '';
    if (S.scope === 'all' && S.cat) {
      var tg = {}; items.forEach(function (it) { if (it.cat === S.cat && it.tag) tg[it.tag] = (tg[it.tag] || 0) + 1; });
      Object.keys(tg).forEach(function (t) { var b = h('button', 'as-chip' + (S.tag === t ? ' on' : ''), esc(t)); b.type = 'button'; b.tabIndex = -1; b.onclick = function () { S.tag = S.tag === t ? '' : t; S.limit = 150; render(); }; E.tags.appendChild(b); });
    }
    E.tags.classList.toggle('hide', !E.tags.children.length);
  }
  function durChanged() { S.limit = 150; if (S.src === 'net' && S.scope === 'all' && N.ran) { N.q = N.ran; search(false); } render(); }

  /* ---------- pack folder actions ---------- */
  function pickRoot() { var p = window.CS && CS.pickFolder(); if (p) setRoot(p); }
  function setRoot(p) { conf().root = A().norm(p); saveConf(); A().mkdirp(rootDir()); S.cat = ''; S.tag = ''; S.scope = 'all'; items = []; sig = ''; render(); scanAsync(function () { render(); }); }
  function makeStructure() {
    var base = A().mkdirp(rootDir());
    var tree = { Whoosh: ['Fast', 'Slow'], Hit: ['Impact', 'Punch'], Riser: [''], Transition: [''], UI: ['Click', 'Pop'], Ambience: [''], Glitch: [''], Foley: [''] };
    Object.keys(tree).forEach(function (c) { tree[c].forEach(function (s) { A().mkdirp(s ? j(j(base, c), s) : j(base, c)); }); });
    api.toast('Folder layout created. Drop sounds into the folders.');
  }
  /* organise any pack folder into Category/Subcategory (copy) */
  function importPack() {
    var src = window.CS && CS.pickFolder(); if (!src) return; src = A().norm(src);
    var base = rootDir(), files = [];
    (function rec(d, depth) { var ns; try { ns = fs.readdirSync(d); } catch (e) { return; } ns.forEach(function (n) { if (n.charAt(0) === '.') return; var p = j(d, n), x = extOf(n); if (AUDIO[x]) files.push(p); else if (depth < 8 && (!x || x.length > 5)) { try { if (fs.statSync(p).isDirectory()) rec(p, depth + 1); } catch (e2) {} } }); })(src, 0);
    if (!files.length) { api.toast('No audio files found in that folder', 4000); return; }
    var i = 0, ok = 0, skip = 0;
    function msg(t) { E.prog._t = t; paintStatus(); }
    (function next() {
      if (i >= files.length) { msg(''); api.toast('Imported ' + ok + ' sounds' + (skip ? ' (' + skip + ' already there)' : '')); scanAsync(function () { render(); }); return; }
      var f = files[i++], rel = f.slice(src.length + 1).split('/'), file = rel.pop(), cat, sub;
      if (rel.length >= 2 && CATS.concat(Object.keys(catList())).some(function (c) { return c.toLowerCase() === rel[0].toLowerCase(); })) { cat = cap(rel[0]); sub = rel.slice(1).join('/'); }
      else { cat = guess(rel.join(' ') + ' ' + file) || (rel[0] ? cap(rel[0]) : 'Misc'); sub = rel.length ? rel[rel.length - 1] : ''; if (sub.toLowerCase() === cat.toLowerCase()) sub = ''; }
      var dir = A().mkdirp(sub ? j(j(base, A().safe(cat)), A().safe(sub)) : j(base, A().safe(cat))), dest = j(dir, file);
      if (fs.existsSync(dest)) { skip++; next(); return; }
      fs.copyFile(f, dest, function (e) { if (!e) ok++; if (i % 10 === 0 || i === files.length) msg('Importing ' + i + ' / ' + files.length + '...'); setTimeout(next, 0); });
    })();
  }

  /* ---------- Freesound ---------- */
  function headers() { return { Authorization: 'Token ' + conf().key, 'User-Agent': 'SiphonPanel' }; }
  function fsItem(r) {
    var it = { k: 'f:' + r.id, src: 'net', fsid: r.id, name: r.name, user: r.username, dur: r.duration || 0, prev: r.previews['preview-lq-mp3'] || r.previews['preview-hq-mp3'], hq: r.previews['preview-hq-mp3'] || r.previews['preview-lq-mp3'], img: r.images ? (r.images.waveform_m || r.images.waveform_bw_m || '') : '', fsurl: r.url, licurl: r.license, saved: N.added[r.id] || '' };
    return it;
  }
  function search(more) {
    var key = (conf().key || '').trim();
    if (!key) { N.err = ''; render(); return; }
    var url;
    if (more && N.next) url = N.next;
    else {
      var q = (N.q || '').trim(); if (!q) return;
      var filt = 'license:"Creative Commons 0"' + (S.dur ? ' duration:[0 TO ' + S.dur + ']' : '');
      url = 'https://freesound.org/apiv2/search/text/?query=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(filt) + '&fields=' + encodeURIComponent('id,name,duration,previews,images,username,license,url') + '&page_size=30';
      N.list = []; N.ran = q; if (!N.touched) { var g = guess(q); if (g) N.cat = g; }
    }
    N.loading = true; N.err = ''; render();
    get(url, headers(), function (e, buf, res) {
      N.loading = false;
      if (e) { N.err = 'Could not reach Freesound: ' + e.message; render(); return; }
      if (res.statusCode === 401 || res.statusCode === 403) { N.err = 'Freesound rejected the API key. Check it in Settings > API key.'; render(); return; }
      if (res.statusCode === 429) { N.err = 'Freesound rate limit reached. Wait a minute and try again.'; render(); return; }
      var o; try { o = JSON.parse(buf.toString('utf8')); } catch (e2) { N.err = 'Unexpected answer from Freesound (HTTP ' + res.statusCode + ').'; render(); return; }
      if (!o.results) { N.err = (o.detail || 'Freesound error') + ''; render(); return; }
      var add = o.results.filter(function (r) { return r.previews && /zero|publicdomain/i.test(String(r.license || '')); }).map(fsItem);
      N.list = N.list.concat(add); N.next = o.next || ''; if (!N.list.length) N.err = 'No CC0 results for "' + N.ran + '"' + (S.dur ? ' under ' + S.dur + 's' : '') + '.';
      render();
    });
  }

  /* ---------- Settings > API key ---------- */
  function openKeySettings() {
    closeMenu();
    if (window.SiphonSettings && window.SiphonSettings.show) window.SiphonSettings.show('apikey');
    else api.toast('Open Settings > API key to add your Freesound key', 4000);
  }
  function buildKeySettings() {
    var root = document.getElementById('setApiKey');
    if (!root || root._built) return; root._built = true;
    var box = h('div', 'ak'), hd = h('div', 'ak-h'); hd.innerHTML = '<b>Freesound</b><span class="ak-st"></span>'; box.appendChild(hd);
    var st = hd.querySelector('.ak-st');
    var row = h('div', 'ak-row'), ki = h('input'); ki.type = 'password'; ki.placeholder = 'Paste your Freesound API key'; ki.spellcheck = false; ki.autocomplete = 'off'; ki.setAttribute('aria-label', 'Freesound API key');
    var sh = h('button', 'mini', 'Show'); sh.type = 'button'; sh.onclick = function () { var v = ki.type === 'password'; ki.type = v ? 'text' : 'password'; sh.textContent = v ? 'Hide' : 'Show'; };
    var sv = h('button', 'primary', 'Save'); sv.type = 'button';
    var rm = h('button', 'mini ak-rm', 'Remove'); rm.type = 'button';
    function sync() { var k = (conf().key || '').trim(); ki.value = k; st.textContent = k ? 'Key saved' : 'No key yet'; st.className = 'ak-st' + (k ? ' ok' : ''); rm.classList.toggle('hide', !k); }
    sv.onclick = function () { conf().key = ki.value.trim(); saveConf(); sync(); api.toast(conf().key ? 'Freesound key saved' : 'Key cleared'); if (mounted) render(); };
    rm.onclick = function () { conf().key = ''; saveConf(); sync(); api.toast('Freesound key removed'); if (mounted) render(); };
    ki.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') sv.click(); };
    row.appendChild(ki); row.appendChild(sh); row.appendChild(sv); box.appendChild(row);
    var note = h('p', 'note ak-note', 'Used by Assets > Sounds to search free CC0 sounds (no credit needed). Get a free key at <a href="#" class="sx-a">freesound.org/apiv2/apply</a>. It stays on this computer.');
    note.querySelector('a').onclick = function (e) { e.preventDefault(); if (window.CS) CS.openURL('https://freesound.org/apiv2/apply/'); };
    box.appendChild(note); box.appendChild(rm);
    root.appendChild(box); sync();
  }

  /* ---------- mount ---------- */
  function refresh() { if (!mounted) return; scanAsync(function (ch) { if (ch) render(); }); }
  function onShow() {
    if (!mounted) return;
    if (!E.list.children.length) render();
    scanAsync(function (ch) { if (ch) render(); }); clearInterval(timer);
    timer = setInterval(function () { if (!E.root.offsetParent || S.src !== 'pack') return; refresh(); }, 6000);
  }
  function mount(el) {
    if (mounted || !el) return;
    if (!fs) { el.innerHTML = '<div class="as-empty">Sounds need the Siphon panel (Node.js) to run.</div>'; return; }
    var rs = null; try { rs = factoryReset(); } catch (e0) {}
    el.innerHTML = ''; var w = h('div', 'sx-root'); el.appendChild(w); E.root = w;

    var head = h('div', 'sx-head'), bar = h('div', 'sx-bar'), fld = h('div', 'sx-field');
    fld.appendChild(h('span', 'sx-si', api.svg(SEARCH, 15)));
    E.q = h('input', 'sx-q'); E.q.type = 'text'; E.q.spellcheck = false; E.q.setAttribute('aria-label', 'Search sounds');
    var qT = 0;
    E.q.oninput = function () {
      S.q = E.q.value; S.limit = 150;
      if (S.src === 'net' && S.scope === 'all') { N.q = S.q; clearTimeout(qT); if (S.q.trim().length >= 3) qT = setTimeout(function () { if (N.q.trim() !== N.ran) search(false); }, 900); return; }
      render();
    };
    E.q.onkeydown = function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { if (S.src === 'net' && S.scope === 'all') { clearTimeout(qT); N.q = E.q.value; N.next = ''; search(false); } else if (cur.length) { E.list.focus(); select(cur[0].k, true, true); } }
      else if (e.key === 'ArrowDown') { if (cur.length) { e.preventDefault(); E.list.focus(); if (selIdx() < 0) select(cur[0].k, true, true); else select(S.selK, true, true); } }
      else if (e.key === 'Escape') { if (E.q.value) { E.q.value = ''; S.q = ''; if (S.src !== 'net') render(); } else E.q.blur(); }
    };
    fld.appendChild(E.q);
    var sw = h('div', 'sx-src'); E.bp = h('button', 'on', 'Pack'); E.bn = h('button', '', 'Freesound'); E.bp.type = E.bn.type = 'button';
    E.bp.title = 'Search your own sound pack'; E.bn.title = 'Search free CC0 sounds on Freesound';
    E.bp.onclick = function () { setSrc('pack'); }; E.bn.onclick = function () { setSrc('net'); };
    sw.appendChild(E.bp); sw.appendChild(E.bn); fld.appendChild(sw);
    bar.appendChild(fld);
    E.fold = h('button', 'sx-fold hide'); E.fold.type = 'button'; E.fold.innerHTML = api.svg(FOLDER, 13) + '<span></span>' + api.svg(CARET, 12); E.foldT = E.fold.querySelector('span');
    E.fold.onclick = function () { openMenu(E.fold, folderMenu); };
    bar.appendChild(E.fold);
    var mb = h('button', 'sx-more', api.svg(MORE, 16)); mb.type = 'button'; mb.title = 'Pack folder, import, preview volume'; mb.setAttribute('aria-label', 'More');
    mb.onclick = function () { openMenu(mb, packMenu); }; bar.appendChild(mb);
    head.appendChild(bar);
    E.chips = h('div', 'as-flt sx-chips'); head.appendChild(E.chips);
    E.tags = h('div', 'as-flt as-tags sx-chips hide'); head.appendChild(E.tags);
    E.status = h('div', 'sx-note hide'); head.appendChild(E.status);
    E.prog = { _t: '' };
    w.appendChild(head);

    E.help = h('div', 'sx-help hide');
    E.help.innerHTML = '<b>Sound pack layout</b><pre>' + esc('<pack folder>/\n  Whoosh/Fast/whoosh_01.wav\n  Hit/Impact/impact_heavy.wav\n  Riser/riser_long.wav') + '</pre>' +
      '<p>Top folder = category, sub folder = tag, file name = title. New files show up within a few seconds. Formats: wav, mp3, aif, flac, ogg, m4a.</p>' +
      '<p>Free packs: the Sonniss GDC Game Audio Bundles at <a href="#" class="sx-a">sonniss.com/gameaudiogdc</a>. Unzip, then use <b>Import a pack</b> in the ... menu. Check each licence.</p>';
    var hx = h('button', 'mini', 'Got it'); hx.type = 'button'; hx.onclick = function () { E.help.classList.add('hide'); }; E.help.appendChild(hx);
    E.help.querySelector('a').onclick = function (e) { e.preventDefault(); if (window.CS) CS.openURL('https://sonniss.com/gameaudiogdc/'); };
    w.appendChild(E.help);

    E.list = h('div', 'sx-list'); E.list.tabIndex = 0; E.list.setAttribute('role', 'listbox'); E.list.setAttribute('aria-label', 'Sounds');
    E.list.addEventListener('keydown', listKey);
    w.appendChild(E.list);
    N.cat = N.cat || 'Misc';
    mounted = true; render(); onShow();
    if (rs && (rs.removed || rs.custom)) setTimeout(function () { api.toast('Sounds were reset' + (rs.custom ? '. The old test pack folder is no longer used.' : '.'), 5000); }, 600);
    if (window.SiphonModes && SiphonModes.onChange) SiphonModes.onChange(function (m) { if (m !== 'assets') { stop(); closeMenu(); } });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildKeySettings); else buildKeySettings();
  window.SiphonSfx = { mount: mount, onShow: onShow, scan: scanAsync, guess: guess, stop: stop, fmtDur: fmtDur };
})();
