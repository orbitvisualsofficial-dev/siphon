/* Siphon Images: Google-style image search + reverse image search, third chip in the Download search row.
   Uses window.SiphonImgEngine (js/imgengine.js): searchText, searchByImage, saveToDisk, engines.
   Only touches #tImg, #images and (while active) #results, #vOnlyWrap, #omni placeholder. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var HOLD = 'tl-hold';
  var fs, path, os, https, http;
  try { fs = require('fs'); path = require('path'); os = require('os'); https = require('https'); http = require('http'); } catch (e) { fs = null; }
  var E = window.Engine || null;

  var on = false;               // Images mode active
  var saved = null;             // state to restore when leaving
  var st = { q: '', next: null, loading: false, done: true, token: 0, mode: 'text', queryFile: '', items: [] };
  var cache = {};               // id -> local path in cache dir (for drag)
  var proj = {};                // id -> path in project folder
  var els = {};
  var observer = null;

  function toast(msg, ms) { var t = $('toast'); if (!t) return; t.textContent = msg; t.classList.remove('hide'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.add('hide'); }, ms || 2600); }
  function eng() { return window.SiphonImgEngine || null; }
  function logLine(level, msg) { try { if (E && E.log) E.log(level, msg); } catch (e) {} }
  function vlog(rec) { try { if (E && E.vaultLog) E.vaultLog(rec); } catch (e) {} }
  function stamp() { try { return E && E.stamp ? E.stamp() : new Date().toISOString(); } catch (e) { return ''; } }
  function h(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fileUrl(p) { return 'file:///' + String(p).replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:'); }
  function mimeOf(p) { var x = String(p).toLowerCase().replace(/^.*\./, ''); return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[x] || 'image/jpeg'; }
  function safeName(s) { return String(s || 'image').replace(/[\\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 60) || 'image'; }
  function tmp() { return os ? os.tmpdir() : ''; }
  function mkdir(d) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) {} return d; }

  // ---------- UI ----------
  function build() {
    var root = $('images'); if (!root || els.root) return;
    els.root = root;
    root.innerHTML = '';
    var top = h('div', 'img-top');
    els.drop = h('div', 'img-drop');
    els.drop.innerHTML = '<div class="img-dico"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="10.5" r="1.6" fill="currentColor"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg></div>' +
      '<div class="img-dtx"><b>Search by image</b><span>Paste (Ctrl+V), drop, or browse</span></div>';
    els.browse = h('button', 'primary img-browse', 'Browse'); els.browse.type = 'button';
    els.drop.appendChild(els.browse);
    els.file = h('input'); els.file.type = 'file'; els.file.accept = 'image/*'; els.file.style.display = 'none';
    els.drop.appendChild(els.file);
    top.appendChild(els.drop);
    els.eng = h('select', 'img-eng hide'); els.eng.title = 'Search engine';
    top.appendChild(els.eng);
    root.appendChild(top);
    buildSources(root);
    els.dbar = h('div', 'img-dbar'); els.dbar.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Drop a result here to import it into the project</span>';
    els.dbar.addEventListener('dragover', function (e) { if (dragItem) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; els.dbar.classList.add('over'); } });
    els.dbar.addEventListener('dragleave', function () { els.dbar.classList.remove('over'); });
    els.dbar.addEventListener('drop', function (e) { if (!dragItem) return; e.preventDefault(); e.stopPropagation(); els.dbar.classList.remove('over'); var it = dragItem; dragItem = null; document.documentElement.classList.remove('img-dragging'); var tl = null, k = it.id || it.full; var tiles = els.grid.children, i; for (i = 0; i < tiles.length; i++) if (tiles[i]._it === it) { tl = tiles[i]; break; } importItem(it, tl || h('div'), null); });
    root.appendChild(els.dbar);

    els.query = h('div', 'img-query hide');
    els.qthumb = h('img', 'img-qthumb'); els.qthumb.alt = '';
    els.qtext = h('div', 'img-qtext');
    els.qclear = h('button', 'img-qclear', '&times;'); els.qclear.type = 'button'; els.qclear.title = 'Clear'; els.qclear.setAttribute('aria-label', 'Clear image search');
    els.query.appendChild(els.qthumb); els.query.appendChild(els.qtext); els.query.appendChild(els.qclear);
    root.appendChild(els.query);

    els.note = h('div', 'img-note hide');
    root.appendChild(els.note);
    els.empty = h('div', 'empty img-empty', 'Type a query and press Go, or search by image.');
    root.appendChild(els.empty);
    els.grid = h('div', 'img-grid');
    root.appendChild(els.grid);
    els.more = h('div', 'img-more hide');
    root.appendChild(els.more);
    els.selbar = h('div', 'img-selbar hide');
    els.selTxt = h('span', 'img-seltx', '0 selected');
    var sb1 = h('button', 'primary img-selgo', 'Import selected'); sb1.type = 'button'; sb1.onclick = importSelected;
    var sb2 = h('button', 'img-sb', 'Clear'); sb2.type = 'button'; sb2.onclick = clearSel;
    els.selbar.appendChild(els.selTxt); els.selbar.appendChild(sb1); els.selbar.appendChild(sb2);
    root.appendChild(els.selbar);

    els.browse.onclick = function (e) { e.stopPropagation(); pickFile(); };
    els.drop.onclick = function () { pickFile(); };
    els.file.onchange = function () { var f = els.file.files && els.file.files[0]; els.file.value = ''; if (f) fromFile(f); };
    els.qclear.onclick = function () { clearAll(); };
    els.eng.onchange = function () { if (st.mode === 'text' && st.q) searchText(st.q); };

    root.addEventListener('dragover', function (e) { e.preventDefault(); if (!dragItem && hasIncoming(e)) root.classList.add('img-dropping'); });
    root.addEventListener('dragleave', function (e) { if (!root.contains(e.relatedTarget)) root.classList.remove('img-dropping'); });
    root.addEventListener('drop', function (e) { e.preventDefault(); e.stopPropagation(); root.classList.remove('img-dropping'); if (dragItem) return; onDrop(e.dataTransfer); });
    root.addEventListener('scroll', maybeMore);
    if (window.IntersectionObserver) {
      observer = new IntersectionObserver(function (en) { if (en[0] && en[0].isIntersecting) maybeMore(); }, { root: root, rootMargin: '400px' });
      observer.observe(els.more);
    }
    loadEngines();
  }

  // ---------- sources row: Google panel, optional free keys, paste mode ----------
  var KEYS = [['serper', 'Serper (Google)'], ['serpapi', 'SerpApi (Google)'], ['pexels', 'Pexels'], ['pixabay', 'Pixabay']];
  function pasteMode() { try { return localStorage.getItem('siphon.img.paste') === 'import' ? 'import' : 'search'; } catch (e) { return 'search'; } }
  function buildSources(root) {
    var row = h('div', 'img-src');
    var g = h('button', 'img-sb', 'Google panel'); g.type = 'button'; g.title = 'Open the real Google Images in a dockable Siphon Google panel';
    g.onclick = function () { try { CS.requestOpenExtension('com.siphon.google'); } catch (e) { toast('Open it from Window > Extensions > Siphon Google', 4000); } };
    var k = h('button', 'img-sb', 'Keys'); k.type = 'button'; k.title = 'Optional free API keys for better results';
    var pm = h('button', 'img-sb', ''); pm.type = 'button'; pm.title = 'What Ctrl+V does with a copied image';
    function pmText() { pm.textContent = 'Paste: ' + (pasteMode() === 'import' ? 'Import' : 'Search'); }
    pmText();
    pm.onclick = function () { try { localStorage.setItem('siphon.img.paste', pasteMode() === 'import' ? 'search' : 'import'); } catch (e) {} pmText(); };
    row.appendChild(g); row.appendChild(k); row.appendChild(pm);
    var box = h('div', 'img-keys hide');
    var sel = h('select', 'img-eng'); sel.innerHTML = KEYS.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('');
    var inp = h('input', 'img-kin'); inp.type = 'password'; inp.placeholder = 'Paste key'; inp.autocomplete = 'off'; inp.spellcheck = false;
    var save = h('button', 'primary img-ksave', 'Save'); save.type = 'button';
    var rem = h('button', 'img-sb', 'Remove'); rem.type = 'button';
    var info = h('div', 'img-kinfo');
    function refresh() {
      var en = eng(), s = en && en.status ? en.status() : {};
      info.textContent = KEYS.map(function (x) { return x[1].split(' ')[0] + (s[x[0]] ? ' on' : ' off'); }).join(' · ') + '. Keys stay on this PC.';
      loadEngines();
    }
    save.onclick = function () { var en = eng(); if (!en || !en.setKeys) return; var o = {}; o[sel.value] = inp.value.trim(); if (!o[sel.value]) return toast('Paste a key first'); en.setKeys(o) ? toast('Key saved') : toast('Could not save the key'); inp.value = ''; refresh(); };
    rem.onclick = function () { var en = eng(); if (!en || !en.setKeys) return; var o = {}; o[sel.value] = ''; en.setKeys(o); toast('Key removed'); refresh(); };
    k.onclick = function () { box.classList.toggle('hide'); if (!box.classList.contains('hide')) refresh(); };
    box.appendChild(sel); box.appendChild(inp); box.appendChild(save); box.appendChild(rem); box.appendChild(info);
    root.appendChild(row); root.appendChild(box);
  }

  function hasIncoming(e) { var t = e.dataTransfer && e.dataTransfer.types; if (!t) return false; for (var i = 0; i < t.length; i++) if (t[i] === 'Files' || t[i] === 'text/uri-list' || t[i] === 'text/html') return true; return false; }

  function loadEngines() {
    var en = eng(); if (!en || !en.engines || !els.eng) return;
    try {
      var l = en.engines() || [];
      els.eng.innerHTML = l.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label || x.id) + '</option>'; }).join('');
      els.eng.classList.toggle('hide', l.length < 2);
    } catch (e) {}
  }

  function setStatus(t) { var s = $('status'); if (s) s.textContent = t || ''; }
  function missing() { els.empty.classList.remove('hide'); els.empty.textContent = 'Image search is not available (imgengine.js missing).'; toast('Image search engine not loaded'); }

  // ---------- mode switch ----------
  function el(id) { return $(id); }
  function enter() {
    if (on) return;
    var ids = ['tYT', 'tPin', 'tImg'], on0 = {};
    ids.forEach(function (i) { on0[i] = el(i) && el(i).classList.contains('on'); });
    var vw = $('vOnlyWrap');
    saved = { on: on0, ph: $('omni').placeholder, vHide: vw ? vw.classList.contains('hide') : true, status: $('status') ? $('status').textContent : '' };
    on = true;
    build();
    $('tYT').classList.remove('on'); $('tPin').classList.remove('on'); $('tImg').classList.add('on');
    if (vw) vw.classList.add('hide');
    $('omni').placeholder = 'Search images...';
    $('results').classList.add('hide');
    $('images').classList.remove('hide');
    $('images').classList.add('img-in');
    syncVisibility();
    setStatus('');
    if (!eng()) missing(); else loadEngines();
    projectDir(function () {});   // warm the download folder so the first import is quick
  }
  function leave() {
    if (!on) return;
    on = false; st.token++;
    var s = saved || {};
    $('tImg').classList.remove('on');
    if (s.on) { $('tYT').classList.toggle('on', !!s.on.tYT); $('tPin').classList.toggle('on', !!s.on.tPin); }
    if (s.vHide != null && $('vOnlyWrap')) $('vOnlyWrap').classList.toggle('hide', s.vHide);
    if (s.ph != null) $('omni').placeholder = s.ph;
    $('results').classList.remove('hide');
    $('images').classList.add('hide');
    $('images').classList.remove('img-in');
    setStatus('');
  }
  // Tools/Captions tabs hide .searchrow via the tl-hold class: follow that.
  function syncVisibility() {
    if (!on) return;
    var sr = document.querySelector('.searchrow');
    var away = sr && sr.classList.contains(HOLD);
    if ($('images').classList.contains('hide') !== !!away) $('images').classList.toggle('hide', !!away);
    if (!$('results').classList.contains('hide')) $('results').classList.add('hide');
  }

  function gotoImages() {
    var d = $('mDl'); if (d && !d.classList.contains('on')) d.click();
    if (!on) { var t = $('tImg'); if (t) t.click(); }
  }
  function pastedImport(f) {
    var rd = new FileReader();
    rd.onload = function () {
      var p; try { p = saveTemp(rd.result, f.type); } catch (e) { return toast('Could not save image: ' + e.message, 4000); }
      toast('Importing pasted image...', 2000);
      projectDir(function (dir) {
        var dest; try { mkdir(dir); dest = path.join(dir, 'Pasted ' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + path.extname(p)); fs.copyFileSync(p, dest); } catch (e) { return toast('Could not copy image: ' + e.message, 4500); }
        importPath(dest, 'pasted image');
      });
    };
    rd.onerror = function () { toast('Could not read image'); };
    rd.readAsArrayBuffer(f);
  }

  // ---------- search ----------
  function clearGrid() { sel = {}; updSelBar(); els.grid.innerHTML = ''; st.items = []; els.note.classList.add('hide'); els.more.classList.add('hide'); els.root.scrollTop = 0; }
  function clearAll() {
    st.token++; st.q = ''; st.next = null; st.done = true; st.loading = false; st.mode = 'text'; st.queryFile = '';
    clearGrid(); els.query.classList.add('hide'); els.empty.classList.remove('hide'); els.empty.textContent = 'Type a query and press Go, or search by image.';
    els.root.classList.remove('has-res'); setStatus('');
  }
  function resultsShown(n) { els.empty.classList.toggle('hide', n > 0); els.root.classList.toggle('has-res', n > 0); }

  function searchText(q) {
    q = String(q || '').trim(); if (!q) return;
    var en = eng(); if (!en || !en.searchText) return missing();
    st.token++; var tok = st.token;
    st.mode = 'text'; st.q = q; st.next = null; st.done = false; st.loading = true; st.queryFile = '';
    clearGrid(); els.query.classList.add('hide'); resultsShown(0);
    els.empty.textContent = 'Searching...'; setStatus('Searching images...');
    logLine('IMG', 'search "' + q + '"');
    en.searchText(q, pageOpts(null)).then(function (r) {
      if (tok !== st.token) return;
      st.loading = false; applyPage(r, true); logTimings();
      if (!st.items.length) { els.empty.classList.remove('hide'); els.empty.textContent = 'No images found.'; }
    }).catch(function (e) { if (tok !== st.token) return; fail(e, 'Search failed'); });
  }
  function pageOpts(next) { var o = {}; if (next != null) { o.next = next; o.page = next; } var v = els.eng && els.eng.value; if (v && !els.eng.classList.contains('hide')) o.engine = v; return o; }
  function fail(e, what) {
    st.loading = false; st.done = true; els.more.classList.add('hide'); setStatus('');
    var m = (e && e.message) || String(e);
    if (!st.items.length) { els.empty.classList.remove('hide'); els.empty.textContent = what + ': ' + m; }
    toast(what + ': ' + m, 5000); logLine('ERR', 'images: ' + what + ': ' + m);
  }
  function applyPage(r, first) {
    r = r || {}; var items = r.items || [];
    st.next = r.next || null; st.done = !st.next;
    var frag = document.createDocumentFragment(), seen = {};
    st.items.forEach(function (x) { seen[x.id || x.full] = 1; });
    var start = st.items.length, added = 0;
    items.forEach(function (it) { var k = it.id || it.full; if (!it || seen[k]) return; seen[k] = 1; st.items.push(it); frag.appendChild(tile(it, start + added)); added++; });
    els.grid.appendChild(frag);
    resultsShown(st.items.length);
    var nt = (r.via ? 'via ' + r.via : '') + (r.via && r.note ? ' - ' : '') + (r.note || '');
    if (nt) { els.note.textContent = nt; els.note.classList.remove('hide'); } else if (first) els.note.classList.add('hide');
    els.more.classList.toggle('hide', st.done);
    els.more.textContent = st.done ? '' : 'Loading more...';
    setStatus(st.items.length ? st.items.length + ' images' : '');
    if (!added && st.next && !st.done) setTimeout(maybeMore, 50);
    else setTimeout(maybeMore, 120);
  }
  function maybeMore() {
    if (!on || st.mode !== 'text' || st.loading || st.done || !st.next) return;
    var r = els.root; if (r.classList.contains('hide')) return;
    if (r.scrollHeight - r.scrollTop - r.clientHeight > 500) return;
    var en = eng(); if (!en) return;
    st.loading = true; var tok = st.token;
    en.searchText(st.q, pageOpts(st.next)).then(function (res) { if (tok !== st.token) return; st.loading = false; applyPage(res, false); })
      .catch(function (e) { if (tok !== st.token) return; st.loading = false; st.done = true; els.more.classList.add('hide'); toast('More results failed: ' + ((e && e.message) || e), 4000); });
  }

  // "Similar": reverse search from a result's image link (Bing visual search)
  function searchSimilar(it) {
    var en = eng(); if (!en || !en.searchByUrl) return missing();
    var u = it.full || it.thumb; if (!u) return;
    st.token++; var tok = st.token;
    st.mode = 'img'; st.q = ''; st.next = null; st.done = true; st.loading = true; st.queryFile = '';
    clearGrid(); resultsShown(0);
    els.qthumb.src = it.thumb || u; els.qtext.innerHTML = '<b>Similar images</b><span>Finding visual matches...</span>';
    els.query.classList.remove('hide');
    els.empty.classList.remove('hide'); els.empty.textContent = 'Searching...'; setStatus('Searching by image...');
    en.searchByUrl(u).then(function (r) {
      if (tok !== st.token) return;
      st.loading = false; applyPage(r, true); logTimings();
      els.qtext.innerHTML = '<b>Similar images</b><span>' + (st.items.length ? st.items.length + ' matches' : 'No matches') + '</span>';
      if (!st.items.length) { els.empty.classList.remove('hide'); els.empty.textContent = 'No visual matches found.'; }
    }).catch(function (e) { if (tok !== st.token) return; els.qtext.innerHTML = '<b>Similar images</b><span>Failed</span>'; fail(e, 'Similar search failed'); });
  }

  function searchByFile(p) {
    var en = eng(); if (!en || !en.searchByImage) return missing();
    st.token++; var tok = st.token;
    st.mode = 'img'; st.q = ''; st.next = null; st.done = true; st.loading = true; st.queryFile = p;
    clearGrid(); resultsShown(0);
    els.qthumb.src = fileUrl(p); els.qtext.innerHTML = '<b>Image search</b><span>Finding visual matches...</span>';
    els.query.classList.remove('hide');
    els.empty.classList.remove('hide'); els.empty.textContent = 'Searching...'; setStatus('Searching by image...');
    logLine('IMG', 'reverse search ' + p);
    en.searchByImage(p).then(function (r) {
      if (tok !== st.token) return;
      st.loading = false; applyPage(r, true);
      els.qtext.innerHTML = '<b>Image search</b><span>' + (st.items.length ? st.items.length + ' visual matches' : 'No matches') + '</span>';
      if (!st.items.length) { els.empty.classList.remove('hide'); els.empty.textContent = 'No visual matches found.'; }
    }).catch(function (e) { if (tok !== st.token) return; els.qtext.innerHTML = '<b>Image search</b><span>Failed</span>'; fail(e, 'Image search failed'); });
  }

  // ---------- query image intake ----------
  function extOf(type) { return /png/.test(type) ? '.png' : /webp/.test(type) ? '.webp' : /gif/.test(type) ? '.gif' : /bmp/.test(type) ? '.bmp' : '.jpg'; }
  function saveTemp(buf, type) {
    if (!fs) throw new Error('no file access');
    var p = path.join(tmp(), 'siphon-q-' + Date.now() + extOf(type || ''));
    fs.writeFileSync(p, Buffer.from(buf)); return p;
  }
  function fromFile(f) {
    if (!f || !/^image\//.test(f.type || 'image/')) { if (f && f.type) return toast('That is not an image'); }
    if (f.path && fs) { try { if (fs.existsSync(f.path)) return searchByFile(f.path); } catch (e) {} }
    var rd = new FileReader();
    rd.onload = function () { try { searchByFile(saveTemp(rd.result, f.type)); } catch (e) { toast('Could not save image: ' + e.message, 4000); } };
    rd.onerror = function () { toast('Could not read image'); };
    rd.readAsArrayBuffer(f);
  }
  function fromDataUrl(u) {
    var m = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(u); if (!m) return toast('Unsupported image');
    try { var b = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])); searchByFile(saveTemp(b, m[1])); } catch (e) { toast('Could not save image: ' + e.message, 4000); }
  }
  function fetchTo(url, dest, cb, hops) {
    hops = hops || 0; if (hops > 5) return cb(new Error('too many redirects'));
    var mod = /^https:/i.test(url) ? https : http;
    var req = mod.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'image/*,*/*' } }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return fetchTo(require('url').resolve(url, res.headers.location), dest, cb, hops + 1); }
      if (res.statusCode !== 200) { res.resume(); return cb(new Error('HTTP ' + res.statusCode)); }
      var ws = fs.createWriteStream(dest);
      res.pipe(ws); ws.on('finish', function () { cb(null, dest, res.headers['content-type']); }); ws.on('error', cb);
    });
    req.on('error', cb); req.setTimeout(20000, function () { req.destroy(new Error('timeout')); });
  }
  function fromUrl(u) {
    if (/^data:/i.test(u)) return fromDataUrl(u);
    if (/^file:/i.test(u)) { try { return searchByFile((window.SiphonPlatform ? window.SiphonPlatform.fileToPath(u).replace(/^\/([A-Za-z]:)/, '$1') : decodeURIComponent(u.replace(/^file:\/\/\/?/i, ''))).replace(/\//g, path.sep)); } catch (e) { return toast('Bad file link'); } }
    if (!/^https?:/i.test(u)) return toast('Unsupported link');
    if (!fs) return toast('No file access');
    toast('Fetching image...');
    var dest = path.join(tmp(), 'siphon-q-' + Date.now() + (/\.(png|webp|gif|bmp)(\?|$)/i.test(u) ? RegExp.$1.replace(/^/, '.') : '.jpg'));
    fetchTo(u, dest, function (err, p) { if (err) return toast('Could not fetch image: ' + err.message, 4500); searchByFile(p); });
  }
  function onDrop(dt) {
    if (!dt) return;
    var files = dt.files; if (files && files.length) { for (var i = 0; i < files.length; i++) if (/^image\//.test(files[i].type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(files[i].name || '')) return fromFile(files[i]); }
    var html = ''; try { html = dt.getData('text/html'); } catch (e) {}
    var m = /<img[^>]+src=["']([^"']+)["']/i.exec(html || '');
    if (m) return fromUrl(m[1].replace(/&amp;/g, '&'));
    var u = ''; try { u = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').split(/\r?\n/).filter(function (x) { return x && x.charAt(0) !== '#'; })[0] || ''; } catch (e) {}
    if (u) return fromUrl(u.trim());
    toast('Drop an image file or an image from a browser');
  }
  function pickFile() { els.file.click(); }

  // ---------- tiles ----------
  function tile(it, idx) {
    var t = h('div', 'img-tile'); t.draggable = true; t._it = it;
    var w = +it.w || 0, hh = +it.h || 0, ratio = (w > 0 && hh > 0) ? Math.min(2.2, Math.max(0.45, hh / w)) : 0.75;
    var ph = h('div', 'img-ph'); ph.style.paddingTop = (ratio * 100).toFixed(1) + '%';
    var im = h('img'); im.alt = it.title || ''; im.loading = 'lazy'; im.draggable = false; im.decoding = 'async';
    im.onload = function () { t.classList.add('ld'); };
    im.onerror = function () { if (it.full && im.src !== it.full && !im.dataset.fb) { im.dataset.fb = 1; im.src = it.full; } else t.classList.add('bad'); };
    im.src = it.thumb || it.full;
    ph.appendChild(im); t.appendChild(ph);
    var cap = h('div', 'img-cap'); cap.innerHTML = '<span class="img-ct">' + esc(it.title || '') + '</span><span class="img-cs">' + esc(host(it.source)) + (w && hh ? ' &middot; ' + w + '&times;' + hh : '') + '</span>';
    t.appendChild(cap);
    // always-visible actions: select box + Import, then small links
    var act = h('div', 'img-act');
    var ck = h('button', 'img-ck', ''); ck.type = 'button'; ck.title = 'Select'; ck.setAttribute('aria-label', 'Select image');
    ck.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    ck.onclick = function (e) { e.stopPropagation(); e.preventDefault(); toggleSel(it, t); };
    var ib = h('button', 'img-imp', 'Import'); ib.type = 'button';
    ib.onclick = function (e) { e.stopPropagation(); e.preventDefault(); importItem(it, t); };
    act.appendChild(ck); act.appendChild(ib);
    var lk = h('div', 'img-lk');
    lk.appendChild(linkBtn('Similar', function () { searchSimilar(it); }));
    lk.appendChild(linkBtn('Source', function () { openSource(it); }));
    lk.appendChild(linkBtn('Copy', function () { copyImage(it); }));
    t.appendChild(act); t.appendChild(lk);
    var busy = h('div', 'img-busy'); busy.innerHTML = '<i></i>'; t.appendChild(busy);
    t.title = (it.title ? it.title + '\n' : '') + 'Double-click or press Import';
    t.ondblclick = function (e) { if (e.target.closest && e.target.closest('button')) return; importItem(it, t); };
    t.onclick = function (e) { if (e.target.closest && e.target.closest('button')) return; if (selCount()) toggleSel(it, t); };
    t.addEventListener('dragstart', function (e) { dragStart(e, it, t); });
    t.addEventListener('dragend', function () { dragItem = null; document.documentElement.classList.remove('img-dragging'); });
    return t;
  }
  // ---------- multi-select ----------
  var sel = {}, dragItem = null;
  function selCount() { var n = 0, k; for (k in sel) if (sel.hasOwnProperty(k)) n++; return n; }
  function toggleSel(it, t) {
    var k = it.id || it.full;
    if (sel[k]) { delete sel[k]; t.classList.remove('sel'); } else { sel[k] = { it: it, t: t }; t.classList.add('sel'); }
    updSelBar();
  }
  function clearSel() { var k; for (k in sel) if (sel.hasOwnProperty(k) && sel[k].t) sel[k].t.classList.remove('sel'); sel = {}; updSelBar(); }
  function updSelBar() {
    if (!els.selbar) return; var n = selCount();
    els.selbar.classList.toggle('hide', !n);
    els.selTxt.textContent = n + ' selected';
  }
  function importSelected() {
    var list = [], k; for (k in sel) if (sel.hasOwnProperty(k)) list.push(sel[k]);
    if (!list.length) return; clearSel();
    var i = 0, ok = 0, active = 0;
    toast('Importing ' + list.length + ' images...', 2500);
    (function next() {
      while (active < 3 && i < list.length) { (function (x) { active++; importItem(x.it, x.t, function (good) { active--; if (good) ok++; if (i >= list.length && !active) toast('Imported ' + ok + ' of ' + list.length, 3500); else next(); }); })(list[i++]); }
    })();
  }
  function linkBtn(label, fn) {
    var b = h('button', 'img-link', label); b.type = 'button';
    b.onclick = function (e) { e.stopPropagation(); e.preventDefault(); fn(); };
    b.addEventListener('dragstart', function (e) { e.preventDefault(); e.stopPropagation(); });
    return b;
  }
  function barBtn(label, fn, pri) {
    var b = h('button', 'img-bb' + (pri ? ' pri' : ''), label); b.type = 'button';
    b.onclick = function (e) { e.stopPropagation(); e.preventDefault(); fn(); };
    b.addEventListener('dragstart', function (e) { e.preventDefault(); e.stopPropagation(); });
    return b;
  }
  function host(u) { var m = /^https?:\/\/([^\/]+)/i.exec(u || ''); return m ? m[1].replace(/^www\./, '') : ''; }
  function openSource(it) { var u = it.source || it.full; if (!u) return; try { window.cep.util.openURLInDefaultBrowser(u); } catch (e) { try { CS.openURL(u); } catch (x) { toast('Open this in your browser: ' + u, 6000); } } }

  // ---------- download / import ----------
  var pdCache = { dir: '', t: 0 };
  function projectDir(cb) {
    if (pdCache.dir && Date.now() - pdCache.t < 60000) return cb(pdCache.dir);
    var cb0 = cb; cb = function (d) { if (d) { pdCache.dir = d; pdCache.t = Date.now(); } cb0(d); };
    var done = false;
    function fin(r) {
      if (done) return; done = true; var d = '';
      try { d = E && E.setProjectDir ? E.setProjectDir(r) : ''; } catch (e) {}
      if (!d) d = path ? path.join(tmp(), 'Siphon Downloads') : '';
      cb(d);
    }
    try { CS.eval('siphonProjectPath()', fin); } catch (e) { fin(''); }
    setTimeout(function () { fin(''); }, 2500);
  }
  function cacheDir() { return mkdir(path ? path.join(tmp(), 'Siphon Images Cache') : ''); }
  function saveTo(it, dir) {
    var en = eng(); if (!en || !en.saveToDisk) return Promise.reject(new Error('Image engine not loaded'));
    mkdir(dir); return en.saveToDisk(it, dir);
  }
  function prefetch(it) {
    if (!fs || cache[it.id] || it._pf) return; it._pf = 1;
    saveTo(it, cacheDir()).then(function (p) { cache[it.id] = p; }).catch(function () { it._pf = 0; });
  }
  // import a local file into the project right away; logging happens after, never blocks
  function importPath(p, label, done) {
    var js = JSON.stringify(p).replace(/[\u0080-￿]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); });
    var tl = !(E && E.settings && E.settings.addToTimeline === false), t0 = Date.now();
    toast('Importing ' + baseName(p) + '...', 1500);
    CS.eval(placeScript(js, tl), function (r) {
      var ok = String(r).indexOf('OK|') === 0;
      toast(ok ? 'Imported ' + baseName(p) + ' - ' + String(r).slice(3) : 'Saved to ' + p + ' but import failed: ' + String(r).replace(/^ERR\|/, ''), ok ? 3500 : 6000);
      if (done) done(ok);
      setTimeout(function () {
        var rec = '- OK ' + stamp() + ' | Images | ' + label + ' | `' + p + '`'; logLine(ok ? 'OK' : 'ERR', 'import ' + p + ' => ' + r + ' (' + (Date.now() - t0) + ' ms)'); if (ok) vlog(rec);
      }, 0);
    });
  }
  // After Effects: add above the selected layer (top-most selected), starting at the playhead. Premiere: existing siphonImport (top free track at the playhead).
  function placeScript(js, tl) {
    if (!tl) return 'siphonImport(' + js + ',false)';
    return '(function(){var p=' + js + ';try{' +
      'if(typeof app.beginUndoGroup!=="function"){return siphonImport(p,true);}' +
      'var comp=app.project.activeItem;if(!(comp&&comp instanceof CompItem)){return siphonImport(p,false);}' +
      'app.beginUndoGroup("Siphon Import");' +
      'try{var sel=comp.selectedLayers,top=null,i,msg;for(i=0;i<sel.length;i++){if(top===null||sel[i].index<top.index){top=sel[i];}}' +
      'var f=app.project.importFile(new ImportOptions(new File(p)));var L=comp.layers.add(f);L.startTime=comp.time;' +
      'if(top!==null){L.moveBefore(top);msg="Placed above "+top.name+" at the playhead";}else{msg="Placed at the playhead";}' +
      'app.endUndoGroup();return "OK|"+msg;}catch(e1){try{app.endUndoGroup();}catch(e2){}return "ERR|"+e1.toString();}' +
      '}catch(e){return "ERR|"+e.toString();}})()';
  }
  function baseName(p) { return String(p).replace(/^.*[\\\/]/, ''); }
  function logTimings() {
    try { var en = eng(), tm = en && en.timings; if (!tm || !tm.length) return; var l = tm[tm.length - 1]; logLine('IMG', 'timing ' + l.op + ' ' + l.ms + ' ms' + (l.ok ? '' : ' (failed)')); } catch (e) {}
  }
  function importItem(it, t, done) {
    if (t.classList.contains('busy')) return done && done(false);
    t.classList.add('busy'); toast('Downloading image...', 2000);
    var after = function (p) { t.classList.remove('busy'); importPath(p, 'image', done); };
    if (proj[it.id]) { try { if (fs.existsSync(proj[it.id])) return after(proj[it.id]); } catch (e) {} }
    projectDir(function (dir) {
      saveTo(it, dir).then(function (p) { proj[it.id] = p; after(p, dir); })
        .catch(function (e) { t.classList.remove('busy'); if (done) done(false); toast('Download failed: ' + ((e && e.message) || e), 5000); logLine('ERR', 'image download: ' + ((e && e.message) || e)); vlog('- FAIL ' + stamp() + ' | Images | ' + (it.full || '') + ' | ' + ((e && e.message) || e)); });
    });
  }

  // ---------- copy / drag ----------
  function copyImage(it) {
    function viaText() { try { var ta = document.createElement('textarea'); ta.value = it.full || it.thumb || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Copied image link'); } catch (e) { toast('Copy failed'); } }
    var go = function (p) {
      try {
        var buf = fs.readFileSync(p), blob = new Blob([buf], { type: mimeOf(p) });
        var u = URL.createObjectURL(blob), im = new Image();
        im.onload = function () {
          var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); URL.revokeObjectURL(u);
          c.toBlob(function (pb) {
            if (!pb || !navigator.clipboard || !window.ClipboardItem) return viaText();
            navigator.clipboard.write([new ClipboardItem({ 'image/png': pb })]).then(function () { toast('Image copied'); }, viaText);
          }, 'image/png');
        };
        im.onerror = viaText; im.src = u;
      } catch (e) { viaText(); }
    };
    if (cache[it.id] && fs && fs.existsSync(cache[it.id])) return go(cache[it.id]);
    if (!fs) return viaText();
    toast('Fetching image...', 1500);
    saveTo(it, cacheDir()).then(function (p) { cache[it.id] = p; go(p); }).catch(viaText);
  }
  // A CEP panel cannot drop onto After Effects / Premiere, so a drag only works inside the panel:
  // drag a tile onto the "Drop here to import" bar (or use the Import button).
  function dragStart(e, it, t) {
    var dt = e.dataTransfer; if (!dt) return;
    dragItem = it; document.documentElement.classList.add('img-dragging');
    dt.effectAllowed = 'copy';
    try { dt.setData('text/plain', it.full || it.thumb || ''); } catch (x) {}
    try { if (t.firstChild && t.firstChild.firstChild) dt.setDragImage(t.firstChild.firstChild, 20, 20); } catch (x) {}
  }
  // ---------- global wiring (only acts while Images mode is active) ----------
  function bind() {
    var tImg = $('tImg'); if (!tImg || !$('images')) return false;
    tImg.addEventListener('click', function (e) { e.stopPropagation(); enter(); if (st.mode === 'text' && !st.q && $('omni').value.trim() && !/^https?:\/\//i.test($('omni').value.trim())) searchText($('omni').value); });
    ['tYT', 'tPin'].forEach(function (id) { var b = $(id); if (b) b.addEventListener('click', function () { leave(); }, true); });
    document.addEventListener('click', function (e) {
      if (!on) return; var tg = e.target; if (!tg || !tg.closest) return;
      if (tg.closest('#go')) { e.stopImmediatePropagation(); e.preventDefault(); searchText($('omni').value); }
    }, true);
    document.addEventListener('keydown', function (e) {
      if (!on || e.key !== 'Enter' || !e.target || e.target.id !== 'omni') return;
      e.stopImmediatePropagation(); e.preventDefault(); searchText($('omni').value);
    }, true);
    // Ctrl+V anywhere in the panel (any tab): a copied image jumps to Download > Images and searches (or imports, see Paste toggle)
    document.addEventListener('paste', function (e) {
      var cd = e.clipboardData; if (!cd) return;
      var items = cd.items || [], i, f = null;
      for (i = 0; i < items.length; i++) if (items[i].kind === 'file' && /^image\//.test(items[i].type)) { f = items[i].getAsFile(); if (f) break; }
      if (!f && cd.files && cd.files.length && /^image\//.test(cd.files[0].type)) f = cd.files[0];
      if (!f) {
        // a copied image link, only when not typing in a field
        var tg = e.target, typing = tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable);
        var tx = ''; try { tx = (cd.getData('text/plain') || '').trim(); } catch (x) {}
        if (!typing && /^https?:\/\/\S+\.(png|jpe?g|webp|gif|bmp)(\?\S*)?$/i.test(tx)) { e.preventDefault(); gotoImages(); return fromUrl(tx); }
        return;
      }
      e.preventDefault();
      gotoImages();
      if (pasteMode() === 'import') return pastedImport(f);
      fromFile(f);
    }, true);
    var sr = document.querySelector('.searchrow');
    if (sr && window.MutationObserver) new MutationObserver(syncVisibility).observe(sr, { attributes: true, attributeFilter: ['class'] });
    var rs = $('results');
    if (rs && window.MutationObserver) new MutationObserver(function () { if (on && !rs.classList.contains('hide')) rs.classList.add('hide'); }).observe(rs, { attributes: true, attributeFilter: ['class'] });
    return true;
  }
  if (!bind()) document.addEventListener('DOMContentLoaded', bind);

})();
