/* Siphon Settings > Shortcuts tab. Fills #setShortcuts (tab switching lives in js/theme.js).
   Sections: FX console (window.SiphonFxSettings.build) and Layer wheel (window.SiphonWheelSettings.build).
   The two modules bind their shortcuts at load, so everything works even if this tab is never opened. */
(function () {
  'use strict';
  var built = false;

  function mkEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function section(root, title, sub) {
    var wrap = mkEl('div', 'sc-sec');
    wrap.appendChild(mkEl('div', 'ap-h sc-h', title));
    if (sub) wrap.appendChild(mkEl('div', 'tnote sc-sub', sub));
    var body = mkEl('div', 'sc-card');
    wrap.appendChild(body);
    root.appendChild(wrap);
    return body;
  }
  function build() {
    var root = document.getElementById('setShortcuts');
    if (!root || built) return;
    built = true;
    var fx = window.SiphonFxSettings, wh = window.SiphonWheelSettings, b;
    if (fx && fx.build) {
      b = section(root, 'FX console', 'Press the shortcut anywhere in After Effects or Premiere, type, Enter applies the top result.');
      try { fx.build(b); } catch (e) { b.appendChild(mkEl('div', 'tnote', 'Could not load FX console settings.')); }
    }
    if (wh && wh.build) {
      b = section(root, 'Layer wheel', 'Hold the shortcut, hover a slice, release to create a Null, Adjustment or Solid layer.');
      try { wh.build(b); } catch (e2) { b.appendChild(mkEl('div', 'tnote', 'Could not load layer wheel settings.')); }
    }
    if (!root.firstChild) root.appendChild(mkEl('div', 'tnote', 'No shortcuts available.'));
  }

  window.SiphonShortcuts = { build: build };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
