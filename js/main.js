/* Siphon UI logic */
(function () {
  const E = window.Engine;
  const $ = id => document.getElementById(id);
  let cur = null;            // current media {url,title,duration,platform,thumb,channel}
  let inT = 0, outT = 0, clipMode = false, jobs = [], seq = 0;

  $('hostBadge').textContent = ({ PPRO: 'Premiere', AEFT: 'After Effects' })[CS.host()] || CS.host();

  // ---------- helpers ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dur = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const views = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M views' : n >= 1e3 ? Math.round(n / 1e3) + 'K views' : n ? n + ' views' : '';
  function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.classList.remove('hide'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hide'), ms || 2600); }
  function parseT(str) {
    str = String(str).trim(); if (!str) return NaN;
    const p = str.split(':').map(Number); if (p.some(isNaN)) return NaN;
    return p.reduce((a, v) => a * 60 + v, 0);
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---------- search source toggle (YouTube | Pinterest) ----------
  let plat = E.settings.searchPlatform === 'Pinterest' ? 'Pinterest' : 'YouTube';
  const pin = { q: '', bookmark: '', loading: false, done: true, token: 0 };
  function applyPlat() {
    $('tYT').classList.toggle('on', plat === 'YouTube'); $('tPin').classList.toggle('on', plat === 'Pinterest');
    $('vOnlyWrap').classList.toggle('hide', plat !== 'Pinterest');
    $('omni').placeholder = plat === 'Pinterest' ? 'Search Pinterest... or paste a link' : 'Search YouTube... or paste a link';
  }
  function setPlat(p) {
    if (p === plat) return; plat = p; E.saveSettings({ searchPlatform: p }); applyPlat();
    pin.token++; $('status').textContent = '';
    $('results').innerHTML = '<div class="empty">' + (p === 'Pinterest' ? 'Search Pinterest for videos and images.' : 'Search for a video or paste a link to begin.') + '</div>';
    if ($('omni').value.trim() && !/^https?:\/\//i.test($('omni').value.trim())) go();
  }
  $('tYT').onclick = () => setPlat('YouTube'); $('tPin').onclick = () => setPlat('Pinterest');
  // Pinterest filter: All | Images only (replaces the old "Videos only" checkbox; choice remembered)
  let pinMode = 'all'; try { const sm = localStorage.getItem('siphon.pin.mode'); if (sm === 'img' || sm === 'vid') pinMode = sm; } catch (e) {}
  function applyPinMode() { $('vOnlyWrap').querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === pinMode)); }
  $('vOnlyWrap').innerHTML = '<div class="tog"><button class="seg" data-m="all">All</button><button class="seg" data-m="img">Images only</button><button class="seg" data-m="vid">Videos only</button></div>';
  $('vOnlyWrap').querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    if (pinMode === b.dataset.m) return; pinMode = b.dataset.m;
    try { localStorage.setItem('siphon.pin.mode', pinMode); } catch (e) {}
    applyPinMode(); if ($('omni').value.trim() && !/^https?:\/\//i.test($('omni').value.trim())) go();
  });
  applyPinMode();
  applyPlat();
  const openExternal = u => { try { window.cep.util.openURLInDefaultBrowser(u); } catch (e) { toast('Open this in your browser: ' + u, 6000); } };

  function pinCard(v) {
    const c = document.createElement('div'); c.className = 'card';
    c.innerHTML = '<div class="thumb tall"><img loading="lazy" onerror="this.style.visibility=\'hidden\'" src="' + esc(v.thumb) + '">' +
      (v.isVideo ? '<span class="dur">' + dur(v.duration) + '</span>' : '<span class="badge">Image</span>') + '</div>' +
      '<div class="ctext"><div class="ctitle">' + esc(v.title) + '</div><div class="cmeta">' + esc(v.channel) + '</div></div>';
    c.onclick = () => openMedia({ url: v.url, title: v.title, duration: v.duration, platform: 'Pinterest', thumb: v.thumb, channel: v.channel, previewUrl: v.previewUrl, isImage: !v.isVideo, imageUrl: v.imageUrl });
    return c;
  }
  async function searchPin(q, more) {
    const tok = more ? pin.token : ++pin.token;
    if (more) { if (pin.loading || pin.done) return; } else { pin.q = q; pin.bookmark = ''; pin.done = false; $('results').innerHTML = '<div class="skel"></div>'.repeat(6); }
    pin.loading = true; $('go').disabled = !more;
    if (more) $('status').textContent = 'Loading more...';
    try {
      let r = await E.searchPinterest(pin.q, pin.bookmark, pinMode === 'vid');
      if (pinMode === 'img') {
        // hide video pins; fetch up to 3 extra pages if a page was all videos
        let items = r.items.filter(v => !v.isVideo), bm = r.bookmark, n = 0;
        while (!items.length && bm && n++ < 3 && tok === pin.token) {
          const r2 = await E.searchPinterest(pin.q, bm, false); items = r2.items.filter(v => !v.isVideo); bm = r2.bookmark;
        }
        r = { items: items, bookmark: bm };
      }
      if (tok !== pin.token) return;
      if (!more) $('results').innerHTML = '';
      $('results').querySelectorAll('.more').forEach(n => n.remove());
      if (!more && !r.items.length) { $('results').innerHTML = '<div class="empty">No pins found.</div>'; pin.done = true; return; }
      r.items.forEach(v => $('results').appendChild(pinCard(v)));
      pin.bookmark = r.bookmark; pin.done = !r.bookmark;
      if (r.bookmark) { const m = document.createElement('div'); m.className = 'more'; m.textContent = 'Scroll for more'; $('results').appendChild(m); }
    } catch (e) {
      if (tok !== pin.token) return;
      const msg = e.code === 'RATE' ? e.message : 'Pinterest search unavailable (' + e.message + '). Paste a pin link, or open Pinterest in your browser.';
      if (!more) {
        $('results').innerHTML = '<div class="empty">' + esc(msg) + '<br><button id="openPin" class="mini">Open Pinterest</button></div>';
        $('openPin').onclick = () => openExternal('https://www.pinterest.com/search/pins/?q=' + encodeURIComponent(pin.q));
        pin.done = true;
      } else toast(msg, 5000);
    } finally { pin.loading = false; $('go').disabled = false; if (more) $('status').textContent = ''; }
  }
  $('results').addEventListener('scroll', () => { const r = $('results'); if (plat === 'Pinterest' && r.scrollTop + r.clientHeight >= r.scrollHeight - 160) searchPin(pin.q, true); });

  // ---------- search / link ----------
  async function go() {
    const q = $('omni').value.trim(); if (!q) return;
    $('status').textContent = '';
    if (/^https?:\/\//i.test(q)) return openLink(q);
    if (plat === 'Pinterest') return searchPin(q, false);
    return searchYT(q);
  }
  async function searchYT(q) {
    $('results').innerHTML = '<div class="skel"></div>'.repeat(6);
    $('go').disabled = true;
    try {
      const r = await E.search(q, 24);
      if (!r.length) { $('results').innerHTML = '<div class="empty">No results.</div>'; return; }
      $('results').innerHTML = '';
      r.forEach(v => {
        const c = document.createElement('div'); c.className = 'card';
        c.innerHTML = '<div class="thumb"><img loading="lazy" onerror="this.style.visibility=\'hidden\'" src="' + esc(v.thumb) + '"><span class="dur">' + dur(v.duration) + '</span></div>' +
          '<div class="ctext"><div class="ctitle">' + esc(v.title) + '</div><div class="cmeta">' + esc(v.channel) + (v.views ? ' - ' + views(v.views) : '') + '</div></div>';
        c.onclick = () => openMedia({ url: v.url, title: v.title, duration: v.duration, platform: 'YouTube', thumb: v.thumb, channel: v.channel });
        $('results').appendChild(c);
      });
    } catch (e) { $('results').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
    finally { $('go').disabled = false; }
  }
  async function openLink(url) {
    $('status').textContent = 'Reading link...'; $('go').disabled = true;
    try { const i = await E.info(url); $('status').textContent = ''; openMedia(i); }
    catch (e) {
      $('status').textContent = '';
      const plat = E.platformOf(url);
      if (plat === 'Pinterest') { openMedia({ url, title: 'Pinterest pin', duration: 0, platform: 'Pinterest', thumb: '', channel: '', noPreview: true }); }
      else toast(plat === 'Instagram' ? 'Instagram failed - set "Cookies from browser" in Settings. ' + e.message : e.message, 5000);
    } finally { $('go').disabled = false; }
  }
  $('go').onclick = go;
  $('omni').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });

  // ---------- player ----------
  // Two back ends behind V(): the panel's own <video> (local file / stream) or YouTube's IFrame Player (ytMode), which reports
  // time through postMessage. Everything below (In/Out, seek buttons, zoom, keys) only talks to V().
  let ytSeek = { t: 0, until: 0 };
  let ytMode = false, ytState = { t: 0, d: 0, paused: true }, ytWaiter = null;
  const ytPost = o => { try { $('embed').contentWindow.postMessage(Object.assign({ siphon: 1 }, o), '*'); } catch (e) {} };
  const ytV = {
    get currentTime() { return ytState.t; }, set currentTime(x) { ytState.t = x; ytSeek = { t: x, until: Date.now() + 6000 }; ytPost({ cmd: 'seek', t: x }); },
    get duration() { return ytState.d || NaN; }, get paused() { return ytState.paused; },
    play() { ytState.paused = false; ytPost({ cmd: 'play' }); }, pause() { ytState.paused = true; ytPost({ cmd: 'pause' }); },
    _m: true, _v: 1, _r: 1,
    get muted() { return this._m; }, set muted(x) { this._m = !!x; ytPost({ cmd: x ? 'mute' : 'unmute' }); },
    get volume() { return this._v; }, set volume(x) { this._v = x; ytPost({ cmd: 'volume', v: Math.round(x * 100) }); },
    get playbackRate() { return this._r; }, set playbackRate(x) { this._r = x; ytPost({ cmd: 'rate', r: x }); }
  };
  // Third back end: chunk mode. For long YouTube videos whose player refuses to embed, the panel plays ~30 s mp4 chunks of 240p
  // fetched on demand around the playhead (E.chunkInfo / E.fetchChunk). Times stay absolute; storyboard frames fill the gaps.
  const CHUNK = 30;
  let chunkMode = false, ck = null;
  const chunkV = {
    get currentTime() { return ck.loading ? ck.t : ck.start + ($('vid').currentTime || 0); },
    set currentTime(x) { ckSeek(x); },
    get duration() { return ck ? ck.info.duration : NaN; },
    get paused() { return ck.loading ? !ck.wantPlay : $('vid').paused; },
    play() { ck.wantPlay = true; if (!ck.loading) { const p = $('vid').play(); if (p && p.catch) p.catch(() => {}); } updPP(); },
    pause() { ck.wantPlay = false; $('vid').pause(); updPP(); },
    get muted() { return $('vid').muted; }, set muted(x) { $('vid').muted = x; },
    get volume() { return $('vid').volume; }, set volume(x) { $('vid').volume = x; },
    get playbackRate() { return $('vid').playbackRate; }, set playbackRate(x) { $('vid').playbackRate = x; $('vid').defaultPlaybackRate = x; }
  };
  function V() { return ytMode ? ytV : chunkMode ? chunkV : document.getElementById('vid'); }
  function updPP() { $('pp').textContent = chunkMode && ck && !chunkV.paused ? 'Pause' : 'Play'; }
  const fileUrl = f => 'file:///' + f.replace(/\\/g, '/').split('/').map((q, i) => i === 0 ? q : encodeURIComponent(q)).join('/');
  function sbShow(t) {
    const S = window.SiphonStoryboard; if (!ck || !ck.sb || !S) return;
    try {
      const f = S.frameAt(ck.sbBig, t), box = $('sbf'); if (!f) return;
      const k = $('vid').parentNode.clientWidth / f.w;
      box.style.cssText = 'width:' + f.w + 'px;height:' + f.h + 'px;background:url(' + f.sheetUrl + ') -' + f.x + 'px -' + f.y + 'px no-repeat;background-size:' + (f.sheetW || f.w * ck.sbCols) + 'px auto;transform:scale(' + k + ')';
      box.classList.remove('hide');
    } catch (e) {}
  }
  function ckSeek(x) {
    x = clamp(x, 0, Math.max(0, ck.info.duration - 0.2));
    const v = $('vid');
    if (!ck.loading && isFinite(v.duration) && x >= ck.start - 0.01 && x < ck.start + v.duration - 0.3) { v.currentTime = x - ck.start; return; }
    ck.t = x; ck.loading = true; ck.wantPlay = ck.wantPlay || !v.paused; v.pause();
    $('vload').classList.remove('hide'); $('vload').textContent = 'Loading preview chunk...'; sbShow(x); updPP();
    clearTimeout(ck.timer); const tok = ++ck.token;
    ck.timer = setTimeout(() => ckLoad(x, tok).catch(e => { if (ck && tok === ck.token) { E.log('ERR', 'chunk: ' + e.message); $('vload').textContent = 'Preview chunk failed - seek again to retry.'; ck.loading = true; } }), 350);
  }
  async function ckLoad(x, tok) {
    const s = Math.floor(x / CHUNK) * CHUNK, v = $('vid');
    let h = ck.next && ck.next.start === s ? ck.next.h : null;
    if (!h) h = E.fetchChunk(ck.info, x, {});
    ck.next = null;
    const f = await h.promise;
    if (!ck || tok !== ck.token) return;
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('chunk video would not load')); v.src = fileUrl(f); });
    if (!ck || tok !== ck.token) return;
    ck.start = s; v.currentTime = clamp(x - s, 0, Math.max(0, (v.duration || CHUNK) - 0.3));
    ck.loading = false; $('sbf').classList.add('hide'); $('vload').classList.add('hide');
    if (ck.wantPlay) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    updPP(); onTime();
  }
  function ckTick() {
    if (!chunkMode || !ck || ck.loading) return;
    const v = $('vid');
    if (!v.paused && isFinite(v.duration) && v.duration - v.currentTime < 8) {
      const ns = ck.start + CHUNK;
      if (ns < ck.info.duration && (!ck.next || ck.next.start !== ns)) { ck.next = { start: ns, h: E.fetchChunk(ck.info, ns, { prefetch: true }) }; ck.next.h.promise.catch(() => {}); }
    }
  }
  $('vid').addEventListener('timeupdate', ckTick);
  $('vid').addEventListener('ended', () => { if (chunkMode && ck && !ck.loading) { const nt = ck.start + CHUNK; if (nt < ck.info.duration) { ck.wantPlay = true; ckSeek(nt); } else { ck.wantPlay = false; updPP(); } } });
  $('pp').onclick = () => { if (chunkMode) (chunkV.paused ? chunkV.play() : chunkV.pause()); };
  function ckStop() { if (ck) { clearTimeout(ck.timer); ck.token++; } chunkMode = false; ck = null; $('pp').classList.add('hide'); $('sbf').classList.add('hide'); $('sbtip').classList.add('hide'); }
  async function tryChunk(m) {
    try {
      $('vload').textContent = 'Preparing quick preview...';
      const info = await E.chunkInfo(m.url);
      if (cur !== m) return true;
      if (!m.duration && info.duration) { m.duration = info.duration; outT = info.duration; syncTrim(); }
      let sbBig = 0, sbTip = 0, sbCols = 1, sbColsTip = 1, sb = false;
      try {
        const S = window.SiphonStoryboard;
        const lv = S.parse({ duration: info.duration, formats: (info.storyboards || []).map(b => ({ format_id: b.id, format_note: 'storyboard', width: b.w, height: b.h, columns: b.cols, rows: b.rows, fragments: b.fragments })) }).levels;
        if (lv.length) { sb = true; sbBig = lv.length - 1; sbCols = lv[sbBig].cols; sbTip = 0; lv.forEach((l, i) => { if (l.w === 160) sbTip = i; }); if (!sbTip) sbTip = sbBig; sbColsTip = lv[sbTip].cols; S.preload(null); }
      } catch (e) { sb = false; E.log('WARN', 'storyboard: ' + e.message); }
      ck = { info, start: 0, t: 0, loading: true, wantPlay: false, token: 0, next: null, timer: 0, sb, sbBig, sbTip, sbCols, sbColsTip };
      chunkMode = true; $('vid').controls = false; $('pp').classList.remove('hide'); updPP();
      const tok = ++ck.token; ck.timer = 0;
      await ckLoad(0, tok);
      E.log('INFO', 'chunk preview ready');
      return true;
    } catch (e) {
      E.log('WARN', 'chunk preview failed: ' + e.message + ', using whole-video cache');
      ckStop(); $('vid').controls = true; return false;
    }
  }
  // storyboard hover thumbnail above the timeline
  $('track').addEventListener('mousemove', e => {
    if (!chunkMode || !ck || !ck.sb) return;
    const S = window.SiphonStoryboard, t = xToT(e.clientX); let f; try { f = S.frameAt(ck.sbTip, t); } catch (x) {} if (!f) return;
    const tip = $('sbtip'), r = $('track').getBoundingClientRect();
    tip.style.cssText = 'left:' + clamp(e.clientX - f.w / 2, 4, window.innerWidth - f.w - 4) + 'px;top:' + (r.top - f.h - 26) + 'px;width:' + f.w + 'px;height:' + (f.h + 18) + 'px';
    tip.firstChild.style.cssText = 'width:' + f.w + 'px;height:' + f.h + 'px;background:url(' + f.sheetUrl + ') -' + f.x + 'px -' + f.y + 'px no-repeat;background-size:' + (f.sheetW || f.w * ck.sbColsTip) + 'px auto';
    tip.lastChild.textContent = E.fmtT(t).replace(/^00:/, '').replace(/\.\d+$/, '');
    tip.classList.remove('hide');
  });
  $('track').addEventListener('mouseleave', () => $('sbtip').classList.add('hide'));
  window.addEventListener('message', e => {
    const m = e.data; if (!m || !m.siphon || !ytMode || e.source !== $('embed').contentWindow) return;
    if (m.type === 'key') { onKey({ key: m.key, shiftKey: !!m.shiftKey, target: {}, preventDefault() {} }); return; }
    if (m.type === 'ready' || m.type === 'error') { if (ytWaiter) { const w = ytWaiter; ytWaiter = null; w(m); } return; }
    if (m.type === 'time') {
      // right after a seek the player still reports the old time for a moment; keep the requested time until it catches up
      if (Date.now() < ytSeek.until && Math.abs(m.t - ytSeek.t) > 2) m.t = ytSeek.t; else ytSeek.until = 0;
      ytState.t = m.t; if (m.d) ytState.d = m.d; ytState.paused = m.s !== 1 && m.s !== 3;
      if (cur && m.d && !cur.duration) { cur.duration = m.d; outT = m.d; syncTrim(); }
      onTime();
    }
  });
  function waitYT(ms) { return new Promise(res => { ytWaiter = res; setTimeout(() => { if (ytWaiter === res) { ytWaiter = null; res({ type: 'error', code: 'timeout' }); } }, ms); }); }
  async function tryYTPlayer(m) {
    const id = (m.url.match(/[?&]v=([\w-]{11})/) || m.url.match(/youtu\.be\/([\w-]{11})/) || m.url.match(/shorts\/([\w-]{11})/) || [])[1];
    if (!id) return false;
    ytMode = true; ytState = { t: 0, d: m.duration || 0, paused: true }; $('embed').parentNode.classList.add('yt');
    $('vid').classList.add('hide'); $('embed').classList.remove('hide'); $('embed').removeAttribute('allowfullscreen'); $('embed').setAttribute('allowfullscreen', '');
    $('vload').textContent = 'Loading YouTube player...';
    $('embed').src = await E.ytPlayerUrl(id);
    const r = await waitYT(15000);
    if (cur !== m) return true;
    if (r.type === 'ready') { ytPost({ cmd: 'mute' }); $('vload').classList.add('hide'); if (r.d && !m.duration) { m.duration = r.d; outT = r.d; syncTrim(); } E.log('INFO', 'YouTube player ready'); return true; }
    E.log('WARN', 'YouTube player failed (' + r.code + '), using local preview');
    ytMode = false; $('embed').src = ''; $('embed').classList.add('hide'); $('vid').classList.remove('hide');
    return false;
  }
  async function openMedia(m) {
    cur = m; inT = 0; outT = m.duration || 0; vs = 0; ve = 0; setMode(false);
    $('player').classList.remove('hide');
    $('pPlat').textContent = m.platform; $('pTitle').textContent = m.title;
    $('pMeta').textContent = [m.channel, m.duration ? dur(m.duration) : ''].filter(Boolean).join(' - ');
    $('dlText').textContent = ''; $('dlBar').classList.add('hide');
    ckStop(); ytMode = false; ytState = { t: 0, d: 0, paused: true }; ytV._m = true; ytV._r = 1; const v = $('vid'); v.muted = true; v.pause(); v.removeAttribute('src'); v.poster = m.thumb || ''; v.load();
    $('embed').classList.add('hide'); $('embed').src = ''; v.classList.remove('hide');
    $('vload').classList.remove('hide'); $('vload').textContent = 'Loading preview...';
    $('oMode').value = 'video'; $('oQual').value = E.settings.quality;
    syncTrim();
    const img = !!m.isImage;
    document.querySelector('.mode').classList.toggle('hide', img); document.querySelector('.opts').classList.toggle('hide', img);
    v.controls = !img;
    if (img) { v.poster = m.imageUrl || m.thumb; $('vload').classList.add('hide'); $('dl').textContent = 'Download image'; return; }
    if (m.noPreview) { $('vload').textContent = 'No preview for this pin'; return; }
    if (m.previewUrl) {
      $('vload').textContent = 'Preparing preview...';
      try {
        const f = await E.previewFile(m.previewUrl);
        if (cur !== m) return;
        v.src = 'file:///' + f.replace(/\\/g, '/').split('/').map((p, i) => i === 0 ? p : encodeURIComponent(p)).join('/'); $('vload').classList.add('hide');
      } catch (e) { if (cur === m) { $('vload').textContent = 'Preview unavailable - type In/Out times manually.'; E.log('ERR', 'pin preview: ' + e.message); } }
      return;
    }
    let s = null;
    const isYT = m.platform === 'YouTube';
    if (isYT && await tryYTPlayer(m)) return;
    if (cur !== m) return;
    // YouTube answers 403 to seeks deep into long videos, so anything over 5 minutes previews a small cached copy instead.
    if (isYT && (m.duration || 0) > 300 && await tryChunk(m)) return;
    if (cur !== m) return;
    if (isYT && (m.duration || 0) > 300) {
      $('vload').textContent = 'Preparing preview (long video)...';
      try {
        const f = await (E.fallbackPreview || E.previewYT)(m.url, p => { if (cur === m) $('vload').textContent = 'Preparing preview... ' + Math.round(p) + '%'; });
        if (cur !== m) return;
        s = 'file:///' + f.replace(/\\/g, '/').split('/').map((q, i) => i === 0 ? q : encodeURIComponent(q)).join('/');
      } catch (e) { E.log('ERR', 'yt preview cache: ' + e.message); if (cur !== m) return; $('vload').textContent = 'Trying direct stream...'; }
    }
    if (!s) { s = await E.streamUrl(m.url); if (cur !== m) return; }
    if (s) { v.src = s; $('vload').classList.add('hide'); }
    else if (m.platform === 'YouTube' && m.id !== undefined || /youtu/.test(m.url)) {
      const id = (m.url.match(/[?&]v=([\w-]{11})/) || m.url.match(/youtu\.be\/([\w-]{11})/) || [])[1];
      if (id) { v.classList.add('hide'); $('embed').classList.remove('hide'); $('embed').src = 'https://www.youtube-nocookie.com/embed/' + id; $('vload').classList.add('hide'); toast('Direct preview unavailable - type In/Out times manually.', 4000); }
      else $('vload').textContent = 'Preview unavailable';
    } else $('vload').textContent = 'Preview unavailable';
  }
  $('back').onclick = () => { $('vid').pause(); ckStop(); ytMode = false; V(); $('embed').src = ''; $('player').classList.add('hide'); cur = null; };
  $('vid').addEventListener('loadedmetadata', () => { const d = $('vid').duration; if (isFinite(d) && d > 0 && !cur.duration) { cur.duration = d; outT = d; syncTrim(); } });
  $('vid').addEventListener('timeupdate', onTime);
  // ---------- YouTube-style seek bar (red) shown under the preview for the YouTube IFrame / chunk back ends, which have no native controls ----------
  const sk = document.createElement('div'); sk.id = 'ytSeek'; sk.className = 'hide';
  sk.innerHTML = '<div class="sb-rail"><div class="sb-fill"></div><div class="sb-knob"></div></div>';
  const skStyle = document.createElement('style');
  skStyle.textContent = '#ytSeek{position:relative;height:18px;margin:6px 0 0;cursor:pointer;touch-action:none;user-select:none}' +
    '#ytSeek .sb-rail{position:absolute;left:0;right:0;top:7px;height:4px;background:rgba(255,255,255,.22);border-radius:2px;transition:height .1s,top .1s}' +
    '#ytSeek:hover .sb-rail,#ytSeek.drag .sb-rail{height:6px;top:6px}' +
    '#ytSeek .sb-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:#f03;border-radius:2px}' +
    '#ytSeek .sb-knob{position:absolute;top:50%;left:0;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#f03;transform:scale(0);transition:transform .1s}' +
    '#ytSeek:hover .sb-knob,#ytSeek.drag .sb-knob{transform:scale(1)}' +
    '.vwrap.yt{overflow:visible;border-radius:0;box-shadow:none;isolation:isolate}' +
    '.vwrap.yt iframe{transform:translateZ(0);backface-visibility:hidden;will-change:transform}' +
    '.vwrap.yt #vtoast{transition:none}';
  document.head.appendChild(skStyle);
  $('tbar').parentNode.insertBefore(sk, $('tbar'));
  let skDrag = false;
  function skPaint(t) {
    const d = (cur && cur.duration) || V().duration || 0, p = d > 0 ? Math.max(0, Math.min(100, t / d * 100)) : 0;
    sk.querySelector('.sb-fill').style.width = p + '%'; sk.querySelector('.sb-knob').style.left = p + '%';
  }
  const skT = x => { const r = sk.getBoundingClientRect(), d = (cur && cur.duration) || V().duration || 0; return Math.max(0, Math.min(1, (x - r.left) / (r.width || 1))) * d; };
  sk.addEventListener('pointerdown', e => {
    const d = (cur && cur.duration) || V().duration || 0; if (!d) return;
    skDrag = true; sk.classList.add('drag'); sk.setPointerCapture(e.pointerId);
    const t0 = skT(e.clientX); skPaint(t0); $('curT').textContent = E.fmtT(t0).replace(/^00:/, '');
    const mv = ev => { const t = skT(ev.clientX); skPaint(t); $('curT').textContent = E.fmtT(t).replace(/^00:/, ''); };
    const up = ev => {
      sk.removeEventListener('pointermove', mv); sk.removeEventListener('pointerup', up); sk.removeEventListener('pointercancel', up);
      try { sk.releasePointerCapture(e.pointerId); } catch (x) {}
      skDrag = false; sk.classList.remove('drag'); seekTo(skT(ev.clientX));
    };
    sk.addEventListener('pointermove', mv); sk.addEventListener('pointerup', up); sk.addEventListener('pointercancel', up);
  });
  function skSync(t) {
    const show = !!(cur && (ytMode || chunkMode));
    sk.classList.toggle('hide', !show);
    $('embed').parentNode.classList.toggle('yt', !!ytMode);
    if (show && !skDrag) skPaint(t);
  }
  function onTime() {
    const v = V(); if (typeof skDrag !== 'undefined' && skDrag) return; $('ph').style.left = pct(v.currentTime) + '%'; showTime();
    skSync(v.currentTime);
    if ((ve > 0 || vs > 0) && !inView(v.currentTime) && !scrubbing && Date.now() > noFollowUntil && !v.paused) centerView(v.currentTime);
    if (clipMode && !v.paused && v.currentTime >= outT && playingSel) { v.pause(); playingSel = false; }
  }
  let playingSel = false;
  $('playSel').onclick = () => { const v = V(); v.currentTime = inT; playingSel = true; v.play(); };

  // ---------- trim ----------
  const D = () => (cur && cur.duration) || V().duration || 0;
  let vs = 0, ve = 0; // timeline zoom window in seconds (ve 0 = whole video)
  const vS = () => vs, vE = () => (ve > 0 ? Math.min(ve, D()) : D());
  const pct = t => { const a = vS(), b = vE(); return b > a ? clamp((t - a) / (b - a) * 100, 0, 100) : 0; };
  const xToT = x => { const tr = $('track').getBoundingClientRect(); return vS() + clamp((x - tr.left) / tr.width, 0, 1) * (vE() - vS()); };
  const inView = t => t >= vS() - 1e-6 && t <= vE() + 1e-6;
  function syncTrim() {
    const d = D();
    $('hIn').style.left = pct(inT) + '%'; $('hOut').style.left = pct(outT) + '%';
    $('hIn').style.visibility = inView(inT) ? 'visible' : 'hidden'; $('hOut').style.visibility = inView(outT) ? 'visible' : 'hidden';
    $('zInfo').textContent = ve > 0 && vE() < D() || vs > 0 ? 'Zoom ' + E.fmtT(vS()).replace(/\.\d+$/, '') + ' - ' + E.fmtT(vE()).replace(/\.\d+$/, '') : 'Whole video';
    $('fill').style.left = pct(inT) + '%'; $('fill').style.width = Math.max(0, pct(outT) - pct(inT)) + '%';
    $('tIn').value = E.fmtT(inT); $('tOut').value = E.fmtT(outT); $('tLen').textContent = E.fmtT(Math.max(0, outT - inT));
    $('dl').textContent = clipMode ? 'Download clip (' + E.fmtT(Math.max(0, outT - inT)).replace(/^00:/, '') + ')' : 'Download full ' + ($('oMode').value === 'audio' ? 'audio' : 'video');
  }
  function setMode(c) { clipMode = c; $('mClip').classList.toggle('on', c); $('mFull').classList.toggle('on', !c); $('trimBox').classList.toggle('hide', !c); if (cur) syncTrim(); }
  $('mFull').onclick = () => setMode(false); $('mClip').onclick = () => setMode(true);
  $('oMode').onchange = () => { $('oQual').disabled = $('oMode').value === 'audio'; syncTrim(); };
  function setIn(t) { inT = clamp(t, 0, Math.max(0, outT - 0.1)); syncTrim(); }
  function setOut(t) { outT = clamp(t, inT + 0.1, D() || t); syncTrim(); }
  $('setIn').onclick = () => setIn(V().currentTime); $('setOut').onclick = () => setOut(V().currentTime);
  $('tIn').onchange = () => { const t = parseT($('tIn').value); isNaN(t) ? syncTrim() : setIn(t); };
  $('tOut').onchange = () => { const t = parseT($('tOut').value); isNaN(t) ? syncTrim() : setOut(t); };
  $('resetTrim').onclick = () => { inT = 0; outT = D(); syncTrim(); };
  function drag(handle, setter) {
    handle.addEventListener('pointerdown', e => {
      e.stopPropagation(); handle.setPointerCapture(e.pointerId);
      const mv = ev => { const t = xToT(ev.clientX); setter(t); if (!isNaN(V().duration)) V().currentTime = t; };
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  drag($('hIn'), setIn); drag($('hOut'), setOut);
  $('track').addEventListener('click', e => { if (!isNaN(V().duration)) V().currentTime = xToT(e.clientX); });

  // ---------- precise navigation ----------
  let scrubbing = false, noFollowUntil = 0;
  function showTime() { const v = V(); $('curT').textContent = E.fmtT(v.currentTime || 0).replace(/^00:/, ''); $('durT').textContent = E.fmtT(D() || 0).replace(/^00:/, ''); }
  function seekTo(t) { const v = V(); if (isNaN(v.duration) && !D()) return; v.currentTime = clamp(t, 0, D() || v.duration || t); showTime(); $('ph').style.left = pct(v.currentTime) + '%'; }
  function seekBy(d) { seekTo((V().currentTime || 0) + d); }
  function centerView(t) { const span = vE() - vS(); vs = clamp(t - span / 2, 0, Math.max(0, D() - span)); ve = vs + span; syncTrim(); $('ph').style.left = pct(V().currentTime) + '%'; }
  function zoomBy(f, focus) {
    noFollowUntil = Date.now() + 8000;
    const d = D(); if (!d) return;
    const a = vS(), b = vE(), span = clamp((b - a) * f, Math.min(5, d), d);
    const c = focus == null ? V().currentTime : focus, frac = b > a ? clamp((c - a) / (b - a), 0, 1) : 0.5;
    vs = clamp(c - frac * span, 0, d - span); ve = vs + span;
    if (span >= d - 1e-6) { vs = 0; ve = 0; }
    syncTrim(); $('ph').style.left = pct(V().currentTime) + '%';
  }
  document.querySelectorAll('#tbar [data-seek]').forEach(b => { b.onclick = () => seekBy(Number(b.getAttribute('data-seek'))); });
  $('zIn').onclick = () => zoomBy(0.25); $('zOut').onclick = () => zoomBy(4); $('zFit').onclick = () => { noFollowUntil = Date.now() + 8000; vs = 0; ve = 0; syncTrim(); $('ph').style.left = pct(V().currentTime) + '%'; };
  $('zSel').onclick = () => { noFollowUntil = Date.now() + 8000; if (outT > inT) { const pad = (outT - inT) * 0.1 + 1; vs = Math.max(0, inT - pad); ve = Math.min(D(), outT + pad); syncTrim(); $('ph').style.left = pct(V().currentTime) + '%'; } };
  $('track').addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.6 : 1 / 0.6, xToT(e.clientX)); }, { passive: false });
  // dragging on the empty track scrubs (fine when zoomed in); a plain click still just seeks
  $('track').addEventListener('pointerdown', e => {
    if (e.target !== $('track') && e.target !== $('fill')) return;
    scrubbing = true; $('track').setPointerCapture(e.pointerId);
    const mv = ev => seekTo(xToT(ev.clientX));
    const up = () => { scrubbing = false; $('track').removeEventListener('pointermove', mv); $('track').removeEventListener('pointerup', up); };
    $('track').addEventListener('pointermove', mv); $('track').addEventListener('pointerup', up);
  });
  $('vid').addEventListener('seeked', showTime); $('vid').addEventListener('durationchange', showTime);
  // ---------- keyboard (YouTube-style shortcuts) ----------
  // vToast: brief centre feedback chip inside .vwrap (#vtoast, owned by index.html); no-op when missing.
  let vToastT = 0;
  function vToast(text) {
    const el = $('vtoast'); if (!el) return;
    const sp = el.querySelector('span'); if (sp) sp.textContent = text;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(vToastT); vToastT = setTimeout(() => el.classList.remove('show'), 700);
  }
  const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  const tc = t => E.fmtT(t).replace(/^00:/, '');
  function stepRate(v, dir) {
    let i = 0; for (let k = 0; k < RATES.length; k++) if (Math.abs(RATES[k] - (v.playbackRate || 1)) < 1e-3) i = k;
    if (!RATES.some(r => Math.abs(r - (v.playbackRate || 1)) < 1e-3)) i = RATES.findIndex(r => r >= (v.playbackRate || 1)) - (dir > 0 ? 1 : 0);
    i = clamp(i + dir, 0, RATES.length - 1); v.playbackRate = RATES[i]; vToast(RATES[i] + 'x');
  }
  function toggleFullscreen() {
    const w = document.querySelector('.vwrap'); if (!w) return;
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      const r = fs ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (w.requestFullscreen || w.webkitRequestFullscreen).call(w);
      if (r && r.catch) r.catch(() => toast('Fullscreen is not available in this panel'));
    } catch (x) { toast('Fullscreen is not available in this panel'); }
  }
  function onKey(e) {
    const tg = (e.target || {}).tagName, k = e.key;
    if (/INPUT|SELECT|TEXTAREA/.test(tg) || e.ctrlKey || e.metaKey || e.altKey) return;
    const open = cur && !$('player').classList.contains('hide');
    let used = true;
    if (k === 'Escape') {
      if (!$('queue').classList.contains('hide')) $('qClose').click();
      else if (!$('settings').classList.contains('hide')) $('sClose').click();
      else if (open) $('back').click();
      else used = false;
    } else if (k === '/') {
      if (open) used = false; else { $('omni').focus(); }
    } else if (!open || cur.isImage) used = false;
    else {
      const v = V();
      switch (k) {
        case 'ArrowLeft': { const d = e.shiftKey ? -1 : -5; seekBy(d); vToast(d + ' s'); break; }
        case 'ArrowRight': { const d = e.shiftKey ? 1 : 5; seekBy(d); vToast('+' + d + ' s'); break; }
        case 'j': case 'J': seekBy(-10); vToast('-10 s'); break;
        case 'l': case 'L': seekBy(10); vToast('+10 s'); break;
        case 'k': case 'K': case ' ': if (v.paused) { v.play(); vToast('Play'); } else { v.pause(); vToast('Pause'); } break;
        case ',': v.pause(); seekBy(-1 / 30); vToast('-1 frame'); break;
        case '.': v.pause(); seekBy(1 / 30); vToast('+1 frame'); break;
        case '<': stepRate(v, -1); break;
        case '>': stepRate(v, 1); break;
        case 'Home': seekTo(0); vToast('Start'); break;
        case 'End': seekTo(D()); vToast('End'); break;
        case 'm': case 'M': v.muted = !v.muted; vToast(v.muted ? 'Muted' : 'Sound on'); break;
        case 'ArrowUp': case 'ArrowDown': {
          const nv = clamp(Math.round((v.volume + (k === 'ArrowUp' ? 0.05 : -0.05)) * 100) / 100, 0, 1);
          v.volume = nv; if (k === 'ArrowUp' || nv === 0) v.muted = nv === 0; vToast('Volume ' + Math.round(nv * 100) + '%'); break;
        }
        case 'f': case 'F': toggleFullscreen(); break;
        case 'i': case 'I': setMode(true); if (e.shiftKey) { seekTo(inT); vToast('At In ' + tc(inT)); } else { setIn(v.currentTime); vToast('In ' + tc(inT)); } break;
        case 'o': case 'O': setMode(true); if (e.shiftKey) { seekTo(outT); vToast('At Out ' + tc(outT)); } else { setOut(v.currentTime); vToast('Out ' + tc(outT)); } break;
        case '+': case '=': zoomBy(0.5); break;
        case '-': case '_': zoomBy(2); break;
        default:
          if (/^[0-9]$/.test(k) && !e.shiftKey) { seekTo(D() * Number(k) / 10); vToast(Number(k) * 10 + '%'); } else used = false;
      }
    }
    if (used) e.preventDefault();
  }
  document.addEventListener('keydown', onKey, true);

  // ---------- download ----------
  // Point the engine at "<project folder>\Siphon Downloads" for whichever project is open right now.
  function refreshProjectDir(next) {
    let done = false;
    const fin = r => { if (done) return; done = true; try { const d = E.setProjectDir(r); E.log('INFO', 'download folder: ' + d); } catch (e) { E.log('WARN', 'project dir: ' + e.message); } next(); };
    try { CS.eval('siphonProjectPath()', fin); } catch (e) { fin(''); }
    setTimeout(() => fin(''), 2500);
  }
  $('dl').onclick = () => refreshProjectDir(doDownload);
  function doDownload() {
    if (!cur) return;
    if (cur.isImage) {
      const ij = { id: ++seq, url: cur.imageUrl, title: cur.title, platform: 'Pinterest', state: 'run', pct: 0, text: 'Downloading image...', file: '' };
      jobs.unshift(ij); renderQueue(); toast('Image download started');
      E.downloadPinImage(cur.imageUrl, cur.title).then(f => {
        ij.state = 'ok'; ij.pct = 100; ij.file = f; ij.text = 'Saved'; upd(ij); toast('Saved: ' + f.split(/[\\/]/).pop(), 3500); if (E.settings.autoImport) importFile(ij);
      }).catch(e => { ij.state = 'err'; ij.text = e.message; upd(ij); toast('Failed: ' + e.message, 5000); });
      return;
    }
    const job = { id: ++seq, url: cur.url, title: cur.title, platform: cur.platform, mode: $('oMode').value, quality: $('oQual').value, state: 'run', pct: 0, text: 'Queued', file: '' };
    if (clipMode) {
      if (!(outT > inT)) return toast('Out must be after In');
      job.start = inT; job.end = outT;
    }
    jobs.unshift(job); startJob(job); renderQueue();
    $('dlBar').classList.remove('hide'); $('dlBar').classList.add('ind'); $('dlText').textContent = 'Started - watch progress in Downloads';
    toast('Download started');
  };
  function startJob(job) {
    job.h = E.download(job, {
      status: s => { job.text = s; upd(job); },
      progress: (p, sp, eta) => { job.pct = p; job.text = Math.round(p) + '% ' + sp + (eta ? ' - ETA ' + eta : ''); upd(job); },
      done: f => { job.state = 'ok'; job.pct = 100; job.file = f; job.text = 'Saved'; upd(job); toast('Saved: ' + f.split(/[\\/]/).pop(), 3500); if (E.settings.autoImport) importFile(job); },
      error: e => { job.state = 'err'; job.text = e; upd(job); toast('Failed: ' + e, 5000); }
    });
  }
  function importFile(job) {
    const p = JSON.stringify(job.file).replace(/[\u0080-\uFFFF]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
    CS.eval('siphonImport(' + p + ',' + (E.settings.addToTimeline ? 'true' : 'false') + ')', r => {
      const ok = String(r).indexOf('OK|') === 0;
      job.text = ok ? 'Saved - ' + r.slice(3) : 'Saved - import failed: ' + String(r).replace(/^ERR\|/, ''); upd(job); E.log(ok ? 'OK' : 'ERR', 'import ' + job.file + ' => ' + r);
      toast(job.text, 3500);
    });
  }
  function upd(job) {
    if (jobs[0] === job) {
      const bar = $('dlBar');
      if (job.state === 'run') {
        bar.classList.remove('hide'); bar.classList.toggle('ind', !job.pct);
        $('dlFill').style.width = job.pct ? job.pct + '%' : '';
      } else { bar.classList.remove('ind'); bar.classList.add('hide'); }
      $('dlText').textContent = job.text;
    }
    renderQueue();
  }
  function renderQueue() {
    const active = jobs.filter(j => j.state === 'run').length;
    $('qCount').textContent = active; $('qCount').classList.toggle('hide', !active);
    if ($('queue').classList.contains('hide')) return;
    $('qList').innerHTML = jobs.length ? '' : '<div class="empty">No downloads yet.</div>';
    jobs.forEach(j => {
      const d = document.createElement('div'); d.className = 'job ' + j.state;
      d.innerHTML = '<div class="jt">' + esc(j.title) + '</div><div class="js">' + esc(j.platform) + (j.start != null ? ' - clip' : '') + ' - ' + esc(j.text) + '</div>' +
        (j.state === 'run' ? '<div class="bar' + (j.pct ? '' : ' ind') + '"><i style="width:' + (j.pct || 0) + '%"></i></div>' : '') + '<div class="jb"></div>';
      const b = d.querySelector('.jb');
      const add = (t, f) => { const x = document.createElement('button'); x.className = 'mini'; x.style.height = '24px'; x.textContent = t; x.onclick = f; b.appendChild(x); };
      if (j.state === 'run') add('Cancel', () => { j.h && j.h.cancel(); });
      if (j.state === 'ok') { add('Import', () => importFile(j)); add('Show in folder', () => E.reveal(j.file)); }
      if (j.state === 'ok' && window.SiphonTranscribe && /\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(j.file || '')) add('Transcribe', () => { $('queue').classList.add('hide'); window.SiphonTranscribe.addFile(j.file); });
      if (j.state === 'err') add('Retry', () => { j.state = 'run'; j.pct = 0; j.text = 'Retrying'; startJob(j); renderQueue(); });
      $('qList').appendChild(d);
    });
  }
  $('btnQueue').onclick = () => { if (!$('queue').classList.contains('hide')) { $('queue').classList.add('hide'); return; } $('settings').classList.add('hide'); $('queue').classList.remove('hide'); renderQueue(); };
  $('qClose').onclick = () => $('queue').classList.add('hide');

  // ---------- settings ----------
  $('btnSettings').onclick = () => {
    if (!$('settings').classList.contains('hide')) { $('settings').classList.add('hide'); return; }
    $('queue').classList.add('hide'); $('settings').classList.remove('hide');
    const s = E.settings;
    $('sOut').value = s.outDir; $('sRecode').checked = s.recode; $('sImport').checked = s.autoImport; $('sTimeline').checked = s.addToTimeline;
  };
  $('sClose').onclick = () => $('settings').classList.add('hide');
  // drag the grab bar to resize a drawer. Height is NOT remembered: every open starts at the default.
  // Release the handle below ~85% of the window (or flick it down fast) to close the drawer.
  function drawerResize(id) {
    const d = $(id), g = d && d.querySelector('.grab'); if (!d || !g) return;
    g.style.cssText += ';cursor:ns-resize;touch-action:none;padding:6px 0;background-clip:content-box;height:4px;box-sizing:content-box;width:36px;margin-top:-6px';
    try { localStorage.removeItem('siphon.drawerH.' + id); } catch (e) {}
    const resetH = () => { d.style.height = ''; d.style.maxHeight = ''; };
    const lim = () => { const p = d.parentElement ? d.parentElement.clientHeight : window.innerHeight; return [60, Math.max(200, p - 8)]; };
    const apply = h => { const l = lim(); h = Math.max(l[0], Math.min(l[1], h)); d.style.maxHeight = h + 'px'; d.style.height = h + 'px'; return h; };
    new MutationObserver(() => { if (d.classList.contains('hide')) resetH(); }).observe(d, { attributes: true, attributeFilter: ['class'] });
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch (x) {}
      const y0 = e.clientY, h0 = d.getBoundingClientRect().height; let last = h0, py = e.clientY, pt = performance.now(), vy = 0;
      const mv = ev => {
        last = apply(h0 + (y0 - ev.clientY));
        const n = performance.now(), dt = n - pt; if (dt > 0) vy = vy * 0.5 + ((ev.clientY - py) / dt) * 0.5; py = ev.clientY; pt = n;
      };
      const up = () => {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        const top = d.getBoundingClientRect().top, win = window.innerHeight;
        if (top > win * 0.85 || vy > 1.2) { d.classList.add('hide'); resetH(); return; }
        if (last < 150) apply(150);
      };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    g.addEventListener('dblclick', resetH);
  }
  drawerResize('settings'); drawerResize('queue');
  // Settings > General: Purge caches (After Effects). Two clicks: arm, then confirm.
  (function () {
    const grp = $('setGeneral') && $('setGeneral').querySelector('.grp:last-of-type'); if (!grp) return;
    const row = document.createElement('div'); row.className = 'chk'; row.style.cursor = 'default';
    const lab = document.createElement('span'); lab.textContent = 'Purge After Effects caches (also clears undo history)';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mini'; btn.id = 'sPurge'; btn.textContent = 'Purge caches';
    let armed = 0;
    btn.onclick = () => {
      if (!armed) { btn.textContent = 'Click again to confirm'; armed = setTimeout(() => { armed = 0; btn.textContent = 'Purge caches'; }, 4000); return; }
      clearTimeout(armed); armed = 0; btn.textContent = 'Purge caches';
      const T = window.SiphonTools;
      if (T && T.api) T.api.run(btn, 'comp.jsx', 'siphonPurge', '');
      else toast('Purge is not available here', 3500);
    };
    row.appendChild(lab); row.appendChild(btn); grp.appendChild(row);
  })();
  $('pickOut').onclick = () => { const p = CS.pickFolder(); if (p) $('sOut').value = p; };
  $('sSave').onclick = () => {
    E.saveSettings({ outDir: $('sOut').value.trim(), recode: $('sRecode').checked, autoImport: $('sImport').checked, addToTimeline: $('sTimeline').checked });
    $('settings').classList.add('hide'); toast('Settings saved');
  };

  E.log('INFO', 'Siphon panel opened in ' + CS.host());
})();
