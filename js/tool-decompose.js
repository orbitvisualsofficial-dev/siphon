/* Siphon Tools: Decompose card (After Effects). Splits text layers into lines / words / characters and shape layers into one layer per group.
   Calls jsx/decompose.jsx (siphonDecText, siphonDecShape, siphonDecInfo). No globals except SiphonTools registration. */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 'decompose.jsx';

  function build(body, api) {
    var st = api.store('decompose.params', null);
    var saved = st.get() || {};
    var P = {
      mode: (saved.mode === 'line' || saved.mode === 'char') ? saved.mode : 'word',
      orig: (saved.orig === 'guide' || saved.orig === 'delete') ? saved.orig : 'hide',
      stagger: isFinite(saved.stagger) ? Math.max(0, saved.stagger) : 0
    };
    function save() { st.set(P); }

    var wrap = api.h('div', 'dec-wrap');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:8px';

    function labelled(text, el) {
      var r = api.h('div', 'dec-row'); r.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0';
      var l = api.h('span', 'dec-l', text); l.style.cssText = 'flex:0 0 auto;font-size:11px;color:var(--t3);min-width:52px';
      el.style.flex = '1 1 auto'; el.style.minWidth = '0';
      r.appendChild(l); r.appendChild(el); return r;
    }

    var segMode = api.ui.seg([['line', 'Line'], ['word', 'Word'], ['char', 'Character']], P.mode, function (v) { P.mode = v; save(); }, 'decseg');
    api.ui.hint(segMode.el, 'Text layers: one new layer per line, word or character');
    var segOrig = api.ui.seg([['hide', 'Hide'], ['guide', 'Guide'], ['delete', 'Delete']], P.orig, function (v) { P.orig = v; save(); }, 'decseg');
    api.ui.hint(segOrig.el, 'What happens to the original layer: hidden, turned into a guide layer, or deleted');
    var stag = api.ui.num('Stagger', 0, 60, 1, P.stagger, 'f', function (v) { P.stagger = v; save(); }, 0);
    api.ui.hint(stag.row, 'Start each new layer N frames after the previous one (0 = all together). Double-click resets.');

    wrap.appendChild(labelled('Text', segMode.el));
    wrap.appendChild(labelled('Original', segOrig.el));
    wrap.appendChild(stag.row);

    var btns = api.h('div', 'dec-btns'); btns.style.cssText = 'display:flex;gap:8px;margin-top:2px';
    var goT = api.h('button', 'tgo tint', 'Split text'); goT.type = 'button';
    var goS = api.h('button', 'tgo', 'Split shapes'); goS.type = 'button';
    goT.style.cssText = goS.style.cssText = 'flex:1 1 0;width:auto;margin:0;white-space:nowrap;min-width:0';
    api.ui.hint(goT, 'Select text layer(s) in the comp, then split them. Pieces keep font, size, colours, tracking and stay exactly in place.');
    api.ui.hint(goS, 'Select shape layer(s): every top-level group becomes its own layer (same transform, nothing moves).');
    function args(extra) { return (extra || '') + 'orig=' + P.orig + ';stagger=' + P.stagger; }
    goT.onclick = function () { api.run(goT, JSX, 'siphonDecText', args('mode=' + P.mode + ';')); };
    goS.onclick = function () { api.run(goS, JSX, 'siphonDecShape', args('')); };
    btns.appendChild(goT); btns.appendChild(goS);
    wrap.appendChild(btns);

    var note = api.h('div', 'tnote', 'Paragraph (box) text and animated anchor/scale/rotation are skipped with a message. One undo step.');
    wrap.appendChild(note);
    body.appendChild(wrap);
  }

  window.SiphonTools.register({ id: 'decompose', title: 'Decompose', order: 95, hosts: ['AE'], build: build });
})();
