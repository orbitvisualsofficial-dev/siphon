/* Siphon platform layer: one place for every OS difference (Windows / macOS).
   Loaded first in index.html. Exposes window.SiphonPlatform (and module.exports for plain-node tests).
   On Windows every function returns exactly what the old inline code did. */
(function () {
  var fs = null, path = null, os = null, cp = null;
  try { fs = require('fs'); path = require('path'); os = require('os'); cp = require('child_process'); } catch (e) {}

  var plat = (typeof process !== 'undefined' && process.platform) || 'win32';
  var isWin = plat === 'win32', isMac = plat === 'darwin';
  var NAME = isWin ? 'win' : (isMac ? 'mac' : 'linux');
  var home = '';
  try { home = os.homedir(); } catch (e) {}

  /* ---------- paths ---------- */
  function slash(p) { return String(p).split('\\').join('/'); }
  /* "file:///C:/x" -> "C:/x";  "file:///Users/x" -> "/Users/x" */
  function fileToPath(u) {
    var s = decodeURI(String(u)).replace(/^file:\/+/i, '');
    s = slash(s);
    return /^[A-Za-z]:/.test(s) ? s : '/' + s.replace(/^\/+/, '');
  }
  function extDir() {
    try {
      var p = window.__adobe_cep__.getSystemPath('extension');
      var s = fileToPath(p);
      return isWin ? s.replace(/^\/([A-Za-z]:)/, '$1') : s;
    } catch (e) { return ''; }
  }
  /* path -> file:// URL for <img>/<video>/<audio> src */
  function fileUrl(p) {
    var s = slash(p);
    return 'file://' + (s.charAt(0) === '/' ? '' : '/') + encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }
  /* %APPDATA%\Siphon on Windows, ~/Library/Application Support/Siphon on Mac (native separators) */
  function dataDir() {
    try {
      if (isWin) return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Siphon');
      if (isMac) return path.join(home, 'Library', 'Application Support', 'Siphon');
      return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Siphon');
    } catch (e) { return ''; }
  }
  function join() { return path.join.apply(path, arguments); }

  /* ---------- finding tools (a GUI-launched Adobe app has a minimal PATH on Mac) ---------- */
  var EXTRA_DIRS = isWin ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin', '/usr/bin', '/bin'];
  function pathDirs() {
    var cur = String((process.env && (process.env.PATH || process.env.Path)) || '').split(isWin ? ';' : ':').filter(Boolean);
    var i, out = cur.slice();
    for (i = 0; i < EXTRA_DIRS.length; i++) if (out.indexOf(EXTRA_DIRS[i]) < 0) out.push(EXTRA_DIRS[i]);
    return out;
  }
  /* env for child processes: Windows unchanged, Mac gets the usual Homebrew dirs on PATH */
  function env(extra) {
    var e = Object.assign({}, process.env, extra || {});
    if (!isWin) e.PATH = pathDirs().join(':');
    return e;
  }
  /* which('ffmpeg') -> absolute path or null. Windows: tries .exe too. */
  function which(name) {
    try {
      if (!name) return null;
      if (/[\\/]/.test(name)) return fs.existsSync(name) ? name : null;
      var dirs = pathDirs(), exts = isWin ? ['.exe', '.cmd', '.bat', ''] : [''], i, j, f;
      for (i = 0; i < dirs.length; i++) for (j = 0; j < exts.length; j++) {
        f = path.join(dirs[i], name + exts[j]);
        try { if (fs.statSync(f).isFile()) return f; } catch (e) {}
      }
    } catch (e) {}
    return null;
  }
  /* a command name that spawn() can run: Mac resolves bare names (ffmpeg, yt-dlp, node) to full paths; Windows keeps the bare name */
  function bin(name) { if (isWin) return name; return which(name) || name; }
  function exeName(n) { return isWin ? n + '.exe' : n; }
  function installHint(tool) {
    if (isWin) return tool === 'ffmpeg' ? 'winget install Gyan.FFmpeg' : 'winget install ' + tool;
    return 'brew install ' + tool + '   (install Homebrew first from https://brew.sh if needed)';
  }

  /* ---------- processes ---------- */
  function killTree(pid) {
    try {
      if (!pid) return;
      if (isWin) { cp.spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); return; }
      try { cp.spawnSync('pkill', ['-TERM', '-P', String(pid)], { stdio: 'ignore' }); } catch (e) {}
      try { process.kill(pid, 'SIGTERM'); } catch (e) {}
    } catch (e) {}
  }
  /* true if the process name contains `needle` (Windows: tasklist, Mac: ps) */
  function procNameHas(pid, needle) {
    try {
      var r;
      if (isWin) r = cp.spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8', timeout: 4000 });
      else r = cp.spawnSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 4000 });
      return new RegExp(needle, 'i').test(String(r.stdout || ''));
    } catch (e) { return false; }
  }

  /* ---------- opening things ---------- */
  function reveal(file) {
    try {
      if (isWin) cp.exec('explorer.exe /select,"' + file + '"');
      else if (isMac) cp.spawn('open', ['-R', file], { detached: true, stdio: 'ignore' }).unref();
      else cp.spawn('xdg-open', [path.dirname(file)], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {}
  }
  function openDir(dir) {
    try {
      if (isWin) cp.spawn('explorer.exe', [String(dir).split('/').join('\\')], { detached: true, stdio: 'ignore' }).unref();
      else cp.spawn(isMac ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {}
  }

  var api = {
    os: NAME, isWin: isWin, isMac: isMac, home: home,
    extDir: extDir, dataDir: dataDir, fileUrl: fileUrl, fileToPath: fileToPath, join: join, slash: slash,
    pathDirs: pathDirs, env: env, which: which, bin: bin, exeName: exeName, installHint: installHint,
    killTree: killTree, procNameHas: procNameHas, reveal: reveal, openDir: openDir,
    modKey: isMac ? 'Cmd' : 'Ctrl'
  };
  try { if (typeof module !== 'undefined' && module.exports) module.exports = api; } catch (e) {}
  try { if (typeof window !== 'undefined') window.SiphonPlatform = api; } catch (e) {}
})();
