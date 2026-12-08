/* Siphon Tools: Comp card (After Effects). Precomp (name + button), Uncomp, Purge caches (inline confirm, no alert). Calls jsx/comp.jsx.
   Styles are injected from here (this module owns no css file). */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 'comp.jsx';

  var CSS = '' +
    '.cmp-col{display:flex;flex-direction:column;gap:8px;min-width:0}' +
    '.cmp-row{display:flex;gap:8px;min-width:0;align-items:stretch}' +
    '.cmp-name{flex:1 1 auto;min-width:0;height:34px;box-sizing:border-box;padding:0 10px;border:0;border-radius:var(--r2);background:var(--s2);color:var(--t1);font:inherit;font-size:13px;outline:none}' +
    '.cmp-name:focus{box-shadow:0 0 0 1px var(--accent) inset}' +
    '.cmp-name::placeholder{color:var(--t3,var(--t2))}' +
    '.cmp-b{flex:0 0 auto;height:34px;padding:0 14px;border:0;border-radius:var(--r2);background:var(--s2);color:var(--t1);font:inherit;font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer;transition:transform 80ms var(--ease),background-color 200ms}' +
    '.cmp-b:hover{background:var(--s3)}.cmp-b:active{transform:scale(.97)}' +
    '.cmp-b.tint{background:var(--accent);color:#fff}.cmp-b.tint:hover{background:var(--accent-hi,var(--accent))}' +
    '.cmp-b.full{flex:1 1 auto;width:100%}' +
    '.cmp-b.busy{opacity:.6;pointer-events:none}' +
    '.cmp-b.warn{background:#c0392b;color:#fff}' +
    '.cmp-q{flex:1 1 auto;display:flex;align-items:center;font-size:12px;color:var(--t2);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';

  function build(body, api) {
    if (!document.getElementById('cmpCss')) { var st = api.h('style'); st.id = 'cmpCss'; st.textContent = CSS; document.head.appendChild(st); }
    var col = api.h('div', 'cmp-col');

    /* Precomp: name + button (moves all attributes into the new comp) */
    var r1 = api.h('div', 'cmp-row');
    var name = api.h('input', 'cmp-name'); name.type = 'text'; name.placeholder = 'Precomp'; name.maxLength = 80; name.setAttribute('aria-label', 'Precomp name');
    var pre = api.h('button', 'cmp-b tint', 'Precomp'); pre.type = 'button';
    api.ui.hint(pre, 'Precompose the selected layers (move all attributes into the new comp)');
    function doPre() { api.run(pre, JSX, 'siphonPrecomp', 'name=' + encodeURIComponent(name.value.replace(/^\s+|\s+$/g, '') || 'Precomp')); }
    pre.onclick = doPre;
    name.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); doPre(); } e.stopPropagation(); };
    r1.appendChild(name); r1.appendChild(pre);

    /* Sep comp: each selected layer into its own comp */
    var r2 = api.h('div', 'cmp-row'), sep = api.h('button', 'cmp-b full', 'Sep comp'); sep.type = 'button';
    api.ui.hint(sep, 'Precompose each selected layer into its own comp (one comp per layer, named after the layer)');
    sep.onclick = function () { api.run(sep, JSX, 'siphonSepComp', ''); };

    /* Uncomp */
    var un = api.h('button', 'cmp-b full', 'Uncomp'); un.type = 'button';
    api.ui.hint(un, 'Select precomp layer(s): copies their layers into this comp with timing, order and transforms kept, then removes the precomp layer');
    un.onclick = function () { api.run(un, JSX, 'siphonUncomp', ''); };

    /* Purge with inline confirm */
    var r3 = api.h('div', 'cmp-row'), pg = api.h('button', 'cmp-b full', 'Purge caches'); pg.type = 'button';
    api.ui.hint(pg, 'Empty the undo history, image cache, disk cache and snapshots');
    var q = api.h('span', 'cmp-q', 'Clears undo history too.'), yes = api.h('button', 'cmp-b warn', 'Purge'), no = api.h('button', 'cmp-b', 'Cancel'), to = 0;
    yes.type = 'button'; no.type = 'button';
    function idle() { clearTimeout(to); r3.innerHTML = ''; r3.appendChild(pg); }
    function ask() { r3.innerHTML = ''; r3.appendChild(q); r3.appendChild(no); r3.appendChild(yes); clearTimeout(to); to = setTimeout(idle, 6000); }
    pg.onclick = ask; no.onclick = idle;
    yes.onclick = function () { idle(); api.run(pg, JSX, 'siphonPurge', ''); };
    r3.appendChild(pg);

    r2.appendChild(sep); r2.appendChild(un);
    col.appendChild(r1); col.appendChild(r2); col.appendChild(r3);
    body.appendChild(col);
  }

  window.SiphonTools.register({ id: 'comp', title: 'Comp', order: 90, hosts: ['AE'], build: build });
})();
