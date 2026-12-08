/* Siphon Assets tab: Yug's saved-assets library (images, video, audio, .aep, .mogrt, .ffx) + the Sounds section (js/sfx.js).
   Mounted once by tools.js via window.SiphonAssetsTab.mount(#assetsBody). Storage: <dataDir>/assets/{index.json,files/,thumbs/}.
   Exposes window.SiphonAssets { place, ffmpeg, fileUrl, playUrl, stopAudio, kindOf, j, reveal } for sfx.js. Host work lives in jsx/assets.jsx. */
(function () {
  'use strict';
  var T = window.SiphonTools, api = T && T.api;
  if (!api) return;
  var h = api.h, fs, path, cp;
  try { fs = require('fs'); path = require('path'); cp = require('child_process'); } catch (e) { fs = null; }
  var isWin = api.os() !== 'mac';

  var DIRECT = { png: 1, jpg: 1, jpeg: 1, gif: 1, webp: 1, bmp: 1, svg: 1 };
  var KINDS = {
    image: 'png jpg jpeg gif webp bmp svg tif tiff psd ai', video: 'mp4 mov mkv webm avi m4v mxf mpg mpeg',
    audio: 'wav mp3 aac m4a flac ogg aif aiff', aep: 'aep aepx', mogrt: 'mogrt', ffx: 'ffx'
  };
  var EXT = {}; (function () { for (var k in KINDS) KINDS[k].split(' ').forEach(function (x) { EXT[x] = k; }); })();
  var KIND_LABEL = { all: 'All', image: 'Images', video: 'Video', audio: 'Audio', aep: 'Projects', mogrt: 'MOGRT', ffx: 'Presets' };
  var MAX_COPY = 500 * 1024 * 1024;

  function j(a, b) { return String(a).replace(/[\\\/]+$/, '') + '/' + String(b).replace(/^[\\\/]+/, ''); }
  function norm(p) { return String(p || '').split('\\').join('/'); }
  function extOf(p) { var m = /\.([A-Za-z0-9]+)$/.exec(String(p)); return m ? m[1].toLowerCase() : ''; }
  function kindOf(p) { return EXT[extOf(p)] || ''; }
  function baseOf(p) { return norm(p).replace(/^.*\//, ''); }
  function fileUrl(p) { return 'file:///' + norm(p).replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:'); }
  function safe(s) { return String(s || 'file').replace(/[\\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mkdirp(d) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) {} return d; }
  function exists(p) { try { return fs.existsSync(p); } catch (e) { return false; } }
  function root() { var d = api.dataDir(); return d ? j(d, 'assets') : ''; }

  /* ---------- ffmpeg: ONE lookup (settings folder, then PATH, then the usual Mac install folders) ---------- */
  var ffCache = null;
  function ffmpeg() {
    if (ffCache !== null && ffCache !== '') return ffCache;
    var name = isWin ? 'ffmpeg.exe' : 'ffmpeg', s = '', i, c;
    try { s = (window.Engine && window.Engine.settings && window.Engine.settings.ffmpeg) || ''; } catch (e) {}
    if (s) { try { if (fs.statSync(s).isDirectory()) s = j(s, name); } catch (e2) {} if (exists(s)) return (ffCache = s); }
    var dirs = String((process.env && process.env.PATH) || '').split(isWin ? ';' : ':').concat(['/opt/homebrew/bin', '/usr/local/bin']);
    for (i = 0; i < dirs.length; i++) { if (!dirs[i]) continue; c = j(dirs[i].replace(/"/g, ''), name); if (exists(c)) return (ffCache = c); }
    return (ffCache = '');
  }

  /* ---------- shared audition player (volume capped) ---------- */
  var au = null;
  function stopAudio() { if (au) { try { au.pause(); } catch (e) {} au = null; } }
  function playUrl(url, vol, onEnd) {
    stopAudio();
    try {
      au = new Audio(url); au.volume = Math.max(0, Math.min(0.5, vol == null ? 0.3 : vol));
      var me = au; me.onended = function () { if (au === me) au = null; if (onEnd) onEnd(); };
      var pr = me.play(); if (pr && pr.catch) pr.catch(function () { if (onEnd) onEnd(); });
    } catch (e) { if (onEnd) onEnd(); }
    return au;
  }
  function reveal(p) {
    try {
      p = norm(p);
      if (isWin) cp.spawn('explorer.exe', ['/select,', p.split('/').join('\\')], { detached: true, stdio: 'ignore' }).unref();
      else cp.spawn('open', ['-R', p], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {}
  }
  function openDir(p) {
    try {
      p = norm(p);
      if (isWin) cp.spawn('explorer.exe', [p.split('/').join('\\')], { detached: true, stdio: 'ignore' }).unref();
      else cp.spawn('open', [p], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {}
  }
  function place(p, kind, cb) {
    api.call('assets.jsx', 'siphonAstPlace', JSON.stringify({ p: norm(p).split('/').join(isWin ? '\\' : '/'), k: kind }), function (ok, msg) {
      if (ok) api.toast(msg || 'Placed'); else api.toast(msg || 'Failed', 4500);
      if (cb) cb(ok, msg);
    });
  }

  /* ---------- library data ---------- */
  var D = { items: [] }, loaded = false, saveT = 0;
  function idxFile() { return j(root(), 'index.json'); }
  function load() {
    if (loaded) return; loaded = true;
    try { var o = JSON.parse(fs.readFileSync(idxFile(), 'utf8')); if (o && o.items) D = o; } catch (e) {}
  }
  function save(now) {
    clearTimeout(saveT);
    function w() {
      try { mkdirp(root()); var tmp = idxFile() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(D)); fs.renameSync(tmp, idxFile()); } catch (e) { api.toast('Could not save the library: ' + e.message, 4500); }
    }
    if (now) w(); else saveT = setTimeout(w, 400);
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- thumbnails ---------- */
  var tq = [], tbusy = false;
  function thumbPath(it) { return j(j(root(), 'thumbs'), it.id + '.jpg'); }
  function thumbUrl(it) {
    if (it.kind === 'image' && DIRECT[extOf(it.file)]) return fileUrl(it.file);
    var t = thumbPath(it); return exists(t) ? fileUrl(t) + '?' + (it.tv || 0) : '';
  }
  function queueThumb(it, img) {
    if (it.nothumb || !ffmpeg() || (it.kind !== 'video' && it.kind !== 'image')) return;
    tq.push([it, img]); pump();
  }
  function pump() {
    if (tbusy || !tq.length) return;
    var a = tq.shift(), it = a[0], img = a[1], ff = ffmpeg(); tbusy = true;
    mkdirp(j(root(), 'thumbs'));
    var out = thumbPath(it);
    function run(seek, then) {
      var args = ['-y', '-v', 'error'].concat(seek ? ['-ss', '0.5'] : [], ['-i', it.file, '-frames:v', '1', '-vf', 'scale=240:-2', out]);
      var pr; try { pr = cp.spawn(ff, args, { windowsHide: true, stdio: 'ignore' }); } catch (e) { then(false); return; }
      var done = false, to = setTimeout(function () { try { pr.kill(); } catch (e) {} }, 20000);
      pr.on('error', function () { if (!done) { done = true; clearTimeout(to); then(false); } });
      pr.on('close', function () { if (done) return; done = true; clearTimeout(to); then(exists(out)); });
    }
    run(it.kind === 'video', function (ok) {
      if (!ok && it.kind === 'video') { run(false, fin); } else fin(ok);
    });
    function fin(ok) {
      tbusy = false;
      if (ok) { it.tv = Date.now(); if (img && img.isConnected !== false) { img.src = fileUrl(out) + '?' + it.tv; img.classList.add('ok'); } } else { it.nothumb = true; }
      pump();
    }
  }

  /* ---------- adding files ---------- */
  function walk(p, out, depth) {
    var st; try { st = fs.statSync(p); } catch (e) { return; }
    if (st.isDirectory()) {
      if (depth > 6 || out.length > 800) return;
      var names; try { names = fs.readdirSync(p); } catch (e2) { return; }
      names.forEach(function (n) { if (n.charAt(0) !== '.') walk(j(p, n), out, depth + 1); });
    } else if (kindOf(p)) out.push(p);
  }
  /* addPaths(list of file or folder paths, done(addedCount)) */
  function addPaths(list, done) {
    var files = []; list.forEach(function (p) { walk(norm(p), files, 0); });
    var added = 0, skipped = 0, i = 0, last = null;
    if (!files.length) { api.toast('No supported files found (images, video, audio, .aep, .mogrt, .ffx)', 4000); if (done) done(0); return; }
    mkdirp(j(root(), 'files'));
    (function next() {
      if (i >= files.length) {
        save(true); render();
        api.toast(added ? 'Added ' + added + (added === 1 ? ' asset' : ' assets') + (skipped ? ' (' + skipped + ' already in the library)' : '') : 'Already in the library');
        if (last) select(last.id);
        if (done) done(added); return;
      }
      var src = files[i++], st; try { st = fs.statSync(src); } catch (e) { next(); return; }
      var dup = D.items.some(function (x) { return x.src === src && x.size === st.size; });
      if (dup) { skipped++; next(); return; }
      var id = uid(), kind = kindOf(src), ref = st.size > MAX_COPY || !copyOn.get(), dest = src;
      function rec() {
        var it = { id: id, name: baseOf(src).replace(/\.[^.]+$/, ''), file: dest, src: src, kind: kind, ref: ref, tags: [], fav: false, size: st.size, added: Date.now() };
        D.items.unshift(it); added++; last = it; if (added % 8 === 0) render(); next();
      }
      if (ref) { rec(); return; }
      dest = j(j(root(), 'files'), id + '_' + safe(baseOf(src)));
      fs.copyFile(src, dest, function (err) { if (err) { dest = src; ref = true; } rec(); });
    })();
  }
  function addBlob(file, done) {
    var name = (file.name && file.name !== 'image.png') ? safe(file.name) : 'pasted_' + Date.now() + '.png';
    var r = new FileReader();
    r.onload = function () {
      try {
        var buf = Buffer.from(new Uint8Array(r.result)), d = mkdirp(j(root(), 'pasted'));
        var p = j(d, Date.now() + '_' + name); fs.writeFileSync(p, buf); addPaths([p], done);
      } catch (e) { api.toast('Could not save the pasted image: ' + e.message, 4000); }
    };
    r.readAsArrayBuffer(file);
  }

  /* ---------- UI ---------- */
  var E = {}, st = { kind: 'all', q: '', tag: '', fav: false, sel: '', limit: 60, multi: {}, anchor: '' }, copyOn = api.store('assets.copy', true), mounted = false;
  var svgs = {
    star: '<path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z"/>',
    play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sel: '<path d="M4 5h16v10H4zM9 19h6M12 15v4"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'
  };
  var ICON = {
    audio: '<path d="M9 18V6l9-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM18 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/>',
    aep: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 16l4-8 4 8M9.5 13h5"/>',
    mogrt: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 15V9l4 4 4-4v6"/>',
    ffx: '<path d="M12 3l2 5 5 .5-3.8 3.5 1.2 5L12 14.5 7.6 17l1.2-5L5 8.5 10 8z"/>'
  };
  function icn(k) { return api.svg(ICON[k] || ICON.image, 26); }

  function byId(id) { for (var i = 0; i < D.items.length; i++) if (D.items[i].id === id) return D.items[i]; return null; }
  function allTags() {
    var c = {}; D.items.forEach(function (it) { (it.tags || []).forEach(function (t) { c[t] = (c[t] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a] || (a < b ? -1 : 1); });
  }
  function filtered() {
    var q = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    return D.items.filter(function (it) {
      if (st.kind !== 'all' && it.kind !== st.kind) return false;
      if (st.fav && !it.fav) return false;
      if (st.tag && (it.tags || []).indexOf(st.tag) < 0) return false;
      if (q.length) { var hay = (it.name + ' ' + (it.tags || []).join(' ') + ' ' + it.kind).toLowerCase(); for (var i = 0; i < q.length; i++) if (hay.indexOf(q[i]) < 0) return false; }
      return true;
    });
  }
  function importIt(it) {
    if (!exists(it.file)) { api.toast('The file is missing on disk: ' + it.file, 4500); return; }
    place(it.file, it.kind);
  }
  function removeItem(it) {
    D.items = D.items.filter(function (x) { return x !== it; });
    if (!it.ref) { try { fs.unlinkSync(it.file); } catch (e) {} } try { fs.unlinkSync(thumbPath(it)); } catch (e2) {}
    if (st.sel === it.id) st.sel = '';
    delete st.multi[it.id];
    save(true); render();
  }
  function multiIds() { return Object.keys(st.multi).filter(function (k) { return st.multi[k]; }); }
  function select(id, e) {
    if (e && (e.ctrlKey || e.metaKey)) { st.multi[id] = !st.multi[id]; st.sel = st.multi[id] ? id : (multiIds()[0] || ''); st.anchor = id; }
    else if (e && e.shiftKey && st.anchor) {
      var l = filtered(), a = -1, b = -1, i;
      for (i = 0; i < l.length; i++) { if (l[i].id === st.anchor) a = i; if (l[i].id === id) b = i; }
      if (a < 0 || b < 0) { a = b = Math.max(b, 0); }
      for (i = Math.min(a, b); i <= Math.max(a, b); i++) st.multi[l[i].id] = true;
      st.sel = id;
    } else { st.multi = {}; st.multi[id] = true; st.sel = id; st.anchor = id; }
    paintSel(); paintDock();
  }
  function removeMany() {
    var ids = multiIds(), n = 0;
    ids.forEach(function (id) { var it = byId(id); if (it) { removeItem(it); n++; } });
    st.multi = {}; st.sel = ''; render(); api.toast('Removed ' + n + (n === 1 ? ' asset' : ' assets') + ' from the library');
  }

  function tile(it) {
    var t = h('div', 'as-tile' + (it.id === st.sel || st.multi[it.id] ? ' on' : '')); t._id = it.id; t.title = it.name;
    var th = h('div', 'as-th'), url = thumbUrl(it), img = null;
    if (url) { img = h('img'); img.alt = ''; img.draggable = false; img.src = url; img.onerror = function () { img.remove(); th.insertAdjacentHTML('afterbegin', '<span class="as-ico">' + icn(it.kind) + '</span>'); }; th.appendChild(img); }
    else {
      th.innerHTML = '<span class="as-ico">' + icn(it.kind) + '</span>';
      if (it.kind === 'video' || it.kind === 'image') { img = h('img'); img.alt = ''; img.draggable = false; th.appendChild(img); queueThumb(it, img); }
    }
    th.appendChild(h('span', 'as-kind', it.kind === 'aep' ? 'AEP' : it.kind === 'mogrt' ? 'MOGRT' : it.kind === 'ffx' ? 'FFX' : ''));
    var fv = h('button', 'as-fav' + (it.fav ? ' on' : ''), api.svg(svgs.star, 14)); fv.type = 'button'; fv.title = 'Favourite'; fv.setAttribute('aria-label', 'Favourite');
    fv.onclick = function (e) { e.stopPropagation(); it.fav = !it.fav; fv.classList.toggle('on', it.fav); save(); if (st.fav) render(); };
    th.appendChild(fv);
    if (it.kind === 'audio') {
      var pb = h('button', 'as-pl', api.svg(svgs.play, 16)); pb.type = 'button'; pb.title = 'Play preview'; pb.setAttribute('aria-label', 'Play preview');
      pb.onclick = function (e) { e.stopPropagation(); if (pb.classList.contains('on')) { stopAudio(); pb.classList.remove('on'); pb.innerHTML = api.svg(svgs.play, 16); return; } var all = E.grid.querySelectorAll('.as-pl.on'); for (var i = 0; i < all.length; i++) { all[i].classList.remove('on'); all[i].innerHTML = api.svg(svgs.play, 16); } pb.classList.add('on'); pb.innerHTML = api.svg(svgs.stop, 16); playUrl(fileUrl(it.file), 0.35, function () { pb.classList.remove('on'); pb.innerHTML = api.svg(svgs.play, 16); }); };
      th.appendChild(pb);
    }
    t.appendChild(th);
    t.appendChild(h('div', 'as-nm', esc(it.name)));
    t.onclick = function (e) { select(it.id, e); };
    t.ondblclick = function (e) { if (e.shiftKey) { removeItem(it); api.toast('Removed "' + it.name + '" from the library'); } else importIt(it); };
    return t;
  }
  function render() {
    if (!mounted) return;
    var list = filtered(), i;
    E.grid.innerHTML = '';
    var n = Math.min(list.length, st.limit);
    for (i = 0; i < n; i++) E.grid.appendChild(tile(list[i]));
    if (list.length > n) { var m = h('button', 'mini as-more', 'Show more (' + (list.length - n) + ')'); m.type = 'button'; m.onclick = function () { st.limit += 60; render(); }; E.grid.appendChild(m); }
    if (!list.length) E.grid.appendChild(h('div', 'as-empty', D.items.length ? 'Nothing matches. Clear the search or filters.' : 'Your library is empty.<br>Click <b>Add</b>, drop files here, paste an image, or use <b>From selection</b>.'));
    E.count.textContent = list.length === D.items.length ? D.items.length + (D.items.length === 1 ? ' asset' : ' assets') : list.length + ' of ' + D.items.length;
    paintTags(); paintDock();
  }
  function paintSel() { var ts = E.grid.querySelectorAll('.as-tile'), i; for (i = 0; i < ts.length; i++) ts[i].classList.toggle('on', !!st.multi[ts[i]._id] || ts[i]._id === st.sel); }
  function paintTags() {
    E.tags.innerHTML = '';
    var tg = allTags().slice(0, 14);
    if (st.tag && tg.indexOf(st.tag) < 0) tg.unshift(st.tag);
    tg.forEach(function (t) { var b = h('button', 'as-chip' + (t === st.tag ? ' on' : ''), esc(t)); b.type = 'button'; b.onclick = function () { st.tag = st.tag === t ? '' : t; st.limit = 60; render(); }; E.tags.appendChild(b); });
    E.tags.classList.toggle('hide', !tg.length);
  }
  function paintDock() {
    var it = byId(st.sel), d = E.dock; d.innerHTML = '';
    var mids = multiIds();
    if (mids.length > 1) {
      d.classList.remove('hide');
      d.appendChild(h('div', 'as-dmeta', mids.length + ' selected. Ctrl+click adds, Shift+click selects a range, Delete removes.'));
      var mr = h('div', 'as-drow'), rb = h('button', 'mini as-rm', 'Remove ' + mids.length), cl = h('button', 'mini', 'Clear'), sa = h('button', 'mini', 'Select all shown');
      rb.type = cl.type = sa.type = 'button';
      rb.onclick = removeMany; cl.onclick = function () { st.multi = {}; st.sel = ''; paintSel(); paintDock(); };
      sa.onclick = function () { filtered().forEach(function (x) { st.multi[x.id] = true; }); paintSel(); paintDock(); };
      mr.appendChild(rb); mr.appendChild(sa); mr.appendChild(cl); d.appendChild(mr); return;
    }
    if (!it) { if (E.dockMode) { d.classList.remove('hide'); d.appendChild(h('div', 'as-empty', 'Select an asset to see its details.')); } else d.classList.add('hide'); return; }
    d.classList.remove('hide');
    var top = h('div', 'as-dtop'), nm = h('input', 'as-dname'); nm.type = 'text'; nm.value = it.name; nm.spellcheck = false; nm.title = 'Rename'; nm.setAttribute('aria-label', 'Name');
    nm.onchange = function () { it.name = nm.value.trim() || it.name; save(); var t = E.grid.querySelector('.as-tile.on .as-nm'); if (t) t.innerHTML = esc(it.name); };
    nm.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') nm.blur(); };
    top.appendChild(nm); d.appendChild(top);
    var tg = h('input', 'as-dtags'); tg.type = 'text'; tg.value = (it.tags || []).join(', '); tg.placeholder = 'Tags, comma separated'; tg.spellcheck = false; tg.setAttribute('aria-label', 'Tags');
    tg.onchange = function () { it.tags = tg.value.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(function (s, i, a) { return s && a.indexOf(s) === i; }); save(); paintTags(); };
    tg.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') tg.blur(); };
    d.appendChild(tg);
    var meta = h('div', 'as-dmeta', it.kind + ' · ' + (it.size > 1048576 ? (it.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(it.size / 1024)) + ' KB') + (it.ref ? ' · linked, not copied' : ''));
    d.appendChild(meta);
    var row = h('div', 'as-drow');
    var imp = h('button', 'primary as-imp', it.kind === 'ffx' ? 'Apply to selected layers' : it.kind === 'aep' ? 'Import project' : 'Place at playhead'); imp.type = 'button'; imp.onclick = function () { importIt(it); };
    var rv = h('button', 'mini', 'Show'); rv.type = 'button'; rv.title = 'Show in folder'; rv.onclick = function () { reveal(it.file); };
    var rm = h('button', 'mini as-rm', 'Remove'); rm.type = 'button';
    rm.onclick = function () {
      row.innerHTML = ''; row.appendChild(h('span', 'as-ask', 'Remove from library?' + (it.ref ? '' : ' The stored copy is deleted.')));
      var y = h('button', 'mini as-rm', 'Remove'), n = h('button', 'mini', 'Cancel'); y.type = n.type = 'button';
      y.onclick = function () { removeItem(it); };
      n.onclick = paintDock; row.appendChild(y); row.appendChild(n);
    };
    row.appendChild(imp); row.appendChild(rv); row.appendChild(rm); d.appendChild(row);
  }

  function buildLibrary(w) {
    var bar = h('div', 'as-bar');
    E.q = h('input', 'as-q'); E.q.type = 'text'; E.q.placeholder = 'Search name or tag'; E.q.spellcheck = false; E.q.setAttribute('aria-label', 'Search assets');
    E.q.oninput = function () { st.q = E.q.value; st.limit = 60; render(); };
    E.q.onkeydown = function (e) { e.stopPropagation(); };
    bar.appendChild(E.q);
    var add = h('button', 'primary as-add', api.svg(svgs.plus, 14) + 'Add'); add.type = 'button'; add.title = 'Add files to the library';
    E.file = h('input'); E.file.type = 'file'; E.file.multiple = true; E.file.style.display = 'none';
    add.onclick = function () { E.file.click(); };
    E.file.onchange = function () { var a = [], i; for (i = 0; i < E.file.files.length; i++) if (E.file.files[i].path) a.push(E.file.files[i].path); E.file.value = ''; if (a.length) addPaths(a); };
    bar.appendChild(add); bar.appendChild(E.file); w.appendChild(bar);

    var act = h('div', 'as-acts');
    var fsel = h('button', 'mini', api.svg(svgs.sel, 14) + 'From selection'); fsel.type = 'button'; fsel.title = 'Add the source files of the layers / clips you have selected';
    fsel.onclick = function () {
      api.call('assets.jsx', 'siphonAstSelection', '', function (ok, msg) {
        if (!ok) { api.toast(msg || 'Nothing selected', 4000); return; }
        var arr = []; try { arr = JSON.parse(msg); } catch (e) {} addPaths(arr);
      });
    };
    var ffold = h('button', 'mini', api.svg(svgs.folder, 14) + 'Add folder'); ffold.type = 'button'; ffold.title = 'Add every supported file in a folder';
    ffold.onclick = function () { var p = window.CS && CS.pickFolder(); if (p) addPaths([p]); };
    var cpy = h('label', 'as-copy'); cpy.title = 'On: files are copied into the Siphon library folder. Off: they are linked where they are.';
    var cb = h('input'); cb.type = 'checkbox'; cb.className = 'sw'; cb.checked = copyOn.get(); cb.onchange = function () { copyOn.set(cb.checked); };
    cpy.appendChild(h('span', '', 'Copy files')); cpy.appendChild(cb);
    act.appendChild(fsel); act.appendChild(ffold); act.appendChild(cpy); w.appendChild(act);

    var flt = h('div', 'as-flt'), kinds = ['all', 'image', 'video', 'audio', 'aep', 'mogrt', 'ffx'];
    kinds.forEach(function (k) { var b = h('button', 'as-chip' + (k === st.kind ? ' on' : ''), KIND_LABEL[k]); b.type = 'button'; b.dataset.k = k; b.onclick = function () { st.kind = k; st.limit = 60; var all = flt.querySelectorAll('.as-chip'), i; for (i = 0; i < all.length; i++) if (!all[i].classList.contains('as-favb')) all[i].classList.toggle('on', all[i].dataset.k === k); render(); }; flt.appendChild(b); });
    var fb = h('button', 'as-chip as-favb', api.svg(svgs.star, 12) + 'Favourites'); fb.type = 'button'; fb.onclick = function () { st.fav = !st.fav; fb.classList.toggle('on', st.fav); st.limit = 60; render(); };
    flt.appendChild(fb); w.appendChild(flt);
    E.tags = h('div', 'as-flt as-tags hide'); w.appendChild(E.tags);
    E.count = h('div', 'as-count'); w.appendChild(E.count);
    E.grid = h('div', 'as-grid'); w.appendChild(E.grid);
    E.dock = h('div', 'as-dock hide'); w.appendChild(E.dock);

    document.addEventListener('keydown', function (e) {
      if (!mounted || !E.lib.offsetParent || E.lib.classList.contains('hide')) return;
      var tg = e.target; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { if (multiIds().length) { e.preventDefault(); removeMany(); } }
      else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); filtered().forEach(function (x) { st.multi[x.id] = true; }); paintSel(); paintDock(); }
    });
    // drop, paste
    w.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); w.classList.add('drop'); } });
    w.addEventListener('dragleave', function (e) { if (e.target === w || !w.contains(e.relatedTarget)) w.classList.remove('drop'); });
    w.addEventListener('drop', function (e) {
      w.classList.remove('drop'); if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault(); var a = [], i, f; for (i = 0; i < e.dataTransfer.files.length; i++) { f = e.dataTransfer.files[i]; if (f.path) a.push(f.path); }
      if (a.length) addPaths(a);
    });
    document.addEventListener('paste', function (e) {
      if (!mounted || !E.lib.offsetParent || E.lib.classList.contains('hide')) return;
      var tg = e.target; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA') && tg.type !== 'file') return;
      var cd = e.clipboardData; if (!cd) return;
      var i, f, got = false;
      if (cd.files && cd.files.length) { for (i = 0; i < cd.files.length; i++) { f = cd.files[i]; got = true; if (f.path) addPaths([f.path]); else addBlob(f); } if (got) { e.preventDefault(); return; } }
      var txt = cd.getData && cd.getData('text'); if (txt) {
        var ps = txt.split(/\r?\n/).map(function (s) { return s.trim().replace(/^"|"$/g, ''); }).filter(function (s) { return s && exists(s); });
        if (ps.length) { e.preventDefault(); addPaths(ps); }
      }
    });
  }

  /* docking (js/dock.js): Library and Sounds become panels (they start as tabs). Returns false if it could not dock. */
  function dockAssets(rootEl) {
    var cards = [], ok = true;
    function ac(id, title, el) {
      var c = h('div', 'cp-card as-card as-c-' + id), hd = h('div', 'cp-hd'), t = h('span', 'cp-ht'), b = h('div', 'as-cbody');
      t.textContent = title; hd.appendChild(t); c.appendChild(hd); b.appendChild(el); c.appendChild(b);
      cards.push({ id: 'as-' + id, el: c, title: title });
    }
    try {
      E.lib.classList.remove('hide'); E.snd.classList.remove('hide');
      ac('lib', 'Library', E.lib); ac('snd', 'Sounds', E.snd);
      rootEl.innerHTML = ''; rootEl.classList.add('as-dockroot');
      if (window.SiphonSfx) { try { window.SiphonSfx.mount(E.snd); } catch (e) { E.snd.innerHTML = '<div class="as-empty">Sounds failed to load: ' + esc(e.message) + '</div>'; } } else E.snd.innerHTML = '<div class="as-empty">js/sfx.js is not loaded.</div>';
      window.SiphonDock.mount(rootEl, 'assets', { cards: cards, narrowSpec: { tabs: ['as-lib', 'as-snd'] }, spec: { tabs: ['as-lib', 'as-snd'] } });
    } catch (e) { ok = false; }
    return ok;
  }
  function mount(rootEl) {
    if (mounted || !rootEl) return;
    if (!fs) { rootEl.innerHTML = '<div class="as-empty">The Assets tab needs the Siphon panel (Node.js) to run.</div>'; return; }
    mounted = true; load();
    rootEl.innerHTML = ''; var w = h('div', 'as-root'); rootEl.appendChild(w);
    var sw = h('div', 'tog as-sw'), bl = h('button', 'seg on', 'Library'), bs = h('button', 'seg', 'Sounds'); bl.type = bs.type = 'button'; sw.appendChild(bl); sw.appendChild(bs); w.appendChild(sw);
    E.lib = h('div', 'as-lib'); E.snd = h('div', 'as-snd hide'); w.appendChild(E.lib); w.appendChild(E.snd);
    var sndMounted = false;
    function show(which) {
      var s = which === 'snd'; bl.classList.toggle('on', !s); bs.classList.toggle('on', s);
      E.lib.classList.toggle('hide', s); E.snd.classList.toggle('hide', !s); stopAudio();
      if (s) { if (!sndMounted && window.SiphonSfx) { sndMounted = true; try { window.SiphonSfx.mount(E.snd); } catch (e) { sndMounted = false; E.snd.innerHTML = '<div class="as-empty">Sounds failed to load: ' + esc(e.message) + '</div>'; } } else if (!window.SiphonSfx) E.snd.innerHTML = '<div class="as-empty">js/sfx.js is not loaded.</div>'; if (window.SiphonSfx && window.SiphonSfx.onShow) window.SiphonSfx.onShow(); }
      try { localStorage.setItem('siphon.assets.sec', which); } catch (e) {}
    }
    bl.onclick = function () { show('lib'); }; bs.onclick = function () { show('snd'); };
    buildLibrary(E.lib); render();
    var sec = ''; try { sec = localStorage.getItem('siphon.assets.sec') || ''; } catch (e) {}
    /* round 5: no separate Details panel; the Library shows its details strip only while an asset is selected */
    if (window.SiphonDock && dockAssets(rootEl)) { paintDock(); }
    else if (sec === 'snd') show('snd');
    if (window.SiphonModes && SiphonModes.onChange) SiphonModes.onChange(function (m) { if (m !== 'assets') { stopAudio(); } else if ((E.dockMode || !E.snd.classList.contains('hide')) && window.SiphonSfx && window.SiphonSfx.onShow) window.SiphonSfx.onShow(); });
  }

  window.SiphonAssetsTab = { mount: mount };
  window.SiphonAssets = { place: place, ffmpeg: ffmpeg, fileUrl: fileUrl, playUrl: playUrl, stopAudio: stopAudio, kindOf: kindOf, j: j, norm: norm, reveal: reveal, openDir: openDir, esc: esc, safe: safe, mkdirp: mkdirp };
})();
