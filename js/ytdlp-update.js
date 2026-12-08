/* Siphon yt-dlp auto-updater.
   - Keeps its own copy of yt-dlp in <dataDir>/bin (Engine.ytdlpManagedPath); the engine prefers it over PATH.
   - On panel start, if it was last updated more than 4 days ago (or never), it updates silently in the background.
   - When a download/search fails with a yt-dlp-looking error, a small prompt offers "Update", then "Retry".
   State file: <dataDir>/ytdlp-state.json = { lastUpdated, version, lastCheck }. Works on Windows and Mac (no hardcoded paths). */
(function () {
  if (typeof require === 'undefined') return;
  const fs = require('fs'), path = require('path'), https = require('https'), cp = require('child_process');
  const E = window.Engine;
  if (!E || !E.dataDir) return;

  const DAY = 864e5, MAX_AGE = 4 * DAY, RECHECK = 3 * 36e5;
  const STATE_FILE = path.join(E.dataDir, 'ytdlp-state.json');
  const BIN = E.ytdlpManagedPath;
  const ASSET = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
  const BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest';

  let state = {};
  try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {}; } catch (e) {}
  const save = patch => { Object.assign(state, patch); try { fs.mkdirSync(E.dataDir, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); } catch (e) {} };
  const log = (l, m) => { try { E.log(l, 'yt-dlp updater: ' + m); } catch (e) {} };
  const binOk = () => { try { return fs.existsSync(BIN) && fs.statSync(BIN).size > 1e6; } catch (e) { return false; } };

  // ---- network ----
  // newest release tag, read from the redirect of /releases/latest (no API rate limit)
  function latestTag() {
    return new Promise((resolve, reject) => {
      const r = https.request(BASE, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' } }, x => {
        x.resume();
        const m = /\/tag\/([^/?#]+)/.exec(x.headers.location || '');
        m ? resolve(decodeURIComponent(m[1])) : reject(new Error('Cannot read latest release'));
      });
      r.setTimeout(15000, () => r.destroy(new Error('GitHub timed out')));
      r.on('error', reject); r.end();
    });
  }
  function fetchFile(url, dest, onPct, hops) {
    return new Promise((resolve, reject) => {
      const r = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, x => {
        if (x.statusCode >= 300 && x.statusCode < 400 && x.headers.location && (hops || 0) < 6) { x.resume(); return resolve(fetchFile(new URL(x.headers.location, url).href, dest, onPct, (hops || 0) + 1)); }
        if (x.statusCode !== 200) { x.resume(); return reject(new Error('Download failed (HTTP ' + x.statusCode + ')')); }
        const total = Number(x.headers['content-length']) || 0; let got = 0;
        const f = fs.createWriteStream(dest);
        x.on('data', d => { got += d.length; if (total && onPct) onPct(Math.min(99, got / total * 100)); });
        x.on('error', reject); f.on('error', reject);
        x.pipe(f); f.on('finish', () => f.close(() => resolve(dest)));
      });
      r.setTimeout(30000, () => r.destroy(new Error('Download timed out')));
      r.on('error', reject);
    });
  }
  const versionOf = bin => new Promise(res => cp.execFile(bin, ['--version'], { windowsHide: true, timeout: 30000 }, (e, so) => res(e ? null : String(so).trim().split('\n')[0])));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---- the update itself ----
  let inflight = null;
  // opts: { force: download even when the installed version is already the newest, onPct }
  function update(opts) {
    opts = opts || {};
    if (inflight) return inflight;
    inflight = (async () => {
      save({ lastCheck: Date.now() });
      const tag = await latestTag();
      if (!opts.force && binOk() && state.version && state.version === tag) { save({ lastUpdated: Date.now() }); log('INFO', 'already on ' + tag); return { version: tag, changed: false }; }
      fs.mkdirSync(path.dirname(BIN), { recursive: true });
      const tmp = BIN + '.new';
      try { fs.unlinkSync(tmp); } catch (e) {}
      await fetchFile(BASE + '/download/' + ASSET, tmp, opts.onPct);
      if (process.platform !== 'win32') { try { fs.chmodSync(tmp, 493); } catch (e) {} }
      const v = await versionOf(tmp);
      if (!v) { try { fs.unlinkSync(tmp); } catch (e) {} throw new Error('The downloaded file does not run'); }
      let lastErr;
      for (let i = 0; i < 6; i++) {            // Windows refuses to replace an .exe that is running; wait for it
        try { fs.renameSync(tmp, BIN); lastErr = null; break; } catch (e) { lastErr = e; await sleep(1500); }
      }
      if (lastErr) { try { fs.unlinkSync(tmp); } catch (e) {} throw new Error('Could not replace yt-dlp (' + lastErr.message + ')'); }
      save({ lastUpdated: Date.now(), version: v });
      log('INFO', 'installed ' + v);
      return { version: v, changed: true };
    })().finally(() => { inflight = null; });
    return inflight;
  }

  // ---- background schedule: silent, never blocks, retries at most every few hours ----
  function autoCheck() {
    const now = Date.now();
    const stale = !state.lastUpdated || !binOk() || now - state.lastUpdated > MAX_AGE;
    if (!stale || (state.lastCheck && now - state.lastCheck < RECHECK)) return;
    update().catch(e => log('WARN', 'auto update failed: ' + e.message));
  }
  setTimeout(autoCheck, 6000);
  setInterval(autoCheck, 6 * 36e5);

  // ---- prompt when yt-dlp looks broken ----
  const BROKEN = /unable to extract|http error (403|410)|\bhttp 40[13]\b|sign in to confirm|please update|update yt-dlp|yt-dlp -u|ERROR:\s*\[[\w:+-]+\]|nsig|requested format is not available|cannot start yt-dlp|ENOENT|no video formats|unsupported url|unable to download (video|json|webpage) data: http error/i;
  const NOT_BROKEN = /private video|video unavailable|members-only|has been removed|copyright|cancelled|age-restricted|geo.?restrict|not available in your country|live event will begin/i;
  const seen = {};                 // message -> time shown, so the same failure prompts once
  let ui = null;

  function css() {
    if (document.getElementById('ytu-css')) return;
    const s = document.createElement('style'); s.id = 'ytu-css';
    s.textContent = '#ytu{position:fixed;left:10px;right:10px;bottom:10px;z-index:99999;background:#1f2330;color:#eef0f6;border:1px solid #3a4157;border-radius:10px;padding:12px 14px;font:13px/1.4 system-ui,Segoe UI,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.5);display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}' +
      '#ytu .t{flex:1 1 220px;min-width:0}#ytu .t b{display:block;font-size:13px}#ytu .t span{opacity:.75;font-size:12px}' +
      '#ytu .bar{flex:1 1 100%;height:4px;border-radius:2px;background:#333a50;overflow:hidden}#ytu .bar i{display:block;height:100%;width:0;background:#6ea8ff;transition:width .2s}' +
      '#ytu button{font:inherit;font-weight:600;border:0;border-radius:7px;padding:7px 14px;cursor:pointer;background:#2b3146;color:#eef0f6}#ytu button.p{background:#4d8dff;color:#fff}#ytu button:hover{filter:brightness(1.15)}';
    document.head.appendChild(s);
  }
  function close() { if (ui) { ui.remove(); ui = null; } }
  function show(title, sub, buttons, pct) {
    css();
    if (!ui) { ui = document.createElement('div'); ui.id = 'ytu'; document.body.appendChild(ui); }
    ui.innerHTML = '';
    const t = document.createElement('div'); t.className = 't';
    const b = document.createElement('b'); b.textContent = title; t.appendChild(b);
    if (sub) { const sp = document.createElement('span'); sp.textContent = sub; t.appendChild(sp); }
    ui.appendChild(t);
    (buttons || []).forEach(x => { const el = document.createElement('button'); el.textContent = x.label; if (x.primary) el.className = 'p'; el.onclick = x.fn; ui.appendChild(el); });
    if (pct != null) { const bar = document.createElement('div'); bar.className = 'bar'; bar.innerHTML = '<i></i>'; bar.firstChild.style.width = pct + '%'; ui.appendChild(bar); }
  }

  function runUpdate(retry) {
    show('Updating the downloader...', 'This takes a few seconds.', [], 0);
    update({ force: true, onPct: p => { const i = ui && ui.querySelector('.bar i'); if (i) i.style.width = p + '%'; } }).then(r => {
      try { window.dispatchEvent(new CustomEvent('siphon:ytdlp-updated', { detail: r })); } catch (e) {}
      const btns = [];
      if (retry) btns.push({ label: 'Retry', primary: true, fn: () => { close(); try { retry(); } catch (e) {} } });
      btns.push({ label: retry ? 'Close' : 'OK', primary: !retry, fn: close });
      show('Downloader updated', (r.version ? 'Version ' + r.version + '. ' : '') + (retry ? 'Retry the failed item.' : 'Try again.'), btns);
    }).catch(e => {
      show('Update failed', e.message, [{ label: 'Try again', primary: true, fn: () => runUpdate(retry) }, { label: 'Close', fn: close }]);
    });
  }

  function onError(msg, retry) {
    try {
      msg = String(msg || '');
      if (!msg || NOT_BROKEN.test(msg) || !BROKEN.test(msg)) return;
      if (inflight || ui) return;                                   // already updating, or a prompt is showing
      if (state.lastUpdated && Date.now() - state.lastUpdated < 30 * 6e4) return;   // just updated: the error is not about an old yt-dlp
      const key = msg.slice(0, 120), now = Date.now();
      if (seen[key] && now - seen[key] < 10 * 6e4) return;           // once per failure
      seen[key] = now;
      show('Downloads stopped working', 'Update the downloader?', [{ label: 'Update', primary: true, fn: () => runUpdate(retry) }, { label: 'Not now', fn: close }]);
    } catch (e) {}
  }

  window.SiphonYtdlp = { onError, update, state: () => Object.assign({}, state) };
})();
