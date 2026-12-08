/* Siphon image engine (Round 2): providers for js/images.js.
   window.SiphonImgEngine = { engines(), searchText(q,{next,engine,large}), searchByImage(path), searchByUrl(url),
     saveToDisk(item,dir), getKeys(), setKeys(o), status(), timings, providers }
   Item: { id, full, thumb, title, source, w, h }. Page result: { items, next, note }.
   Providers: serper / serpapi (optional free-tier key, real Google Images), bing, ddg. Auto = key provider, then Bing.
   Keys live in %APPDATA%\Siphon\image-keys.json, are sent only to their own API host and never logged.
   Google itself is never scraped. Needs Node in CEP. */
(function () {
  'use strict';
  var fs, path, os, https, http, zlib, urlm, cp;
  try { fs = require('fs'); path = require('path'); os = require('os'); https = require('https'); http = require('http'); zlib = require('zlib'); urlm = require('url'); cp = require('child_process'); } catch (e) { fs = null; }
  var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  var agS = https ? new https.Agent({ keepAlive: true, maxSockets: 24 }) : null, agH = http ? new http.Agent({ keepAlive: true, maxSockets: 24 }) : null;
  var timings = [];

  function fail(m) { return Promise.reject(new Error(m)); }
  function ent(s) { return String(s == null ? '' : s).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
  function hash(s) { var h = 5381, i; s = String(s); for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
  function safe(s) { return String(s || 'image').replace(/[\\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'image'; }
  function enc(o) { var a = [], k; for (k in o) if (o.hasOwnProperty(k) && o[k] != null) a.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k])); return a.join('&'); }
  function timed(op, p) {
    var t0 = Date.now();
    function rec(ok) { timings.push({ op: op, ms: Date.now() - t0, ok: ok, at: t0 }); if (timings.length > 60) timings.shift(); }
    return p.then(function (v) { rec(true); return v; }, function (e) { rec(false); throw e; });
  }

  // ---------- keys ----------
  function keyFile() { if (typeof window !== 'undefined' && window.SiphonPlatform) return path.join(window.SiphonPlatform.dataDir(), 'image-keys.json'); var b = (process && process.env && process.env.APPDATA) || os.homedir(); return path.join(b, 'Siphon', 'image-keys.json'); }
  function getKeys() { if (!fs) return {}; try { var o = JSON.parse(fs.readFileSync(keyFile(), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function setKeys(o) {
    if (!fs) return false;
    var cur = getKeys(), k; for (k in o) if (o.hasOwnProperty(k)) { if (o[k]) cur[k] = String(o[k]).trim(); else delete cur[k]; }
    try { fs.mkdirSync(path.dirname(keyFile()), { recursive: true }); fs.writeFileSync(keyFile(), JSON.stringify(cur)); return true; } catch (e) { return false; }
  }
  function keyProvider() { var k = getKeys(); if (k.serper) return 'serper'; if (k.serpapi) return 'serpapi'; return ''; }
  function status() { var k = getKeys(); return { serper: !!k.serper, serpapi: !!k.serpapi, pexels: !!k.pexels, pixabay: !!k.pixabay, provider: keyProvider() }; }

  // ---------- http ----------
  // opts: {method, headers, body(Buffer|string), timeout, noRedirect, jar, max}
  function req(url, o, hops) {
    o = o || {}; hops = hops || 0;
    return new Promise(function (resolve, reject) {
      if (!https) return reject(new Error('Node is not available in this panel'));
      if (hops > 6) return reject(new Error('too many redirects'));
      var u = urlm.parse(url), mod = u.protocol === 'http:' ? http : https;
      var h = { 'User-Agent': UA, 'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9', 'Accept-Encoding': 'gzip, deflate' };
      var k; for (k in (o.headers || {})) h[k] = o.headers[k];
      if (o.jar && o.jar.c) { var ck = []; for (k in o.jar.c) ck.push(k + '=' + o.jar.c[k]); if (ck.length) h.Cookie = ck.join('; '); }
      var body = o.body; if (body != null && !Buffer.isBuffer(body)) body = Buffer.from(String(body));
      if (body) h['Content-Length'] = body.length;
      var r = mod.request({ protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.path, method: o.method || 'GET', headers: h, agent: u.protocol === 'http:' ? agH : agS }, function (res) {
        var sc = res.headers['set-cookie'];
        if (sc && o.jar) { o.jar.c = o.jar.c || {}; sc.forEach(function (c) { var p = c.split(';')[0], i = p.indexOf('='); if (i > 0) o.jar.c[p.slice(0, i)] = p.slice(i + 1); }); }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && !o.noRedirect) {
          res.resume();
          var nx = urlm.resolve(url, res.headers.location);
          var o2 = {}; for (k in o) o2[k] = o[k]; o2.method = 'GET'; o2.body = null; if (o2.headers) { o2.headers = JSON.parse(JSON.stringify(o2.headers)); delete o2.headers['Content-Type']; }
          return resolve(req(nx, o2, hops + 1));
        }
        var s = res, enc0 = String(res.headers['content-encoding'] || '').toLowerCase();
        if (enc0 === 'gzip') s = res.pipe(zlib.createGunzip()); else if (enc0 === 'deflate') s = res.pipe(zlib.createInflate());
        var chunks = [], n = 0, max = o.max || 60 * 1048576, dead = false;
        s.on('data', function (d) { n += d.length; if (n > max && !dead) { dead = true; r.destroy(); reject(new Error('response too large')); return; } chunks.push(d); });
        s.on('end', function () { if (!dead) resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), url: url }); });
        s.on('error', function (e) { if (!dead) reject(e); });
      });
      r.on('error', reject);
      r.setTimeout(o.timeout || 20000, function () { r.destroy(new Error('timeout')); });
      if (body) r.write(body);
      r.end();
    });
  }
  function text(r) { return r.body.toString('utf8'); }
  function json(r, what) { try { return JSON.parse(text(r)); } catch (e) { throw new Error(what + ' sent an unreadable response'); } }

  // ---------- result cleaning (all providers) ----------
  function clean(items) {
    var seen = {}, out = [];
    items.forEach(function (it) {
      if (!it || !it.full || !/^https?:/i.test(it.full)) return;
      var key = it.full.replace(/[?#].*$/, '').toLowerCase(); if (seen[key]) return; seen[key] = 1;
      if (it.w && it.h && (it.w < 200 || it.h < 150)) return;       // tiny
      out.push(it);
    });
    return out;
  }

  // ---------- Serper.dev (Google Images) ----------
  function serperPost(ep, payload, key) {
    return req('https://google.serper.dev/' + ep, { method: 'POST', headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), timeout: 20000 }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('Serper rejected the key');
      if (r.status === 400 || r.status === 402 || r.status === 429) throw new Error('Serper credits are used up or the request was refused (HTTP ' + r.status + ')');
      if (r.status !== 200) throw new Error('Serper HTTP ' + r.status);
      return json(r, 'Serper');
    });
  }
  function serperText(q, page, key) {
    return serperPost('images', { q: q, num: 40, page: page || 1 }, key).then(function (d) {
      var items = clean((d.images || []).map(function (x) { return { id: 'g' + hash(x.imageUrl), full: x.imageUrl, thumb: x.thumbnailUrl || x.imageUrl, title: x.title || '', source: x.link || '', w: +x.imageWidth || 0, h: +x.imageHeight || 0 }; }));
      return { items: items, next: items.length ? { e: 'serper', s: (page || 1) + 1 } : null, via: 'Google (Serper)' };
    });
  }
  // ---------- SerpApi (Google Images) ----------
  function serpapiGet(params, key) {
    params.api_key = key;
    return req('https://serpapi.com/search.json?' + enc(params), { timeout: 25000 }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('SerpApi rejected the key');
      if (r.status === 429) throw new Error('SerpApi quota is used up');
      var d = json(r, 'SerpApi');
      if (d.error) throw new Error('SerpApi: ' + d.error);
      if (r.status !== 200) throw new Error('SerpApi HTTP ' + r.status);
      return d;
    });
  }
  function serpapiText(q, page, key) {
    var pg = page || 0;
    return serpapiGet({ engine: 'google_images', q: q, ijn: pg, hl: 'en', safe: 'off' }, key).then(function (d) {
      var items = clean((d.images_results || []).map(function (x) { return { id: 'g' + hash(x.original), full: x.original, thumb: x.thumbnail || x.original, title: x.title || '', source: x.link || '', w: +x.original_width || 0, h: +x.original_height || 0 }; }));
      return { items: items, next: items.length ? { e: 'serpapi', s: pg + 1 } : null, via: 'Google (SerpApi)' };
    });
  }
  // ---------- DuckDuckGo (often refuses scripts: HTTP 202) ----------
  var vqdCache = {}, ddgDownUntil = 0;
  function ddgToken(q) {
    if (vqdCache[q]) return Promise.resolve(vqdCache[q]);
    return req('https://duckduckgo.com/?' + enc({ q: q, iar: 'images', iax: 'images', ia: 'images' }), { timeout: 15000 }).then(function (r) {
      var m = /vqd=(["']?)([\w-]+)\1/.exec(text(r)); if (!m) throw new Error('DuckDuckGo token not found');
      vqdCache[q] = m[2]; return m[2];
    });
  }
  function ddg(q, s) {
    return ddgToken(q).then(function (vqd) {
      return req('https://duckduckgo.com/i.js?' + enc({ l: 'us-en', o: 'json', q: q, vqd: vqd, f: ',,,,,', p: '1', s: s || 0 }), { headers: { Referer: 'https://duckduckgo.com/', Accept: 'application/json, text/javascript, */*; q=0.01' }, timeout: 15000 });
    }).then(function (r) {
      if (r.status !== 200) { delete vqdCache[q]; ddgDownUntil = Date.now() + 10 * 60000; throw new Error('DuckDuckGo HTTP ' + r.status); }
      var d; try { d = JSON.parse(text(r)); } catch (e) { delete vqdCache[q]; throw new Error('DuckDuckGo bad response'); }
      var list = d.results || [], items = [];
      list.forEach(function (x) { if (x && x.image) items.push({ id: 'd' + hash(x.image), full: x.image, thumb: x.thumbnail || x.image, title: x.title || '', source: x.url || '', w: +x.width || 0, h: +x.height || 0 }); });
      return { items: clean(items), next: (items.length && d.next) ? { e: 'ddg', s: (s || 0) + list.length } : null };
    });
  }

  // ---------- Bing ----------
  function bingItems(html) {
    var items = [], re = /\sm="(\{[^"]*murl[^"]*\})"/g, m;
    while ((m = re.exec(html))) {
      var j; try { j = JSON.parse(ent(m[1])); } catch (e) { continue; }
      if (!j.murl) continue;
      items.push({ id: 'b' + hash(j.murl), full: j.murl, thumb: j.turl || j.murl, title: j.t || '', source: j.purl || '', w: 0, h: 0 });
    }
    return items;
  }
  function bing(q, first, large) {
    first = first || 0;
    var p = { q: q, first: first, count: 35, mmasync: 1, adlt: 'off', setmkt: 'en-US', setlang: 'en-US', qft: large ? '+filterui:imagesize-large' : '' };
    return req('https://www.bing.com/images/async?' + enc(p), { headers: { Referer: 'https://www.bing.com/images/search?q=' + encodeURIComponent(q) }, timeout: 15000 }).then(function (r) {
      if (r.status !== 200) throw new Error('Bing HTTP ' + r.status);
      var items = clean(bingItems(text(r)));
      return { items: items, next: items.length ? { e: 'bing', s: first + 35, l: large ? 1 : 0 } : null, via: 'Bing' };
    });
  }

  // ---------- Wikimedia Commons (keyless, always relevant) ----------
  function commons(q, off) {
    off = off || 0;
    var p = { action: 'query', format: 'json', generator: 'search', gsrnamespace: 6, gsrlimit: 40, gsroffset: off, gsrsearch: q, prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: 360 };
    return req('https://commons.wikimedia.org/w/api.php?' + enc(p), { headers: { 'User-Agent': 'SiphonPanel/1.0 (personal editing tool)', Accept: 'application/json' }, timeout: 15000 }).then(function (r) {
      if (r.status !== 200) throw new Error('Wikimedia HTTP ' + r.status);
      var d = json(r, 'Wikimedia'), pages = [], k, pg = (d.query && d.query.pages) || {};
      for (k in pg) pages.push(pg[k]);
      pages.sort(function (a, b) { return (a.index || 0) - (b.index || 0); });
      var items = [];
      pages.forEach(function (x) {
        var ii = x.imageinfo && x.imageinfo[0]; if (!ii || !/^image\/(jpeg|png|gif|webp)/.test(ii.mime || '')) return;
        items.push({ id: 'w' + hash(ii.url), full: ii.url, thumb: ii.thumburl || ii.url, title: String(x.title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), source: ii.descriptionurl || '', w: +ii.width || 0, h: +ii.height || 0 });
      });
      return { items: clean(items), next: (items.length && d.continue && d.continue.gsroffset) ? { e: 'commons', s: d.continue.gsroffset } : null, note: 'Wikimedia Commons (free-to-use images).', via: 'Wikimedia Commons' };
    });
  }
  // ---------- Pexels / Pixabay (optional free keys, instant signup) ----------
  function pexels(q, page, key) {
    page = page || 1;
    return req('https://api.pexels.com/v1/search?' + enc({ query: q, per_page: 40, page: page }), { headers: { Authorization: key }, timeout: 15000 }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('Pexels rejected the key');
      if (r.status !== 200) throw new Error('Pexels HTTP ' + r.status);
      var d = json(r, 'Pexels');
      var items = clean((d.photos || []).map(function (x) { return { id: 'p' + x.id, full: x.src && (x.src.original || x.src.large2x), thumb: x.src && (x.src.medium || x.src.large), title: x.alt || ('Photo by ' + (x.photographer || '')), source: x.url || '', w: +x.width || 0, h: +x.height || 0 }; }));
      return { items: items, next: d.next_page ? { e: 'pexels', s: page + 1 } : null, note: 'Pexels (free stock photos).', via: 'Pexels' };
    });
  }
  function pixabay(q, page, key) {
    page = page || 1;
    return req('https://pixabay.com/api/?' + enc({ key: key, q: q, per_page: 40, page: page, image_type: 'photo', safesearch: 'true' }), { timeout: 15000 }).then(function (r) {
      if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error('Pixabay rejected the key');
      if (r.status !== 200) throw new Error('Pixabay HTTP ' + r.status);
      var d = json(r, 'Pixabay');
      var items = clean((d.hits || []).map(function (x) { return { id: 'x' + x.id, full: x.largeImageURL || x.webformatURL, thumb: x.webformatURL || x.previewURL, title: x.tags || '', source: x.pageURL || '', w: +x.imageWidth || 0, h: +x.imageHeight || 0 }; }));
      return { items: items, next: items.length ? { e: 'pixabay', s: page + 1 } : null, note: 'Pixabay (free stock photos).', via: 'Pixabay' };
    });
  }
  // Bing sometimes answers scripts with unrelated trending pages: only trust it when titles match the query
  function related(items, q) {
    var words = String(q || '').toLowerCase().split(/[^a-z0-9À-￿]+/).filter(function (w) { return w.length > 2; });
    if (!words.length || items.length < 4) return true;
    var hit = 0, need = Math.max(1, Math.ceil(words.length * 0.6));
    items.forEach(function (it) {
      var tk = (String(it.title) + ' ' + String(it.source).replace(/^https?:\/\/[^\/]*/, '')).toLowerCase().split(/[^a-z0-9À-￿]+/), set = {}, i, n = 0;
      tk.forEach(function (w) { if (w) { set[w] = 1; if (w.length > 3 && /s$/.test(w)) set[w.slice(0, -1)] = 1; } });
      for (i = 0; i < words.length; i++) if (set[words[i]] || set[words[i].replace(/s$/, '')]) n++;
      if (n >= need) hit++;
    });
    return hit >= Math.max(2, Math.ceil(items.length * 0.3));
  }

  function engines() {
    var l = [{ id: 'auto', label: 'Auto' }], s = status();
    if (s.serper) l.push({ id: 'serper', label: 'Google (Serper)' });
    if (s.serpapi) l.push({ id: 'serpapi', label: 'Google (SerpApi)' });
    if (s.pexels) l.push({ id: 'pexels', label: 'Pexels' });
    if (s.pixabay) l.push({ id: 'pixabay', label: 'Pixabay' });
    l.push({ id: 'commons', label: 'Wikimedia Commons' }); l.push({ id: 'bing', label: 'Bing' }); l.push({ id: 'ddg', label: 'DuckDuckGo' });
    return l;
  }

  function runProvider(id, q, s, large) {
    var k = getKeys();
    if (id === 'commons') return commons(q, s);
    if (id === 'pexels') { if (!k.pexels) return fail('No Pexels key'); return pexels(q, s, k.pexels); }
    if (id === 'pixabay') { if (!k.pixabay) return fail('No Pixabay key'); return pixabay(q, s, k.pixabay); }
    if (id === 'serper') { if (!k.serper) return fail('No Serper key'); return serperText(q, s, k.serper); }
    if (id === 'serpapi') { if (!k.serpapi) return fail('No SerpApi key'); return serpapiText(q, s, k.serpapi); }
    if (id === 'ddg') return ddg(q, s);
    return bing(q, s, large);
  }

  var VIA = { serper: 'Google (Serper)', serpapi: 'Google (SerpApi)', pexels: 'Pexels', pixabay: 'Pixabay', commons: 'Wikimedia Commons', bing: 'Bing', ddg: 'DuckDuckGo' };
  function searchText(q, o) {
    o = o || {}; q = String(q || '').trim(); if (!q) return Promise.resolve({ items: [], next: null });
    if (!fs) return fail('Node is not available in this panel');
    var nx = o.next && typeof o.next === 'object' ? o.next : null, eng = o.engine || 'auto', large = !!o.large;
    if (nx) return timed('page:' + nx.e, runProvider(nx.e, q, nx.s, nx.l || large)).then(function (r) { r.via = VIA[nx.e] || nx.e; return r; });
    if (eng !== 'auto') return timed('search:' + eng, runProvider(eng, q, eng === 'serper' ? 1 : 0, large)).then(function (r) { r.via = VIA[eng] || eng; return r; });
    var kp = keyProvider();
    function viaCommons(note) {
      var ks = getKeys(), first = ks.pexels ? 'pexels' : (ks.pixabay ? 'pixabay' : 'commons');
      return timed('search:' + first, runProvider(first, q, 1, large)).then(function (r) { if (r.items.length) return r; return timed('search:commons', commons(q, 0)); },
        function () { return timed('search:commons', commons(q, 0)); });
    }
    function viaBing(note) {
      return timed('search:bing', bing(q, 0, large)).then(function (r) {
        if (!r.items.length || !related(r.items, q)) return viaCommons().then(function (c) { c.note = 'Bing gave unrelated results, showing ' + (c.note || 'other sources') + (note ? ' ' + note : ''); return c; });
        if (note) r.note = note; return r;
      }, function () { return viaCommons(); });
    }
    if (kp) {
      return timed('search:' + kp, runProvider(kp, q, kp === 'serper' ? 1 : 0, large)).then(function (r) { if (r.items.length) return r; return viaBing('Google returned nothing, showing Bing results.'); },
        function (e) { return viaBing('Google API failed (' + e.message + '). Showing Bing results.'); });
    }
    return viaBing('');
  }

  // ---------- reverse image ----------
  function multipart(fields) {
    var b = '----siphon' + Date.now().toString(16), parts = [], k;
    for (k in fields) parts.push(Buffer.from('--' + b + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + fields[k] + '\r\n'));
    parts.push(Buffer.from('--' + b + '--\r\n'));
    return { type: 'multipart/form-data; boundary=' + b, body: Buffer.concat(parts) };
  }
  function mimeOf(p) { var x = String(p).toLowerCase().replace(/^.*\./, ''); return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[x] || 'image/jpeg'; }
  var BING_NOTE = 'Visual matches from Bing (approximate).';
  function searchByImage(p) {
    if (!fs) return fail('Node is not available in this panel');
    var data; try { data = fs.readFileSync(p); } catch (e) { return fail('Could not read the image'); }
    if (data.length > 8 * 1048576) return fail('Image is larger than 8 MB; use a smaller screenshot');
    var jar = {}, mp = multipart({ imageBin: data.toString('base64') });
    var url = 'https://www.bing.com/images/search?view=detailv2&iss=sbiupload&FORM=SBIHMP&sbisrc=ImgPicker&idpbck=1';
    return timed('reverse:bing', req('https://www.bing.com/visualsearch', { jar: jar, timeout: 15000 }).catch(function () {}).then(function () {
      return req(url, { method: 'POST', jar: jar, headers: { 'Content-Type': mp.type, Referer: 'https://www.bing.com/visualsearch', Origin: 'https://www.bing.com' }, body: mp.body, timeout: 40000 });
    }).then(function (r) {
      if (r.status !== 200) throw new Error('Bing visual search HTTP ' + r.status);
      var items = clean(bingItems(text(r)));
      return { items: items, next: null, via: 'Bing visual search (approximate)', note: items.length ? BING_NOTE : 'No visual matches found.' };
    }));
  }
  // reverse search from an image URL (a result tile, a dropped link): Bing visual search
  function searchByUrl(u) {
    var k = getKeys();
    function bingUrl() {
      return req('https://www.bing.com/images/search?' + enc({ view: 'detailv2', iss: 'sbi', q: 'imgurl:' + u, FORM: 'IRSBIQ' }), { timeout: 25000 }).then(function (r) {
        var items = clean(bingItems(text(r))); return { items: items, next: null, via: 'Bing visual search (approximate)', note: items.length ? BING_NOTE : 'No matches.' };
      });
    }
    return timed('reverse:bing-url', bingUrl());
  }

  // ---------- download (keep-alive, hedged: if the full image is slow, race the thumbnail) ----------
  function sniff(buf) {
    if (buf.length > 12) {
      if (buf[0] === 0xFF && buf[1] === 0xD8) return '.jpg';
      if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return '.png';
      if (buf.slice(0, 3).toString() === 'GIF') return '.gif';
      if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return '.webp';
      if (buf[0] === 0x42 && buf[1] === 0x4D) return '.bmp';
    }
    return '';
  }
  function fetchImg(u, ref, timeout) {
    return req(u, { headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', Referer: ref || '' }, timeout: timeout || 15000, max: 40 * 1048576 }).then(function (r) {
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      var ext = sniff(r.body); if (!ext) throw new Error('not an image');
      return { buf: r.body, ext: ext };
    });
  }
  function saveToDisk(it, dir) {
    if (!fs) return fail('Node is not available in this panel');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    var base = safe(it.title) + ' ' + hash(it.full || it.thumb), exist = ['.jpg', '.png', '.gif', '.webp', '.bmp'], k;
    for (k = 0; k < exist.length; k++) { var ep = path.join(dir, base + exist[k]); try { if (fs.existsSync(ep) && fs.statSync(ep).size > 0) return Promise.resolve(ep); } catch (e) {} }
    function write(r) { var p = path.join(dir, base + r.ext); fs.writeFileSync(p, r.buf); return p; }
    return timed('download', new Promise(function (resolve, reject) {
      var fails = 0, done = false, hedge = null, thumbStarted = false, hasThumb = !!(it.thumb && it.thumb !== it.full), total = hasThumb && it.full ? 2 : 1;
      function ok(r) { if (done) return; done = true; clearTimeout(hedge); try { resolve(write(r)); } catch (e) { reject(e); } }
      function bad() { fails++; if (fails >= total && !done) { done = true; clearTimeout(hedge); reject(new Error('Could not download this image (the site blocks it). Try Source or another result.')); } }
      function startThumb() { if (hasThumb && !thumbStarted) { thumbStarted = true; fetchImg(it.thumb, it.source, 10000).then(ok, bad); } }
      if (!it.full) { thumbStarted = true; return fetchImg(it.thumb, it.source, 10000).then(ok, bad); }
      fetchImg(it.full, it.source, 15000).then(ok, function () { bad(); startThumb(); });
      hedge = setTimeout(startThumb, 4000);
    }));
  }

  window.SiphonImgEngine = { engines: engines, searchText: searchText, searchByImage: searchByImage, searchByUrl: searchByUrl, saveToDisk: saveToDisk, getKeys: getKeys, setKeys: setKeys, status: status, timings: timings,
    providers: { serper: serperText, serpapi: serpapiText, bing: bing, ddg: ddg }, _req: req, _bingItems: bingItems, _clean: clean };
})();
