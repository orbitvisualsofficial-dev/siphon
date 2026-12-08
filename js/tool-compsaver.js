/* Siphon Tools: Comp saver (After Effects). Disk library of comps in <dataDir>/compsaver/<name>/{comp.aep, thumb.png, meta.json}.
   Save = copy of the last-saved project file + PNG of the active comp (the open project is never saved or re-pointed). Import brings the comp back (jsx/compsaver.jsx).
   Paths come from SiphonTools.api.dataDir() (forward slashes, Windows + Mac). Styles are injected from here (no css file). */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 'compsaver.jsx', fs = null;
  try { fs = require('fs'); } catch (e) { fs = null; }

  var CSS = [
    '.csv-save{display:flex;gap:6px;align-items:center;margin-bottom:6px;min-width:0}',
    '.csv-save input{flex:1 1 auto;min-width:0;height:30px;font-size:12px;border-radius:8px}',
    '.csv-save .tgo{flex:0 0 auto;width:auto;margin:0;padding:0 14px;height:30px;min-height:30px;font-size:12px;white-space:nowrap}',
    '.csv-opts{display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap}',
    '.csv-opts .tog{flex:1 1 auto;min-width:0}',
    '.csv-opts .seg{white-space:nowrap;font-size:11px;padding:0 8px;height:26px}',
    '.csv-find{height:30px;font-size:12px;border-radius:8px;margin-bottom:8px}',
    '.csv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:8px;min-width:0}',
    '.csv-tile{position:relative;border-radius:10px;background:var(--s2);overflow:hidden;cursor:pointer;min-width:0;box-shadow:inset 0 0 0 1px var(--line);transition:box-shadow 120ms}',
    '.csv-tile:hover{box-shadow:inset 0 0 0 1px var(--accent)}',
    '.csv-th{position:relative;width:100%;padding-top:56.25%;background:var(--s3)}',
    '.csv-th img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;display:block}',
    '.csv-nm{padding:6px 8px 0;font-size:12px;font-weight:600;color:var(--t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.csv-mt{padding:0 8px 7px;font-size:10px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.csv-act{position:absolute;right:4px;top:4px;display:flex;gap:3px;opacity:0;transition:opacity 120ms}',
    '.csv-tile:hover .csv-act,.csv-tile.ask .csv-act{opacity:1}',
    '.csv-act button{height:22px;min-width:22px;padding:0 7px;border-radius:6px;font-size:11px;font-weight:600;color:var(--t1);background:rgba(16,16,16,.78);display:flex;align-items:center;justify-content:center}',
    '.csv-act button:hover{background:rgba(16,16,16,.95)}',
    '.csv-act .imp{background:var(--accent);color:var(--on-accent)}',
    '.csv-act .imp:hover{background:var(--accent-hi)}',
    '.csv-act .del:hover{background:#c0392b}',
    '.csv-ask{position:absolute;left:0;right:0;top:0;height:0;padding-top:56.25%;background:rgba(16,16,16,.82);display:none}',
    '.csv-tile.ask .csv-ask{display:block}',
    '.csv-ask div{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:11px;color:var(--t1)}',
    '.csv-ask span{display:flex;gap:6px}',
    '.csv-ask button{height:24px;padding:0 10px;border-radius:7px;font-size:11px;font-weight:600;background:var(--s3);color:var(--t1)}',
    '.csv-ask .yes{background:#c0392b}',
    '.csv-nm input{height:22px;font-size:12px;padding:0 6px;border-radius:6px;width:100%;box-sizing:border-box}',
    '.csv-empty{grid-column:1/-1;padding:14px 8px;text-align:center;font-size:12px;color:var(--t3)}',
    '.csv-note{margin-top:8px;font-size:11px;line-height:15px;color:var(--t3)}'
  ].join('\n');

  /* ---------- paths / fs helpers ---------- */
  function root(api) { var d = api.dataDir(); return d ? d + '/compsaver' : ''; }
  function mkdirp(p) {
    if (!fs || !p) return false;
    var parts = p.split('/'), cur = '', i;
    for (i = 0; i < parts.length; i++) {
      if (parts[i] === '' && i === 0) { cur = '/'; continue; }
      cur = cur === '' ? parts[i] : (cur === '/' ? '/' + parts[i] : cur + '/' + parts[i]);
      if (/^[A-Za-z]:$/.test(cur)) continue;
      try { if (!fs.existsSync(cur)) fs.mkdirSync(cur); } catch (e) { return false; }
    }
    return fs.existsSync(p);
  }
  function rmrf(p) {
    try {
      if (!fs.existsSync(p)) return;
      var st = fs.lstatSync(p);
      if (st.isDirectory()) { fs.readdirSync(p).forEach(function (n) { rmrf(p + '/' + n); }); fs.rmdirSync(p); }
      else fs.unlinkSync(p);
    } catch (e) {}
  }
  function safeName(n) {
    n = String(n || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
    if (n.length > 60) n = n.slice(0, 60).replace(/\s+$/, '');
    return n || 'Comp';
  }
  function uniqueDir(base, name) {
    var d = base + '/' + name, n = 2;
    while (fs.existsSync(d)) { d = base + '/' + name + ' (' + n + ')'; n++; }
    return d;
  }
  function fileUrl(p) { return 'file://' + (p.charAt(0) === '/' ? '' : '/') + encodeURI(p).replace(/#/g, '%23'); }
  function readMeta(dir) { try { return JSON.parse(fs.readFileSync(dir + '/meta.json', 'utf8')); } catch (e) { return null; } }
  function writeMeta(dir, m) { try { fs.writeFileSync(dir + '/meta.json', JSON.stringify(m, null, 1), 'utf8'); return true; } catch (e) { return false; } }
  function fmtDur(s) { s = Math.round(s * 10) / 10; return s >= 60 ? Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's' : s + 's'; }
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function fmtDate(t) { try { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); } catch (e) { return ''; } }
  function ago(ms) {
    var m = Math.round(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' days ago';
  }

  /* ---------- thumbnails (canvas): downscale AE's PNG, or draw a plain tile ---------- */
  function writeCanvasPng(cv, dest) {
    try {
      var b64 = cv.toDataURL('image/png').split(',')[1];
      fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
      return true;
    } catch (e) { return false; }
  }
  function plainTile(name, dest) {
    var cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
    var c = cv.getContext('2d'), hue = 0, i;
    for (i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
    c.fillStyle = 'hsl(' + hue + ',28%,22%)'; c.fillRect(0, 0, 320, 180);
    c.fillStyle = 'hsla(' + hue + ',45%,60%,.9)'; c.font = '600 64px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText((name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'C').toUpperCase(), 160, 94);
    writeCanvasPng(cv, dest);
  }
  function shrinkThumb(src, name, dest, done) {
    var img = new Image();
    img.onload = function () {
      try {
        var w = 320, h = Math.max(1, Math.round(w * img.height / img.width)), cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var c = cv.getContext('2d'); c.drawImage(img, 0, 0, w, h);
        if (!writeCanvasPng(cv, dest)) plainTile(name, dest);
      } catch (e) { plainTile(name, dest); }
      done();
    };
    img.onerror = function () { plainTile(name, dest); done(); };
    img.src = fileUrl(src) + '?t=' + Date.now();
  }

  /* ---------- UI ---------- */
  function build(body, api) {
    var h = api.h;
    if (!document.getElementById('csv-style')) { var st = document.createElement('style'); st.id = 'csv-style'; st.textContent = CSS; document.head.appendChild(st); }
    var modeSt = api.store('compsaver.mode', 'comp');
    var mode = modeSt.get() === 'layers' ? 'layers' : 'comp', q = '', items = [], busy = false;

    var save = h('div', 'csv-save'), nameIn = h('input'), go = h('button', 'tgo tint', 'Save');
    nameIn.type = 'text'; nameIn.placeholder = 'Name'; nameIn.title = 'Name for the saved comp. Leave blank to use the comp name'; go.type = 'button';
    api.ui.hint(go, 'Saves the active comp (or selected layers) to the library: a copy of the last-saved project file plus a thumbnail. Your open project is not touched.');
    save.appendChild(nameIn); save.appendChild(go);

    var opts = h('div', 'csv-opts');
    var sgMode = api.ui.seg([['comp', 'Comp'], ['layers', 'Layers']], mode, function (v) { mode = v; modeSt.set(v); }, 'csv-mode');
    sgMode.buttons[0].b.title = 'Save the whole active comp'; sgMode.buttons[1].b.title = 'Save only the selected layers';
    /* one slim row: name | Comp-Layers | Save. The search + library only show once something is saved */
    save.insertBefore(sgMode.el, go); body.appendChild(save); body.appendChild(opts); opts.style.display = 'none';

    var find = h('input', 'csv-find'); find.type = 'search'; find.placeholder = 'Search saved comps';
    var grid = h('div', 'csv-grid'), note = h('div', 'csv-note');
    body.appendChild(find); body.appendChild(grid); body.appendChild(note);
    var NOTE0 = 'Saves the last SAVED state of your project (Ctrl+S first to include recent edits). Media stays linked to its original files.';
    note.textContent = NOTE0;

    if (api.head) api.head.appendChild(api.ui.iconBtn('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4h4"/>', 'Rescan library', function () { scan(); }));

    function scan() {
      items = [];
      var base = root(api);
      if (fs && base && fs.existsSync(base)) {
        try {
          fs.readdirSync(base).forEach(function (n) {
            var d = base + '/' + n, m = readMeta(d);
            if (m && fs.existsSync(d + '/comp.aep')) { m._dir = d; m._folder = n; items.push(m); }
          });
        } catch (e) {}
      }
      items.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
      render();
    }

    function render() {
      grid.innerHTML = '';
      var card = body.closest ? body.closest('.tcard') : null, none = !items.length;
      find.style.display = none ? 'none' : (items.length > 6 ? '' : 'none');
      grid.style.display = none ? 'none' : '';
      if (card) card.classList.toggle('csv-slim', none); else setTimeout(function () { var c2 = body.closest ? body.closest('.tcard') : null; if (c2) c2.classList.toggle('csv-slim', !items.length); }, 0);
      var term = q.toLowerCase(), shown = 0;
      items.forEach(function (m) {
        if (term && (String(m.name).toLowerCase().indexOf(term) < 0 && String(m.comp).toLowerCase().indexOf(term) < 0)) return;
        shown++; grid.appendChild(tile(m));
      });
      if (!shown) {
        var em = h('div', 'csv-empty'); em.textContent = items.length ? 'No match.' : 'Nothing saved yet. Open a comp and press Save.';
        grid.appendChild(em);
      }
    }

    function tile(m) {
      var t = h('div', 'csv-tile'), th = h('div', 'csv-th'), im = h('img');
      im.alt = ''; im.draggable = false; im.src = fileUrl(m._dir + '/thumb.png') + '?v=' + (m.thumbV || m.savedAt || 0);
      th.appendChild(im); t.appendChild(th);
      var nm = h('div', 'csv-nm'); nm.textContent = m.name; nm.title = m.name;
      var mt = h('div', 'csv-mt'), parts = [];
      if (m.w) parts.push(m.w + '×' + m.h);
      if (m.dur) parts.push(fmtDur(m.dur));
      parts.push(m.layers && m.layers.length ? m.layers.length + ' layer' + (m.layers.length === 1 ? '' : 's') : 'comp');
      parts.push(fmtDate(m.savedAt));
      mt.textContent = parts.join(' · ');
      mt.title = (m.project ? 'From ' + m.project + '\n' : '') + (m.size ? fmtSize(m.size) + '\n' : '') + (m.stale ? 'Project file was last saved ' + m.stale + ' before this save' : '');
      t.appendChild(nm); t.appendChild(mt);

      var act = h('div', 'csv-act'), bi = h('button', 'imp', 'Import'), br = h('button', 'ren', 'Rename'), bd = h('button', 'del', 'Delete');
      [bi, br, bd].forEach(function (b) { b.type = 'button'; });
      bi.onclick = function (e) { e.stopPropagation(); doImport(m); };
      br.onclick = function (e) { e.stopPropagation(); rename(m, nm); };
      bd.onclick = function (e) { e.stopPropagation(); t.classList.add('ask'); };
      act.appendChild(bi); act.appendChild(br); act.appendChild(bd); t.appendChild(act);

      var ask = h('div', 'csv-ask'), ai = h('div'), at = h('span', null, ''), msg = h('span', null, 'Delete this saved comp?');
      var by = h('button', 'yes', 'Delete'), bn = h('button', null, 'Cancel'); by.type = 'button'; bn.type = 'button';
      at.appendChild(by); at.appendChild(bn); ai.appendChild(msg); ai.appendChild(at); ask.appendChild(ai); t.appendChild(ask);
      ask.onclick = function (e) { e.stopPropagation(); };
      bn.onclick = function (e) { e.stopPropagation(); t.classList.remove('ask'); };
      by.onclick = function (e) { e.stopPropagation(); rmrf(m._dir); api.toast('Deleted "' + m.name + '"'); scan(); };
      t.ondblclick = function () { doImport(m); };
      return t;
    }

    function rename(m, nmEl) {
      var inp = h('input'); inp.type = 'text'; inp.value = m.name;
      var done = false;
      function fin(ok) {
        if (done) return; done = true;
        var v = String(inp.value).replace(/^\s+|\s+$/g, '');
        if (ok && v && v !== m.name) { m.name = v; var c = {}; for (var k in m) if (k.charAt(0) !== '_') c[k] = m[k]; writeMeta(m._dir, c); }
        render();
      }
      inp.onkeydown = function (e) { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); e.stopPropagation(); };
      inp.onblur = function () { fin(true); };
      inp.onclick = function (e) { e.stopPropagation(); }; inp.ondblclick = function (e) { e.stopPropagation(); };
      nmEl.textContent = ''; nmEl.appendChild(inp); inp.focus(); inp.select();
    }

    function doImport(m) {
      if (busy) return; busy = true;
      var args = 'file=' + encodeURIComponent(m._dir + '/comp.aep') + ';comp=' + encodeURIComponent(m.comp) + ';ord=' + (m.ord || 0) +
        ';layers=' + (m.layers && m.layers.length ? m.layers.join(',') : '') + ';label=' + encodeURIComponent(m.name) + ';place=1';
      api.toast('Importing...', 1500);
      api.call(JSX, 'siphonCsImport', args, function (ok, msg) { busy = false; api.toast(msg || (ok ? 'Done' : 'Failed'), ok ? 3200 : 5500); });
    }

    function doSave() {
      if (busy || !fs) { if (!fs) api.toast('Comp saver needs the panel file access (Node) which is not available', 5000); return; }
      var base = root(api);
      if (!base || !mkdirp(base)) { api.toast('Could not create the library folder', 5000); return; }
      busy = true; go.classList.add('busy');
      var typed = String(nameIn.value).replace(/^\s+|\s+$/g, ''), dir = null;
      /* the comp name is only known on the host side: save under a temp folder name, then rename to the real name */
      var tmpName = '_new_' + Date.now();
      dir = base + '/' + tmpName;
      if (!mkdirp(dir)) { busy = false; go.classList.remove('busy'); api.toast('Could not create the library folder', 5000); return; }
      api.call(JSX, 'siphonCsSave', 'dir=' + encodeURIComponent(dir) + ';thumb=' + encodeURIComponent(dir + '/thumb_raw.png') + ';mode=' + mode, function (ok, msg) {
        function fail(t) { rmrf(dir); busy = false; go.classList.remove('busy'); api.toast(t, 5500); }
        if (!ok) { fail(msg || 'Save failed'); return; }
        var info; try { info = JSON.parse(msg); } catch (e) { fail('Unexpected reply from After Effects'); return; }
        var name = typed || info.comp, final = uniqueDir(base, safeName(name));
        try { fs.renameSync(dir, final); } catch (e2) { fail('Could not name the library folder'); return; }
        dir = final;
        var raw = dir + '/thumb_raw.png', out = dir + '/thumb.png';
        function finish() {
          try { if (fs.existsSync(raw)) fs.unlinkSync(raw); } catch (e3) {}
          var now = Date.now(), stale = info.projectModified ? ago(now - info.projectModified) : '';
          var meta = { name: name, comp: info.comp, ord: info.ord, layers: info.layers, w: info.w, h: info.h, fps: info.fps, dur: info.dur, numLayers: info.numLayers,
            project: info.project, size: info.size, savedAt: now, thumbV: now, stale: '' };
          if (!writeMeta(dir, meta)) { fail('Could not write the library entry'); return; }
          busy = false; go.classList.remove('busy'); go.classList.add('done'); setTimeout(function () { go.classList.remove('done'); }, 600);
          nameIn.value = '';
          var warn = info.projectModified && (now - info.projectModified) > 120000;
          note.textContent = warn ? 'Project file was last saved ' + stale + '. If you have unsaved changes, press Ctrl+S first: this copy does not include them.' : NOTE0;
          note.style.color = warn ? '#e0a030' : '';
          api.toast('Saved "' + name + '"' + (stale ? ' (project file last saved ' + stale + ')' : '') + (info.thumb ? '' : ' - no thumbnail, plain tile used'), 4200);
          scan();
        }
        if (info.thumb && fs.existsSync(raw)) shrinkThumb(raw, name, out, finish);
        else { plainTile(name, out); finish(); }
      });
    }

    go.onclick = doSave;
    nameIn.onkeydown = function (e) { if (e.key === 'Enter') doSave(); e.stopPropagation(); };
    find.oninput = function () { q = find.value; render(); };
    window.addEventListener('focus', function () { if (body.offsetParent) scan(); });
    scan();
  }

  window.SiphonTools.register({ id: 'compsaver', title: 'Comp saver', order: 90, hosts: ['AE'], build: build });
})();
