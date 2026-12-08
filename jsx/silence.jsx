/* Siphon Cut silence (AE): layer facts for the panel + Apply (split at silences, delete them, close the gaps).
   ES3 only. Results are "OK|msg" or "ERR|msg". Source time s of the layer lands at comp time layer.startTime + s * stretch / 100.
   siphonSilInfo()        -> "OK|{json}" facts about the first selected layer (index, name, stretch, remap, frame rate)
   siphonSilApply(args)   -> args "idx=3;name=<encodeURIComponent name>;in=<inPoint>;keep=0.5-2.25,3-4.1;ripple=1" ; keep = source-second ranges to KEEP, ascending.
   One undo group, always ended. Never touches anything but the selected layer. */

function siphonSilIsAE() { return (typeof app !== "undefined" && typeof app.beginUndoGroup === "function"); }

function siphonSilArgs(s) {
  var o = {};
  var parts = String(s == null ? "" : s).split(";");
  for (var i = 0; i < parts.length; i++) {
    var k = parts[i].indexOf("=");
    if (k > 0) { o[parts[i].substring(0, k)] = parts[i].substring(k + 1); }
  }
  return o;
}

function siphonSilQ(s) { return String(s).split("\\").join("\\\\").split("\"").join("\\\""); }

function siphonSilInfo() {
  try {
    if (!siphonSilIsAE()) { return "ERR|Cut silence needs After Effects"; }
    var comp = app.project ? app.project.activeItem : null;
    if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition and select a layer first"; }
    var sel = comp.selectedLayers;
    if (!sel || sel.length === 0) { return "ERR|Select an audio or video layer first"; }
    var l = sel[0];
    var hasA = false;
    try { hasA = (l.hasAudio === true); } catch (e0) { hasA = false; }
    var remap = false;
    try { remap = (l.canSetTimeRemapEnabled && l.timeRemapEnabled); } catch (e1) { remap = false; }
    var st = 100;
    try { st = l.stretch; } catch (e2) {}
    return "OK|{\"idx\":" + l.index + ",\"name\":\"" + siphonSilQ(l.name) + "\",\"stretch\":" + st + ",\"remap\":" + (remap ? "true" : "false") + ",\"audio\":" + (hasA ? "true" : "false") + ",\"fps\":" + (1 / comp.frameDuration) + ",\"start\":" + l.startTime + ",\"in\":" + l.inPoint + ",\"out\":" + l.outPoint + "}";
  } catch (e) {
    return "ERR|Could not read the layer: " + String(e);
  }
}

function siphonSilApply(argStr) {
  if (!siphonSilIsAE()) { return "ERR|Cut silence needs After Effects"; }
  var a = siphonSilArgs(argStr);
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition first"; }
  var sel = comp.selectedLayers;
  if (!sel || sel.length === 0) { return "ERR|Select the layer you analysed"; }
  var layer = sel[0];
  var idx = parseInt(a.idx, 10);
  var nm = "";
  try { nm = decodeURIComponent(String(a.name)); } catch (eN) { nm = String(a.name); }
  var wasIn = parseFloat(a["in"]);
  if (layer.index !== idx || layer.name !== nm || (!isNaN(wasIn) && Math.abs(layer.inPoint - wasIn) > 0.001)) { return "ERR|The layer changed since the analysis. Analyze again"; }
  var remap = false;
  try { remap = (layer.canSetTimeRemapEnabled && layer.timeRemapEnabled); } catch (e0) { remap = false; }
  if (remap) { return "ERR|Time remap is on for this layer. Turn it off first"; }
  var st = layer.stretch;
  if (!(st > 0)) { return "ERR|Reversed layers are not supported"; }
  var ranges = [];
  var parts = String(a.keep == null ? "" : a.keep).split(",");
  var i;
  for (i = 0; i < parts.length; i++) {
    var d = parts[i].indexOf("-", 1);
    if (d < 0) { continue; }
    var lo = parseFloat(parts[i].substring(0, d));
    var hi = parseFloat(parts[i].substring(d + 1));
    if (isNaN(lo) || isNaN(hi) || !(hi > lo)) { continue; }
    ranges.push([lo, hi]);
  }
  if (ranges.length === 0) { return "ERR|Nothing to keep. Raise the threshold or lengthen the minimum silence"; }
  var ripple = (a.ripple !== "0");
  var origStart = layer.startTime;
  var origIn = layer.inPoint;
  var origOut = layer.outPoint;
  var created = [];
  var kept = 0;
  var cursor = origIn;
  app.beginUndoGroup("Siphon Cut silence");
  try {
    for (i = 0; i < ranges.length; i++) {
      var ca = origStart + ranges[i][0] * st / 100;
      var cb = origStart + ranges[i][1] * st / 100;
      if (ca < origIn) { ca = origIn; }
      if (cb > origOut) { cb = origOut; }
      if (!(cb - ca > comp.frameDuration * 0.5)) { continue; }
      var piece = layer.duplicate();
      piece.inPoint = ca;
      piece.outPoint = cb;
      if (ripple) {
        var shift = cursor - piece.inPoint;
        if (shift !== 0) { piece.startTime = piece.startTime + shift; }
        cursor = piece.outPoint;
      }
      created.push(piece);
      kept += (piece.outPoint - piece.inPoint);
    }
    if (created.length === 0) {
      app.endUndoGroup();
      return "ERR|Every kept piece was shorter than a frame";
    }
    layer.remove();
    for (i = 0; i < created.length; i++) { created[i].selected = true; }
  } catch (e) {
    app.endUndoGroup();
    return "ERR|Cut failed: " + e.toString() + " (use Undo to restore the layer)";
  }
  app.endUndoGroup();
  var gone = (origOut - origIn) - kept;
  return "OK|" + created.length + (created.length === 1 ? " clip" : " clips") + ", " + (Math.round(gone * 10) / 10) + " s of silence removed";
}
