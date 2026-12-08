/* Siphon engine - Node side (yt-dlp + ffmpeg wrapper). Works inside CEP and in plain node for testing. */
(function () {
  const cp = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), https = require('https'), http = require('http');

  const P = (typeof window !== 'undefined' && window.SiphonPlatform) || null;   /* js/platform.js */
  const DATA = P ? P.dataDir() : path.join(process.env.APPDATA || os.homedir(), 'Siphon');
  const SETTINGS_FILE = path.join(DATA, 'settings.json');
  const LOG_FILE = path.join(DATA, 'siphon.log');
  const defaults = {
    ytdlp: P ? P.bin('yt-dlp') : 'yt-dlp', ffmpeg: '', outDir: path.join(os.homedir(), 'Videos', 'Siphon'),
    quality: '1080', recode: false, cookiesBrowser: '', cookiesFile: '',
    autoImport: true, addToTimeline: true,
    projectDirs: { 'sam altman metromediahouse': 'C:\\Users\\Yug\\Videos\\sam altman metro media house recreate' }
  };
  let S = Object.assign({}, defaults);
  try { fs.mkdirSync(DATA, { recursive: true }); S = Object.assign(S, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); } catch (e) {}

  if (S.settingsVer !== 2) { S.addToTimeline = true; S.autoImport = true; S.settingsVer = 2; try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(S, null, 2)); } catch (e) {} }
  const pad = n => String(n).padStart(2, '0');
  const stamp = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };

  function log(level, msg) {
    try { fs.appendFileSync(LOG_FILE, '[' + stamp() + '] ' + level + ' ' + msg + '\n'); } catch (e) {}
  }
  function saveSettings(patch) {
    S = Object.assign(S, patch);
    try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(S, null, 2)); } catch (e) {}
    return S;
  }

  // Downloads go to "<project folder>\Siphon Downloads" for the open project; the global outDir is only the fallback (unsaved project).
  // projectDirs maps a project file name (without extension, lowercase) to its folder, so the Premiere and After Effects projects
  // that share a name also share one folder. It is learned automatically the first time a project is seen.
  let outOverride = '';
  const OUT = () => outOverride || S.outDir;
  function setProjectDir(projectPath) {
    const p = String(projectPath || '').trim();
    if (!p || /^(undefined|null|EvalScript error\.?)$/i.test(p)) { outOverride = ''; return OUT(); }
    const name = path.basename(p, path.extname(p)).toLowerCase();
    const map = Object.assign({}, S.projectDirs || {});
    if (!map[name]) { map[name] = path.dirname(p); saveSettings({ projectDirs: map }); log('INFO', 'learned project folder: ' + name + ' => ' + map[name]); }
    outOverride = path.join(map[name], 'Siphon Downloads');
    return outOverride;
  }

  function baseArgs() {
    const a = ['--no-warnings', '--js-runtimes', 'node'];
    if (S.ffmpeg) a.push('--ffmpeg-location', S.ffmpeg);
    if (S.cookiesFile) a.push('--cookies', S.cookiesFile);
    else if (S.cookiesBrowser) a.push('--cookies-from-browser', S.cookiesBrowser);
    return a;
  }
  const env = () => P ? P.env({ PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }) : Object.assign({}, process.env, { PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' });

  // yt-dlp binary: the copy kept up to date by js/ytdlp-update.js (DATA/bin) wins; otherwise whatever "yt-dlp" is on PATH.
  const YT_BIN = path.join(DATA, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  const BIN = () => { try { if (fs.existsSync(YT_BIN) && fs.statSync(YT_BIN).size > 1e6) return YT_BIN; } catch (e) {} return S.ytdlp || 'yt-dlp'; };
  // Tells the yt-dlp updater about a failure so it can offer an update (it decides whether the message looks like yt-dlp broke).
  const ytFail = (msg, retry) => { try { if (typeof window !== 'undefined' && window.SiphonYtdlp) window.SiphonYtdlp.onError(String(msg || ''), retry); } catch (e) {} };

  function run(args, onOut) {
    return new Promise((resolve, reject) => {
      log('CMD', BIN() + ' ' + args.join(' '));
      const p = cp.spawn(BIN(), args, { windowsHide: true, env: env() });
      let out = '', err = '';
      p.stdout.on('data', d => { out += d; if (onOut) try { onOut(String(d)); } catch (e) {} });
      p.stderr.on('data', d => err += d);
      p.on('error', e => { const m = 'Cannot start yt-dlp (' + e.message + ')'; ytFail(m); reject(new Error(m)); });
      p.on('close', c => {
        if (c === 0) resolve(out);
        else { const m = (err.trim().split('\n').filter(Boolean).pop() || 'yt-dlp exit ' + c); log('ERR', m); ytFail(m); reject(new Error(m)); }
      });
    });
  }

  function platformOf(url) {
    if (/youtu\.?be/i.test(url)) return 'YouTube';
    if (/instagram\.com/i.test(url)) return 'Instagram';
    if (/pinterest\.|pin\.it/i.test(url)) return 'Pinterest';
    return 'Web';
  }

  async function search(q, n) {
    const out = await run(baseArgs().concat(['ytsearch' + (n || 24) + ':' + q, '--flat-playlist', '--dump-json']));
    return out.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).map(j => ({
      id: j.id, url: j.url || ('https://www.youtube.com/watch?v=' + j.id), title: j.title,
      duration: j.duration || 0, channel: j.channel || j.uploader || '', views: j.view_count || 0,
      thumb: (j.thumbnails && j.thumbnails.length ? j.thumbnails[j.thumbnails.length - 1].url : 'https://i.ytimg.com/vi/' + j.id + '/mqdefault.jpg')
    }));
  }

  async function info(url) {
    const isYT = platformOf(url) === 'YouTube';
    const out = await run(baseArgs().concat(isYT ? ['-J', '--no-playlist', url] : ['-J', '--playlist-items', '1', url]));
    let j = JSON.parse(out);
    if (j._type === 'playlist' && j.entries && j.entries.length) j = Object.assign({}, j.entries[0], { webpage_url: url });
    return {
      id: j.id, url: j.webpage_url || url, title: j.title || j.id, duration: j.duration || 0,
      channel: j.channel || j.uploader || '', thumb: j.thumbnail || '', platform: platformOf(url)
    };
  }

  // Preview streaming. YouTube's stream links (especially the TV / iOS client ones) only work with a recent Chrome User-Agent
  // and answer 403 to the panel's old built-in browser, so a direct link often cannot be played. Instead the preview goes
  // through a tiny local proxy: it fetches the stream with the headers yt-dlp reports and passes Range requests through
  // (so seeking works). Nothing is saved to disk.
  // Page that hosts YouTube's own IFrame Player. It is served from http://127.0.0.1 because YouTube refuses embeds from file:// pages
  // (error 153). It reports time / state / errors to the panel with postMessage and obeys seek / play / pause commands.
  const YT_PAGE = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden}#c{position:absolute;left:0;top:0;right:0;bottom:0;background:transparent;cursor:pointer}</style></head><body><div id="p"></div><div id="c" tabindex="-1"></div><script>' +
    'var P,ready=false,id=(location.search.match(/[?&]v=([\\w-]{11})/)||[])[1],par=window.parent;' +
    'function post(o){try{par.postMessage(o,"*")}catch(e){}}' +
    'var t=document.createElement("script");t.src="https://www.youtube.com/iframe_api";t.onerror=function(){post({siphon:1,type:"error",code:"script"})};document.head.appendChild(t);' +
    'window.onYouTubeIframeAPIReady=function(){P=new YT.Player("p",{videoId:id,width:"100%",height:"100%",playerVars:{playsinline:1,rel:0,origin:location.origin,enablejsapi:1,controls:0,disablekb:1},events:{' +
    'onReady:function(){ready=true;post({siphon:1,type:"ready",d:P.getDuration()||0})},' +
    'onError:function(e){post({siphon:1,type:"error",code:e.data})}}});};' +
    'setInterval(function(){if(!ready)return;try{post({siphon:1,type:"time",t:P.getCurrentTime()||0,d:P.getDuration()||0,s:P.getPlayerState()})}catch(e){}},200);' +
    'window.addEventListener("message",function(e){var m=e.data;if(!ready||!m||!m.siphon)return;try{' +
    'if(m.cmd==="seek")P.seekTo(m.t,true);else if(m.cmd==="play")P.playVideo();else if(m.cmd==="pause")P.pauseVideo();else if(m.cmd==="mute")P.mute();else if(m.cmd==="unmute")P.unMute();else if(m.cmd==="volume")P.setVolume(m.v);else if(m.cmd==="rate")P.setPlaybackRate(m.r);}catch(x){}});' +
    // keys typed on this page, and clicks on the transparent cover, go to the panel so its single key handler stays in charge
    'function fwd(k,s){post({siphon:1,type:"key",key:k,shiftKey:!!s});try{par.focus()}catch(e){}}' +
    'document.addEventListener("keydown",function(e){if(e.ctrlKey||e.metaKey||e.altKey)return;e.preventDefault();fwd(e.key,e.shiftKey)},true);' +
    'document.getElementById("c").addEventListener("click",function(){fwd(" ",false)});' +
    '</script></body></html>';
  async function ytPlayerUrl(id) { const port = await ensureProxy(); return 'http://127.0.0.1:' + port + '/yt.html?v=' + id; }
  const PROXY_ROUTES = {};
  let proxyPort = 0, proxyStarting = null;
  function ensureProxy() {
    if (proxyPort) return Promise.resolve(proxyPort);
    if (proxyStarting) return proxyStarting;
    proxyStarting = new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        if (/^\/yt\.html/.test(req.url || '')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(YT_PAGE); }
        const m = /^\/s\/([0-9a-f]+)/.exec(req.url || '');
        const route = m && PROXY_ROUTES[m[1]];
        if (!route) { res.writeHead(404); return res.end(); }
        let t; try { t = new URL(route.url); } catch (e) { res.writeHead(500); return res.end(); }
        const headers = Object.assign({}, route.headers);
        if (req.headers.range) headers.Range = req.headers.range;
        const up = https.request({ hostname: t.hostname, port: t.port || 443, path: t.pathname + t.search, method: 'GET', headers: headers }, r => {
          const h = { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': r.headers['accept-ranges'] || 'bytes' };
          ['content-type', 'content-length', 'content-range'].forEach(k => { if (r.headers[k]) h[k] = r.headers[k]; });
          res.writeHead(r.statusCode, h);
          r.pipe(res);
        });
        up.on('error', e => { log('WARN', 'preview proxy: ' + e.message); try { res.writeHead(502); } catch (x) {} res.end(); });
        res.on('close', () => { try { up.destroy(); } catch (x) {} });
        up.end();
      });
      srv.on('error', e => { proxyStarting = null; reject(e); });
      srv.listen(0, '127.0.0.1', () => { proxyPort = srv.address().port; log('INFO', 'preview proxy on port ' + proxyPort); resolve(proxyPort); });
    });
    return proxyStarting;
  }

  // Asks the stream server for the first byte; true if it answers 2xx. Used to skip links that would give a 403.
  function probeStream(u, headers) {
    return new Promise(resolve => {
      let t; try { t = new URL(u); } catch (e) { return resolve(false); }
      const r = https.request({ hostname: t.hostname, port: t.port || 443, path: t.pathname + t.search, method: 'GET', headers: Object.assign({ Range: 'bytes=0-1' }, headers) }, x => { x.resume(); resolve(x.statusCode >= 200 && x.statusCode < 300); x.destroy(); });
      r.setTimeout(10000, () => { resolve(false); r.destroy(); });
      r.on('error', () => resolve(false));
      r.end();
    });
  }

  async function streamUrl(url) {
    // YouTube: the default player client often hands out links that answer 403 (seen with long podcasts), while android_vr
    // and tv_simply links work. Try those first, then the default; only a link that really answers is used.
    const attempts = platformOf(url) === 'YouTube' ? ['android_vr', 'tv_simply', ''] : [''];
    for (const client of attempts) {
      try {
        const extra = client ? ['--extractor-args', 'youtube:player_client=' + client] : [];
        const out = await run(baseArgs().concat(extra, ['-j', '--no-playlist', '-f', 'b[ext=mp4][height<=720]/b[height<=720]/b', url]));
        const j = JSON.parse(out.split('\n').filter(Boolean)[0]);
        if (!j.url || j.requested_formats || /m3u8|dash|f4m/i.test(j.protocol || '')) { log('WARN', 'preview (' + (client || 'default') + '): no single direct stream (protocol ' + (j.protocol || '?') + ')'); continue; }
        const hd = j.http_headers || {};
        const headers = { 'User-Agent': hd['User-Agent'] || hd['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' };
        if (hd.Cookie) headers.Cookie = hd.Cookie;
        if (hd.Referer) headers.Referer = hd.Referer;
        if (!(await probeStream(j.url, headers))) { log('WARN', 'preview (' + (client || 'default') + '): stream link refused, trying next'); continue; }
        const token = require('crypto').randomBytes(8).toString('hex');
        PROXY_ROUTES[token] = { url: j.url, headers: headers };
        const keys = Object.keys(PROXY_ROUTES); if (keys.length > 30) delete PROXY_ROUTES[keys[0]];
        const port = await ensureProxy();
        return 'http://127.0.0.1:' + port + '/s/' + token;
      } catch (e) { log('WARN', 'preview (' + (client || 'default') + ') failed: ' + e.message); }
    }
    return null;
  }

  function fmtT(s) {
    s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = (s % 60).toFixed(2).padStart(5, '0');
    return pad(h) + ':' + pad(m) + ':' + sec;
  }

  function fetchText(url, hops) {
    return new Promise((resolve, reject) => {
      https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, r => {
        if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && (hops || 0) < 5) return resolve(fetchText(new URL(r.headers.location, url).href, (hops || 0) + 1));
        let b = ''; r.on('data', d => b += d); r.on('end', () => resolve(b));
      }).on('error', reject);
    });
  }
  function fetchFile(url, dest) {
    return new Promise((resolve, reject) => {
      https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, r => {
        if (r.statusCode !== 200) return reject(new Error('HTTP ' + r.statusCode));
        const f = fs.createWriteStream(dest); r.pipe(f); f.on('finish', () => f.close(() => resolve(dest)));
      }).on('error', reject);
    });
  }
  async function pinterestImage(url) {
    const html = await fetchText(url);
    const m = html.match(/property="og:image"\s+content="([^"]+)"/i) || html.match(/content="([^"]+)"\s+property="og:image"/i);
    if (!m) throw new Error('No image or video found on that pin');
    const img = m[1].replace(/\/\d+x\//, '/originals/');
    fs.mkdirSync(OUT(), { recursive: true });
    const dest = path.join(OUT(), 'pin_' + Date.now() + path.extname(new URL(img).pathname || '.jpg'));
    await fetchFile(img, dest);
    return dest;
  }

  // ---- Pinterest search (Pinterest's own web search service; unofficial, so errors are handled softly) ----
  const pinCache = {};
  let pinLast = 0;
  function pinGetJson(url) {
    return new Promise((resolve, reject) => {
      const req = https.get(url, { headers: {
        'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json, text/javascript, */*, q=0.01', 'Accept-Encoding': 'identity',
        'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active', 'X-Pinterest-PWS-Handler': 'www/search/[scope].js'
      } }, r => {
        let b = ''; r.setEncoding('utf8'); r.on('data', d => b += d);
        r.on('end', () => {
          if (r.statusCode === 429) return reject(Object.assign(new Error('Pinterest says too many requests. Wait a minute and try again.'), { code: 'RATE' }));
          if (r.statusCode !== 200) return reject(new Error('Pinterest search returned HTTP ' + r.statusCode));
          try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('Pinterest search answered in an unexpected format')); }
        });
      });
      req.setTimeout(15000, () => req.destroy(new Error('Pinterest search timed out')));
      req.on('error', reject);
    });
  }
  // returns { items:[{platform,id,title,channel,thumb,thumbRatio,isVideo,duration,url,previewUrl,imageUrl}], bookmark }
  async function searchPinterest(q, bookmark, videosOnly) {
    const key = q + '|' + (videosOnly ? 'v' : 'a') + '|' + (bookmark || '');
    if (pinCache[key]) return pinCache[key];
    const wait = 700 - (Date.now() - pinLast); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    pinLast = Date.now();
    const srcUrl = '/search/pins/?q=' + encodeURIComponent(q) + '&rs=typed';
    const opts = { appliedProductFilters: '---', auto_correction_disabled: false, query: q, redux_normalize_feed: true, rs: 'typed', scope: videosOnly ? 'videos' : 'pins', source_url: srcUrl };
    if (bookmark) opts.bookmarks = [bookmark];
    const url = 'https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=' + encodeURIComponent(srcUrl) + '&data=' + encodeURIComponent(JSON.stringify({ options: opts, context: {} })) + '&_=' + Date.now();
    log('PIN', 'search "' + q + '" ' + (videosOnly ? 'videos' : 'all') + (bookmark ? ' (next page)' : ''));
    let j;
    try { j = await pinGetJson(url); }
    catch (e) { log('ERR', 'pinterest search failed: ' + e.message); throw e; }
    const rr = j.resource_response || {}, res = (rr.data && rr.data.results) || [];
    const items = [];
    res.forEach(p => {
      if (!p || p.type !== 'pin' || p.is_promoted) return;
      const im = p.images || {}, t = im['474x'] || im['236x'] || im['736x'] || im.orig;
      if (!t) return;
      let hls = '', dur = 0;
      const vl = p.videos && p.videos.video_list;
      if (vl) { const v = vl.V_HLSV4 || vl.V_HLSV3_MOBILE || vl.V_HLSV3_WEB || vl[Object.keys(vl)[0]]; if (v) { hls = v.url; dur = (v.duration || 0) / 1000; } }
      const owner = p.pinner || {};
      items.push({
        platform: 'Pinterest', id: p.id, title: (p.grid_title || p.title || p.seo_alt_text || 'Pinterest pin').trim(),
        channel: owner.full_name || owner.username || '', thumb: t.url, thumbRatio: t.width && t.height ? t.height / t.width : 1.33,
        isVideo: !!hls, duration: dur, url: hls, previewUrl: hls, imageUrl: (im.orig || t).url
      });
    });
    const next = rr.bookmark && rr.bookmark !== '-end-' ? rr.bookmark : '';
    const out = { items, bookmark: next };
    pinCache[key] = out;
    log('PIN', 'got ' + items.length + ' pins' + (next ? ', more available' : ', end of results'));
    return out;
  }
  async function downloadPinImage(imageUrl, title) {
    fs.mkdirSync(OUT(), { recursive: true });
    const dest = path.join(OUT(), 'pin_' + Date.now() + (path.extname(new URL(imageUrl).pathname) || '.jpg'));
    await fetchFile(imageUrl, dest);
    const rec = '- OK ' + stamp() + ' | Pinterest | image "' + String(title || '').replace(/[^\x20-\x7E]+/g, '') + '" | `' + dest + '`';
    log('OK', rec);
    return dest;
  }

  // Pinterest video pins are HLS streams, which the panel's video element cannot play directly.
  // Pins are short, so fetch a 720p-or-lower MP4 copy into a cache folder and preview that.
  const PREVIEW_DIR = path.join(DATA, 'preview');
  async function previewFile(hlsUrl) {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const key = (hlsUrl.match(/([0-9a-f]{32})\.m3u8/) || [])[1] || String(Date.now());
    const out = path.join(PREVIEW_DIR, key + '.mp4');
    if (fs.existsSync(out) && fs.statSync(out).size > 1000) return out;
    await run(baseArgs().concat(['--no-playlist', '-f', 'bv*[height<=720]+ba/b[height<=720]/b', '--merge-output-format', 'mp4', '-o', path.join(PREVIEW_DIR, key + '.%(ext)s'), hlsUrl]));
    if (!fs.existsSync(out)) throw new Error('Preview file was not created');
    return out;
  }

  // YouTube preview. Direct YouTube stream links only allow a short jump into the file before answering 403 (seeking inside a
  // long podcast fails), so the panel previews a small cached low-resolution copy instead: fully seekable, same times as the
  // original. Old cache files are removed after 3 days.
  const ytPending = {};
  function ytKey(url) {
    return (String(url).match(/[?&]v=([\w-]{11})/) || String(url).match(/youtu\.be\/([\w-]{11})/) || String(url).match(/shorts\/([\w-]{11})/) || [])[1]
      || require('crypto').createHash('md5').update(String(url)).digest('hex').slice(0, 16);
  }
  function previewYT(url, onPct) {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const key = 'yt_' + ytKey(url);
    const find = () => fs.readdirSync(PREVIEW_DIR).filter(f => f.indexOf(key + '.') === 0 && !/\.(part|ytdl|temp)/i.test(f) && !/\.f\d+\./.test(f)).map(f => path.join(PREVIEW_DIR, f)).filter(f => fs.statSync(f).size > 1000)[0];
    const have = find(); if (have) return Promise.resolve(have);
    if (ytPending[key]) return ytPending[key];
    const prog = d => { const m = /SIPHONP\|\s*([\d.]+)%/g; let x, last; while ((x = m.exec(d))) last = x[1]; if (last && onPct) onPct(Number(last)); };
    ytPending[key] = (async () => {
      try {
        await run(baseArgs().concat(['--no-playlist', '-N', '4', '--newline', '--progress-template', 'download:SIPHONP|%(progress._percent_str)s',
          '-f', 'bv*[height<=240][vcodec^=avc1]+wa[acodec^=mp4a]/bv*[height<=360][vcodec^=avc1]+wa[acodec^=mp4a]/b[height<=360]/b[height<=480]/b',
          '--merge-output-format', 'mp4', '-o', path.join(PREVIEW_DIR, key + '.%(ext)s'), url]), prog);
        const f = find(); if (!f) throw new Error('Preview file was not created');
        return f;
      } finally { delete ytPending[key]; }
    })();
    return ytPending[key];
  }
  try {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    fs.readdirSync(PREVIEW_DIR).forEach(f => { const p = path.join(PREVIEW_DIR, f); try { if (/^yt_/.test(f) && Date.now() - fs.statSync(p).mtimeMs > 3 * 864e5) fs.unlinkSync(p); } catch (e) {} });
  } catch (e) {}

  // job: {url,title,platform,start,end,mode:'video'|'audio',quality}  cb: {progress(p),status(s),done(file),error(e)}
  // yt-dlp prints the saved path through the Windows console, which can drop or mangle non-ASCII characters.
  // So find the real file on disk, then give it a plain-ASCII name that Adobe's scripting always accepts.
  function finalizeFile(printed, since) {
    let real = '';
    try { if (printed && fs.existsSync(printed)) real = printed; } catch (e) {}
    if (!real) {
      try {
        const c = fs.readdirSync(OUT())
          .filter(n => !/\.(part|ytdl|temp|tmp)$/i.test(n) && !/\.f\d+\./.test(n))
          .map(n => ({ n, t: fs.statSync(path.join(OUT(), n)).mtimeMs }))
          .filter(x => x.t >= since).sort((a, b) => b.t - a.t);
        if (c.length) real = path.join(OUT(), c[0].n);
      } catch (e) {}
    }
    if (!real) return '';
    const dir = path.dirname(real), ext = path.extname(real);
    let base = path.basename(real, ext).replace(/[^\x20-\x7E]+/g, '').replace(/\s{2,}/g, ' ').replace(/\s+\]/g, ']').trim();
    if (!base) base = 'siphon-clip';
    let out = path.join(dir, base + ext), n = 1;
    if (out === real) return real;
    while (fs.existsSync(out)) out = path.join(dir, base + ' (' + (++n) + ')' + ext);
    try { fs.renameSync(real, out); log('INFO', 'renamed to ASCII: ' + out); return out; }
    catch (err) { log('WARN', 'rename failed: ' + err.message); return real; }
  }
  function download(job, cb) {
    fs.mkdirSync(OUT(), { recursive: true });
    const q = job.quality || S.quality;
    const trimmed = job.start != null && job.end != null;
    const suffix = trimmed ? ' [' + fmtT(job.start).replace(/:/g, '-').replace(/\.\d+$/, '') + '_' + fmtT(job.end).replace(/:/g, '-').replace(/\.\d+$/, '') + ']' : '';
    const args = baseArgs().concat(['--no-playlist', '--newline', '--windows-filenames', '--no-mtime',
      '--replace-in-metadata', 'title', '[^\\x20-\\x7E]+', '', '--replace-in-metadata', 'title', '\\s+$', '',
      '-o', path.join(OUT(), '%(title).80s [%(id)s]' + suffix + '.%(ext)s'),
      '--progress-template', 'download:SIPHON|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress._speed_str)s|%(progress._eta_str)s',
      '--print', 'after_move:SIPHONFILE|%(filepath)s']);
    if (job.mode === 'audio') {
      args.push('-x', '--audio-format', 'wav');
    } else {
      args.push('-f', 'bv*[vcodec^=avc1][height<=' + q + ']+ba[acodec^=mp4a]/bv*[height<=' + q + ']+ba/b[height<=' + q + ']/b', '--merge-output-format', 'mp4');
      if (S.recode || Number(q) > 1080) args.push('--recode-video', 'mp4');
    }
    if (trimmed) args.push('--download-sections', '*' + fmtT(job.start) + '-' + fmtT(job.end), '--force-keyframes-at-cuts');
    args.push(job.url);

    log('CMD', BIN() + ' ' + args.join(' '));
    cb.status && cb.status('Starting...');
    const p = cp.spawn(BIN(), args, { windowsHide: true, env: env() });
    let file = '', lastErr = '', cancelled = false;
    const startedAt = Date.now() - 3000;
    const onLine = l => {
      l = l.trim(); if (!l) return;
      if (l.indexOf('SIPHONFILE|') === 0) { file = l.slice(11); return; }
      if (l.indexOf('SIPHON|') === 0) {
        const f = l.split('|'), done = Number(f[1]), tot = Number(f[2]) || Number(f[3]);
        if (tot) cb.progress && cb.progress(Math.min(99, done / tot * 100), (f[4] || '').trim(), (f[5] || '').trim());
        return;
      }
      if (/^\[(Merger|ExtractAudio|VideoConvertor|ffmpeg)/.test(l)) cb.status && cb.status('Processing...');
      else if (/^\[download\] Destination/.test(l)) cb.status && cb.status('Downloading...');
      if (/ERROR/i.test(l)) lastErr = l;
    };
    let buf = '';
    p.stdout.on('data', d => { buf += d; const parts = buf.split(/\r?\n/); buf = parts.pop(); parts.forEach(onLine); });
    p.stderr.on('data', d => String(d).split(/\r?\n/).forEach(onLine));
    p.on('error', e => { const m = 'Cannot start yt-dlp: ' + e.message; ytFail(m, () => download(job, cb)); cb.error && cb.error(m); });
    p.on('close', async code => {
      if (cancelled) return cb.error && cb.error('Cancelled');
      if (code === 0 && (file = finalizeFile(file, startedAt))) {
        const rec = '- OK ' + stamp() + ' | ' + job.platform + ' | "' + (job.title || '') + '" | ' + (trimmed ? fmtT(job.start) + ' -> ' + fmtT(job.end) : 'full') + ' | ' + (job.mode === 'audio' ? 'WAV' : q + 'p MP4') + ' | `' + file + '`';
        log('OK', rec); return cb.done && cb.done(file);
      }
      // Pinterest image fallback
      if (job.platform === 'Pinterest' && /no video|unsupported|no video formats/i.test(lastErr + '')) {
        try { cb.status && cb.status('Fetching image...'); const f = await pinterestImage(job.url);
          const rec = '- OK ' + stamp() + ' | Pinterest | image | `' + f + '`'; log('OK', rec); return cb.done && cb.done(f);
        } catch (e) { lastErr = e.message; }
      }
      const msg = lastErr || ('yt-dlp exited with code ' + code);
      const rec = '- FAIL ' + stamp() + ' | ' + job.platform + ' | "' + (job.title || job.url) + '" | ' + msg;
      log('ERR', rec); ytFail(msg, () => download(job, cb)); cb.error && cb.error(msg);
    });
    return { cancel() { cancelled = true; try { if (P && !P.isWin) P.killTree(p.pid); else cp.exec('taskkill /pid ' + p.pid + ' /T /F'); } catch (e) {} } };
  }

  function version(bin, flag) {
    return new Promise(res => { cp.execFile(P ? P.bin(bin) : bin, [flag || '--version'], { windowsHide: true, env: env() }, (e, so) => res(e ? null : String(so).split('\n')[0].trim())); });
  }
  async function doctor() {
    return { ytdlp: await version(BIN()), ffmpeg: await version(S.ffmpeg || 'ffmpeg', '-version'), node: await version('node') };
  }
  function reveal(file) { try { if (P && !P.isWin) P.reveal(file); else cp.exec('explorer.exe /select,"' + file + '"'); } catch (e) {} }

  // Chunked preview fallback (js/chunkengine.js): ~30 s pieces of 240p around the playhead instead of caching the whole video.
  let CE = null;
  function chunkLib() {
    if (!CE) {
      const dir = path.dirname(decodeURIComponent(location.pathname).replace(new RegExp('^/([A-Za-z]:)'), '$1'));
      CE = require(path.join(dir, 'js', 'chunkengine.js'));
      let ff = S.ffmpeg || 'ffmpeg'; try { if (fs.existsSync(ff) && fs.statSync(ff).isDirectory()) ff = path.join(ff, 'ffmpeg.exe'); } catch (x) {}
      CE.configure({ ffmpeg: ff });
    }
    CE.configure({ ytdlp: BIN() });
    return CE;
  }
  const chunkInfo = url => new Promise((res, rej) => chunkLib().chunkInfo(url, (e, i) => e ? rej(e) : res(i)));
  // returns {promise, cancel}; resolves with the mp4 path (its start is floor(t/30)*30)
  function fetchChunk(info, t, opts) {
    let h; const promise = new Promise((res, rej) => { h = chunkLib().fetchChunk(info, t, opts || {}, (e, p) => e ? rej(e) : res(p)); });
    return { promise, cancel: () => { try { h && h.cancel && h.cancel(); } catch (x) {} } };
  }
  const Engine = { get settings() { return S; }, dataDir: DATA, ytdlpPath: BIN, ytdlpManagedPath: YT_BIN, saveSettings, setProjectDir, search, searchPinterest, downloadPinImage, previewFile, previewYT, fallbackPreview: previewYT, chunkInfo, fetchChunk, ytPlayerUrl, info, streamUrl, download, doctor, reveal, platformOf, fmtT, log, stamp, logFile: LOG_FILE };
  if (typeof window !== 'undefined') window.Engine = Engine;
  if (typeof module !== 'undefined') module.exports = Engine;
})();
