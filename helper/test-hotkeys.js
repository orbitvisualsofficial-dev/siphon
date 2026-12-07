/* node helper/test-hotkeys.js : panel side of the shortcut layer, mock window/document/child_process. */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'hotkeys.js'), 'utf8');
var fails = 0;
function ok(n, c) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; }

var written = [], spawned = [];
var EventEmitter = require('events').EventEmitter;
function fakeSpawn(cmd, args) {
  var c = new EventEmitter();
  c.stdout = new EventEmitter(); c.stdout.setEncoding = function () {};
  c.stderr = new EventEmitter(); c.stderr.setEncoding = function () {};
  c.stdin = new EventEmitter(); c.stdin.write = function (s) { written.push(JSON.parse(s)); }; c.stdin.end = function () {};
  c.kill = function () {};
  spawned.push({ cmd: cmd, args: args, child: c });
  return c;
}
var store = {};
var ctx = {
  console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, JSON: JSON, Math: Math, parseInt: parseInt, process: { pid: 4321 },
  localStorage: { getItem: function (k) { return store[k] === undefined ? null : store[k]; }, setItem: function (k, v) { store[k] = String(v); } },
  document: { readyState: 'complete', documentElement: {}, getElementById: function () { return null; }, L: {}, addEventListener: function (t, f) { (this.L[t] = this.L[t] || []).push(f); }, removeEventListener: function (t, f) { this.L[t] = (this.L[t] || []).filter(function (x) { return x !== f; }); } },
  getComputedStyle: function () { return { getPropertyValue: function (k) { return { '--accent': '#0a84ff', '--bg': 'rgb(16, 16, 16)', '--s2': '#232323', '--t1': '#f5f5f7' }[k] || ''; } }; },
  MutationObserver: function () { this.observe = function () {}; },
  require: function (m) {
    if (m === 'child_process') return { spawn: fakeSpawn };
    if (m === 'path') return path;
    if (m === 'fs') return { existsSync: function () { return true; } };
    throw new Error('no ' + m);
  }
};
ctx.window = ctx; ctx.window.addEventListener = function () {}; ctx.window.removeEventListener = function () {};
ctx.window.SiphonTools = { api: { extDir: function () { return 'C:/ext/com.siphon.panel'; } } };
vm.createContext(ctx);
vm.runInContext(src, ctx);
var K = ctx.SiphonKeys;

ok('API present', K && typeof K.bind === 'function' && typeof K.captureButton === 'function' && typeof K.send === 'function' && typeof K.onEvent === 'function');
var p = K.parseCombo('Ctrl+Alt+Space');
ok('parse Ctrl+Alt+Space', p && p.mods === 3 && p.vk === 32);
ok('parse Shift+F5', K.parseCombo('Shift+F5').vk === 116 && K.parseCombo('Shift+F5').mods === 4);
ok('parse Ctrl+K', K.parseCombo('Ctrl+K').vk === 75);
ok('parse Alt+3', K.parseCombo('Alt+3').vk === 51);
ok('parse Ctrl+,', K.parseCombo('Ctrl+,').vk === 188);
ok('parse bad', K.parseCombo('Ctrl+Banana') === null && K.parseCombo('') === null);
ok('combo from event', K.comboFromEvent({ ctrlKey: true, altKey: false, shiftKey: true, metaKey: false, key: 'K', code: 'KeyK' }) === 'Ctrl+Shift+K');
ok('combo from event shift+1 uses the digit', K.comboFromEvent({ ctrlKey: false, altKey: true, shiftKey: true, metaKey: false, key: '!', code: 'Digit1' }) === 'Alt+Shift+1');
ok('parse XButton1', K.parseCombo('XButton1').vk === 5 && K.parseCombo('XButton1').mouse === 1 && K.parseCombo('XButton1').mods === 0);
ok('parse Ctrl+XButton2', K.parseCombo('Ctrl+XButton2').vk === 6 && K.parseCombo('Ctrl+XButton2').mouse === 2 && K.parseCombo('Ctrl+XButton2').mods === 2);
ok('key combos are not mouse', K.parseCombo('Ctrl+K').mouse === 0);
ok('combo from mouse event', K.comboFromEvent({ type: 'mousedown', button: 3, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }) === 'XButton1' &&
  K.comboFromEvent({ type: 'mousedown', button: 4, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }) === 'Ctrl+XButton2' &&
  K.comboFromEvent({ type: 'mousedown', button: 0 }) === '');
ok('display names', K.display('XButton1') === 'Mouse side button 1 (back)' && K.display('Ctrl+XButton2') === 'Ctrl+Mouse side button 2 (forward)' && K.display('Ctrl+K') === 'Ctrl+K');
ok('no clash warning for side buttons', K.warnFor('XButton1') === '');
ok('warn plain key', K.warnFor('K').length > 0 && K.warnFor('Ctrl+K') === '' && K.warnFor('Ctrl+Alt+Space') === '');
ok('toHex', K._t.toHex('rgb(16, 16, 16)') === '#101010' && K._t.toHex('#abc') === '#aabbcc' && K._t.toHex('rgba(1,2,3,.5)') === '');

var events = [], downs = 0, ups = 0;
K.onEvent(function (e) { events.push(e); });
K.bind('wheel', 'Ctrl+Alt+Space', { down: function () { downs++; }, up: function () { ups++; } });
K.bind('fx', 'Ctrl+Alt+F', { down: function () {}, up: function () {} });
ok('helper spawned once with owner pid', spawned.length === 1 && spawned[0].args.indexOf('-OwnerPid') > 0 && spawned[0].args[spawned[0].args.indexOf('-OwnerPid') + 1] === '4321');
ok('helper path', /helper[\\/]siphon-keys\.ps1$/.test(spawned[0].args[spawned[0].args.indexOf('-File') + 1]));
ok('no write before ready', written.length === 0);
K.send({ type: 'wheel', slices: [{ id: 'null', label: 'Null' }, { id: 'adj', label: 'Adjustment' }, { id: 'solid', label: 'Solid' }], color: '#8a8a8f' });
spawned[0].child.stdout.emit('data', 'ready\r\n');
setTimeout(function () {
  var types = written.map(function (w) { return w.type; });
  ok('theme, wheel and bind sent after ready', types.indexOf('theme') >= 0 && types.indexOf('wheel') >= 0 && types.indexOf('bind') >= 0);
  var b = written.filter(function (w) { return w.type === 'bind'; })[0];
  ok('bind payload', b.binds.length === 2 && b.binds[0].id === 'wheel' && b.binds[0].overlay === 'wheel' && b.binds[0].mode === 'hold' && b.binds[0].vk === 32 && b.binds[0].mods === 3 && b.binds[1].overlay === 'fx');
  ok('hosts list', b.hosts.indexOf('AfterFX') >= 0 && b.hosts.indexOf('Adobe Premiere Pro') >= 0);
  var th = written.filter(function (w) { return w.type === 'theme'; })[0];
  ok('theme hex', th.accent === '#0a84ff' && th.bg === '#101010');

  K.send({ type: 'fx', query: 'gb', items: [{ name: 'Gaussian Blur', kind: 'effect', match: 'ADBE Gaussian Blur 2', cat: 'Blur & Sharpen', key: 'k1' }, { name: 'My Glow', kind: 'preset', key: 'k2' }] });
  var r = written.filter(function (w) { return w.type === 'fxresults'; }).pop();
  ok('fx results translated', r.items.length === 2 && r.items[0].id === '0' && r.items[0].tag === 'Blur & Sharpen' && r.items[1].tag === 'Preset');

  spawned[0].child.stdout.emit('data', 'bound|wheel|ok\nbound|fx|fail\nkey|wheel|down\nwheel|solid\nkey|wheel|up\nfx|open\nfx|q|a|b\nfx|apply|1\nfx|close\n');
  ok('key handlers', downs === 1 && ups === 1);
  ok('events', events.indexOf('wheel:solid') >= 0 && events.indexOf('fx:open') >= 0 && events.indexOf('fx:query|a|b') >= 0 &&
    events.indexOf('fx:apply|My Glow|preset|k2') >= 0 && events.indexOf('fx:close') >= 0 && events.indexOf('key:wheel|down') >= 0);
  ok('status', K.status().binds.wheel === 'ok' && K.status().binds.fx === 'fail' && K.status().ready === true);
  // mouse bind goes out with mouse:1
  K.bind('nav', 'XButton1', { down: function () {}, up: function () {} });
  setTimeout(function () {
    var bb = written.filter(function (w) { return w.type === 'bind'; }).pop();
    var nb = bb.binds.filter(function (x) { return x.id === 'nav'; })[0];
    ok('mouse bind payload', nb && nb.mouse === 1 && nb.vk === 5 && nb.mods === 0);
    // capture through the helper
    var stored = null, el = { classList: { add: function () {}, remove: function () {}, toggle: function () {} }, listeners: {}, addEventListener: function (t, f) { this.listeners[t] = f; }, textContent: '', title: '' };
    var cur = { combo: 'Ctrl+Alt+Space' }; var st = { get: function () { return cur; }, set: function (v) { stored = v; cur = v; } };
    K.captureButton(el, st);
    ok('button shows combo', el.textContent === 'Ctrl+Alt+Space');
    var before = written.length;
    el.listeners.click();
    ok('capture asks the helper', written.slice(before).some(function (w) { return w.type === 'capture'; }));
    ok('capture prompt text', /mouse button/i.test(el.textContent));
    spawned[0].child.stdout.emit('data', 'captured|Ctrl+XButton1\n');
    ok('captured combo stored, shape kept', stored && stored.combo === 'Ctrl+XButton1');
    ok('button shows friendly name', el.textContent === 'Ctrl+Mouse side button 1 (back)');
    // panel-side mousedown with a side button
    stored = null; el.listeners.click();
    ctx.document.L.mousedown.forEach(function (f) { f({ type: 'mousedown', button: 4, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, preventDefault: function () {}, stopPropagation: function () {} }); });
    ok('panel mousedown side button stored', stored && stored.combo === 'XButton2');
    ok('capture cancelled on the helper after panel result', written.slice(-1)[0].type === 'capturecancel');
    // Esc via keydown clears capture mode without storing
    stored = null; el.listeners.click();
    ctx.document.L.keydown.forEach(function (f) { f({ type: 'keydown', key: 'Escape', preventDefault: function () {}, stopPropagation: function () {} }); });
    ok('Esc cancels, nothing stored', stored === null);
    // helper reports cancel
    el.listeners.click();
    spawned[0].child.stdout.emit('data', 'capture|cancel\n');
    ok('helper cancel is harmless', stored === null);
    finish();
  }, 120);
  return;
  function finish() {
  // chunked lines
  events.length = 0;
  spawned[0].child.stdout.emit('data', 'wheel|nu'); spawned[0].child.stdout.emit('data', 'll\n');
  ok('chunked line', events[0] === 'wheel:null');
  // disabled
  K.setEnabled(false);
  ok('disabled stops helper', K.status().running === false && K.enabled() === false);
  console.log(fails === 0 ? 'ALL OK' : 'FAILED ' + fails);
  process.exit(fails === 0 ? 0 : 1);
  }
}, 120);
