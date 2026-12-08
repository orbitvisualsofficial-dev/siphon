/* Siphon Tools: Decompose card (After Effects). One button: a text layer with several words splits into words, a single-word text layer splits into
   characters, a shape layer splits into its groups. The original layer is always deleted. No options, no stagger.
   Calls jsx/decompose.jsx siphonDecAuto. No globals except SiphonTools registration. */
(function () {
  'use strict';
  if (!window.SiphonTools) return;
  var JSX = 'decompose.jsx';

  function build(body, api) {
    var go = api.h('button', 'tgo tint', 'Decompose'); go.type = 'button';
    go.style.cssText = 'width:100%;margin:0;white-space:nowrap';
    api.ui.hint(go, 'Select text or shape layers. Text with several words splits into words, a single word splits into characters, a shape layer splits into its groups. The original layer is deleted.');
    go.onclick = function () { api.run(go, JSX, 'siphonDecAuto', ''); };
    body.appendChild(go);
  }

  /* Decompose lives on the layer wheel now (js/tool-wheel.js runs siphonDecAuto); no card in the Tools tab. */
  void build;
})();
