/* Siphon Settings > Shortcuts tab. Fills #setShortcuts (tab switching lives in js/theme.js).
   One simple list: icon + name on the left, shortcut key field (and a chevron that opens the row card) on the right.
   Rows come from window.SiphonFxSettings.build(el, ctx) and window.SiphonWheelSettings.build(el, ctx).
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
  function svg(path) {
    var s = mkEl('span', 'sc-ico');
    s.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
    return s;
  }
  /* chevron dropdown: expands the row's card with its extra settings. items: [{label, fn}] */
  function menu(host, items) {
    var b = mkEl('button', 'sc-dots sc-chev');
    b.type = 'button'; b.title = 'Settings'; b.setAttribute('aria-label', 'Row settings'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    var card = null;
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var row = b.closest ? b.closest('.sc-row') : null;
      if (card) {
        var old = card; card = null;
        old.classList.remove('open'); b.classList.remove('open'); b.setAttribute('aria-expanded', 'false');
        var gone = function () { try { old.parentNode.removeChild(old); } catch (x) {} };
        old.addEventListener('transitionend', function (ev) { if (ev.target === old) gone(); });
        setTimeout(gone, 400);
        return;
      }
      card = mkEl('div', 'sc-card');
      var inner = mkEl('div', 'sc-card-in');
      items.forEach(function (it) {
        var i = mkEl('button', 'sc-mi', it.label); i.type = 'button';
        i.addEventListener('click', function () { try { it.fn(); } catch (x) {} });
        inner.appendChild(i);
      });
      card.appendChild(inner);
      (row || document.body).appendChild(card);
      void card.offsetHeight;
      card.classList.add('open');
      b.classList.add('open'); b.setAttribute('aria-expanded', 'true');
    });
    host.appendChild(b);
    return b;
  }

  function row(root, icon, name, sub) {
    var r = mkEl('div', 'sc-row');
    var main = mkEl('div', 'sc-main');
    main.appendChild(svg(icon));
    var t = mkEl('div', 'sc-t');
    t.appendChild(mkEl('div', 'sc-name', name));
    if (sub) t.appendChild(mkEl('div', 'sc-sub', sub));
    main.appendChild(t);
    var right = mkEl('div', 'sc-right');
    var notes = mkEl('div', 'sc-notes');
    r.appendChild(main); r.appendChild(right); r.appendChild(notes);
    root.appendChild(r);
    return { notes: notes, ctx: { right: right, menu: menu } };
  }

  function build() {
    var root = document.getElementById('setShortcuts');
    if (!root || built) return;
    built = true;
    var fx = window.SiphonFxSettings, wh = window.SiphonWheelSettings, list = mkEl('div', 'sc-list'), r;
    root.appendChild(list);
    if (fx && fx.build) {
      r = row(list, '<path d="M4 6h16v12H4z"/><path d="M8 10l2.5 2L8 14M12.5 14H16"/>', 'FX console');
      try { fx.build(r.notes, r.ctx); } catch (e) { r.notes.appendChild(mkEl('div', 'sc-note', 'Could not load FX console settings.')); }
    }
    if (wh && wh.build) {
      r = row(list, '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 4v5.5M12 14.5V20M4 12h5.5M14.5 12H20"/>', 'Layer wheel');
      try { wh.build(r.notes, r.ctx); } catch (e2) { r.notes.appendChild(mkEl('div', 'sc-note', 'Could not load layer wheel settings.')); }
    }
    if (!list.firstChild) list.appendChild(mkEl('div', 'tnote', 'No shortcuts available.'));
  }

  window.SiphonShortcuts = { build: build };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
