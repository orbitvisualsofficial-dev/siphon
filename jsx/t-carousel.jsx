// Siphon Carousel (After Effects). ES3 only. Rewrite (round 2).
// Layouts: 0 Column, 1 Row, 2 Circle (2D), 3 Ring (3D), 4 Sphere (3D). Controls on "Carousel Controls": Radius, Scale, Offset (+ Style, Count).
// Layers are only MOVED (position) and scaled; orientation is never touched, so they stay upright and face front.
// Entries: siphonCarCreate("style=0;radius=400;scale=100;offset=0"), siphonCarSet(same keys), siphonCarRemove("").
// Return "OK|message" or "ERR|message". One undo group per call, always ended.

var SIPHON_CAR_CTRL = "Carousel Controls";
var SIPHON_CAR_IDX = "Carousel Index";

function siphonCarQ(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, "\\\""); }

function siphonCarParse(s) {
  var o = {}, parts = String(s == null ? "" : s).split(";"), i, kv, p;
  for (i = 0; i < parts.length; i++) {
    p = parts[i]; kv = p.indexOf("=");
    if (kv > 0) { o[p.substring(0, kv)] = p.substring(kv + 1); }
  }
  return o;
}

function siphonCarNum(o, k, def) {
  var v = parseFloat(o[k]);
  if (isNaN(v)) { return def; }
  return v;
}

function siphonCarIsAE() {
  return (typeof app !== "undefined") && (typeof app.beginUndoGroup === "function");
}

// Ring 3D / Sphere 3D: the controller null is a 3D layer. Move it, or rotate it (X/Y/Z rotation, Orientation) to align the carousel in 3D space.
// Position expression (same maths as js/tool-carousel.js siphonCarPos, offset in degrees, 360 = one full turn / N items).
function siphonCarPosExpr(ctrlName) {
  var s = "";
  s += "var c = thisComp.layer(\"" + siphonCarQ(ctrlName) + "\");\n";
  s += "function v(n) { return c.effect(n)(1).value; }\n";
  s += "var N = Math.max(1, Math.round(v(\"Count\")));\n";
  s += "var i = effect(\"" + SIPHON_CAR_IDX + "\")(1).value;\n";
  s += "var R = v(\"Radius\"), off = v(\"Offset\"), st = Math.round(v(\"Style\"));\n";
  s += "var an = c.transform.anchorPoint;\n";
  s += "var az = 0; if (an.length > 2) { az = an[2]; }\n";
  s += "var x = 0, y = 0, z = 0, d, a, yy, r, phi;\n";
  s += "if (st === 0 || st === 1) {\n";
  s += "  d = i - (N - 1) / 2 - off / 360 * N;\n";
  s += "  d = d - N * Math.round(d / N);\n";
  s += "  if (st === 0) { y = d * R; } else { x = d * R; }\n";
  s += "} else if (st === 2) {\n";
  s += "  a = (i * 360 / N + off) * Math.PI / 180; x = Math.sin(a) * R; y = -Math.cos(a) * R;\n";
  s += "} else if (st === 3) {\n";
  s += "  a = (i * 360 / N + off) * Math.PI / 180; x = Math.sin(a) * R; z = -Math.cos(a) * R;\n";
  s += "} else {\n";
  s += "  yy = 1 - 2 * (i + 0.5) / N; r = Math.sqrt(Math.max(0, 1 - yy * yy));\n";
  s += "  phi = i * 2.399963229728653 + off * Math.PI / 180;\n";
  s += "  x = Math.cos(phi) * r * R; y = -yy * R; z = Math.sin(phi) * r * R;\n";
  s += "}\n";
  // The layout lives in the controller's own space: toWorld applies its position, rotation, orientation and scale,
  // so tilting / moving the null in 3D tilts and moves the whole carousel. Member orientation is never touched.
  s += "var w = c.toWorld([an[0] + x, an[1] + y, az + z]);\n";
  s += "var wz = z; if (w.length > 2) { wz = w[2]; }\n";
  s += "var p = [w[0], w[1]];\n";
  s += "if (value.length > 2) { p = [w[0], w[1], wz]; }\n";
  s += "if (hasParent) { p = parent.fromComp(p); }\n";
  s += "p;";
  return s;
}

function siphonCarScaleExpr(ctrlName) {
  var s = "";
  s += "var c = thisComp.layer(\"" + siphonCarQ(ctrlName) + "\");\n";
  s += "var k = c.effect(\"Scale\")(1).value;\n";
  s += "value * k / 100;";
  return s;
}

function siphonCarAddControl(layer, kind, name, value) {
  var fx = layer.property("ADBE Effect Parade");
  var match = "ADBE Slider Control";
  if (kind === "checkbox") { match = "ADBE Checkbox Control"; }
  var e = fx.addProperty(match);
  if (!e || e.matchName !== match) {
    throw new Error("AE added " + (e ? e.matchName : "nothing") + " instead of " + match + " for \"" + name + "\"");
  }
  var idx = e.propertyIndex;
  e.name = name;
  e = fx.property(idx);
  var vp = e.property(match + "-0001");
  if (!vp) { vp = e.property(1); }
  vp.setValue(value);
}

function siphonCarSetControl(layer, name, value) {
  var e = null, vp, n = 0;
  try { e = layer.property("ADBE Effect Parade").property(name); } catch (e0) { e = null; }
  if (!e) { return false; }
  vp = e.property("ADBE Slider Control-0001");
  if (!vp) { vp = e.property(1); }
  if (!vp) { return false; }
  try { n = vp.numKeys; } catch (e1) { n = 0; }
  if (n > 0) { return false; }   // animated: leave the user's keyframes alone
  vp.setValue(value);
  return true;
}

function siphonCarUniqueName(comp, base) {
  var n = 1, name = base, i, clash;
  while (true) {
    clash = false;
    for (i = 1; i <= comp.numLayers; i++) { if (comp.layer(i).name === name) { clash = true; break; } }
    if (!clash) { return name; }
    n++; name = base + " " + n;
  }
}

function siphonCarIsCtrl(L) {
  return String(L.name).indexOf(SIPHON_CAR_CTRL) === 0;
}

function siphonCarHasIdx(L) {
  try { return !!L.property("ADBE Effect Parade").property(SIPHON_CAR_IDX); } catch (e) { return false; }
}

function siphonCarExprHas(prop, text) {
  var ex = "";
  try { ex = String(prop.expression); } catch (e) { ex = ""; }
  return ex.indexOf(text) >= 0;
}

// Take a layer out of any carousel: drop our expressions and index effect. Static values were never changed, so it snaps back.
function siphonCarFree(L) {
  var tg, p, fx;
  try {
    tg = L.property("ADBE Transform Group");
    p = tg.property("ADBE Position");
    if (siphonCarExprHas(p, SIPHON_CAR_CTRL)) { p.expression = ""; }
    p = tg.property("ADBE Scale");
    if (siphonCarExprHas(p, SIPHON_CAR_CTRL)) { p.expression = ""; }
  } catch (e1) {}
  try {
    fx = L.property("ADBE Effect Parade").property(SIPHON_CAR_IDX);
    if (fx) { fx.remove(); }
  } catch (e2) {}
}

// Remove every controller null that no layer references any more.
function siphonCarSweep(comp) {
  var i, j, used, nm, doomed = [];
  for (i = 1; i <= comp.numLayers; i++) {
    if (!siphonCarIsCtrl(comp.layer(i))) { continue; }
    nm = comp.layer(i).name; used = false;
    for (j = 1; j <= comp.numLayers; j++) {
      if (j === i) { continue; }
      try {
        if (siphonCarExprHas(comp.layer(j).property("ADBE Transform Group").property("ADBE Position"), "\"" + nm + "\"")) { used = true; break; }
      } catch (e) {}
    }
    if (!used) { doomed.push(comp.layer(i)); }
  }
  for (i = 0; i < doomed.length; i++) { try { doomed[i].remove(); } catch (e2) {} }
  return doomed.length;
}

function siphonCarSelected(comp) {
  var sel = comp.selectedLayers, out = [], i, j, t;
  for (i = 0; i < sel.length; i++) { if (!siphonCarIsCtrl(sel[i])) { out.push(sel[i]); } }
  for (i = 0; i < out.length; i++) {   // keep stacking order
    for (j = i + 1; j < out.length; j++) {
      if (out[j].index < out[i].index) { t = out[i]; out[i] = out[j]; out[j] = t; }
    }
  }
  return out;
}

function siphonCarCreate(args) {
  if (!siphonCarIsAE()) { return "ERR|After Effects only"; }
  var o = siphonCarParse(args);
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a comp first"; }
  var layers = siphonCarSelected(comp);
  if (layers.length < 2) { return "ERR|Select at least 2 layers"; }
  var n = layers.length, i, L, name, ctrl = null, ok = false, msg = "";
  var style = Math.round(siphonCarNum(o, "style", 2));
  if (style < 0 || style > 4) { style = 2; }
  var radius = siphonCarNum(o, "radius", 400), sc = siphonCarNum(o, "scale", 100), offset = siphonCarNum(o, "offset", 0);
  var made = [];
  app.beginUndoGroup("Siphon Carousel");
  try {
    for (i = 0; i < n; i++) { siphonCarFree(layers[i]); }   // re-creating on the same layers replaces the old carousel
    siphonCarSweep(comp);
    ctrl = comp.layers.addNull(comp.duration);
    name = siphonCarUniqueName(comp, SIPHON_CAR_CTRL);
    ctrl.name = name;
    if (style >= 3) { ctrl.threeDLayer = true; ctrl.transform.position.setValue([comp.width / 2, comp.height / 2, 0]); }
    else { ctrl.transform.position.setValue([comp.width / 2, comp.height / 2]); }
    siphonCarAddControl(ctrl, "slider", "Radius", radius);
    siphonCarAddControl(ctrl, "slider", "Scale", sc);
    siphonCarAddControl(ctrl, "slider", "Offset", offset);
    siphonCarAddControl(ctrl, "slider", "Style", style);
    siphonCarAddControl(ctrl, "slider", "Count", n);
    for (i = 0; i < n; i++) {
      L = layers[i];
      made.push(L);
      if (style >= 3 && L.threeDLayer !== true) { L.threeDLayer = true; }
      siphonCarAddControl(L, "slider", SIPHON_CAR_IDX, i);
      L.transform.position.expression = siphonCarPosExpr(name);
      L.transform.scale.expression = siphonCarScaleExpr(name);
    }
    ctrl.moveToBeginning();
    ok = true;
    msg = "Carousel of " + n + " layers. Drag Offset on \"" + name + "\"";
  } catch (err) {
    msg = "Carousel failed: " + err.toString();
    for (i = 0; i < made.length; i++) { siphonCarFree(made[i]); }
    try { if (ctrl) { ctrl.remove(); } } catch (e4) {}
  }
  app.endUndoGroup();
  if (ok) { return "OK|" + msg; }
  return "ERR|" + msg;
}

// Live update from the panel sliders: writes Radius/Scale/Offset/Style on the controller (skips animated ones).
function siphonCarSet(args) {
  if (!siphonCarIsAE()) { return "ERR|After Effects only"; }
  var o = siphonCarParse(args);
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a comp first"; }
  var sel = comp.selectedLayers, ctrl = null, i;
  for (i = 0; i < sel.length; i++) { if (siphonCarIsCtrl(sel[i])) { ctrl = sel[i]; break; } }
  if (!ctrl) {
    for (i = 1; i <= comp.numLayers; i++) { if (siphonCarIsCtrl(comp.layer(i))) { ctrl = comp.layer(i); break; } }
  }
  if (!ctrl) { return "ERR|No carousel in this comp"; }
  app.beginUndoGroup("Siphon Carousel settings");
  try {
    if (o.radius !== undefined) { siphonCarSetControl(ctrl, "Radius", siphonCarNum(o, "radius", 400)); }
    if (o.scale !== undefined) { siphonCarSetControl(ctrl, "Scale", siphonCarNum(o, "scale", 100)); }
    if (o.offset !== undefined) { siphonCarSetControl(ctrl, "Offset", siphonCarNum(o, "offset", 0)); }
    if (o.style !== undefined) {
      var st = Math.round(siphonCarNum(o, "style", 2)), j, M;
      if (st >= 0 && st <= 4) {
        siphonCarSetControl(ctrl, "Style", st);
        if (st >= 3) {
          ctrl.threeDLayer = true;
          for (j = 1; j <= comp.numLayers; j++) {
            M = comp.layer(j);
            if (siphonCarHasIdx(M) && M.threeDLayer !== true) { M.threeDLayer = true; }
          }
        }
      }
    }
  } catch (err) {
    app.endUndoGroup();
    return "ERR|" + String(err);
  }
  app.endUndoGroup();
  return "OK|Updated";
}

// Remove the carousel from the selected layers (or the whole comp if nothing is selected) and clean up the controller.
function siphonCarRemove(args) {
  if (!siphonCarIsAE()) { return "ERR|After Effects only"; }
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a comp first"; }
  var sel = comp.selectedLayers, targets = [], i, c = 0, k;
  for (i = 0; i < sel.length; i++) { if (!siphonCarIsCtrl(sel[i]) && siphonCarHasIdx(sel[i])) { targets.push(sel[i]); } }
  var all = (targets.length === 0);
  if (all) {
    for (i = 1; i <= comp.numLayers; i++) { if (siphonCarHasIdx(comp.layer(i))) { targets.push(comp.layer(i)); } }
  }
  app.beginUndoGroup("Siphon Carousel remove");
  try {
    for (i = 0; i < targets.length; i++) { siphonCarFree(targets[i]); c++; }
    k = siphonCarSweep(comp);
  } catch (err) {
    app.endUndoGroup();
    return "ERR|" + String(err);
  }
  app.endUndoGroup();
  if (c === 0 && k === 0) { return "ERR|No carousel found"; }
  return "OK|Removed carousel from " + c + " layer" + (c === 1 ? "" : "s");
}
