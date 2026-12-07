/* Siphon Proximity (AE): dock-magnify scale / opacity / lift by distance to a controller null. ES3 only.
   Entry point takes ONE string "key=value;key=value" and returns "OK|msg" or "ERR|msg". One undo group, always ended.
   Centre fix: layers whose anchor is not at their visual centre (shape layers, text, off-centre footage) get their
   anchor moved to the visual centre (position compensated so nothing moves; tagged in the layer comment so Remove
   restores it). Distances are then measured comp-space centre to comp-space centre (parents included). */

function siphonMotArgs(s) {
  var o = {};
  var parts = String(s == null ? "" : s).split(";");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var k = p.indexOf("=");
    if (k > 0) { o[p.substring(0, k)] = p.substring(k + 1); }
  }
  return o;
}

function siphonMotNum(v, d, lo, hi) {
  var n = parseFloat(v);
  if (isNaN(n)) { n = d; }
  if (n < lo) { n = lo; }
  if (n > hi) { n = hi; }
  return n;
}

function siphonMotIsAE() {
  return (typeof app !== "undefined") && (typeof app.beginUndoGroup === "function");
}

function siphonMotComp() {
  var c = app.project ? app.project.activeItem : null;
  if (c && (c instanceof CompItem)) { return c; }
  return null;
}

function siphonMotSelected(comp) {
  var out = [];
  var s = comp.selectedLayers;
  for (var i = 0; i < s.length; i++) { out.push(s[i]); }
  return out;
}

// ===================== PROXIMITY =====================
var SIPHON_PROX_NAME = "Proximity Controls";
var SIPHON_PROX_TAG = "[siphon-prox a=";

function siphonProxFind(comp) {
  for (var i = 1; i <= comp.numLayers; i++) {
    if (comp.layer(i).name === SIPHON_PROX_NAME) { return comp.layer(i); }
  }
  return null;
}

// Expression text per property.
// null centre  f = c.toComp(c.anchorPoint)  (comp space, null's own anchor = its visual centre)
// layer centre p = position (anchor was centred at Apply), taken into comp space through the parent when there is one.
// Position expression reads "value" (not transform.position) so it cannot loop on itself.
function siphonProxExpr(kind) {
  var L = [];
  L.push('var c = thisComp.layer("' + SIPHON_PROX_NAME + '");');
  L.push('var R = Math.max(1, c.effect("Radius")(1));');
  L.push('var pw = Math.max(0.05, c.effect("Falloff")(1));');
  L.push('var f = c.toComp(c.anchorPoint);');
  if (kind === "pos") {
    L.push('var p = value;');
  } else {
    L.push('var p = transform.position;');
  }
  L.push('if (hasParent) { p = parent.toComp(p); }');
  L.push('var d = length([p[0], p[1]], [f[0], f[1]]);');
  L.push('var w = Math.pow(Math.max(0, 1 - d / R), pw);');
  if (kind === "scale") {
    L.push('var mx = c.effect("Max scale")(1);');
    L.push('var mn = c.effect("Min scale")(1);');
    L.push('var s = (mn + (mx - mn) * w) / 100;');
    L.push('var r = [];');
    L.push('for (var i = 0; i < value.length; i++) { r.push(value[i] * s); }');
    L.push('r;');
  } else if (kind === "opacity") {
    L.push('var b = Math.max(0, Math.min(100, c.effect("Opacity boost")(1)));');
    L.push('value * (1 - b / 100 * (1 - w));');
  } else {
    L.push('var lift = c.effect("Lift y")(1);');
    L.push('var r = [];');
    L.push('for (var i = 0; i < value.length; i++) { r.push(value[i]); }');
    L.push('r[1] = value[1] - lift * w;');
    L.push('r;');
  }
  return L.join("\n");
}

function siphonProxSlider(ctrl, name, val) {
  var fx = ctrl.property("ADBE Effect Parade");
  var e = fx.property(name);
  if (!e) {
    e = fx.addProperty("ADBE Slider Control");
    var idx = e.propertyIndex;
    e.name = name;
    e = fx.property(idx);
  }
  e.property(1).setValue(val);
}

function siphonProxMine(prop) {
  var ex = "";
  try { ex = String(prop.expression); } catch (e) { ex = ""; }
  return ex === "" || ex.indexOf(SIPHON_PROX_NAME) >= 0;
}

function siphonProxSet(prop, kind, touched) {
  if (!prop) { return false; }
  try {
    if (!prop.canSetExpression) { return false; }
    if (!siphonProxMine(prop)) { return false; }
    prop.expression = siphonProxExpr(kind);
    touched.push(prop);
    return true;
  } catch (e) { return false; }
}

// ---- 2D transform maths (no toComp in the scripting API) ----
// Point q (layer space) -> parent space, for anchor a, scale sc (%), rotation rot (deg), position pos.
function siphonProxStep(q, a, sc, rot, pos) {
  var v0 = (q[0] - a[0]) * sc[0] / 100;
  var v1 = (q[1] - a[1]) * sc[1] / 100;
  var th = rot * Math.PI / 180;
  var cs = Math.cos(th), sn = Math.sin(th);
  return [pos[0] + v0 * cs - v1 * sn, pos[1] + v0 * sn + v1 * cs];
}

// Layer-space point -> comp space through the whole parent chain (2D). tf(layer) returns {a, s, r, p}.
function siphonProxToComp(layer, q, tf) {
  var pt = q;
  var cur = layer;
  var guard = 0;
  while (cur && guard < 50) {
    var t = tf(cur);
    pt = siphonProxStep(pt, t.a, t.s, t.r, t.p);
    cur = cur.parent;
    guard++;
  }
  return pt;
}

function siphonProxTf(layer) {
  var g = layer.property("ADBE Transform Group");
  var a = g.property("ADBE Anchor Point").value;
  var s = g.property("ADBE Scale").value;
  var r = 0;
  try { r = g.property("ADBE Rotate Z").value; } catch (e) { r = 0; }
  var p = g.property("ADBE Position").value;
  return { a: [a[0], a[1]], s: [s[0], s[1]], r: r, p: [p[0], p[1]] };
}

// Visual centre of the layer in LAYER space (source rect centre), or null.
function siphonProxRectCentre(L, comp) {
  try {
    var rc = L.sourceRectAtTime(comp.time, false);
    if (!rc || !(rc.width > 0 || rc.height > 0)) { return null; }
    return [rc.left + rc.width / 2, rc.top + rc.height / 2];
  } catch (e) { return null; }
}

// Move the anchor to q, shifting position so the layer does not move. Static values only. Returns true if changed.
function siphonProxMoveAnchor(L, q) {
  var g = L.property("ADBE Transform Group");
  var A = g.property("ADBE Anchor Point");
  var P = g.property("ADBE Position");
  if (!A || !P) { return false; }
  if (L.threeDLayer) { return false; }
  if (A.numKeys > 0 || P.numKeys > 0) { return false; }
  var sep = false;
  try { sep = P.dimensionsSeparated; } catch (e0) {}
  if (sep) { return false; }
  var ax = ""; var px = "";
  try { ax = String(A.expression); px = String(P.expression); } catch (e1) {}
  if (ax !== "") { return false; }
  if (px !== "" && px.indexOf(SIPHON_PROX_NAME) < 0) { return false; }
  var t = siphonProxTf(L);
  if (Math.abs(q[0] - t.a[0]) < 0.01 && Math.abs(q[1] - t.a[1]) < 0.01) { return false; }
  // static position = value without our expression; read it with the expression off
  if (px !== "") { P.expression = ""; t = siphonProxTf(L); }
  var np = siphonProxStep(q, t.a, t.s, t.r, t.p);
  var av = A.value;
  var pv = P.value;
  var newA = [q[0], q[1]];
  var newP = [np[0], np[1]];
  if (av.length > 2) { newA.push(av[2]); }
  if (pv.length > 2) { newP.push(pv[2]); }
  A.setValue(newA);
  P.setValue(newP);
  return true;
}

function siphonProxTagGet(L) {
  var cm = "";
  try { cm = String(L.comment); } catch (e) { cm = ""; }
  var i = cm.indexOf(SIPHON_PROX_TAG);
  if (i < 0) { return null; }
  var j = cm.indexOf("]", i);
  if (j < 0) { return null; }
  var body = cm.substring(i + SIPHON_PROX_TAG.length, j).split(",");
  var x = parseFloat(body[0]);
  var y = parseFloat(body[1]);
  if (isNaN(x) || isNaN(y)) { return null; }
  return { x: x, y: y, from: i, to: j + 1, text: cm };
}

function siphonProxTagStrip(L) {
  var tg = siphonProxTagGet(L);
  if (!tg) { return; }
  var out = tg.text.substring(0, tg.from) + tg.text.substring(tg.to);
  out = out.replace(/^\s+|\s+$/g, "");
  try { L.comment = out; } catch (e) {}
}

function siphonProxApply(argStr) {
  if (!siphonMotIsAE()) { return "ERR|After Effects only"; }
  var o = siphonMotArgs(argStr);
  var comp = siphonMotComp();
  if (!comp) { return "ERR|Open a composition first"; }
  var action = String(o.action || "apply");
  var touched = [];
  var created = null;
  var res = "ERR|Nothing done";
  app.beginUndoGroup("Siphon Proximity");
  try {
    var sel = siphonMotSelected(comp);
    var layers = [];
    var i;
    for (i = 0; i < sel.length; i++) {
      if (sel[i].name !== SIPHON_PROX_NAME) { layers.push(sel[i]); }
    }
    var ctrl = siphonProxFind(comp);
    if (action === "remove") {
      var targets = layers;
      var all = false;
      if (targets.length === 0) {
        all = true;
        for (i = 1; i <= comp.numLayers; i++) {
          if (comp.layer(i).name !== SIPHON_PROX_NAME) { targets.push(comp.layer(i)); }
        }
      }
      var cleared = 0;
      for (i = 0; i < targets.length; i++) {
        var tg0 = targets[i].property("ADBE Transform Group");
        if (!tg0) { continue; }
        var ids = ["ADBE Scale", "ADBE Opacity", "ADBE Position"];
        var hit = false;
        for (var q = 0; q < ids.length; q++) {
          var pr = tg0.property(ids[q]);
          if (pr && pr.expression && String(pr.expression).indexOf(SIPHON_PROX_NAME) >= 0) { pr.expression = ""; hit = true; }
        }
        var tag = siphonProxTagGet(targets[i]);
        if (tag) {
          siphonProxMoveAnchor(targets[i], [tag.x, tag.y]);
          siphonProxTagStrip(targets[i]);
          hit = true;
        }
        if (hit) { cleared++; }
      }
      if (all && ctrl) { ctrl.remove(); }
      res = "OK|Removed from " + cleared + " layer" + (cleared === 1 ? "" : "s") + (all && ctrl ? " and the null" : "");
    } else {
      if (layers.length === 0 && !ctrl) { throw "Select the layers first"; }
      // 1) visual centres in comp space (before any anchor change)
      var cx = 0, cy = 0, cn = 0;
      var centres = [];
      for (i = 0; i < layers.length; i++) {
        var rcq = siphonProxRectCentre(layers[i], comp);
        var gg = layers[i].property("ADBE Transform Group");
        var cq = rcq;
        if (!cq) {
          var av0 = gg.property("ADBE Anchor Point").value;
          cq = [av0[0], av0[1]];
        }
        centres.push(rcq);
        if (!layers[i].threeDLayer) {
          var cp = siphonProxToComp(layers[i], cq, siphonProxTf);
          cx += cp[0]; cy += cp[1]; cn++;
        }
      }
      if (cn > 0) { cx = cx / cn; cy = cy / cn; } else { cx = comp.width / 2; cy = comp.height / 2; }
      if (!ctrl) {
        created = comp.layers.addNull(comp.duration);
        created.name = SIPHON_PROX_NAME;
        // null anchor sits at its own centre, so position = its visual centre
        created.property("ADBE Transform Group").property("ADBE Position").setValue([cx, cy]);
        ctrl = created;
      }
      siphonProxSlider(ctrl, "Radius", siphonMotNum(o.radius, 420, 1, 20000));
      siphonProxSlider(ctrl, "Max scale", siphonMotNum(o.max, 180, 0, 2000));
      siphonProxSlider(ctrl, "Min scale", siphonMotNum(o.min, 100, 0, 2000));
      siphonProxSlider(ctrl, "Falloff", siphonMotNum(o.pow, 1.5, 0.05, 20));
      siphonProxSlider(ctrl, "Opacity boost", siphonMotNum(o.op, 0, 0, 100));
      siphonProxSlider(ctrl, "Lift y", siphonMotNum(o.lift, 0, -5000, 5000));
      // 2) centre the anchors, then write the expressions
      var done = 0, skipped = 0, recentred = 0;
      for (i = 0; i < layers.length; i++) {
        var L = layers[i];
        var tg = L.property("ADBE Transform Group");
        if (!tg) { skipped++; continue; }
        if (centres[i] && !siphonProxTagGet(L)) {
          var a0 = tg.property("ADBE Anchor Point").value;
          var oldA = [a0[0], a0[1]];
          if (siphonProxMoveAnchor(L, centres[i])) {
            var oldTxt = "";
            try { oldTxt = String(L.comment); } catch (e9) { oldTxt = ""; }
            L.comment = (oldTxt === "" ? "" : oldTxt + " ") + SIPHON_PROX_TAG + oldA[0] + "," + oldA[1] + "]";
            recentred++;
          }
        }
        var any = false;
        if (siphonProxSet(tg.property("ADBE Scale"), "scale", touched)) { any = true; }
        if (siphonProxSet(tg.property("ADBE Opacity"), "opacity", touched)) { any = true; }
        var P = tg.property("ADBE Position");
        var sepOk = true;
        try { if (P && P.dimensionsSeparated) { sepOk = false; } } catch (e5) {}
        if (sepOk && siphonProxSet(P, "pos", touched)) { any = true; }
        if (any) { done++; } else { skipped++; }
      }
      if (created) { try { created.selected = true; } catch (e6) {} }
      if (done === 0 && layers.length > 0) { throw "No layer could take the expressions (existing expressions?)"; }
      res = "OK|" + (created ? "Created null at the centre of the layers. " : "") + "Proximity on " + done + " layer" + (done === 1 ? "" : "s") + (recentred ? ", centred " + recentred + " anchor" + (recentred === 1 ? "" : "s") : "") + (skipped ? ", skipped " + skipped : "") + ". Drag the null.";
    }
  } catch (err) {
    for (var t = 0; t < touched.length; t++) { try { touched[t].expression = ""; } catch (e7) {} }
    if (created) { try { created.remove(); } catch (e8) {} }
    res = "ERR|" + String(err);
  }
  app.endUndoGroup();
  return res;
}
