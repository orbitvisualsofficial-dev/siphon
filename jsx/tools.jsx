// Siphon tools: Align, Anchor, Grid transition (After Effects) + Align (Premiere best effort).
// ExtendScript (ES3). No let/const/arrows/forEach/map/filter/JSON.
// Every public function takes "key=value;key=value" and returns "OK|msg" or "ERR|msg".

// ---------------------------------------------------------------- helpers

// Parse "a=1;b=two" into { a: "1", b: "two" }.
function siphonToolsParse(str) {
  var out = {};
  if (str === undefined || str === null) { return out; }
  var parts = String(str).split(";");
  for (var i = 0; i < parts.length; i++) {
    var s = parts[i];
    var eq = s.indexOf("=");
    if (eq > 0) {
      out[s.substring(0, eq).replace(/^\s+|\s+$/g, "")] = s.substring(eq + 1);
    }
  }
  return out;
}

// True inside After Effects (never test app.name).
function siphonToolsIsAE() {
  return (typeof app.beginUndoGroup === "function");
}

function siphonToolsEndUndo() {
  try { if (siphonToolsIsAE()) { app.endUndoGroup(); } } catch (e) {}
}

function siphonToolsInt(v, def, min, max) {
  var n = parseInt(v, 10);
  if (isNaN(n)) { n = def; }
  if (n < min) { n = min; }
  if (n > max) { n = max; }
  return n;
}

function siphonToolsActiveComp() {
  var c = app.project.activeItem;
  if (c && (c instanceof CompItem)) { return c; }
  return null;
}

// Parse "rrggbb" / "#rrggbb" into [r,g,b] 0..1 (white on failure).
function siphonToolsHex(hex) {
  var h = String(hex === undefined ? "ffffff" : hex).replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) { h = "ffffff"; }
  return [parseInt(h.substring(0, 2), 16) / 255,
          parseInt(h.substring(2, 4), 16) / 255,
          parseInt(h.substring(4, 6), 16) / 255];
}

// Selection sort of an array by numeric field (small arrays, stable enough here).
function siphonToolsSortBy(arr, field) {
  for (var i = 0; i < arr.length - 1; i++) {
    var m = i;
    for (var j = i + 1; j < arr.length; j++) {
      if (arr[j][field] < arr[m][field]) { m = j; }
    }
    if (m !== i) { var t = arr[i]; arr[i] = arr[m]; arr[m] = t; }
  }
}

// ---------------------------------------------------------------- AE layer geometry

function siphonToolsTG(layer) { return layer.property("ADBE Transform Group"); }

// Bounding box of the layer in comp space. Ignores parent layers (not handled).
// sourceRectAtTime is queried at the comp time as specified; layer-time offset ignored.
function siphonToolsLayerBox(layer, comp) {
  var tg = siphonToolsTG(layer);
  var r = layer.sourceRectAtTime(comp.time, false);
  var a = tg.property("ADBE Anchor Point").value;
  var s = tg.property("ADBE Scale").value;
  var rot = tg.property("ADBE Rotate Z").value * Math.PI / 180;
  var pos = tg.property("ADBE Position").value;
  var cs = Math.cos(rot), sn = Math.sin(rot);
  var xs = [r.left, r.left + r.width];
  var ys = [r.top, r.top + r.height];
  var l = 1e12, t = 1e12, rr = -1e12, b = -1e12;
  for (var i = 0; i < 2; i++) {
    for (var j = 0; j < 2; j++) {
      var qx = (xs[i] - a[0]) * s[0] / 100;
      var qy = (ys[j] - a[1]) * s[1] / 100;
      var x = qx * cs - qy * sn + pos[0];
      var y = qx * sn + qy * cs + pos[1];
      if (x < l) { l = x; } if (x > rr) { rr = x; }
      if (y < t) { t = y; } if (y > b) { b = y; }
    }
  }
  return { l: l, t: t, r: rr, b: b };
}

// Position properties of a layer (handles separated dimensions).
function siphonToolsPosProps(layer) {
  var tg = siphonToolsTG(layer);
  var pos = tg.property("ADBE Position");
  if (pos.dimensionsSeparated) {
    return { sep: true, x: tg.property("ADBE Position_0"), y: tg.property("ADBE Position_1") };
  }
  return { sep: false, p: pos };
}

function siphonToolsHasExpr(prop) {
  try { return (prop.canSetExpression && prop.expression !== ""); } catch (e) { return false; }
}

// True if position cannot be moved: expression present (or keyframes when allowKeys is false).
function siphonToolsPosLocked(layer, allowKeys) {
  var pp = siphonToolsPosProps(layer);
  var list = pp.sep ? [pp.x, pp.y] : [pp.p];
  for (var i = 0; i < list.length; i++) {
    if (siphonToolsHasExpr(list[i])) { return true; }
    if (!allowKeys && list[i].numKeys > 0) { return true; }
  }
  return false;
}

// Add a delta to one property value (array or scalar). axis: 0 = x, 1 = y (scalars only).
function siphonToolsAddDelta(v, dx, dy, axis) {
  if (typeof v === "number") { return v + (axis === 0 ? dx : dy); }
  var o = [];
  for (var i = 0; i < v.length; i++) { o.push(v[i]); }
  o[0] += dx;
  o[1] += dy;
  return o;
}

function siphonToolsShiftProp(prop, dx, dy, axis) {
  if (prop.numKeys > 0) {
    for (var k = 1; k <= prop.numKeys; k++) {
      prop.setValueAtKey(k, siphonToolsAddDelta(prop.keyValue(k), dx, dy, axis));
    }
  } else {
    prop.setValue(siphonToolsAddDelta(prop.value, dx, dy, axis));
  }
}

// Move a layer by (dx, dy) in position space. Caller must have checked siphonToolsPosLocked.
function siphonToolsMoveLayer(layer, dx, dy) {
  var pp = siphonToolsPosProps(layer);
  if (pp.sep) {
    if (dx !== 0) { siphonToolsShiftProp(pp.x, dx, 0, 0); }
    if (dy !== 0) { siphonToolsShiftProp(pp.y, 0, dy, 1); }
  } else {
    siphonToolsShiftProp(pp.p, dx, dy, 0);
  }
}

// ---------------------------------------------------------------- public: info

function siphonToolsInfo() {
  try {
    if (siphonToolsIsAE()) {
      var comp = siphonToolsActiveComp();
      return "OK|app=AE;comp=" + (comp ? comp.name.replace(/[;=]/g, " ") : "") +
             ";sel=" + (comp ? comp.selectedLayers.length : 0);
    }
    var seq = app.project ? app.project.activeSequence : null;
    var n = 0;
    if (seq) {
      var sel = seq.getSelection();
      if (sel) {
        for (var i = 0; i < sel.length; i++) {
          var mt = sel[i].mediaType;
          if (mt === undefined || mt === "Video") { n++; }
        }
      }
    }
    return "OK|app=PPRO;seq=" + (seq ? String(seq.name).replace(/[;=]/g, " ") : "") + ";sel=" + n;
  } catch (e) {
    return "ERR|" + e.toString();
  }
}

// ---------------------------------------------------------------- public: align

function siphonToolsAlignPremiere(mode) {
  var seq = app.project ? app.project.activeSequence : null;
  if (!seq) { return "ERR|No active sequence"; }
  var sel = seq.getSelection();
  if (!sel || sel.length < 1) { return "ERR|Select at least one clip"; }
  var done = 0, skipped = 0;
  for (var i = 0; i < sel.length; i++) {
    var clip = sel[i];
    var motion = null;
    try {
      for (var c = 0; c < clip.components.numItems; c++) {
        if (clip.components[c].displayName === "Motion") { motion = clip.components[c]; break; }
      }
    } catch (e0) {}
    if (!motion) { skipped++; continue; }
    var pos = null, scale = null;
    for (var p = 0; p < motion.properties.numItems; p++) {
      var pr = motion.properties[p];
      if (pr.displayName === "Position") { pos = pr; }
      else if (pr.displayName === "Scale") { scale = pr; }
    }
    if (!pos) { skipped++; continue; }
    var v = pos.getValue();
    var sc = 100;
    try { if (scale) { sc = scale.getValue(); } } catch (e1) {}
    if (typeof sc !== "number") { sc = 100; }
    // Assumes the source fills the sequence frame at 100% scale.
    var half = sc / 200;
    var x = v[0], y = v[1];
    if (mode === "left") { x = half; }
    else if (mode === "right") { x = 1 - half; }
    else if (mode === "hcenter") { x = 0.5; }
    else if (mode === "top") { y = half; }
    else if (mode === "bottom") { y = 1 - half; }
    else if (mode === "vcenter") { y = 0.5; }
    pos.setValue([x, y], true);
    done++;
  }
  if (done === 0) { return "ERR|No selected clips have a Motion position"; }
  return "OK|Aligned " + done + " clip" + (done === 1 ? "" : "s") + (skipped ? " (" + skipped + " skipped)" : "");
}

function siphonAlign(args) {
  var started = false;
  try {
    var p = siphonToolsParse(args);
    var mode = p.mode || "";
    var to = p.to || "comp";
    var okModes = "|left|hcenter|right|top|vcenter|bottom|disth|distv|";
    if (okModes.indexOf("|" + mode + "|") < 0) { return "ERR|Unknown align mode"; }
    var dist = (mode === "disth" || mode === "distv");

    if (!siphonToolsIsAE()) {
      if (dist || to === "sel") { return "ERR|Only comp/sequence alignment is supported in Premiere"; }
      return siphonToolsAlignPremiere(mode);
    }

    var comp = siphonToolsActiveComp();
    if (!comp) { return "ERR|Open a composition first"; }
    var sel = comp.selectedLayers;
    if (sel.length < 1) { return "ERR|Select at least one layer"; }
    if (dist && sel.length < 3) { return "ERR|Select at least 3 layers to distribute"; }

    // Collect boxes of usable layers.
    var items = [];
    var skipped = 0;
    for (var i = 0; i < sel.length; i++) {
      var ly = sel[i];
      if (ly.threeDLayer) { skipped++; continue; }
      try {
        var bx = siphonToolsLayerBox(ly, comp);
        bx.layer = ly;
        items.push(bx);
      } catch (e1) { skipped++; }
    }
    if (items.length < 1) { return "ERR|No alignable layers in the selection"; }
    if (dist && items.length < 3) { return "ERR|Select at least 3 layers to distribute"; }
    if (!dist && to === "sel" && items.length < 2) { return "ERR|Select at least 2 layers to align to selection"; }

    // Union box of the selection.
    var u = { l: 1e12, t: 1e12, r: -1e12, b: -1e12 };
    for (var k = 0; k < items.length; k++) {
      if (items[k].l < u.l) { u.l = items[k].l; }
      if (items[k].t < u.t) { u.t = items[k].t; }
      if (items[k].r > u.r) { u.r = items[k].r; }
      if (items[k].b > u.b) { u.b = items[k].b; }
    }

    // Compute deltas.
    var j;
    if (dist) {
      var horiz = (mode === "disth");
      for (j = 0; j < items.length; j++) {
        items[j].c = horiz ? (items[j].l + items[j].r) / 2 : (items[j].t + items[j].b) / 2;
      }
      siphonToolsSortBy(items, "c");
      var total = 0;
      for (j = 0; j < items.length; j++) {
        total += horiz ? (items[j].r - items[j].l) : (items[j].b - items[j].t);
      }
      var span = horiz ? (u.r - u.l) : (u.b - u.t);
      var gap = (span - total) / (items.length - 1);
      var cursor = horiz ? u.l : u.t;
      for (j = 0; j < items.length; j++) {
        var size = horiz ? (items[j].r - items[j].l) : (items[j].b - items[j].t);
        var start = horiz ? items[j].l : items[j].t;
        items[j].dx = horiz ? cursor - start : 0;
        items[j].dy = horiz ? 0 : cursor - start;
        cursor += size + gap;
      }
    } else {
      var ref = (to === "sel") ? u : { l: 0, t: 0, r: comp.width, b: comp.height };
      for (j = 0; j < items.length; j++) {
        var it = items[j];
        it.dx = 0; it.dy = 0;
        if (mode === "left") { it.dx = ref.l - it.l; }
        else if (mode === "right") { it.dx = ref.r - it.r; }
        else if (mode === "hcenter") { it.dx = (ref.l + ref.r) / 2 - (it.l + it.r) / 2; }
        else if (mode === "top") { it.dy = ref.t - it.t; }
        else if (mode === "bottom") { it.dy = ref.b - it.b; }
        else if (mode === "vcenter") { it.dy = (ref.t + ref.b) / 2 - (it.t + it.b) / 2; }
      }
    }

    app.beginUndoGroup("Siphon Align");
    started = true;
    var moved = 0;
    for (j = 0; j < items.length; j++) {
      if (siphonToolsPosLocked(items[j].layer, true)) { skipped++; continue; }
      siphonToolsMoveLayer(items[j].layer, items[j].dx, items[j].dy);
      moved++;
    }
    app.endUndoGroup();
    started = false;
    return "OK|Aligned " + moved + " layer" + (moved === 1 ? "" : "s") + (skipped ? " (" + skipped + " skipped)" : "");
  } catch (e) {
    if (started) { siphonToolsEndUndo(); }
    return "ERR|" + e.toString();
  }
}

// ---------------------------------------------------------------- public: anchor

function siphonAnchor(args) {
  var started = false;
  try {
    if (!siphonToolsIsAE()) { return "ERR|Anchor mover is After Effects only for now"; }
    var p = siphonToolsParse(args);
    var pos = p.pos || "";
    if (!/^[tmb][lcr]$/.test(pos)) { return "ERR|Unknown anchor position"; }
    var comp = siphonToolsActiveComp();
    if (!comp) { return "ERR|Open a composition first"; }
    var sel = comp.selectedLayers;
    if (sel.length < 1) { return "ERR|Select at least one layer"; }

    var rowCh = pos.charAt(0), colCh = pos.charAt(1);
    var rowName = (rowCh === "t") ? "top" : (rowCh === "m" ? "middle" : "bottom");
    var colName = (colCh === "l") ? "left" : (colCh === "c" ? "center" : "right");
    var label = (rowCh === "m" && colCh === "c") ? "center" : (rowName + " " + colName);

    app.beginUndoGroup("Siphon Anchor");
    started = true;
    var done = 0, skipped = 0;
    for (var i = 0; i < sel.length; i++) {
      var ly = sel[i];
      if (ly.threeDLayer) { skipped++; continue; }
      try {
        var tg = siphonToolsTG(ly);
        var ap = tg.property("ADBE Anchor Point");
        if (ap.numKeys > 0 || siphonToolsHasExpr(ap) || siphonToolsPosLocked(ly, false)) { skipped++; continue; }
        var r = ly.sourceRectAtTime(comp.time, false);
        var nx = (colCh === "l") ? r.left : (colCh === "c" ? r.left + r.width / 2 : r.left + r.width);
        var ny = (rowCh === "t") ? r.top : (rowCh === "m" ? r.top + r.height / 2 : r.top + r.height);
        var oa = ap.value;
        var s = tg.property("ADBE Scale").value;
        var rot = tg.property("ADBE Rotate Z").value * Math.PI / 180;
        // Offset of the new anchor in layer space, scaled then rotated into comp space
        // (rotation is clockwise on screen because y points down).
        var qx = (nx - oa[0]) * s[0] / 100;
        var qy = (ny - oa[1]) * s[1] / 100;
        var dx = qx * Math.cos(rot) - qy * Math.sin(rot);
        var dy = qx * Math.sin(rot) + qy * Math.cos(rot);
        var na = [];
        for (var a = 0; a < oa.length; a++) { na.push(oa[a]); }
        na[0] = nx; na[1] = ny;
        ap.setValue(na);
        siphonToolsMoveLayer(ly, dx, dy);
        done++;
      } catch (e2) { skipped++; }
    }
    app.endUndoGroup();
    started = false;
    if (done === 0) { return "ERR|No layers could be changed" + (skipped ? " (" + skipped + " skipped)" : ""); }
    return "OK|Anchor set to " + label + " on " + done + " layer" + (done === 1 ? "" : "s") +
           (skipped ? " (" + skipped + " skipped)" : "");
  } catch (e) {
    if (started) { siphonToolsEndUndo(); }
    return "ERR|" + e.toString();
  }
}

// ---------------------------------------------------------------- grid: ranking

// Given integer sort keys per cell, return rank per cell (stable by index).
function siphonToolsRankByKeys(keys) {
  var tmp = [];
  var i;
  for (i = 0; i < keys.length; i++) { tmp.push(keys[i] * 100000 + i); }
  tmp.sort(function (a, b) { return a - b; });
  var rank = [];
  for (i = 0; i < tmp.length; i++) { rank[tmp[i] % 100000] = i; }
  return rank;
}

function siphonToolsReverseRank(rank) {
  var n = rank.length, out = [];
  for (var i = 0; i < n; i++) { out.push(n - 1 - rank[i]); }
  return out;
}

// Clockwise spiral from the top-left cell to the centre.
function siphonToolsSpiralIn(rows, cols) {
  var rank = [];
  var top = 0, bottom = rows - 1, left = 0, right = cols - 1;
  var n = 0, r, c;
  while (top <= bottom && left <= right) {
    for (c = left; c <= right; c++) { rank[top * cols + c] = n++; }
    top++;
    for (r = top; r <= bottom; r++) { rank[r * cols + right] = n++; }
    right--;
    if (top <= bottom) {
      for (c = right; c >= left; c--) { rank[bottom * cols + c] = n++; }
      bottom--;
    }
    if (left <= right) {
      for (r = bottom; r >= top; r--) { rank[r * cols + left] = n++; }
      left++;
    }
  }
  return rank;
}

// Seeded Fisher-Yates using a simple LCG.
function siphonToolsRandomRank(count, seed) {
  var s = (seed >>> 0) % 4294967296;
  var perm = [], i;
  for (i = 0; i < count; i++) { perm.push(i); }
  for (i = count - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    var j = Math.floor((s / 4294967296) * (i + 1));
    var t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  var rank = [];
  for (i = 0; i < count; i++) { rank[perm[i]] = i; }
  return rank;
}

function siphonToolsComputeRanks(order, rows, cols, seed) {
  var n = rows * cols, keys = [], r, c, i;
  if (order === "reverse" || order === "reading") {
    var rd = [];
    for (i = 0; i < n; i++) { rd.push(i); }
    return (order === "reading") ? rd : siphonToolsReverseRank(rd);
  }
  if (order === "columns" || order === "rcolumns") {
    for (i = 0; i < n; i++) { keys.push((i % cols) * rows + Math.floor(i / cols)); }
    var cr = siphonToolsRankByKeys(keys);
    return (order === "columns") ? cr : siphonToolsReverseRank(cr);
  }
  if (order === "snake") {
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) { keys.push(r * cols + ((r % 2 === 1) ? cols - 1 - c : c)); }
    }
    return siphonToolsRankByKeys(keys);
  }
  if (order === "diagonal") {
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) { keys.push(r + c); }
    }
    return siphonToolsRankByKeys(keys);
  }
  if (order === "spiralin") { return siphonToolsSpiralIn(rows, cols); }
  if (order === "spiralout") { return siphonToolsReverseRank(siphonToolsSpiralIn(rows, cols)); }
  if (order === "centerout" || order === "edgesin") {
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        var dr = 2 * r - rows + 1, dc = 2 * c - cols + 1;
        keys.push(dr * dr + dc * dc);
      }
    }
    var co = siphonToolsRankByKeys(keys);
    return (order === "centerout") ? co : siphonToolsReverseRank(co);
  }
  if (order === "random") { return siphonToolsRandomRank(n, seed); }
  // Unknown order falls back to reading order.
  var def = [];
  for (i = 0; i < n; i++) { def.push(i); }
  return def;
}

// ---------------------------------------------------------------- grid: building (live, expression driven)
// A "Grid Controls" null carries every setting as an expression control. The matte, flash and
// divider layers read it through expressions, so changing a value or sliding the null in time
// updates the animation immediately. Only rows / columns / gap are structural (they need a rebuild).

var SIPHON_GRID_ORDERS = ["reading", "reverse", "columns", "rcolumns", "snake", "diagonal", "spiralin", "spiralout", "centerout", "edgesin", "random"];
var SIPHON_GRID_ORDER_LABELS = ["Reading Order", "Reverse Reading Order", "Columns", "Reverse Columns", "Snake", "Diagonal", "Spiral In", "Spiral Out", "Center Out", "Edges In", "Random"];

function siphonToolsOrderIndex(order) {
  for (var i = 0; i < SIPHON_GRID_ORDERS.length; i++) { if (SIPHON_GRID_ORDERS[i] === order) { return i + 1; } }
  return 1;
}

// Next free layer name: "Grid Controls", "Grid Controls 2", ...
function siphonToolsFreeName(comp, base) {
  var n = 1, name = base, i, clash;
  while (true) {
    clash = false;
    for (i = 1; i <= comp.numLayers; i++) { if (comp.layer(i).name === name) { clash = true; break; } }
    if (!clash) { return name; }
    n++;
    name = base + " " + n;
  }
}

// Add an expression control to a layer and name it. Returns nothing; look it up by name afterwards.
function siphonToolsAddControl(layer, kind, name, value, labels) {
  var fx = layer.property("ADBE Effect Parade");
  // Plain if/else: AE's ExtendScript mis-evaluated the old chained ternary (every slider came out as a checkbox).
  var match = "ADBE Color Control";
  if (kind === "dropdown") { match = "ADBE Dropdown Control"; }
  else if (kind === "slider") { match = "ADBE Slider Control"; }
  else if (kind === "checkbox") { match = "ADBE Checkbox Control"; }
  var e = fx.addProperty(match);
  if (!e || e.matchName !== match) {
    throw new Error("AE added " + (e ? e.matchName : "nothing") + " instead of " + match + " for \"" + name + "\"");
  }
  var idx = e.propertyIndex;
  if (kind === "dropdown") {
    e.property(1).setPropertyParameters(labels);   // invalidates e: re-fetch below
    e = fx.property(idx);
  }
  e.name = name;
  e = fx.property(idx);                            // re-fetch: renaming can invalidate the reference
  // Find the value by its own matchName (e.g. "ADBE Slider Control-0001"), not by index:
  // in AE 2027 property(1) of a new control is not always the value.
  var vp = e.property(match + "-0001");
  if (!vp) {
    var seen = [], k;
    for (k = 1; k <= e.numProperties; k++) { seen.push(e.property(k).matchName); }
    throw new Error("No value property " + match + "-0001 on \"" + name + "\". AE has: " + seen.join(", "));
  }
  vp.setValue(value);
}

// Every grid expression starts with this: control lookup, timing and the live random rank.
function siphonToolsExprHead(nullName, ranks, idx, count) {
  var s = "";
  s += "var c = thisComp.layer(\"" + nullName + "\");\n";
  s += "function v(n) { return c.effect(n)(1).value; }\n";
  s += "function rr(i, n, sd) {\n";
  s += "  var b = 1; while (Math.pow(4, b) < n) b++;\n";
  s += "  var m = Math.pow(2, b), x = i;\n";
  s += "  do {\n";
  s += "    var l = Math.floor(x / m), r = x % m;\n";
  s += "    for (var k = 0; k < 4; k++) {\n";
  s += "      var f = (((r + sd * 7919 + k * 977 + 1) * 48271 + 11) % 2147483647) % m;\n";
  s += "      var nr = (l + f) % m; l = r; r = nr;\n";
  s += "    }\n";
  s += "    x = l * m + r;\n";
  s += "  } while (x >= n);\n";
  s += "  return x;\n";
  s += "}\n";
  s += "var ranks = [" + ranks.join(",") + "];\n";
  s += "var ord = Math.min(Math.max(Math.round(v(\"Reveal Order\")), 1), 11);\n";
  s += "var sd = Math.round(v(\"Random Seed\")) % 100000;\n";
  s += "var rank = (ord == 11) ? rr(" + idx + ", " + count + ", sd) : ranks[ord - 1];\n";
  s += "var spd = Math.max(0, v(\"Reveal Speed\"));\n";
  s += "var per = Math.max(1, Math.round(v(\"Cells Per Step\")));\n";
  s += "var f = Math.round((time - c.inPoint) / thisComp.frameDuration);\n";
  s += "var ap = Math.floor(rank / per) * spd;\n";
  s += "var hideMode = (v(\"Hide Instead Of Reveal\") == 1);\n";
  return s;
}

function siphonToolsMatteExpr(nullName, ranks, idx, count) {
  return siphonToolsExprHead(nullName, ranks, idx, count) +
         "(f >= ap) ? (hideMode ? 0 : 100) : (hideMode ? 100 : 0);";
}

function siphonToolsFlashExpr(nullName, ranks, idx, count) {
  return siphonToolsExprHead(nullName, ranks, idx, count) +
         "var hold = Math.max(0, v(\"Flash Hold\")), fade = Math.max(1, v(\"Flash Fade\"));\n" +
         "var p = (f - ap - hold) / fade;\n" +
         "(v(\"Flash\") == 0 || f < ap) ? 0 : (p <= 0 ? 100 : (p >= 1 ? 0 : 100 * Math.pow(1 - p, 3)));";
}

// Shape layer with one rectangle group per cell (centred on the comp). opFn(r, c, index) returns the opacity expression.
function siphonToolsBuildCellLayer(comp, name, rows, cols, cw, ch, gap, color, opFn, fillExpr) {
  var layer = comp.layers.addShape();
  layer.name = name;
  var tg = layer.property("ADBE Transform Group");
  tg.property("ADBE Anchor Point").setValue([0, 0]);
  tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
  var root = layer.property("ADBE Root Vectors Group");
  for (var r = 0; r < rows; r++) {
    for (var c = 0; c < cols; c++) {
      var group = root.addProperty("ADBE Vector Group");
      group.name = "Cell " + (r + 1) + "-" + (c + 1);
      var gc = group.property("ADBE Vectors Group");
      var rect = gc.addProperty("ADBE Vector Shape - Rect");
      rect.property("ADBE Vector Rect Size").setValue([cw, ch]);
      var fill = gc.addProperty("ADBE Vector Graphic - Fill");
      fill.property("ADBE Vector Fill Color").setValue(color);
      if (fillExpr) { fill.property("ADBE Vector Fill Color").expression = fillExpr; }
      var gt = group.property("ADBE Vector Transform Group");
      gt.property("ADBE Vector Position").setValue([c * (cw + gap) + cw / 2 - comp.width / 2, r * (ch + gap) + ch / 2 - comp.height / 2]);
      gt.property("ADBE Vector Group Opacity").expression = opFn(r, c, r * cols + c);
    }
  }
  return layer;
}

// Strips that fill the gaps between cells. Colour and visibility follow the controls.
function siphonToolsBuildDividers(comp, nullName, rows, cols, cw, ch, gap) {
  var layer = comp.layers.addShape();
  layer.name = "Grid Dividers";
  var tg = layer.property("ADBE Transform Group");
  tg.property("ADBE Anchor Point").setValue([0, 0]);
  tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
  var root = layer.property("ADBE Root Vectors Group");
  var i, rect;
  for (i = 1; i < cols; i++) {
    rect = root.addProperty("ADBE Vector Shape - Rect");
    rect.name = "Divider V" + i;
    rect.property("ADBE Vector Rect Size").setValue([gap, comp.height]);
    rect.property("ADBE Vector Rect Position").setValue([i * cw + (i - 1) * gap + gap / 2 - comp.width / 2, 0]);
  }
  for (i = 1; i < rows; i++) {
    rect = root.addProperty("ADBE Vector Shape - Rect");
    rect.name = "Divider H" + i;
    rect.property("ADBE Vector Rect Size").setValue([comp.width, gap]);
    rect.property("ADBE Vector Rect Position").setValue([0, i * ch + (i - 1) * gap + gap / 2 - comp.height / 2]);
  }
  var fill = root.addProperty("ADBE Vector Graphic - Fill");
  fill.property("ADBE Vector Fill Color").expression = "thisComp.layer(\"" + nullName + "\").effect(\"Divider Color\")(1).value;";
  tg.property("ADBE Opacity").expression = "thisComp.layer(\"" + nullName + "\").effect(\"Show Dividers\")(1).value ? 100 : 0;";
  return layer;
}

function siphonGrid(args) {
  var started = false;
  var created = [];   // layers this run adds, removed again if it fails
  var matted = [];    // user layers that got a track matte
  try {
    if (!siphonToolsIsAE()) { return "ERR|Grid transition is After Effects only"; }
    var p = siphonToolsParse(args);
    var rows = siphonToolsInt(p.rows, 4, 1, 50);
    var cols = siphonToolsInt(p.cols, 6, 1, 50);
    var gap = siphonToolsInt(p.gap, 0, 0, 1000);
    var step = siphonToolsInt(p.step, 2, 0, 60);
    var per = siphonToolsInt(p.per, 1, 1, 100000);
    var seed = siphonToolsInt(p.seed, 1, 0, 99999);
    var orderIdx = siphonToolsOrderIndex(p.order || "reading");
    var dirOut = (p.dir === "out");
    var flash = (p.flash === "1");
    var color = siphonToolsHex(p.color);
    var doTrim = (p.trim !== "0");   // default on: grid layers span only the layer they reveal

    var comp = siphonToolsActiveComp();
    if (!comp) { return "ERR|Open a composition first"; }

    var cw = (comp.width - gap * (cols - 1)) / cols;
    var ch = (comp.height - gap * (rows - 1)) / rows;
    if (cw <= 0 || ch <= 0) { return "ERR|Gap is too large for this grid"; }

    var count = rows * cols, o, i;
    // Rank tables for the ten fixed orders (Random is computed live from the seed).
    var tables = [];
    for (o = 0; o < 10; o++) { tables.push(siphonToolsComputeRanks(SIPHON_GRID_ORDERS[o], rows, cols, 1)); }
    var rankOf = function (idx) {
      var a = [];
      for (var k = 0; k < 10; k++) { a.push(tables[k][idx]); }
      return a;
    };

    var sel = comp.selectedLayers;
    var targets = [];
    for (i = 0; i < sel.length; i++) { targets.push(sel[i]); }

    app.beginUndoGroup("Siphon Grid Transition");
    started = true;

    var placeholder = false;
    if (targets.length < 1) {
      var solid = comp.layers.addSolid([0.5, 0.5, 0.5], "Image Placeholder", comp.width, comp.height, comp.pixelAspect, comp.duration);
      created.push(solid);
      targets.push(solid);
      placeholder = true;
    }

    // The controls null. Slide it in the timeline to retime the whole transition.
    var nullName = siphonToolsFreeName(comp, "Grid Controls");
    var ctrl = comp.layers.addNull(comp.duration);
    created.push(ctrl);
    ctrl.name = nullName;
    ctrl.label = 11;
    var t0 = comp.time;
    ctrl.startTime = 0;
    ctrl.inPoint = t0;
    ctrl.outPoint = comp.duration;
    siphonToolsAddControl(ctrl, "slider", "Reveal Order", orderIdx);
    siphonToolsAddControl(ctrl, "slider", "Reveal Speed", step);
    siphonToolsAddControl(ctrl, "slider", "Cells Per Step", per);
    siphonToolsAddControl(ctrl, "slider", "Random Seed", seed);
    siphonToolsAddControl(ctrl, "checkbox", "Hide Instead Of Reveal", dirOut ? 1 : 0);
    siphonToolsAddControl(ctrl, "checkbox", "Flash", flash ? 1 : 0);
    siphonToolsAddControl(ctrl, "color", "Flash Color", color);
    siphonToolsAddControl(ctrl, "slider", "Flash Hold", 1);
    siphonToolsAddControl(ctrl, "slider", "Flash Fade", 6);
    siphonToolsAddControl(ctrl, "checkbox", "Show Dividers", 1);
    siphonToolsAddControl(ctrl, "color", "Divider Color", [0, 0, 0]);
    // The expressions find the null by name, so make sure the name stuck.
    ctrl.name = nullName;
    if (ctrl.name !== nullName) { throw new Error("Could not name the controls null \"" + nullName + "\" (AE kept \"" + ctrl.name + "\")"); }

    var matteFn = function (r, c, idx) { return siphonToolsMatteExpr(nullName, rankOf(idx), idx, count); };
    var flashFn = function (r, c, idx) { return siphonToolsFlashExpr(nullName, rankOf(idx), idx, count); };
    var flashFill = "thisComp.layer(\"" + nullName + "\").effect(\"Flash Color\")(1).value;";

    var lastOut = ctrl.outPoint;   // grows to the latest end among the revealed layers
    var top = null;
    for (var n = 0; n < targets.length; n++) {
      var target = targets[n];
      var matte = siphonToolsBuildCellLayer(comp, "Grid Matte", rows, cols, cw, ch, gap, [1, 1, 1], matteFn, null);
      created.push(matte);
      matte.moveBefore(target);
      matted.push(target);
      if (typeof target.setTrackMatte === "function") {
        target.setTrackMatte(matte, TrackMatteType.ALPHA);
      } else {
        target.trackMatteType = TrackMatteType.ALPHA;
        try { matte.enabled = false; } catch (e4) {}
      }
      var fl = siphonToolsBuildCellLayer(comp, "Grid Flash", rows, cols, cw, ch, gap, color, flashFn, flashFill);
      created.push(fl);
      fl.moveBefore(matte);
      top = fl;
      if (gap > 0) {
        var dv = siphonToolsBuildDividers(comp, nullName, rows, cols, cw, ch, gap);
        created.push(dv);
        dv.moveBefore(fl);
      }
      if (doTrim) {
        // Grid layers cover exactly the layer they reveal (never longer), so they stay correct
        // when the speed changes or the null is slid in time.
        var sets = [matte, fl];
        if (gap > 0) { sets.push(dv); }
        for (var q = 0; q < sets.length; q++) {
          sets[q].inPoint = target.inPoint;
          sets[q].outPoint = target.outPoint;
        }
        if (n === 0 || target.outPoint > lastOut) { lastOut = target.outPoint; }
      }
    }
    if (doTrim) { ctrl.outPoint = lastOut; }
    ctrl.moveToBeginning();
    ctrl.selected = true;
    app.endUndoGroup();
    started = false;
    return "OK|Grid " + cols + "x" + rows + " built" + (placeholder ? " on a placeholder" : " on " + targets.length + " layer" + (targets.length === 1 ? "" : "s")) + (doTrim ? ". Grid layers match the revealed layer" : "") + ". Reveal Order 1-11: " + SIPHON_GRID_ORDER_LABELS.join(", ") + ". Edit \"" + nullName + "\" to tweak it live";
  } catch (e) {
    // Leave nothing half-built: clear mattes set on the user's layers, then remove what this run made.
    var j;
    for (j = 0; j < matted.length; j++) {
      try { matted[j].trackMatteType = TrackMatteType.NO_TRACK_MATTE; } catch (e5) {}
    }
    for (j = created.length - 1; j >= 0; j--) {
      try { created[j].remove(); } catch (e6) {}
    }
    if (started) { siphonToolsEndUndo(); }
    return "ERR|" + e.toString() + " (the half-built grid was removed)";
  }
}
