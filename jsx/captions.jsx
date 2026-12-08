// Siphon Captions host script: build styled captions in After Effects (marker-driven text layer) or Premiere Pro (MOGRT / SRT).
// ExtendScript (ES3). No let/const/arrows/JSON/backticks, no chained ternaries.
// Results are "OK|<json or text>" or "ERR|<message>". Loaded inline with each call: globals do not persist, so everything is siphonCap-prefixed.


function siphonCapIsAE() {
  return (typeof app.beginUndoGroup === "function");
}

// ---------- tiny JSON helpers ----------
function siphonCapParse(s) {
  s = String(s);
  s = s.split("\u2028").join("\\u2028").split("\u2029").join("\\u2029");
  var t = s.replace(/^\s+/, "");
  var c = t.charAt(0);
  if (c !== "{" && c !== "[") { throw new Error("Bad JSON payload"); }
  return eval("(" + s + ")");
}

function siphonCapStr(s) {
  var out = "\"";
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    if (ch === "\\") { out += "\\\\"; }
    else if (ch === "\"") { out += "\\\""; }
    else if (ch === "\n") { out += "\\n"; }
    else if (ch === "\r") { out += "\\r"; }
    else if (ch === "\t") { out += "\\t"; }
    else if (code < 32 || code === 8232 || code === 8233) {
      var h = code.toString(16);
      while (h.length < 4) { h = "0" + h; }
      out += "\\u" + h;
    } else { out += ch; }
  }
  return out + "\"";
}

function siphonCapJson(v) {
  var i;
  if (v === null || v === undefined) { return "null"; }
  var t = typeof v;
  if (t === "string") { return siphonCapStr(v); }
  if (t === "number") { if (isFinite(v)) { return String(v); } return "null"; }
  if (t === "boolean") { if (v) { return "true"; } return "false"; }
  if (v instanceof Array) {
    var a = [];
    for (i = 0; i < v.length; i++) { a.push(siphonCapJson(v[i])); }
    return "[" + a.join(",") + "]";
  }
  var parts = [];
  for (var k in v) {
    if (v.hasOwnProperty(k)) { parts.push(siphonCapStr(k) + ":" + siphonCapJson(v[k])); }
  }
  return "{" + parts.join(",") + "}";
}

function siphonCapNum(v, d) {
  var n = Number(v);
  if (isNaN(n)) { return d; }
  return n;
}

function siphonCapColor(hex) {
  var h = String(hex || "#ffffff").replace("#", "");
  if (h.length === 3) { h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2); }
  if (h.length !== 6) { h = "ffffff"; }
  var r = parseInt(h.substr(0, 2), 16);
  var g = parseInt(h.substr(2, 2), 16);
  var b = parseInt(h.substr(4, 2), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) { return [1, 1, 1]; }
  return [r / 255, g / 255, b / 255];
}

// ---------- 1. info ----------
function siphonCapInfo() {
  try {
    var o;
    if (siphonCapIsAE()) {
      var comp = app.project.activeItem;
      if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition first"; }
      o = { ok: true, app: "ae", name: comp.name, width: comp.width, height: comp.height, fps: comp.frameRate, time: comp.time };
      return "OK|" + siphonCapJson(o);
    }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERR|No active sequence"; }
    var fps = 0;
    try {
      var tb = Number(seq.timebase);
      if (tb > 0) { fps = 254016000000 / tb; }
    } catch (e1) {}
    if (!fps) {
      try {
        var vr = seq.getSettings().videoFrameRate;
        if (vr && vr.seconds > 0) { fps = 1 / vr.seconds; }
      } catch (e2) {}
    }
    var tm = 0;
    try { tm = seq.getPlayerPosition().seconds; } catch (e3) {}
    var w = 0;
    var h = 0;
    try { w = seq.frameSizeHorizontal; h = seq.frameSizeVertical; } catch (e4) {}
    o = { ok: true, app: "ppro", name: String(seq.name), width: w, height: h, fps: Math.round(fps * 1000) / 1000, time: tm };
    return "OK|" + siphonCapJson(o);
  } catch (e) {
    return "ERR|" + String(e);
  }
}

// ---------- 2. fonts ----------
function siphonCapFonts() {
  try {
    if (!siphonCapIsAE()) { return "OK|[]"; }
    if (typeof app.fonts === "undefined" || !app.fonts) { return "OK|[]"; }
    var all = app.fonts.allFonts;
    var seen = {};
    var out = [];
    for (var i = 0; i < all.length && out.length < 3000; i++) {
      var fam = all[i];
      for (var j = 0; j < fam.length && out.length < 3000; j++) {
        var f = fam[j];
        var ps = "";
        try { ps = String(f.postScriptName); } catch (e0) { continue; }
        if (ps === "" || seen[ps]) { continue; }
        seen[ps] = true;
        out.push({ family: String(f.familyName), style: String(f.styleName), ps: ps });
      }
    }
    return "OK|" + siphonCapJson(out);
  } catch (e) {
    return "ERR|" + String(e);
  }
}

// ---------- 3. grab frame ----------
function siphonCapGrabFrame(pngPath) {
  try {
    var f = new File(String(pngPath));
    var i;
    if (siphonCapIsAE()) {
      var comp = app.project.activeItem;
      if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition first"; }
      if (typeof comp.saveFrameToPng !== "function") { return "ERR|This After Effects version cannot save a frame to PNG from scripting"; }
      if (f.exists) { try { f.remove(); } catch (e0) {} }
      comp.saveFrameToPng(comp.time, f);
      for (i = 0; i < 25; i++) {
        if (f.exists && f.length > 0) { return "OK|" + f.fsName; }
        $.sleep(200);
      }
      return "ERR|The frame file was not written in time";
    }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERR|No active sequence"; }
    var done = false;
    try {
      app.enableQE();
      var qs = qe.project.getActiveSequence();
      var tc = "";
      try { tc = qs.CTI.timecode; } catch (e1) {}
      if (f.exists) { try { f.remove(); } catch (e2) {} }
      qs.exportFramePNG(tc, f.fsName);
      done = true;
    } catch (e3) { done = false; }
    if (!done) { return "ERR|Grab frame is not available in Premiere"; }
    for (i = 0; i < 25; i++) {
      if (f.exists && f.length > 0) { return "OK|" + f.fsName; }
      $.sleep(200);
    }
    return "ERR|Grab frame is not available in Premiere";
  } catch (e) {
    return "ERR|" + String(e);
  }
}

// ---------- caption prep ----------
// Normalises captions, shifts to timeline time, drops ones entirely before 0, sorts by start.
function siphonCapPrepare(caps, offset, mult) {
  var out = [];
  for (var i = 0; i < caps.length; i++) {
    var c = caps[i];
    var s = siphonCapNum(c.start, 0) * mult + offset;
    var e = siphonCapNum(c.end, 0) * mult + offset;
    if (e <= 0 || e <= s) { continue; }
    var text = "";
    if (c.lines && c.lines.length) { text = c.lines.join("\r"); }
    else { text = String(c.text === undefined ? "" : c.text).split("\n").join("\r"); }
    var flat = text.split("\r").join(" ");
    var toks = [];
    var parts = flat.split(" ");
    for (var p = 0; p < parts.length; p++) { if (parts[p] !== "") { toks.push(parts[p]); } }
    var rel = [];
    var src = c.words;
    var k;
    if (src && src.length === toks.length && toks.length > 0) {
      for (k = 0; k < src.length; k++) {
        rel.push([siphonCapNum(src[k].start, 0) * mult + offset - s, siphonCapNum(src[k].end, 0) * mult + offset - s]);
      }
    } else if (toks.length > 0) {
      var step = (e - s) / toks.length;
      for (k = 0; k < toks.length; k++) { rel.push([k * step, (k + 1) * step]); }
    }
    out.push({ start: Math.max(0, s), end: e, text: text, rel: rel, relBase: s });
  }
  // insertion sort by start
  for (var a = 1; a < out.length; a++) {
    var cur = out[a];
    var b = a - 1;
    while (b >= 0 && out[b].start > cur.start) { out[b + 1] = out[b]; b--; }
    out[b + 1] = cur;
  }
  return out;
}

// ---------- AE helpers ----------
function siphonCapStyleDefaults(st) {
  if (!st) { st = {}; }
  if (!st.stroke) { st.stroke = { on: false }; }
  if (!st.shadow) { st.shadow = { on: false }; }
  if (!st.box) { st.box = { on: false }; }
  if (!st.highlight) { st.highlight = { on: false }; }
  if (!st.position) { st.position = "bottom"; }
  if (!st.align) { st.align = "center"; }
  return st;
}

// Style a text layer's TextDocument. Returns true if all-caps is natively supported (else caller upper-cases the text).
function siphonCapApplyDoc(layer, st, text) {
  var prop = layer.property("ADBE Text Properties").property("ADBE Text Document");
  var doc = prop.value;
  var capsNative = false;
  if (st.font) { try { doc.font = String(st.font); } catch (e1) {} }
  doc.fontSize = siphonCapNum(st.size, 60);
  doc.applyFill = true;
  doc.fillColor = siphonCapColor(st.fill);
  if (st.stroke && st.stroke.on) {
    doc.applyStroke = true;
    doc.strokeColor = siphonCapColor(st.stroke.color);
    doc.strokeWidth = siphonCapNum(st.stroke.width, 4);
    try { doc.strokeOverFill = false; } catch (e2) {}
  } else {
    doc.applyStroke = false;
  }
  var just = ParagraphJustification.CENTER_JUSTIFY;
  if (st.align === "left") { just = ParagraphJustification.LEFT_JUSTIFY; }
  else if (st.align === "right") { just = ParagraphJustification.RIGHT_JUSTIFY; }
  doc.justification = just;
  try { doc.autoLeading = false; doc.leading = siphonCapNum(st.size, 60) * 1.2; } catch (e5) {}
  if (st.caps) {
    try { doc.allCaps = true; capsNative = (doc.allCaps === true); } catch (e3) { capsNative = false; }
  } else {
    try { doc.allCaps = false; } catch (e4) {}
  }
  if (text !== null && text !== undefined) { doc.text = text; }
  prop.setValue(doc);
  return capsNative;
}

function siphonCapAddShadow(layer, sh) {
  if (!sh || !sh.on) { return; }
  var fx = layer.property("ADBE Effect Parade");
  var e = fx.addProperty("ADBE Drop Shadow");
  e.name = "Siphon Shadow";
  try { e.property("ADBE Drop Shadow-0001").setValue(siphonCapColor(sh.color)); } catch (e1) {}
  try {
    var op = e.property("ADBE Drop Shadow-0002");
    var pct = siphonCapNum(sh.opacity, 60) / 100;
    var mx = 100;
    try { mx = op.maxValue; } catch (e2) {}
    if (!(mx > 0)) { mx = 100; }
    if (mx < 100) { mx = 100; }
    if (mx > 100) { mx = 255; }
    op.setValue(pct * mx);
  } catch (e3) {}
  try { e.property("ADBE Drop Shadow-0003").setValue(135); } catch (e4) {}
  try { e.property("ADBE Drop Shadow-0004").setValue(siphonCapNum(sh.distance, 4)); } catch (e5) {}
  try { e.property("ADBE Drop Shadow-0005").setValue(siphonCapNum(sh.blur, 6)); } catch (e6) {}
}

// Block geometry from font size and line count only (never from glyph extents), so captions never jump up or down.
function siphonCapBlock(comp, st, n) {
  var w = comp.width;
  var h = comp.height;
  var size = siphonCapNum(st.size, 60);
  var lead = size * 1.2;
  if (n < 1) { n = 1; }
  var mpct = siphonCapNum(st.maxWidthPct, 80);
  var margin = (100 - mpct) / 2 / 100 * w;
  var x = w / 2;
  if (st.align === "left") { x = margin; }
  else if (st.align === "right") { x = w - margin; }
  var off = siphonCapNum(st.offsetY, 80);
  var anchorY = (n - 1) * lead / 2 - size * 0.3;
  var base0 = 0;
  if (st.position === "top") { base0 = off + size * 0.8; }
  else if (st.position === "middle") { base0 = (h / 2 + off) - anchorY; }
  else { base0 = (h - off - size * 0.22) - (n - 1) * lead; }
  return { x: x, margin: margin, w: w, size: size, lead: lead, anchorY: anchorY, base0: base0, cy: base0 + anchorY, n: n };
}

function siphonCapPlace(layer, comp, st) {
  var text = String(layer.property("ADBE Text Properties").property("ADBE Text Document").value.text);
  var b = siphonCapBlock(comp, st, text.split("\r").length);
  var tg = layer.property("ADBE Transform Group");
  tg.property("ADBE Anchor Point").setValue([0, b.anchorY]);
  tg.property("ADBE Position").setValue([b.x, b.cy]);
}

function siphonCapNewTextLayer(comp, st, text, name) {
  var layer = comp.layers.addText(text);
  layer.name = name;
  try { layer.startTime = 0; } catch (e1) {}
  var capsNative = siphonCapApplyDoc(layer, st, text);
  var upper = false;
  if (st.caps && !capsNative) { siphonCapApplyDoc(layer, st, String(text).toUpperCase()); upper = true; }
  siphonCapAddShadow(layer, st.shadow);
  siphonCapPlace(layer, comp, st);
  return { layer: layer, upper: upper };
}

// Rounded background that hugs one caption (expression-sized, follows the caption's own box rect).
function siphonCapMakeBox(comp, textLayer, st) {
  var b = st.box;
  var pad = siphonCapNum(b.padding, 20);
  var rad = siphonCapNum(b.radius, 12);
  var shape = comp.layers.addShape();
  shape.name = textLayer.name + " box";
  try { shape.startTime = 0; } catch (e0) {}
  var root = shape.property("ADBE Root Vectors Group");
  var grp = root.addProperty("ADBE Vector Group");
  var gc = grp.property("ADBE Vectors Group");
  var rect = gc.addProperty("ADBE Vector Shape - Rect");
  var ref = "thisComp.layer(\"" + textLayer.name + "\")";
  var pre = "var L = " + ref + ";\nvar r = L.sourceRectAtTime(L.inPoint, false);\nvar A = L.transform.anchorPoint.value;\n";
  rect.property("ADBE Vector Rect Size").expression = pre + "[r.width + " + (2 * pad) + ", r.height + " + (2 * pad) + "];";
  rect.property("ADBE Vector Rect Position").expression = pre + "[r.left + r.width / 2 - A[0], r.top + r.height / 2 - A[1]];";
  try { rect.property("ADBE Vector Rect Roundness").setValue(rad); } catch (e1) {}
  var fill = gc.addProperty("ADBE Vector Graphic - Fill");
  fill.property("ADBE Vector Fill Color").setValue(siphonCapColor(b.color));
  try { fill.property("ADBE Vector Fill Opacity").setValue(siphonCapNum(b.opacity, 60)); } catch (e2) {}
  var tpos = textLayer.property("ADBE Transform Group").property("ADBE Position").value;
  shape.property("ADBE Transform Group").property("ADBE Position").setValue(tpos);
  try { shape.inPoint = textLayer.inPoint; shape.outPoint = textLayer.outPoint; } catch (e3) {}
  shape.moveAfter(textLayer);
  return shape;
}

// Box for word-by-word captions: fixed rectangle from the measured block, static (no animation).
function siphonCapMakeStaticBox(comp, st, name, cx, cy, bw, bh, t0, t1) {
  var b = st.box;
  var pad = siphonCapNum(b.padding, 20);
  var shape = comp.layers.addShape();
  shape.name = name;
  try { shape.startTime = 0; } catch (e0) {}
  var grp = shape.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
  var gc = grp.property("ADBE Vectors Group");
  var rect = gc.addProperty("ADBE Vector Shape - Rect");
  rect.property("ADBE Vector Rect Size").setValue([bw + 2 * pad, bh + 2 * pad]);
  try { rect.property("ADBE Vector Rect Roundness").setValue(siphonCapNum(b.radius, 12)); } catch (e1) {}
  var fill = gc.addProperty("ADBE Vector Graphic - Fill");
  fill.property("ADBE Vector Fill Color").setValue(siphonCapColor(b.color));
  try { fill.property("ADBE Vector Fill Opacity").setValue(siphonCapNum(b.opacity, 60)); } catch (e2) {}
  shape.property("ADBE Transform Group").property("ADBE Position").setValue([cx, cy]);
  shape.inPoint = t0;
  shape.outPoint = t1;
  return shape;
}

function siphonCapNum3(v) { return Math.round(v * 1000) / 1000; }

// Colour the word while it is spoken (text animator, expression selector, word timing embedded).
function siphonCapAddHighlight(layer, c, color) {
  var tp = layer.property("ADBE Text Properties");
  var an = tp.property("ADBE Text Animators").addProperty("ADBE Text Animator");
  var ap = an.property("ADBE Text Animator Properties");
  var rows = [];
  for (var k = 0; k < c.rel.length; k++) {
    rows.push("[" + siphonCapNum3(c.relBase + c.rel[k][0]) + "," + siphonCapNum3(c.relBase + c.rel[k][1]) + "]");
  }
  an.name = "Siphon Highlight";
  ap.addProperty("ADBE Text Fill Color").setValue(siphonCapColor(color));
  var expr = "var W = [" + rows.join(",") + "];\nvar n = textIndex - 1;\nvar a = 0;\n" +
    "if (n >= 0 && n < W.length && time >= W[n][0] && time < W[n][1]) { a = 100; }\na;";
  var sel = an.property("ADBE Text Selectors").addProperty("ADBE Text Expressible Selector");
  try { sel.property("ADBE Text Range Type2").setValue(3); } catch (e1) {
    try { sel.property("Based On").setValue(3); } catch (e2) {}
  }
  sel.property("ADBE Text Expressible Amount").expression = expr;
}

function siphonCapSelectOnly(comp, layer) {
  var sel = comp.selectedLayers;
  for (var i = 0; i < sel.length; i++) { try { sel[i].selected = false; } catch (e) {} }
  layer.selected = true;
}

// Width of a string including its spaces, measured with the real font (sentinel trick: trailing spaces are not counted).
function siphonCapTextW(m, st, up, str) {
  var s1 = str + "|";
  var s2 = "|";
  if (up) { s1 = s1.toUpperCase(); }
  siphonCapApplyDoc(m, st, s1);
  var a = m.sourceRectAtTime(0, false).width;
  siphonCapApplyDoc(m, st, s2);
  var b = m.sourceRectAtTime(0, false).width;
  return a - b;
}

// One layer per word, positioned exactly where the word sits in the whole caption.
function siphonCapBuildWords(comp, st, c, nm, m, up, note) {
  var lines = c.text.split("\r");
  var blk = siphonCapBlock(comp, st, lines.length);
  var size = blk.size;
  var li;
  var wi;
  var widths = [];
  var maxW = 0;
  for (li = 0; li < lines.length; li++) {
    var lw = siphonCapTextW(m, st, up, lines[li]);
    widths.push(lw);
    if (lw > maxW) { maxW = lw; }
  }
  var layers = [];
  var flat = 0;
  var ws = {};
  for (var key in st) { if (st.hasOwnProperty(key)) { ws[key] = st[key]; } }
  ws.align = "left";
  var made = [];
  for (li = 0; li < lines.length; li++) {
    var toks = [];
    var parts = lines[li].split(" ");
    for (var q = 0; q < parts.length; q++) { if (parts[q] !== "") { toks.push(parts[q]); } }
    var lineLeft = blk.x - widths[li] / 2;
    if (st.align === "left") { lineLeft = blk.x; }
    else if (st.align === "right") { lineLeft = blk.x - widths[li]; }
    var baseline = blk.base0 + li * blk.lead;
    for (wi = 0; wi < toks.length; wi++) {
      var pre = "";
      if (wi > 0) { pre = toks.slice(0, wi).join(" ") + " "; }
      var startX = 0;
      if (pre !== "") { startX = siphonCapTextW(m, st, up, pre); }
      var wW = siphonCapTextW(m, st, up, toks[wi]);
      made.push({ word: toks[wi], idx: flat, cx: lineLeft + startX + wW / 2, cy: baseline - size * 0.3, w: wW });
      flat++;
    }
  }
  if (st.box && st.box.on && made.length) {
    var bcx = blk.x;
    if (st.align === "left") { bcx = blk.x + maxW / 2; }
    else if (st.align === "right") { bcx = blk.x - maxW / 2; }
    var bh = (lines.length - 1) * blk.lead + size * 1.15;
    try { siphonCapMakeStaticBox(comp, st, nm + " box", bcx, blk.cy - size * 0.02, maxW, bh, c.start, c.end); }
    catch (eb) { note.v += " Box failed: " + String(eb) + "."; }
  }
  var hlOn = (st.highlight && st.highlight.on);
  for (var k = 0; k < made.length; k++) {
    var wd = made[k];
    var t0 = c.start;
    if (k > 0 && c.rel[wd.idx]) { t0 = c.relBase + c.rel[wd.idx][0]; }
    if (t0 < c.start) { t0 = c.start; }
    if (t0 > c.end - 0.05) { t0 = c.end - 0.05; }
    var one = siphonCapNewTextLayer(comp, ws, wd.word, nm + " w" + (wd.idx + 1) + " " + wd.word.substr(0, 12));
    var L = one.layer;
    var tg = L.property("ADBE Transform Group");
    tg.property("ADBE Anchor Point").setValue([wd.w / 2, -size * 0.3]);
    tg.property("ADBE Position").setValue([wd.cx, wd.cy]);
    L.inPoint = t0;
    L.outPoint = c.end;
    if (hlOn && c.rel[wd.idx]) {
      try { siphonCapAddHighlight(L, { relBase: 0, rel: [[c.relBase + c.rel[wd.idx][0], c.relBase + c.rel[wd.idx][1]]] }, st.highlight.color); }
      catch (eh) { if (note.v.indexOf("Highlight") < 0) { note.v += " Highlight failed: " + String(eh) + "."; } }
    }
    layers.push(L);
  }
  return layers;
}

function siphonCapBuildAE(p, st) {
  var comp = app.project.activeItem;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition first"; }
  var offset = 0;
  var mult = 1;
  if (p.sourceMode === "selected") {
    var sl = comp.selectedLayers;
    if (!sl || sl.length === 0) { return "ERR|Select the layer you transcribed first"; }
    offset = sl[0].startTime;
    var sp = 100;
    try { sp = sl[0].stretch; } catch (e0) {}
    if (sp && sp !== 0) { mult = sp / 100; }
  }
  var caps = siphonCapPrepare(p.captions || [], offset, mult);
  if (caps.length === 0) { return "ERR|No captions fall inside the timeline"; }
  var reveal = (st.anim && st.anim.reveal === true);
  var hl = (st.highlight && st.highlight.on);
  var note = { v: "" };
  var i;
  var total = 0;
  var m = null;
  var up = false;
  app.beginUndoGroup("Siphon Captions");
  try {
    var top = null;
    if (reveal) {
      m = comp.layers.addText("x");
      m.name = "Siphon measure";
      up = (st.caps && !siphonCapApplyDoc(m, st, "x"));
    }
    // Forward order: each new layer lands on top, so Cap 001 is at the bottom and the stack climbs like a staircase.
    for (i = 0; i < caps.length; i++) {
      var nm = String(i + 1);
      while (nm.length < 3) { nm = "0" + nm; }
      nm = "Cap " + nm;
      if (reveal) {
        var wl = siphonCapBuildWords(comp, st, caps[i], nm, m, up, note);
        total += wl.length;
        if (wl.length) { top = wl[wl.length - 1]; }
      } else {
        var made = siphonCapNewTextLayer(comp, st, caps[i].text, nm);
        var L = made.layer;
        L.inPoint = caps[i].start;
        L.outPoint = caps[i].end;
        if (hl) {
          try { siphonCapAddHighlight(L, caps[i], st.highlight.color); } catch (e2) { if (note.v.indexOf("Highlight") < 0) { note.v += " Highlight failed: " + String(e2) + "."; } }
        }
        if (st.box && st.box.on) {
          try { siphonCapMakeBox(comp, L, st); } catch (e3) { if (note.v.indexOf("Box") < 0) { note.v += " Box failed: " + String(e3) + "."; } }
        }
        top = L;
        total++;
      }
    }
    if (m) { try { m.remove(); } catch (e4) {} }
    if (top) { siphonCapSelectOnly(comp, top); }
    app.endUndoGroup();
    var msg = "Created " + total + " layers for " + caps.length + " captions (Cap 001 ...)." + note.v;
    if (reveal) { msg = "Created " + total + " word layers for " + caps.length + " captions." + note.v; }
    return "OK|" + siphonCapJson({ ok: true, method: "ae-layers", count: caps.length, message: msg });
  } catch (eb2) {
    try { if (m) { m.remove(); } } catch (e5) {}
    try { app.endUndoGroup(); } catch (ee) {}
    return "ERR|" + String(eb2);
  }
}

// ---------- Premiere ----------
function siphonCapPprBusy(track, a, b) {
  try {
    for (var i = 0; i < track.clips.numItems; i++) {
      var c = track.clips[i];
      if (c.start.seconds < b && c.end.seconds > a) { return true; }
    }
  } catch (e) { return true; }
  return false;
}

// Index of a video track above everything (new one via QE if the top one is in use). -1 on failure.
function siphonCapPprTrack(seq, a, b) {
  var n = seq.videoTracks.numTracks;
  if (n > 0 && !siphonCapPprBusy(seq.videoTracks[n - 1], a, b)) { return n - 1; }
  var tries = [[1, n - 1, 0], [1, n, 0], [1, n - 1, 0, 0, 0, 0], [1, n, 0, 0, 0, 0]];
  try { app.enableQE(); } catch (e1) { return -1; }
  for (var t = 0; t < tries.length; t++) {
    try {
      var qs = qe.project.getActiveSequence();
      var a2 = tries[t];
      if (a2.length === 3) { qs.addTracks(a2[0], a2[1], a2[2]); } else { qs.addTracks(a2[0], a2[1], a2[2], a2[3], a2[4], a2[5]); }
    } catch (e2) { continue; }
    var s2 = app.project.activeSequence;
    if (s2.videoTracks.numTracks > n) { return s2.videoTracks.numTracks - 1; }
  }
  return -1;
}

function siphonCapTicks(sec) {
  return (Math.round(sec * 254016000000)).toFixed(0);
}

function siphonCapPprSetText(clip, text, st) {
  var comp = clip.getMGTComponent();
  if (!comp) { return false; }
  var done = false;
  var n = comp.properties.numItems;
  for (var i = 0; i < n; i++) {
    var pr = comp.properties[i];
    var nm = "";
    try { nm = String(pr.displayName); } catch (e0) {}
    var v = null;
    try { v = pr.getValue(); } catch (e1) { v = null; }
    if (!done && typeof v === "string" && v.charAt(0) === "{") {
      try {
        var obj = siphonCapParse(v);
        obj.textEditValue = text;
        obj.fontTextRunLength = [text.length];
        pr.setValue(siphonCapJson(obj), true);
        done = true;
        continue;
      } catch (e2) {}
    }
    try {
      var low = nm.toLowerCase();
      if (low === "size" || low === "font size") { pr.setValue(siphonCapNum(st.size, 60), true); }
      else if (low === "fill color" || low === "fill" || low === "text color") {
        var c = siphonCapColor(st.fill);
        pr.setColorValue(1, c[0] * 255, c[1] * 255, c[2] * 255, true);
      }
    } catch (e3) {}
  }
  return done;
}

function siphonCapPprSrt(p, offset, seq) {
  var f = new File(String(p.srtPath || ""));
  if (!p.srtPath || !f.exists) { return "ERR|SRT file not found: " + String(p.srtPath); }
  var ok = app.project.importFiles([f.fsName]);
  if (ok === false) { return "ERR|Premiere could not import the SRT file"; }
  var item = siphonCapPprFind(app.project.rootItem, String(f.fsName).split("\\").join("/").toLowerCase());
  if (!item) { return "ERR|The SRT was imported but could not be found in the project"; }
  var start = offset;
  var clamp = "";
  if (start < 0) { start = 0; clamp = " (offset was negative, placed at 0)"; }
  var made = false;
  if (typeof seq.createCaptionTrack === "function") {
    try { made = seq.createCaptionTrack(item, start, Sequence.CAPTION_FORMAT_SUBTITLE); }
    catch (e1) { try { made = seq.createCaptionTrack(item, start); } catch (e2) { made = false; } }
  }
  if (made === false) { return "ERR|Premiere could not create a caption track; the SRT is in the project panel"; }
  var cnt = 0;
  try { cnt = p.captions.length; } catch (e3) {}
  return "OK|" + siphonCapJson({ ok: true, method: "ppro-srt", count: cnt, message: "Added an SRT caption track" + clamp + ". Premiere styles it with its own caption style." });
}

function siphonCapPprFind(bin, norm) {
  var n = bin.children.numItems;
  for (var i = 0; i < n; i++) {
    var it = bin.children[i];
    var isBin = false;
    try { isBin = (it.type === ProjectItemType.BIN); } catch (e0) {}
    if (isBin) {
      var sub = siphonCapPprFind(it, norm);
      if (sub) { return sub; }
    } else {
      var mp = "";
      try { mp = it.getMediaPath(); } catch (e1) {}
      if (mp && String(mp).split("\\").join("/").toLowerCase() === norm) { return it; }
    }
  }
  return null;
}

function siphonCapBuildPpro(p, st) {
  var seq = app.project.activeSequence;
  if (!seq) { return "ERR|No active sequence"; }
  var offset = 0;
  if (p.sourceMode === "selected") {
    var sel = null;
    try { sel = seq.getSelection(); } catch (e0) {}
    if (!sel || sel.length === 0) { return "ERR|Select the clip you transcribed first"; }
    offset = sel[0].start.seconds - sel[0].inPoint.seconds;
  }
  var caps = siphonCapPrepare(p.captions || [], offset, 1);
  if (caps.length === 0) { return "ERR|No captions fall inside the sequence"; }
  var mg = p.mogrtPath ? new File(String(p.mogrtPath)) : null;
  var i;
  if (mg && mg.exists && typeof seq.importMGT === "function") {
    var vt = siphonCapPprTrack(seq, caps[0].start, caps[caps.length - 1].end);
    if (vt >= 0) {
      var placed = 0;
      for (i = 0; i < caps.length; i++) {
        var okOne = false;
        try {
          var item = seq.importMGT(mg.fsName, siphonCapTicks(caps[i].start), vt, 0);
          if (!item) {
            var tr = seq.videoTracks[vt];
            item = tr.clips[tr.clips.numItems - 1];
          }
          if (item) {
            var tt = new Time();
            tt.seconds = caps[i].end;
            item.end = tt;
            okOne = siphonCapPprSetText(item, caps[i].text.split("\r").join("\n"), st);
          }
        } catch (e1) { okOne = false; }
        if (okOne) { placed++; }
        else if (i === 0) { break; }
      }
      if (placed > 0) {
        return "OK|" + siphonCapJson({ ok: true, method: "ppro-mogrt", count: placed, message: "Placed " + placed + " caption graphics on video track V" + (vt + 1) + "." });
      }
    }
  }
  if (p.srtPath) { return siphonCapPprSrt(p, offset, seq); }
  return "ERR|No MOGRT could be placed and no SRT path was given";
}

// ---------- 4. build ----------
function siphonCapBuild(payloadJson) {
  try {
    var p = siphonCapParse(payloadJson);
    var st = siphonCapStyleDefaults(p.style);
    if (!p.captions || p.captions.length === 0) { return "ERR|No captions to build"; }
    if (siphonCapIsAE()) { return siphonCapBuildAE(p, st); }
    return siphonCapBuildPpro(p, st);
  } catch (e) {
    return "ERR|" + String(e);
  }
}

// ---------- 5. make MOGRT (AE only, best effort) ----------
function siphonCapMakeMogrt(outPath, styleJson) {
  var comp = null;
  var undoOpen = false;
  try {
    if (!siphonCapIsAE()) { return "ERR|Making a MOGRT needs After Effects"; }
    var st = siphonCapStyleDefaults(siphonCapParse(styleJson));
    app.beginUndoGroup("Siphon Captions MOGRT");
    undoOpen = true;
    comp = app.project.items.addComp("Siphon Caption Template", 1920, 1080, 1, 10, 30);
    var made = siphonCapNewTextLayer(comp, st, "Caption text", "Caption");
    var layer = made.layer;
    var out = new File(String(outPath));
    var notes = [];
    if (typeof comp.openInEssentialGraphics === "function") { try { comp.openInEssentialGraphics(); } catch (e1) { notes.push("openInEssentialGraphics"); } }
    try { comp.motionGraphicsTemplateName = "Siphon Caption"; } catch (e2) {}
    var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var added = false;
    if (typeof textProp.addToMotionGraphicsTemplateAs === "function") {
      try { added = textProp.addToMotionGraphicsTemplateAs(comp, "Text"); } catch (e3) { notes.push("addAs(Text)"); }
    }
    if (!added && typeof textProp.addToMotionGraphicsTemplate === "function") {
      try { textProp.addToMotionGraphicsTemplate(comp); added = true; } catch (e4) { notes.push("addToMotionGraphicsTemplate"); }
    }
    // Fill colour via a Fill effect (exposed), size via scale
    try {
      var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Fill");
      var col = fx.property("ADBE Fill-0002");
      col.setValue(siphonCapColor(st.fill));
      if (typeof col.addToMotionGraphicsTemplateAs === "function") { col.addToMotionGraphicsTemplateAs(comp, "Fill Color"); }
    } catch (e5) { notes.push("fill"); }
    try {
      var sc = layer.property("ADBE Transform Group").property("ADBE Scale");
      if (typeof sc.addToMotionGraphicsTemplateAs === "function") { sc.addToMotionGraphicsTemplateAs(comp, "Size"); }
    } catch (e6) { notes.push("scale"); }
    if (st.box && st.box.on) {
      try { siphonCapMakeBox(comp, layer, st); } catch (e7) { notes.push("box"); }
    }
    if (typeof comp.exportAsMotionGraphicsTemplate !== "function") {
      throw new Error("exportAsMotionGraphicsTemplate is not available in this After Effects version");
    }
    if (out.exists) { try { out.remove(); } catch (e8) {} }
    var r = comp.exportAsMotionGraphicsTemplate(true, out.fsName);
    if (!out.exists) {
      r = comp.exportAsMotionGraphicsTemplate(true);
    }
    var okFile = out.exists;
    try { comp.remove(); comp = null; } catch (e9) {}
    app.endUndoGroup();
    undoOpen = false;
    if (!okFile) { return "ERR|The MOGRT file was not written" + (notes.length ? " (skipped: " + notes.join(", ") + ")" : ""); }
    return "OK|" + out.fsName;
  } catch (e) {
    try { if (comp) { comp.remove(); } } catch (e10) {}
    try { if (undoOpen) { app.endUndoGroup(); } } catch (e11) {}
    return "ERR|" + String(e);
  }
}
