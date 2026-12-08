/* Siphon Sounds (sound design library), the "Sounds" section of the Assets tab. assets.js calls window.SiphonSfx.mount(el) once and onShow() whenever it is shown.
   Own pack: a root folder laid out Category/Subcategory/file.wav|mp3 (top folder = category, subfolder = tag, file name = title), scanned on open and every few seconds.
   Internet: Freesound API search (CC0 only, user's own API key kept in localStorage 'siphon.sfx.cfg', never in code); "Add" saves the high-quality MP3 preview
   (the original file needs OAuth, a plain API key cannot download it) into the pack folder and writes <file>.json with the licence. Uses window.SiphonAssets from assets.js. */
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
    [/glitch|static|digital|stutter|distort|data|robot/i, 'Glitch'], [/foley|footstep|cloth|door|paper|cloth/i, 'Foley']
  ];
  var cfg = api.store('sfx.cfg', { root: '', key: '', vol: 0.3, hover: true });
  var C = null;
  function conf() { if (!C) { C = cfg.get() || {}; if (C.vol == null) C.vol = 0.3; if (C.hover == null) C.hover = true; } return C; }
  function saveConf() { cfg.set(C); }
  function j(a, b) { return A().j(a, b); }
  function rootDir() { var c = conf(); if (c.root) return A().norm(c.root); var d = api.dataDir(); return d ? j(d, 'sfx') : ''; }
  function guess(txt) { for (var i = 0; i < GUESS.length; i++) if (GUESS[i][0].test(txt)) return GUESS[i][1]; return ''; }
  function extOf(n) { var m = /\.([A-Za-z0-9]+)$/.exec(n); return m ? m[1].toLowerCase() : ''; }
  function cap(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function title(n) { return n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(); }

  /* ---------- scan ---------- */
  var items = [], sig = '';
  function scan() {
    var base = rootDir(), out = [];
    if (!base || !A().mkdirp) return false;
    try { if (!fs.existsSync(base)) { items = []; sig = ''; return true; } } catch (e) { return false; }
    (function rec(dir, parts, depth) {
      var names; try { names = fs.readdirSync(dir); } catch (e) { return; }
      var set = {}, i; for (i = 0; i < names.length; i++) set[names[i]] = 1;
      for (i = 0; i < names.length; i++) {
        var n = names[i]; if (n.charAt(0) === '.') continue;
        var ext = extOf(n);
        if (AUDIO[ext]) {
          out.push({ id: parts.concat(n).join('/'), file: j(dir, n), name: title(n), cat: parts[0] || 'Uncategorized', tag: parts.slice(1).join(' / '), lic: !!set[n + '.json'] });
        } else if (!ext || ext.length > 5 || !/^(json|txt|md|pdf|jpg|png|nfo|db)$/.test(ext)) {
          if (depth < 6) { try { if (fs.statSync(j(dir, n)).isDirectory()) rec(j(dir, n), parts.concat(n), depth + 1); } catch (e2) {} }
        }
      }
    })(base, [], 0);
    out.sort(function (a, b) { return a.cat < b.cat ? -1 : a.cat > b.cat ? 1 : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
    var s = out.length + '|' + (out[0] ? out[0].id : '') + '|' + (out.length ? out[out.length - 1].id : '') + '|' + (out[out.length >> 1] ? out[out.length >> 1].id : '');
    var changed = s !== sig; items = out; sig = s; return changed;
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

  /* ---------- UI ---------- */
  var E = {}, S = { view: 'pack', q: '', cat: '', tag: '', limit: 120, help: false }, mounted = false, timer = 0;
  var N = { q: '', list: [], next: '', loading: false, err: '', added: {}, cat: '', sub: '', touched: false };
  var PLAY = '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>', STOP = '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>';
  function esc(s) { return A().esc(s); }
  var hoverT = 0;
  function audition(btn, url) {
    if (btn.classList.contains('on')) { A().stopAudio(); setPl(btn, false); return; }
    var all = E.root.querySelectorAll('.sx-pl.on'), i; for (i = 0; i < all.length; i++) setPl(all[i], false);
    setPl(btn, true); A().playUrl(url, conf().vol, function () { setPl(btn, false); });
  }
  function setPl(b, on) { b.classList.toggle('on', on); b.innerHTML = api.svg(on ? STOP : PLAY, 14); }
  function playBtn(getUrl) {
    var b = h('button', 'sx-pl', api.svg(PLAY, 14)); b.type = 'button'; b.title = 'Play preview'; b.setAttribute('aria-label', 'Play preview');
    b.onclick = function (e) { e.stopPropagation(); audition(b, getUrl()); }; return b;
  }
  function hoverable(row, btn, getUrl) {
    row.addEventListener('mouseenter', function () { if (!conf().hover) return; clearTimeout(hoverT); hoverT = setTimeout(function () { audition(btn, getUrl()); if (!btn.classList.contains('on')) return; btn.dataset.h = '1'; }, 260); });
    row.addEventListener('mouseleave', function () { clearTimeout(hoverT); if (btn.dataset.h === '1') { btn.dataset.h = ''; A().stopAudio(); setPl(btn, false); } });
    btn.addEventListener('click', function () { btn.dataset.h = ''; });
  }

  function catList() { var c = {}; items.forEach(function (it) { c[it.cat] = (c[it.cat] || 0) + 1; }); return c; }
  function filtered() {
    var q = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(function (it) {
      if (S.cat && it.cat !== S.cat) return false;
      if (S.tag && it.tag !== S.tag) return false;
      if (q.length) { var hay = (it.name + ' ' + it.cat + ' ' + it.tag).toLowerCase(); for (var i = 0; i < q.length; i++) if (hay.indexOf(q[i]) < 0) return false; }
      return true;
    });
  }
  function renderPack() {
    if (!mounted) return;
    var cats = catList(), names = Object.keys(cats), i;
    E.path.textContent = rootDir();
    E.cats.innerHTML = '';
    function chip(label, on, fn, cls) { var b = h('button', 'as-chip' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.onclick = fn; return b; }
    E.cats.appendChild(chip('All ' + items.length, !S.cat, function () { S.cat = ''; S.tag = ''; S.limit = 120; renderPack(); }));
    names.forEach(function (c) { E.cats.appendChild(chip(esc(c) + ' ' + cats[c], S.cat === c, function () { S.cat = S.cat === c ? '' : c; S.tag = ''; S.limit = 120; renderPack(); })); });
    E.tagrow.innerHTML = '';
    if (S.cat) {
      var tg = {}; items.forEach(function (it) { if (it.cat === S.cat && it.tag) tg[it.tag] = (tg[it.tag] || 0) + 1; });
      Object.keys(tg).forEach(function (t) { E.tagrow.appendChild(chip(esc(t), S.tag === t, function () { S.tag = S.tag === t ? '' : t; S.limit = 120; renderPack(); })); });
    }
    E.tagrow.classList.toggle('hide', !E.tagrow.children.length);
    var list = filtered(), n = Math.min(list.length, S.limit);
    E.list.innerHTML = '';
    for (i = 0; i < n; i++) E.list.appendChild(packRow(list[i]));
    if (list.length > n) { var m = h('button', 'mini as-more', 'Show more (' + (list.length - n) + ')'); m.type = 'button'; m.onclick = function () { S.limit += 120; renderPack(); }; E.list.appendChild(m); }
    if (!list.length) E.list.innerHTML = '<div class="as-empty">' + (items.length ? 'Nothing matches.' : 'No sounds in this folder yet.<br>Drop a pack into it using the layout below, or use <b>Freesound</b> to add some.') + '</div>';
    E.help.classList.toggle('hide', !(S.help || !items.length));
  }
  function packRow(it) {
    var r = h('div', 'sx-row'), pb = playBtn(function () { return A().fileUrl(it.file); });
    var mid = h('div', 'sx-mid'); mid.appendChild(h('div', 'sx-t', esc(it.name))); mid.lastChild.title = it.name;
    mid.appendChild(h('div', 'sx-m', esc(it.cat) + (it.tag ? ' · ' + esc(it.tag) : '') + (it.lic ? ' · CC0' : '')));
    var im = h('button', 'mini sx-imp', 'Import'); im.type = 'button'; im.title = 'Place at the playhead';
    im.onclick = function (e) { e.stopPropagation(); A().place(it.file, 'audio'); };
    r.appendChild(pb); r.appendChild(mid); r.appendChild(im);
    r.ondblclick = function () { A().place(it.file, 'audio'); };
    hoverable(r, pb, function () { return A().fileUrl(it.file); });
    return r;
  }

  function refresh(force) {
    if (!mounted) return;
    var ch = scan(); if (ch || force) renderPack();
  }
  function onShow() {
    if (!mounted) return;
    refresh(true); clearInterval(timer);
    timer = setInterval(function () { if (!E.root.offsetParent || S.view !== 'pack') return; refresh(false); }, 6000);
  }

  function setRoot(p) { conf().root = A().norm(p); saveConf(); A().mkdirp(rootDir()); S.cat = ''; S.tag = ''; refresh(true); }
  function makeStructure() {
    var base = A().mkdirp(rootDir());
    var tree = { Whoosh: ['Fast', 'Slow'], Hit: ['Impact', 'Punch'], Riser: [''], Transition: [''], UI: ['Click', 'Pop'], Ambience: [''], Glitch: [''], Foley: [''] };
    Object.keys(tree).forEach(function (c) { tree[c].forEach(function (s) { A().mkdirp(s ? j(j(base, c), s) : j(base, c)); }); });
    api.toast('Folder structure created. Drop sounds into the folders.');
  }

  /* organise any pack folder into Category/Subcategory (copy) */
  function importPack() {
    var src = window.CS && CS.pickFolder(); if (!src) return; src = A().norm(src);
    var base = rootDir(), files = [];
    (function rec(d, depth) { var ns; try { ns = fs.readdirSync(d); } catch (e) { return; } ns.forEach(function (n) { if (n.charAt(0) === '.') return; var p = j(d, n), x = extOf(n); if (AUDIO[x]) files.push(p); else if (depth < 8 && (!x || x.length > 5)) { try { if (fs.statSync(p).isDirectory()) rec(p, depth + 1); } catch (e2) {} } }); })(src, 0);
    if (!files.length) { api.toast('No audio files found in that folder', 4000); return; }
    var i = 0, ok = 0, skip = 0, rootName = src.replace(/^.*\//, '');
    function msg(t) { E.prog.textContent = t; E.prog.classList.toggle('hide', !t); }
    (function next() {
      if (i >= files.length) { msg(''); api.toast('Imported ' + ok + ' sounds' + (skip ? ' (' + skip + ' already there)' : '')); refresh(true); return; }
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
  function search(more) {
    var key = (conf().key || '').trim();
    if (!key) { N.err = 'Paste your free Freesound API key first.'; renderNet(); return; }
    var url;
    if (more && N.next) url = N.next;
    else {
      var q = N.q.trim(); if (!q) return;
      url = 'https://freesound.org/apiv2/search/text/?query=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent('license:"Creative Commons 0"') + '&fields=' + encodeURIComponent('id,name,duration,previews,username,license,url,tags') + '&page_size=24';
      N.list = []; if (!N.touched) { var g = guess(q); if (g) { N.cat = g; if (E.setCat) E.setCat(); } }
    }
    N.loading = true; N.err = ''; renderNet();
    get(url, headers(), function (e, buf, res) {
      N.loading = false;
      if (e) { N.err = 'Could not reach Freesound: ' + e.message; renderNet(); return; }
      if (res.statusCode === 401 || res.statusCode === 403) { N.err = 'Freesound rejected the API key. Check it and save again.'; renderNet(); return; }
      if (res.statusCode === 429) { N.err = 'Freesound rate limit reached. Wait a minute and try again.'; renderNet(); return; }
      var o; try { o = JSON.parse(buf.toString('utf8')); } catch (e2) { N.err = 'Unexpected answer from Freesound (HTTP ' + res.statusCode + ').'; renderNet(); return; }
      if (!o.results) { N.err = (o.detail || 'Freesound error') + ''; renderNet(); return; }
      var add = o.results.filter(function (r) { return r.previews && /zero|publicdomain/i.test(String(r.license || '')); });
      N.list = N.list.concat(add); N.next = o.next || ''; if (!N.list.length) N.err = 'No CC0 results for "' + N.q + '".'; renderNet();
    });
  }
  function addFs(r, btn) {
    var cat = A().safe(N.cat || 'Misc'), sub = A().safe(N.sub || '').replace(/^file$/, ''), base = rootDir();
    var dir = A().mkdirp(sub ? j(j(base, cat), sub) : j(base, cat)), name = A().safe(r.name.replace(/\.[^.]+$/, '')) + '_' + r.id + '.mp3', dest = j(dir, name);
    var src = r.previews['preview-hq-mp3'] || r.previews['preview-lq-mp3']; if (!src) { api.toast('No downloadable preview for this sound', 4000); return; }
    btn.disabled = true; btn.textContent = 'Adding...';
    get(src, { 'User-Agent': 'SiphonPanel' }, function (e, buf, res) {
      if (e || res.statusCode !== 200) { btn.disabled = false; btn.textContent = 'Add'; api.toast('Download failed' + (e ? ': ' + e.message : ' (HTTP ' + res.statusCode + ')'), 4500); return; }
      try {
        fs.writeFileSync(dest, buf);
        fs.writeFileSync(dest + '.json', JSON.stringify({ source: 'freesound', id: r.id, name: r.name, author: r.username, url: r.url, license: 'Creative Commons 0', licenseUrl: r.license, note: 'Saved from the Freesound high-quality MP3 preview', saved: new Date().toISOString() }, null, 1));
      } catch (e2) { btn.disabled = false; btn.textContent = 'Add'; api.toast('Could not save: ' + e2.message, 4500); return; }
      N.added[r.id] = dest; btn.textContent = 'Added'; btn.classList.add('ok'); api.toast('Added to ' + cat + (sub ? '/' + sub : '')); scan();
    });
  }
  function renderNet() {
    if (!mounted) return;
    E.nlist.innerHTML = '';
    N.list.forEach(function (r) {
      var row = h('div', 'sx-row'), pb = playBtn(function () { return r.previews['preview-lq-mp3'] || r.previews['preview-hq-mp3']; });
      var mid = h('div', 'sx-mid'); mid.appendChild(h('div', 'sx-t', esc(r.name))); mid.lastChild.title = r.name;
      mid.appendChild(h('div', 'sx-m', (Math.round(r.duration * 10) / 10) + 's · ' + esc(r.username) + ' · CC0'));
      var done = N.added[r.id], ab = h('button', 'mini sx-imp' + (done ? ' ok' : ''), done ? 'Added' : 'Add'); ab.type = 'button'; ab.title = 'Save into the pack folder';
      if (done) { ab.title = 'Click to place at the playhead'; ab.onclick = function () { A().place(done, 'audio'); }; } else ab.onclick = function () { addFs(r, ab); };
      row.appendChild(pb); row.appendChild(mid); row.appendChild(ab); hoverable(row, pb, function () { return r.previews['preview-lq-mp3'] || r.previews['preview-hq-mp3']; });
      E.nlist.appendChild(row);
    });
    if (N.next && !N.loading) { var m = h('button', 'mini as-more', 'More results'); m.type = 'button'; m.onclick = function () { search(true); }; E.nlist.appendChild(m); }
    E.nstat.textContent = N.loading ? 'Searching Freesound...' : N.err; E.nstat.classList.toggle('hide', !(N.loading || N.err));
    E.nstat.classList.toggle('err', !N.loading && !!N.err);
  }

  function buildNet(w) {
    var keyBox = h('div', 'sx-key');
    var ki = h('input'); ki.type = 'password'; ki.placeholder = 'Freesound API key'; ki.value = conf().key || ''; ki.spellcheck = false; ki.autocomplete = 'off'; ki.setAttribute('aria-label', 'Freesound API key');
    ki.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') sv.click(); };
    var sv = h('button', 'mini', 'Save'); sv.type = 'button'; sv.onclick = function () { conf().key = ki.value.trim(); saveConf(); api.toast(conf().key ? 'Key saved' : 'Key cleared'); };
    keyBox.appendChild(ki); keyBox.appendChild(sv); w.appendChild(keyBox);
    var kh = h('div', 'sx-note', 'Free key: <a href="#" class="sx-a">freesound.org/apiv2/apply</a>. Enter it once. Only CC0 (free for any use, no credit) sounds are searched.');
    kh.querySelector('a').onclick = function (e) { e.preventDefault(); if (window.CS) CS.openURL('https://freesound.org/apiv2/apply/'); };
    w.appendChild(kh);
    var sr = h('div', 'as-bar'), qi = h('input', 'as-q'); qi.type = 'text'; qi.placeholder = 'Search Freesound (e.g. whoosh, glitch hit)'; qi.spellcheck = false; qi.setAttribute('aria-label', 'Search Freesound');
    qi.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') go.click(); }; qi.oninput = function () { N.q = qi.value; };
    var go = h('button', 'primary as-add', 'Search'); go.type = 'button'; go.onclick = function () { N.q = qi.value; N.next = ''; search(false); };
    sr.appendChild(qi); sr.appendChild(go); w.appendChild(sr);
    var dst = h('div', 'sx-dst'); dst.appendChild(h('span', 'sx-dl', 'Save into'));
    E.ncat = h('select'); E.ncat.setAttribute('aria-label', 'Category');
    CATS.forEach(function (c) { var o = h('option', '', c); o.value = c; E.ncat.appendChild(o); });
    E.nsub = h('input'); E.nsub.type = 'text'; E.nsub.placeholder = 'Subcategory (optional)'; E.nsub.spellcheck = false; E.nsub.setAttribute('aria-label', 'Subcategory');
    E.nsub.onkeydown = function (e) { e.stopPropagation(); };
    N.cat = N.cat || 'Misc'; E.ncat.value = N.cat;
    E.ncat.onchange = function () { N.cat = E.ncat.value; N.touched = true; }; E.nsub.oninput = function () { N.sub = E.nsub.value; };
    dst.appendChild(E.ncat); dst.appendChild(E.nsub); w.appendChild(dst);
    E.nstat = h('div', 'sx-note hide'); w.appendChild(E.nstat);
    E.nlist = h('div', 'sx-list'); w.appendChild(E.nlist);
    E.setCat = function () { var ok = false, i; for (i = 0; i < E.ncat.options.length; i++) if (E.ncat.options[i].value === N.cat) ok = true; if (!ok) { var o = h('option', '', N.cat); o.value = N.cat; E.ncat.appendChild(o); } E.ncat.value = N.cat; };
  }

  function mount(el) {
    if (mounted || !el) return;
    if (!fs) { el.innerHTML = '<div class="as-empty">Sounds need the Siphon panel (Node.js) to run.</div>'; return; }
    el.innerHTML = ''; var w = h('div', 'sx-root'); el.appendChild(w); E.root = w;
    var sw = h('div', 'tog sx-sw'), bp = h('button', 'seg on', 'My pack'), bn = h('button', 'seg', 'Freesound'); bp.type = bn.type = 'button'; sw.appendChild(bp); sw.appendChild(bn); w.appendChild(sw);
    E.pack = h('div', 'sx-view'); E.net = h('div', 'sx-view hide'); w.appendChild(E.pack); w.appendChild(E.net);
    function view(v) { S.view = v; bp.classList.toggle('on', v === 'pack'); bn.classList.toggle('on', v === 'net'); E.pack.classList.toggle('hide', v !== 'pack'); E.net.classList.toggle('hide', v !== 'net'); A().stopAudio(); if (v === 'pack') refresh(true); }
    bp.onclick = function () { view('pack'); }; bn.onclick = function () { view('net'); };

    var top = h('div', 'sx-top'); E.path = h('div', 'sx-path'); top.appendChild(E.path);
    var tb = h('div', 'as-acts');
    function btn(t, fn, ttl) { var b = h('button', 'mini', t); b.type = 'button'; if (ttl) b.title = ttl; b.onclick = fn; tb.appendChild(b); return b; }
    btn('Change', function () { var p = window.CS && CS.pickFolder(); if (p) setRoot(p); }, 'Choose the sound pack folder');
    btn('Open', function () { A().mkdirp(rootDir()); A().openDir(rootDir()); }, 'Open the folder in Explorer / Finder');
    btn('Rescan', function () { refresh(true); api.toast(items.length + ' sounds'); });
    btn('Import pack', importPack, 'Copy any folder of sounds into the pack, sorted into Category/Subcategory');
    btn('?', function () { S.help = !S.help; E.help.classList.toggle('hide', !(S.help || !items.length)); }, 'How to add a sound pack');
    top.appendChild(tb); E.pack.appendChild(top);
    E.prog = h('div', 'sx-note hide'); E.pack.appendChild(E.prog);
    var bar = h('div', 'as-bar'); E.q = h('input', 'as-q'); E.q.type = 'text'; E.q.placeholder = 'Search sounds'; E.q.spellcheck = false; E.q.setAttribute('aria-label', 'Search sounds');
    E.q.oninput = function () { S.q = E.q.value; S.limit = 120; renderPack(); }; E.q.onkeydown = function (e) { e.stopPropagation(); };
    bar.appendChild(E.q); E.pack.appendChild(bar);
    var opt = h('div', 'sx-opt'), hl = h('label', 'as-copy'), hc = h('input'); hc.type = 'checkbox'; hc.className = 'sw'; hc.checked = !!conf().hover; hc.onchange = function () { conf().hover = hc.checked; saveConf(); };
    hl.appendChild(h('span', '', 'Play on hover')); hl.appendChild(hc);
    var vl = h('label', 'sx-vol'); vl.appendChild(h('span', '', 'Volume')); var vr = h('input'); vr.type = 'range'; vr.min = 0; vr.max = 50; vr.step = 1; vr.value = Math.round(conf().vol * 100); vr.title = 'Preview volume (capped at 50%)';
    vr.oninput = function () { conf().vol = vr.value / 100; saveConf(); }; vl.appendChild(vr); opt.appendChild(hl); opt.appendChild(vl); E.pack.appendChild(opt);
    E.cats = h('div', 'as-flt'); E.tagrow = h('div', 'as-flt as-tags hide'); E.pack.appendChild(E.cats); E.pack.appendChild(E.tagrow);
    E.list = h('div', 'sx-list'); E.pack.appendChild(E.list);
    E.help = h('div', 'sx-help hide');
    E.help.innerHTML = '<b>Sound pack layout</b><pre>' + esc('<pack folder>/\n  Whoosh/Fast/whoosh_01.wav\n  Whoosh/Slow/air_pass.mp3\n  Hit/Impact/impact_heavy.wav\n  Riser/riser_long.wav\n  Transition/ UI/Click/ Ambience/ Glitch/') + '</pre>' +
      '<p>Top folder = category, sub folder = tag, file name = title. New files appear on their own within a few seconds. Formats: wav, mp3, aif, flac, ogg, m4a.</p>' +
      '<p><b>Get a big free pack:</b> the Sonniss GDC Game Audio Bundles (royalty free, tens of GB) at <a href="#" class="sx-a">sonniss.com/gameaudiogdc</a>. Download and unzip anywhere, then press <b>Import pack</b> and pick the unzipped folder: files are sorted into Category/Subcategory for you. Check each pack\'s licence before use.</p>';
    var st = h('button', 'mini', 'Create the folders'); st.type = 'button'; st.onclick = makeStructure; E.help.appendChild(st);
    E.help.querySelector('a').onclick = function (e) { e.preventDefault(); if (window.CS) CS.openURL('https://sonniss.com/gameaudiogdc/'); };
    E.pack.appendChild(E.help);
    buildNet(E.net);
    mounted = true; refresh(true); onShow();
  }

  window.SiphonSfx = { mount: mount, onShow: onShow, scan: scan, guess: guess };
})();
