/* Siphon Bounce (AE): applies an Overshoot or Wall bounce expression to the selected keyframed properties.
   Controls live in the layer's Effect Controls: "Bounce Amount" (% of travel), "Bounce Speed", "Bounce Damping" (also Bounciness in Wall mode), "Bounce Wall mode" (checkbox).
   Entry point takes ONE string "mode=overshoot|wall;amount=20;speed=3;damp=50" and returns "OK|msg" or "ERR|msg". ES3 only. One undo group, always ended.
   The maths must stay identical to bounceCurve() in js/tool-bounce.js (the preview). */

var SIPHON_BN_AMOUNT = "Bounce Amount";
var SIPHON_BN_SPEED = "Bounce Speed";
var SIPHON_BN_DAMP = "Bounce Damping";
var SIPHON_BN_WALL = "Bounce Wall mode";
var SIPHON_BN_OLD = ["Bounce Frequency", "Bounce Decay"];

function siphonBnExpr() {
  var L = [];
  L.push('var amt = Math.max(0, effect("' + SIPHON_BN_AMOUNT + '")(1)) / 100;');
  L.push('var spd = Math.max(0.1, effect("' + SIPHON_BN_SPEED + '")(1));');
  L.push('var dmp = Math.max(0, Math.min(100, effect("' + SIPHON_BN_DAMP + '")(1)));');
  L.push('var wall = effect("' + SIPHON_BN_WALL + '")(1) > 0;');
  L.push('var out = value;');
  L.push('var n = 0;');
  L.push('if (numKeys > 1) { n = nearestKey(time).index; if (key(n).time > time) { n--; } }');
  L.push('if (n >= 2) {');
  L.push('  var d = key(n).value - key(n - 1).value;');
  L.push('  var t = time - key(n).time;');
  L.push('  if (wall) {');
  L.push('    var r = Math.max(0.05, 0.85 - 0.0075 * dmp);');
  L.push('    var s = 0, dur = 1 / spd, h = amt, k = 0;');
  L.push('    while (k < 14 && t >= s + dur) { s += dur; dur *= r; h *= r * r; k++; }');
  L.push('    if (k < 14 && h > 0.002) { var u = (t - s) / dur; out = value - d * (h * 4 * u * (1 - u)); }');
  L.push('  } else {');
  L.push('    var env = Math.exp(-(1 + dmp * 0.1) * t);');
  L.push('    if (env > 0.002) { out = value + d * (amt * env * Math.sin(2 * Math.PI * spd * t)); }');
  L.push('  }');
  L.push('}');
  L.push('out;');
  return L.join("\n");
}

function siphonBnArgs(s) {
  var o = {};
  var parts = String(s == null ? "" : s).split(";");
  for (var i = 0; i < parts.length; i++) {
    var k = parts[i].indexOf("=");
    if (k > 0) { o[parts[i].substring(0, k)] = parts[i].substring(k + 1); }
  }
  return o;
}

function siphonBnNum(v, d, lo, hi) {
  var n = parseFloat(v);
  if (isNaN(n)) { n = d; }
  if (n < lo) { n = lo; }
  if (n > hi) { n = hi; }
  return n;
}

/* adds the control when missing; always writes val (the panel sliders are the source of truth when Bounce is pressed) */
function siphonBnControl(layer, name, matchName, val) {
  var fx = layer.property("ADBE Effect Parade");
  var e = fx.property(name);
  if (!e) {
    e = fx.addProperty(matchName);
    e.name = name;
  }
  e.property(1).setValue(val);
  return e;
}

function siphonBnRemoveOld(layer) {
  var fx = layer.property("ADBE Effect Parade");
  for (var i = 0; i < SIPHON_BN_OLD.length; i++) {
    var e = fx.property(SIPHON_BN_OLD[i]);
    if (e) { e.remove(); }
  }
}

function siphonBnLayerOf(prop) {
  var p = prop;
  while (p.parentProperty) { p = p.parentProperty; }
  return p;
}

function siphonBnInsideBounceCtl(prop) {
  var p = prop;
  while (p) {
    if (p.name === SIPHON_BN_AMOUNT || p.name === SIPHON_BN_SPEED || p.name === SIPHON_BN_DAMP || p.name === SIPHON_BN_WALL) { return true; }
    p = p.parentProperty;
  }
  return false;
}

function siphonBnOkType(prop) {
  var t = prop.propertyValueType;
  return t === PropertyValueType.OneD || t === PropertyValueType.TwoD || t === PropertyValueType.ThreeD ||
    t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL || t === PropertyValueType.COLOR;
}

function siphonBounce(argStr) {
  if (typeof app === "undefined" || typeof app.beginUndoGroup !== "function") { return "ERR|Bounce needs After Effects"; }
  var a = siphonBnArgs(argStr);
  var wall = (a.mode === "wall") ? 1 : 0;
  var amount = siphonBnNum(a.amount, 20, 0, 100);
  var speed = siphonBnNum(a.speed, 3, 0.1, 12);
  var damp = siphonBnNum(a.damp, 50, 0, 100);
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a comp first"; }
  var sel = comp.selectedProperties;
  var targets = [];
  var noKeys = 0;
  for (var i = 0; i < sel.length; i++) {
    var p = sel[i];
    if (p.propertyType !== PropertyType.PROPERTY) { continue; }
    if (siphonBnInsideBounceCtl(p)) { continue; }
    if (!p.canSetExpression || !siphonBnOkType(p)) { continue; }
    if (p.numKeys < 2) { noKeys++; continue; }
    targets.push(p);
  }
  if (targets.length === 0) {
    if (noKeys > 0) { return "ERR|Select a property with at least 2 keyframes"; }
    return "ERR|Select a keyframed property in the timeline first";
  }
  var expr = siphonBnExpr();
  var done = 0, failed = "";
  app.beginUndoGroup("Siphon Bounce");
  try {
    for (var j = 0; j < targets.length; j++) {
      var prop = targets[j];
      var layer = siphonBnLayerOf(prop);
      siphonBnRemoveOld(layer);
      siphonBnControl(layer, SIPHON_BN_AMOUNT, "ADBE Slider Control", amount);
      siphonBnControl(layer, SIPHON_BN_SPEED, "ADBE Slider Control", speed);
      siphonBnControl(layer, SIPHON_BN_DAMP, "ADBE Slider Control", damp);
      siphonBnControl(layer, SIPHON_BN_WALL, "ADBE Checkbox Control", wall);
      prop.expression = expr;
      if (prop.expressionError && String(prop.expressionError).length > 0) {
        failed = String(prop.expressionError);
        prop.expression = "";
      } else {
        done++;
      }
    }
  } catch (e) {
    app.endUndoGroup();
    return "ERR|Bounce failed: " + e.toString();
  }
  app.endUndoGroup();
  if (done === 0) { return "ERR|Expression error: " + failed; }
  var word = (wall === 1) ? "Wall" : "Overshoot";
  return "OK|" + word + " bounce on " + done + (done === 1 ? " property" : " properties") + ". Tweak it in Effect Controls";
}
