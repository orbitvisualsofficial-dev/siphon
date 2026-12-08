// Siphon Decompose (After Effects). Text -> one layer per line/word/character; shape layer -> one layer per top-level group.
// Host functions take ONE string "key=value;key=value" and return "OK|message" or "ERR|message". ES3 only. All names siphonDec-prefixed.
//   siphonDecText("mode=line|word|char;orig=hide|guide|delete;stagger=<frames>")
//   siphonDecShape("orig=hide|guide|delete;stagger=<frames>")
//   siphonDecInfo("")  -> "OK|text=<n>;shape=<n>"  (selected layers by kind, for the panel hint)

function siphonDecArgs(s) {
  var o = {};
  var p = String(s || "").split(";");
  var i;
  for (i = 0; i < p.length; i++) {
    var k = p[i].indexOf("=");
    if (k > 0) { o[p[i].substring(0, k)] = p[i].substring(k + 1); }
  }
  return o;
}

function siphonDecIsAE() { return typeof app.beginUndoGroup === "function"; }

function siphonDecComp() {
  var c = app.project.activeItem;
  if (c && c instanceof CompItem) { return c; }
  return null;
}

function siphonDecSelected(comp, kind) {
  var sel = comp.selectedLayers;
  var out = [];
  var i;
  for (i = 0; i < sel.length; i++) {
    if (kind === "text" && sel[i] instanceof TextLayer) { out.push(sel[i]); }
    else if (kind === "shape" && sel[i] instanceof ShapeLayer) { out.push(sel[i]); }
  }
  return out;
}

function siphonDecInfo(args) {
  if (!siphonDecIsAE()) { return "ERR|Decompose needs After Effects"; }
  var comp = siphonDecComp();
  if (!comp) { return "ERR|Open a composition first"; }
  return "OK|text=" + siphonDecSelected(comp, "text").length + ";shape=" + siphonDecSelected(comp, "shape").length;
}

function siphonDecInArr(a, v) {
  var i;
  for (i = 0; i < a.length; i++) { if (a[i] === v) { return true; } }
  return false;
}

function siphonDecTrimName(s) {
  var t = String(s).split("\r").join(" ").split("\n").join(" ");
  if (t.length > 40) { t = t.substring(0, 40); }
  return t;
}

// What to do with the source layer afterwards.
function siphonDecHandleOrig(L, how) {
  if (how === "delete") { L.remove(); }
  else if (how === "guide") { L.guideLayer = true; L.enabled = false; }
  else { L.enabled = false; }
}

// Apply the stagger offset (in frames) to a new layer.
function siphonDecStagger(comp, src, dup, idx, frames) {
  if (frames > 0 && idx > 0) { dup.startTime = src.startTime + idx * frames * comp.frameDuration; }
}

// Rotate a 2D vector clockwise by deg (AE: y points down, positive rotation is clockwise).
function siphonDecRot(x, y, deg) {
  var r = deg * Math.PI / 180;
  var c = Math.cos(r);
  var s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
}

// ---------------- text ----------------
// Splits the text into pieces: [{ t: "word", cx: centre x in layer space, by: baseline y in layer space }]
function siphonDecPieces(base, adv, mode, justOrig) {
  var txt = String(base.text).split("\r\n").join("\r").split("\n").join("\r");
  var lines = txt.split("\r");
  var size = base.fontSize;
  var lead = size * 1.2;
  try { if (!base.autoLeading) { lead = base.leading; } } catch (e0) {}
  var pieces = [];
  var li;
  var ci;
  for (li = 0; li < lines.length; li++) {
    var line = lines[li];
    if (line.replace(/\s+/g, "") === "") { continue; }
    var lw = adv(line);
    var xL = 0;
    if (justOrig === "center") { xL = -lw / 2; }
    else if (justOrig === "right") { xL = -lw; }
    var by = li * lead;
    if (mode === "line") {
      pieces.push({ t: line, cx: xL + lw / 2, by: by });
      continue;
    }
    // word / char: runs of non-space characters (char mode: each character separately)
    var start = -1;
    for (ci = 0; ci <= line.length; ci++) {
      var ch = ci < line.length ? line.charAt(ci) : " ";
      var isSp = (ch === " " || ch === "\t");
      if (mode === "char") {
        if (!isSp) {
          var x0 = adv(line.substring(0, ci));
          var x1 = adv(line.substring(0, ci + 1));
          pieces.push({ t: ch, cx: xL + (x0 + x1) / 2, by: by });
        }
      } else {
        if (!isSp && start < 0) { start = ci; }
        if (isSp && start >= 0) {
          var a0 = adv(line.substring(0, start));
          var a1 = adv(line.substring(0, ci));
          pieces.push({ t: line.substring(start, ci), cx: xL + (a0 + a1) / 2, by: by });
          start = -1;
        }
      }
    }
  }
  return pieces;
}

// Returns { n: pieces made, layers: [...], err: "" }
function siphonDecOneText(comp, L, mode, stagger, origHow) {
  var res = { n: 0, layers: [], err: "" };
  var TP = "ADBE Text Properties";
  var DOC = "ADBE Text Document";
  var dp = L.property(TP).property(DOC);
  if (dp.numKeys > 0) { res.err = L.name + ": animated Source Text is not supported"; return res; }
  var base = dp.value;
  var isBox = false;
  try { isBox = base.boxText; } catch (e1) {}
  if (isBox) { res.err = L.name + ": paragraph text is not supported, convert it to point text"; return res; }
  var tr = L.property("ADBE Transform Group");
  var pP = tr.property("ADBE Position");
  var aP = tr.property("ADBE Anchor Point");
  var sP = tr.property("ADBE Scale");
  var rP = tr.property("ADBE Rotate Z");
  if (aP.numKeys > 0 || sP.numKeys > 0 || rP.numKeys > 0) { res.err = L.name + ": Anchor, Scale or Rotation is animated, bake or clear it first"; return res; }
  var sepDim = false;
  try { sepDim = pP.dimensionsSeparated; } catch (e2) {}
  if (sepDim) { res.err = L.name + ": Position has separated dimensions, join them first"; return res; }
  var justOrig = "left";
  if (base.justification === ParagraphJustification.CENTER_JUSTIFY) { justOrig = "center"; }
  else if (base.justification === ParagraphJustification.RIGHT_JUSTIFY) { justOrig = "right"; }
  var size = base.fontSize;

  // measuring layer: same TextDocument (font, size, tracking, caps...) forced left-justified; "|" sentinels on both sides
  var m = comp.layers.addText("x");
  var pieces = [];
  var cache = {};
  try {
    m.name = "Siphon decompose measure";
    m.startTime = 0;
    m.inPoint = 0;
    m.outPoint = Math.max(comp.duration, 1);
    m.enabled = false;
    var mdp = m.property(TP).property(DOC);
    var md = dp.value;
    md.justification = ParagraphJustification.LEFT_JUSTIFY;
    var bar = 0;
    var raw = function (s) {
      md.text = "|" + s + "|";
      mdp.setValue(md);
      return m.sourceRectAtTime(0, false).width;
    };
    bar = raw("");
    var adv = function (s) {
      if (s === "") { return 0; }
      if (cache.hasOwnProperty("k" + s)) { return cache["k" + s]; }
      var w = raw(s) - bar;
      cache["k" + s] = w;
      return w;
    };
    pieces = siphonDecPieces(base, adv, mode, justOrig);
  } catch (e3) {
    try { m.remove(); } catch (e4) {}
    res.err = L.name + ": measuring failed (" + e3.toString() + ")";
    return res;
  }
  try { m.remove(); } catch (e5) {}
  if (pieces.length === 0) { res.err = L.name + ": no text to split"; return res; }

  var pos = pP.value;
  var anc = aP.value;
  var scl = sP.value;
  var rot = rP.value;
  var aNewY = -size * 0.35;      // anchor sits around the middle of the letters, derived from the font size (never from sourceRectAtTime)
  var posKeyed = pP.numKeys > 0;
  var i;
  var k;
  for (i = 0; i < pieces.length; i++) {
    var pc = pieces[i];
    var dup = L.duplicate();
    dup.moveBefore(L);
    var ddp = dup.property(TP).property(DOC);
    var d = ddp.value;
    d.text = pc.t;
    d.justification = ParagraphJustification.CENTER_JUSTIFY;
    ddp.setValue(d);
    var dtr = dup.property("ADBE Transform Group");
    // new position = position + rotate(scale * (piece - anchor + newAnchor)); keeps every piece exactly where it was
    var vx = (pc.cx - anc[0]) * scl[0] / 100;
    var vy = (pc.by - anc[1] + aNewY) * scl[1] / 100;
    var dl = siphonDecRot(vx, vy, rot);
    var dpos = dtr.property("ADBE Position");
    if (posKeyed) {
      for (k = 1; k <= dpos.numKeys; k++) {
        var kv = dpos.keyValue(k);
        var nv = [kv[0] + dl[0], kv[1] + dl[1]];
        if (kv.length > 2) { nv.push(kv[2]); }
        dpos.setValueAtKey(k, nv);
      }
    } else {
      var np = [pos[0] + dl[0], pos[1] + dl[1]];
      if (pos.length > 2) { np.push(pos[2]); }
      dpos.setValue(np);
    }
    var na = [0, aNewY];
    if (anc.length > 2) { na.push(anc[2]); }
    dtr.property("ADBE Anchor Point").setValue(na);
    siphonDecStagger(comp, L, dup, i, stagger);
    dup.name = siphonDecTrimName(pc.t);
    res.layers.push(dup);
  }
  res.n = pieces.length;
  siphonDecHandleOrig(L, origHow);
  return res;
}

function siphonDecSelectOnly(comp, layers) {
  var sel = comp.selectedLayers;
  var i;
  for (i = 0; i < sel.length; i++) { try { sel[i].selected = false; } catch (e) {} }
  for (i = 0; i < layers.length; i++) { try { layers[i].selected = true; } catch (e2) {} }
}

function siphonDecText(args) {
  if (!siphonDecIsAE()) { return "ERR|Decompose needs After Effects"; }
  var o = siphonDecArgs(args);
  var comp = siphonDecComp();
  if (!comp) { return "ERR|Open a composition first"; }
  var mode = o.mode;
  if (mode !== "line" && mode !== "char") { mode = "word"; }
  var how = o.orig;
  if (how !== "guide" && how !== "delete") { how = "hide"; }
  var stag = parseFloat(o.stagger);
  if (isNaN(stag) || stag < 0) { stag = 0; }
  var src = siphonDecSelected(comp, "text");
  if (src.length === 0) { return "ERR|Select a text layer first"; }
  var made = [];
  var errs = [];
  var done = 0;
  var i;
  app.beginUndoGroup("Siphon Decompose text");
  try {
    for (i = 0; i < src.length; i++) {
      var r = siphonDecOneText(comp, src[i], mode, stag, how);
      if (r.err !== "") { errs.push(r.err); }
      else { done++; made = made.concat(r.layers); }
    }
    if (made.length > 0) { siphonDecSelectOnly(comp, made); }
  } catch (e) {
    try { app.endUndoGroup(); } catch (e2) {}
    return "ERR|" + e.toString() + " (line " + e.line + ")";
  }
  app.endUndoGroup();
  if (made.length === 0) { return "ERR|" + errs.join("; "); }
  var msg = "Split " + done + " text layer" + (done === 1 ? "" : "s") + " into " + made.length;
  if (errs.length > 0) { msg += ". Skipped: " + errs.join("; "); }
  return "OK|" + msg;
}

// ---------------- shapes ----------------
function siphonDecOneShape(comp, L, stagger, origHow) {
  var res = { n: 0, layers: [], err: "" };
  var root = L.property("ADBE Root Vectors Group");
  var n = root.numProperties;
  var units = [];
  var loose = [];
  var i;
  for (i = 1; i <= n; i++) {
    var p = root.property(i);
    if (p.matchName === "ADBE Vector Group") { units.push({ name: p.name, keep: [i] }); }
    else { loose.push(i); }
  }
  if (loose.length > 0) { units.push({ name: "Ungrouped", keep: loose }); }
  if (units.length < 2) { res.err = L.name + ": only one group, nothing to split"; return res; }
  var u;
  var j;
  for (u = 0; u < units.length; u++) {
    var dup = L.duplicate();
    dup.moveBefore(L);
    var r = dup.property("ADBE Root Vectors Group");
    for (j = n; j >= 1; j--) {
      if (!siphonDecInArr(units[u].keep, j)) { r.property(j).remove(); }
    }
    siphonDecStagger(comp, L, dup, u, stagger);
    dup.name = siphonDecTrimName(units[u].name);
    res.layers.push(dup);
  }
  res.n = units.length;
  siphonDecHandleOrig(L, origHow);
  return res;
}

function siphonDecShape(args) {
  if (!siphonDecIsAE()) { return "ERR|Decompose needs After Effects"; }
  var o = siphonDecArgs(args);
  var comp = siphonDecComp();
  if (!comp) { return "ERR|Open a composition first"; }
  var how = o.orig;
  if (how !== "guide" && how !== "delete") { how = "hide"; }
  var stag = parseFloat(o.stagger);
  if (isNaN(stag) || stag < 0) { stag = 0; }
  var src = siphonDecSelected(comp, "shape");
  if (src.length === 0) { return "ERR|Select a shape layer first"; }
  var made = [];
  var errs = [];
  var done = 0;
  var i;
  app.beginUndoGroup("Siphon Decompose shapes");
  try {
    for (i = 0; i < src.length; i++) {
      var r = siphonDecOneShape(comp, src[i], stag, how);
      if (r.err !== "") { errs.push(r.err); }
      else { done++; made = made.concat(r.layers); }
    }
    if (made.length > 0) { siphonDecSelectOnly(comp, made); }
  } catch (e) {
    try { app.endUndoGroup(); } catch (e2) {}
    return "ERR|" + e.toString() + " (line " + e.line + ")";
  }
  app.endUndoGroup();
  if (made.length === 0) { return "ERR|" + errs.join("; "); }
  var msg = "Split " + done + " shape layer" + (done === 1 ? "" : "s") + " into " + made.length;
  if (errs.length > 0) { msg += ". Skipped: " + errs.join("; "); }
  return "OK|" + msg;
}

// ---------------- one smart action: text with several words -> words, single word -> characters, shape -> groups. Originals are deleted, no stagger. ----------------
function siphonDecAuto(args) {
  if (!siphonDecIsAE()) { return "ERR|Decompose needs After Effects"; }
  var comp = siphonDecComp();
  if (!comp) { return "ERR|Open a composition first"; }
  var texts = siphonDecSelected(comp, "text");
  var shapes = siphonDecSelected(comp, "shape");
  if (texts.length === 0 && shapes.length === 0) { return "ERR|Select a text or shape layer first"; }
  var made = [];
  var errs = [];
  var done = 0;
  var i;
  app.beginUndoGroup("Siphon Decompose");
  try {
    for (i = 0; i < texts.length; i++) {
      var txt = "";
      try { txt = String(texts[i].property("ADBE Text Properties").property("ADBE Text Document").value.text); } catch (e0) {}
      txt = txt.replace(/^\s+|\s+$/g, "");
      var words = txt === "" ? [] : txt.split(/\s+/);
      var r = siphonDecOneText(comp, texts[i], words.length > 1 ? "word" : "char", 0, "delete");
      if (r.err !== "") { errs.push(r.err); } else { done++; made = made.concat(r.layers); }
    }
    for (i = 0; i < shapes.length; i++) {
      var r2 = siphonDecOneShape(comp, shapes[i], 0, "delete");
      if (r2.err !== "") { errs.push(r2.err); } else { done++; made = made.concat(r2.layers); }
    }
    if (made.length > 0) { siphonDecSelectOnly(comp, made); }
  } catch (e) {
    try { app.endUndoGroup(); } catch (e2) {}
    return "ERR|" + e.toString() + " (line " + e.line + ")";
  }
  app.endUndoGroup();
  if (made.length === 0) { return "ERR|" + errs.join("; "); }
  var msg = "Split " + done + " layer" + (done === 1 ? "" : "s") + " into " + made.length;
  if (errs.length > 0) { msg += ". Skipped: " + errs.join("; "); }
  return "OK|" + msg;
}
