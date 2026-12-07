/* Siphon text animations (After Effects). ES3 only. Entry: siphonTextAnim(argString) -> "OK|msg" or "ERR|msg".
   args: unit=char|word|line; mode=in|out|both; dur=seconds (whole-text reveal time); stagger=0..100; ease=0..100;
         blur=px; scale=percent start scale; drift=px (positive = rises into place); op=0|1 (fade); track=tracking amount from (0 = none);
         sheen=0..100 (fill brightness sweep, 0 = off); clear=1 (only remove Siphon text animators).

   MatchNames used (from the AE scripting guide; the required ones are checked and we fail with ERR if missing):
     ADBE Text Properties > ADBE Text Animators > ADBE Text Animator
       ADBE Text Selectors > ADBE Text Selector (Range Selector)
         ADBE Text Percent Start / ADBE Text Percent End / ADBE Text Percent Offset   (required)
         ADBE Text Range Type2  = "Based On": 1 chars, 2 chars excl. spaces, 3 words, 4 lines   (required, read back after set)
         ADBE Text Selector Smoothness (optional, fallback: display name "Smoothness"), ADBE Text Range Shape (optional)
       ADBE Text Animator Properties > ADBE Text Opacity, ADBE Text Scale 3D, ADBE Text Position 3D,
         ADBE Text Tracking Amount, ADBE Text Fill Brightness
     Effects: ADBE Gaussian Blur 2 > ADBE Gaussian Blur 2-0001 (Blurriness), ADBE Gaussian Blur 2-0002 (Dimensions)
   Selection maths: animators carry the "hidden" look (opacity 0, scale s, position +drift, blur...). Range Start 0, End 100.
   IN : Range Start 0 -> 100 (End 100): the selected span shrinks from the left, so earlier units settle first. (AE 2027 clamps Offset to +-100.)
   OUT: Range End 0 -> 100 (Start 0): the selected span grows from the left, so earlier units leave first.
   Ease: key1 out-ease speed = avg slope * (1 + e/50) at 33% influence, key2 in-ease speed 0 at 33+0.6e % (strong ease-out).
   Speed sign: keyframe speed is value/sec signed along the direction of travel; for the monotone key pairs here the sign is that of (v2-v1).
   Layer blur is one Gaussian Blur effect for the whole layer (text animators have no blur). */
function clampEase(v) { return v < 0 ? 0 : (v > 100 ? 100 : v); }
function siphonTaNum(s, d) { var n = parseFloat(s); if (isNaN(n)) { return d; } return n; }
function siphonTaArgs(s) {
  var o = {}; var parts = String(s || "").split(";"); var i, p, k;
  for (i = 0; i < parts.length; i++) { p = parts[i]; k = p.indexOf("="); if (k > 0) { o[p.substring(0, k)] = p.substring(k + 1); } }
  return o;
}
function siphonTaFind(grp, matchNames, dispName) {
  var i, p;
  for (i = 0; i < matchNames.length; i++) { p = null; try { p = grp.property(matchNames[i]); } catch (e1) { p = null; } if (p) { return p; } }
  if (dispName) { for (i = 1; i <= grp.numProperties; i++) { p = grp.property(i); if (p && p.name === dispName) { return p; } } }
  /* Smoothness / Shape live inside the selector's "Advanced" group */
  var adv = null; try { adv = grp.property("ADBE Text Range Advanced"); } catch (e2) { adv = null; }
  if (adv) {
    for (i = 0; i < matchNames.length; i++) { p = null; try { p = adv.property(matchNames[i]); } catch (e3) { p = null; } if (p) { return p; } }
    if (dispName) { for (i = 1; i <= adv.numProperties; i++) { p = adv.property(i); if (p && p.name === dispName) { return p; } } }
  }
  return null;
}
var siphonTaStep = "", siphonTaWarn = [], siphonTaBlurOk = false;
/* AE 2027: a freshly added animator can come with an EMPTY selector group, so property(1) fails with "The range has no values". Add the range selector ourselves when missing. */
function siphonTaSelector(an) {
  var sels = null, sel = null;
  siphonTaStep = "finding the selector group";
  try { sels = an.property("ADBE Text Selectors"); } catch (e0) { sels = null; }
  if (!sels) { throw new Error("Animator has no selector group (ADBE Text Selectors)"); }
  siphonTaStep = "getting the range selector";
  if (sels.numProperties > 0) { try { sel = sels.property(1); } catch (e1) { sel = null; } }
  if (!sel) {
    siphonTaStep = "adding a range selector";
    try { sel = sels.addProperty("ADBE Text Selector"); } catch (e2) { sel = null; }
  }
  if (!sel) { throw new Error("Could not get or add a range selector (ADBE Text Selector)"); }
  return sel;
}
function siphonTaPropsGroup(an) {
  var g = null;
  siphonTaStep = "finding the animator properties group";
  try { g = an.property("ADBE Text Animator Properties"); } catch (e0) { g = null; }
  if (!g) { throw new Error("Animator has no properties group (ADBE Text Animator Properties)"); }
  return g;
}
function siphonTaAddProp(grp, mn) {
  var p = null;
  try { p = grp.addProperty(mn); } catch (e) { p = null; }
  /* AE 2027 throws "invalid numeric result" from addProperty("ADBE Text Blur") although the property is added: look it up */
  if (!p) { try { p = grp.property(mn); } catch (e9) { p = null; } }
  if (!p) { throw new Error("This After Effects build lacks text property " + mn); }
  return p;
}
function siphonTaKeys(prop, t1, v1, t2, v2, ease) {
  var e = ease; if (e < 0) { e = 0; } if (e > 100) { e = 100; }
  var dt = t2 - t1; if (dt < 0.04) { dt = 0.04; }
  var slope = (v2 - v1) / dt;
  prop.setValueAtTime(t1, v1); prop.setValueAtTime(t2, v2);
  var a = prop.nearestKeyIndex(t1), b = prop.nearestKeyIndex(t2);
  var i1 = 33.3, i2 = 33.3 + e * 0.6; if (i2 > 93) { i2 = 93; }
  try {
    prop.setTemporalEaseAtKey(a, [new KeyframeEase(0, 33.3)], [new KeyframeEase(slope * (1 + e / 50), i1)]);
    prop.setTemporalEaseAtKey(b, [new KeyframeEase(0, i2)], [new KeyframeEase(0, 33.3)]);
  } catch (eEase) { siphonTaWarn.push("easing curve not applied (keys are linear)"); }
}
function siphonTaMakeAnimator(layer, name, o, state, isIn, t1, t2, tag) {
  /* state: {op, scale, drift, track, bright} look while hidden; returns the animator */
  var tp = layer.property("ADBE Text Properties");
  var anims = tp.property("ADBE Text Animators");
  var an = anims.addProperty("ADBE Text Animator");
  if (!an) { throw new Error("Could not add a text animator"); }
  an.name = "Siphon TA " + tag + " " + name;
  var sel = siphonTaSelector(an);
  var pS = siphonTaFind(sel, ["ADBE Text Percent Start"], "Start");
  var pE = siphonTaFind(sel, ["ADBE Text Percent End"], "End");
  var pO = siphonTaFind(sel, ["ADBE Text Percent Offset"], "Offset");
  var pB = siphonTaFind(sel, ["ADBE Text Range Type2"], "Based On");
  if (!pS || !pE || !pO) { throw new Error("Range selector Start/End/Offset not found (ADBE Text Percent Start/End/Offset)"); }
  if (!pB) { throw new Error("Range selector Based On not found (ADBE Text Range Type2)"); }
  var bv = 3; if (o.unit === "char") { bv = 1; } if (o.unit === "line") { bv = 4; }
  pB.setValue(bv);
  if (pB.value !== bv) { throw new Error("Could not set Based On (value stayed " + pB.value + "); set it by hand or use another split"); }
  /* Ramp shape: every unit fades at its own point of one continuous ramp, so neighbours overlap smoothly (like the preview).
     Window [0,W] sweeps with Offset -W -> 100 (AE 2027 limits Offset to +-100): all units hidden at the start, all settled at the end.
     W = how wide the ramp is: narrower = more stagger. IN uses Ramp Up (early units settle first); OUT uses Ramp Down (early units leave first). */
  var W = 100 * (1 - 0.7 * o.stagger / 100) / (0.7 * o.stagger / 100 + 0.0001); if (W > 100) { W = 100; } if (W < 12) { W = 12; }
  pS.setValue(0); pE.setValue(W);
  var pShp = siphonTaFind(sel, ["ADBE Text Range Shape"], "Shape");
  if (pShp) { try { pShp.setValue(isIn ? 2 : 3); } catch (eSh) { siphonTaWarn.push("ramp shape not set"); } }
  var pSm = siphonTaFind(sel, ["ADBE Text Selector Smoothness"], "Smoothness");
  /* smoothness = share of the sweep each unit spends fading (matches the panel preview); Ease Low/High shape each unit's own fade like the preview's ease-out */
  var sm = 100;
  if (pSm) { try { pSm.setValue(sm); } catch (e1) {} }
  var pEz = siphonTaFind(sel, [isIn ? "ADBE Text Levels Min Ease" : "ADBE Text Levels Max Ease"], isIn ? "Ease Low" : "Ease High");
  if (pEz) { try { pEz.setValue(clampEase(o.ease)); } catch (e2) {} }
  var props = siphonTaPropsGroup(an);
  siphonTaStep = "adding animator properties";
  if (state.op) { siphonTaAddProp(props, "ADBE Text Opacity").setValue(0); }
  if (state.scale !== 100) { var ps = siphonTaAddProp(props, "ADBE Text Scale 3D"); ps.setValue([state.scale, state.scale, state.scale]); }
  if (state.drift !== 0) { var pp = siphonTaAddProp(props, "ADBE Text Position 3D"); pp.setValue([0, state.drift, 0]); }
  if (state.track !== 0) { siphonTaAddProp(props, "ADBE Text Tracking Amount").setValue(state.track); }
  if (state.blur > 0) { try { siphonTaAddProp(props, "ADBE Text Blur").setValue([state.blur, state.blur]); siphonTaBlurOk = true; } catch (eBl) { siphonTaWarn.push("per-letter blur unavailable, using layer blur"); } }
  if (state.rot) { try { siphonTaAddProp(props, "ADBE Text Rotation").setValue(state.rot); } catch (eR) { siphonTaWarn.push("rotation skipped"); } }
  if (state.skew) { try { siphonTaAddProp(props, "ADBE Text Skew").setValue(state.skew); } catch (eK) { siphonTaWarn.push("skew skipped"); } }
  siphonTaStep = "keyframing the range offset";
  /* AE 2027 limits Offset to -100..100 (it throws "Value 133 out of range"), so animate the window edge instead:
     IN shrinks the range from the left (Start 0 -> 100, End stays 100); OUT grows it from the left (End 0 -> 100, Start stays 0). */
  pO.setValueAtTime(t1, -W); pO.setValueAtTime(t2, 100);
  return an;
}
function siphonTaSheen(layer, o, t1, t2, tag) {
  var tp = layer.property("ADBE Text Properties");
  var an = tp.property("ADBE Text Animators").addProperty("ADBE Text Animator");
  if (!an) { throw new Error("Could not add a text animator"); }
  an.name = "Siphon TA " + tag + " Sheen";
  var sel = siphonTaSelector(an);
  var pS = siphonTaFind(sel, ["ADBE Text Percent Start"], "Start");
  var pE = siphonTaFind(sel, ["ADBE Text Percent End"], "End");
  var pO = siphonTaFind(sel, ["ADBE Text Percent Offset"], "Offset");
  var pB = siphonTaFind(sel, ["ADBE Text Range Type2"], "Based On");
  if (!pS || !pE || !pO || !pB) { throw new Error("Sheen selector properties not found"); }
  pB.setValue(1);
  if (pB.value !== 1) { throw new Error("Could not set Based On for the sheen"); }
  pS.setValue(0); pE.setValue(30);
  var pSm = siphonTaFind(sel, ["ADBE Text Selector Smoothness"], "Smoothness");
  if (pSm) { try { pSm.setValue(100); } catch (e1) {} }
  siphonTaAddProp(siphonTaPropsGroup(an), "ADBE Text Fill Brightness").setValue(o.sheen);
  siphonTaKeys(pO, t1, -40, t2, 100, 30);
  return an;
}
/* spring pop: a triangle-shaped selector window travels just behind the reveal front and scales each unit past 100% so it overshoots as it lands */
function siphonTaPop(layer, o, t1, t2, tag) {
  var an = layer.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator");
  if (!an) { throw new Error("Could not add a text animator"); }
  an.name = "Siphon TA " + tag + " Pop";
  var sel = siphonTaSelector(an);
  var pS = siphonTaFind(sel, ["ADBE Text Percent Start"], "Start");
  var pE = siphonTaFind(sel, ["ADBE Text Percent End"], "End");
  var pO = siphonTaFind(sel, ["ADBE Text Percent Offset"], "Offset");
  var pB = siphonTaFind(sel, ["ADBE Text Range Type2"], "Based On");
  if (!pS || !pE || !pO || !pB) { throw new Error("Pop selector properties not found"); }
  var bv = 3; if (o.unit === "char") { bv = 1; } if (o.unit === "line") { bv = 4; }
  pB.setValue(bv);
  pS.setValue(0); pE.setValue(40);
  var pSh = siphonTaFind(sel, ["ADBE Text Range Shape"], "Shape");
  if (pSh) { try { pSh.setValue(4); } catch (e1) {} }
  var sm = 100 - o.stagger * 0.9; if (sm < 8) { sm = 8; }
  var pad = 10 + sm * 0.5;
  siphonTaAddProp(siphonTaPropsGroup(an), "ADBE Text Scale 3D").setValue([o.pop, o.pop, o.pop]);
  /* the pop window rides the same sweep as the reveal, so each unit overshoots right as it settles */
  var Wp = 100 * (1 - 0.7 * o.stagger / 100) / (0.7 * o.stagger / 100 + 0.0001); if (Wp > 100) { Wp = 100; } if (Wp < 12) { Wp = 12; }
  pO.setValueAtTime(t1, -Wp); pO.setValueAtTime(t2, 100);
  return an;
}
function siphonTaBlur(layer, o, tag, tin, tout, T) {
  var fx = layer.property("ADBE Effect Parade");
  var e = fx.addProperty("ADBE Gaussian Blur 2");
  if (!e) { throw new Error("Gaussian Blur effect not available (ADBE Gaussian Blur 2)"); }
  e.name = "Siphon TA " + tag + " Blur";
  var pb = siphonTaFind(e, ["ADBE Gaussian Blur 2-0001"], "Blurriness");
  if (!pb) { throw new Error("Blurriness property not found (ADBE Gaussian Blur 2-0001)"); }
  var pd = siphonTaFind(e, ["ADBE Gaussian Blur 2-0002"], "Blur Dimensions");
  var pr = null; try { pr = e.property("ADBE Gaussian Blur 2-0003"); } catch (e2) { pr = null; }
  if (pr) { try { pr.setValue(0); } catch (e3) {} }
  var d = o.blur;
  if (o.mode === "in" || o.mode === "both") { siphonTaKeys(pb, tin, d, tin + T, 0, o.ease); }
  if (o.mode === "out" || o.mode === "both") {
    if (o.mode === "out") { pb.setValueAtTime(tout - T - 0.04, 0); }
    siphonTaKeys(pb, tout - T, 0, tout, d, 100 - o.ease * 0.5);
  }
  if (o.mode === "out") { pb.setValueAtTime(tout - T - 0.04, 0); }
  return e;
}
function siphonTaIsOurs(name, tag) { return String(name).indexOf("Siphon TA ") === 0 && (tag === null || String(name).indexOf("Siphon TA " + tag + " ") !== 0); }
function siphonTaRemoveOwn(layer, keepTag) {
  /* remove Siphon TA animators/effects, except those with keepTag (pass null to remove all) */
  var i, p, grp = layer.property("ADBE Text Properties").property("ADBE Text Animators");
  for (i = grp.numProperties; i >= 1; i--) { p = grp.property(i); if (p && siphonTaIsOurs(p.name, keepTag)) { p.remove(); } }
  var fx = layer.property("ADBE Effect Parade");
  for (i = fx.numProperties; i >= 1; i--) { p = fx.property(i); if (p && siphonTaIsOurs(p.name, keepTag)) { p.remove(); } }
}
function siphonTextAnim(argStr) {
  var started = false, done = [], comp, a, layers = [], i, n = 0, tag, o = {};
  try {
    if (typeof app === "undefined" || typeof app.beginUndoGroup !== "function") { return "ERR|Text animations need After Effects"; }
    comp = app.project ? app.project.activeItem : null;
    if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition first"; }
    siphonTaStep = "reading settings"; siphonTaWarn = [];
    a = siphonTaArgs(argStr);
    for (i = 0; i < comp.selectedLayers.length; i++) {
      if (comp.selectedLayers[i].property("ADBE Text Properties")) { layers.push(comp.selectedLayers[i]); }
    }
    if (layers.length === 0) { return "ERR|Select one or more text layers"; }
    o.unit = a.unit; if (o.unit !== "char" && o.unit !== "line") { o.unit = "word"; }
    o.mode = a.mode; if (o.mode !== "out" && o.mode !== "both") { o.mode = "in"; }
    o.dur = siphonTaNum(a.dur, 0.8); if (o.dur < 0.1) { o.dur = 0.1; } if (o.dur > 6) { o.dur = 6; }
    o.stagger = siphonTaNum(a.stagger, 60); if (o.stagger < 0) { o.stagger = 0; } if (o.stagger > 100) { o.stagger = 100; }
    o.ease = siphonTaNum(a.ease, 60);
    o.blur = siphonTaNum(a.blur, 0); if (o.blur < 0) { o.blur = 0; } if (o.blur > 250) { o.blur = 250; }
    o.scale = siphonTaNum(a.scale, 100); if (o.scale < 10) { o.scale = 10; } if (o.scale > 400) { o.scale = 400; }
    o.drift = siphonTaNum(a.drift, 0);
    o.op = (a.op !== "0");
    o.track = siphonTaNum(a.track, 0);
    o.sheen = siphonTaNum(a.sheen, 0);
    o.rot = siphonTaNum(a.rot, 0); if (o.rot < -720) { o.rot = -720; } if (o.rot > 720) { o.rot = 720; }
    o.skew = siphonTaNum(a.skew, 0); if (o.skew < -75) { o.skew = -75; } if (o.skew > 75) { o.skew = 75; }
    o.pop = siphonTaNum(a.pop, 0); if (o.pop < 0) { o.pop = 0; } if (o.pop > 300) { o.pop = 300; }
    app.beginUndoGroup("Siphon text animation");
    started = true;
    tag = "t" + (new Date().getTime() % 100000000);
    if (a.clear === "1") {
      for (i = 0; i < layers.length; i++) { siphonTaRemoveOwn(layers[i], null); n++; }
      app.endUndoGroup(); started = false;
      return "OK|Removed from " + n + " layer(s)";
    }
    for (i = 0; i < layers.length; i++) {
      var L = layers[i], span = L.outPoint - L.inPoint, T = o.dur;
      if (span <= 0.2) { throw new Error("Layer '" + L.name + "' is too short"); }
      var maxT = span * 0.9; if (o.mode === "both") { maxT = span * 0.45; }
      if (T > maxT) { T = maxT; }
      var tin = L.inPoint, tout = L.outPoint; siphonTaBlurOk = false;
      done.push(L);
      /* scale/rotation/skew pivot: AE defaults to each character, which spreads words apart; group by the chosen unit like the preview does */
      siphonTaStep = "setting anchor point grouping";
      try { L.property("ADBE Text Properties").property("ADBE Text More Options").property("ADBE Text Anchor Point Option").setValue(o.unit === "char" ? 1 : (o.unit === "line" ? 3 : 2)); } catch (eAg) { siphonTaWarn.push("anchor grouping not set"); }
      /* AE pivots at the baseline; the preview pivots at the middle of the letters (about 0.37 em above the baseline): Grouping Alignment -43% moves the pivot there */
      try { L.property("ADBE Text Properties").property("ADBE Text More Options").property("ADBE Text Anchor Point Align").setValue([0, -43]); } catch (eAl) { siphonTaWarn.push("pivot alignment not set"); }
      if (o.mode === "in" || o.mode === "both") {
        siphonTaStep = "building the In animator";
        siphonTaMakeAnimator(L, "In", o, { op: o.op, scale: o.scale, drift: o.drift, track: o.track, rot: o.rot, skew: o.skew, blur: o.blur }, true, tin, tin + T, tag);
        if (o.pop > 100) { siphonTaStep = "pop"; try { siphonTaPop(L, o, tin, tin + T, tag); } catch (eP) { siphonTaWarn.push("pop skipped: " + eP.message); } }
        if (o.sheen > 0) { siphonTaStep = "sheen"; try { siphonTaSheen(L, o, tin + T * 0.35, tin + T * 1.6, tag); } catch (eS) { siphonTaWarn.push("sheen skipped: " + eS.message); } }
      }
      if (o.mode === "out" || o.mode === "both") {
        var so = 200 - o.scale; if (so < 10) { so = 10; }
        siphonTaMakeAnimator(L, "Out", o, { op: o.op, scale: so, drift: -o.drift, track: o.track, rot: -o.rot, skew: -o.skew, blur: o.blur }, false, tout - T, tout, tag);
      }
      if (o.blur > 0 && !siphonTaBlurOk) { siphonTaStep = "blur"; try { siphonTaBlur(L, o, tag, tin, tout, T); } catch (eB) { siphonTaWarn.push("blur skipped: " + eB.message); } }
    }
    siphonTaStep = "removing the previous animation";
    for (i = 0; i < layers.length; i++) { siphonTaRemoveOwn(layers[i], tag); n++; }
    app.endUndoGroup(); started = false;
    return "OK|Applied to " + n + " text layer(s)" + (siphonTaWarn.length ? " (" + siphonTaWarn.join("; ") + ")" : "");
  } catch (err) {
    var m = String(err.message || err) + (siphonTaStep ? " [at: " + siphonTaStep + "]" : "");
    try { for (i = 0; i < done.length; i++) { siphonTaKeep(done[i], tag); } } catch (e2) {}
    if (started) { try { app.endUndoGroup(); } catch (e3) {} }
    return "ERR|" + m;
  }
}
/* failure cleanup: remove only what this run added (items carrying the run tag), keep the previous animation */
function siphonTaKeep(layer, tag) {
  var i, p, grp = layer.property("ADBE Text Properties").property("ADBE Text Animators");
  for (i = grp.numProperties; i >= 1; i--) { p = grp.property(i); if (p && String(p.name).indexOf("Siphon TA " + tag + " ") === 0) { p.remove(); } }
  var fx = layer.property("ADBE Effect Parade");
  for (i = fx.numProperties; i >= 1; i--) { p = fx.property(i); if (p && String(p.name).indexOf("Siphon TA " + tag + " ") === 0) { p.remove(); } }
}
