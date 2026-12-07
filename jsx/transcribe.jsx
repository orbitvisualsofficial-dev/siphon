// Siphon Transcribe host script: pick the selected clip's media, import an SRT (Premiere).
// ExtendScript (ES3). No let/const/arrows/JSON/backticks. Results are "OK|<text>" or "ERR|<message>".
// Loaded inline together with each call (see ev() in js/transcribe.js): globals do not survive between evalScript calls in AE.

function siphonTrIsAE() {
  return (typeof app.beginUndoGroup === "function");
}

function siphonTrNorm(p) {
  return String(p).split("\\").join("/").toLowerCase();
}

// Source media path of the first selected clip (Premiere) or layer (After Effects).
function siphonMediaPath() {
  try {
    var p = "";
    var i;
    if (siphonTrIsAE()) {
      var comp = app.project.activeItem;
      if (!comp || !(comp instanceof CompItem)) { return "ERR|Open a composition and select a layer first"; }
      var sel = comp.selectedLayers;
      if (!sel || sel.length === 0) { return "ERR|Select a layer in the composition first"; }
      var src = sel[0].source;
      if (!src) { return "ERR|The selected layer has no source file (text, shape or solid layer)"; }
      var f = null;
      try { f = src.file; } catch (e1) { f = null; }
      if (!f) {
        try { f = src.mainSource.file; } catch (e2) { f = null; }
      }
      if (!f) { return "ERR|The selected layer is not a file (it may be a solid or a nested comp)"; }
      p = f.fsName;
    } else {
      var seq = app.project.activeSequence;
      if (!seq) { return "ERR|No active sequence"; }
      var items = seq.getSelection();
      if (!items || items.length === 0) { return "ERR|Select a clip in the timeline first"; }
      var pi = null;
      for (i = 0; i < items.length; i++) {
        try { if (items[i].projectItem) { pi = items[i].projectItem; break; } } catch (e3) {}
      }
      if (!pi) { return "ERR|The selected item has no media (title or adjustment layer)"; }
      p = pi.getMediaPath();
    }
    if (!p || String(p) === "") { return "ERR|The selected item has no media file on disk"; }
    return "OK|" + String(p);
  } catch (e) {
    return "ERR|Could not read the selection: " + String(e);
  }
}

// Find the project item whose media path equals norm (searches bins recursively).
function siphonTrFind(bin, norm) {
  var n = bin.children.numItems;
  for (var i = 0; i < n; i++) {
    var it = bin.children[i];
    var isBin = false;
    try { isBin = (it.type === ProjectItemType.BIN); } catch (e0) {}
    if (isBin) {
      var sub = siphonTrFind(it, norm);
      if (sub) { return sub; }
    } else {
      var mp = "";
      try { mp = it.getMediaPath(); } catch (e1) {}
      if (mp && siphonTrNorm(mp) === norm) { return it; }
    }
  }
  return null;
}

// Import an SRT into the Premiere project; try to turn it into a caption track (best effort).
function siphonImportSrt(p) {
  var fallback = "OK|Imported into the project panel (add it as captions from there)";
  try {
    if (siphonTrIsAE()) { return "ERR|Importing SRT is not supported in After Effects"; }
    p = String(p);
    var f = new File(p);
    if (!f.exists) { return "ERR|SRT file not found: " + p; }
    var ok = app.project.importFiles([f.fsName]);
    if (ok === false) { return "ERR|Premiere could not import the file"; }
    try {
      var seq = app.project.activeSequence;
      if (seq && typeof seq.createCaptionTrack === "function") {
        var item = siphonTrFind(app.project.rootItem, siphonTrNorm(f.fsName));
        if (item) {
          var made = false;
          try {
            made = seq.createCaptionTrack(item, 0, Sequence.CAPTION_FORMAT_SUBTITLE);
          } catch (e2) {
            made = seq.createCaptionTrack(item, 0);
          }
          if (made !== false) { return "OK|Imported and added as a caption track at the start of the sequence"; }
        }
      }
    } catch (e3) {}
    return fallback;
  } catch (e) {
    return "ERR|Import failed: " + String(e);
  }
}

// Media path plus the part of the source the selected clip/layer actually uses (source seconds). Result "OK|<json>".
function siphonMediaInfo() {
  try {
    var r = siphonMediaPath();
    if (String(r).indexOf("OK|") !== 0) { return r; }
    var p = String(r).substr(3);
    var lo = 0;
    var hi = 0;
    try {
      if (siphonTrIsAE()) {
        var l = app.project.activeItem.selectedLayers[0];
        var st = 100;
        try { st = l.stretch; } catch (e0) {}
        if (st > 0) {
          lo = (l.inPoint - l.startTime) / (st / 100);
          hi = (l.outPoint - l.startTime) / (st / 100);
        }
      } else {
        var items = app.project.activeSequence.getSelection();
        var c = null;
        for (var i = 0; i < items.length; i++) {
          try { if (items[i].projectItem) { c = items[i]; break; } } catch (e1) {}
        }
        if (c) { lo = c.inPoint.seconds; hi = c.outPoint.seconds; }
      }
    } catch (e2) { lo = 0; hi = 0; }
    if (!(hi > lo)) { lo = 0; hi = 0; }
    if (lo < 0) { lo = 0; }
    var q = p.split("\\").join("\\\\").split("\"").join("\\\"");
    return "OK|{\"path\":\"" + q + "\",\"lo\":" + lo + ",\"hi\":" + hi + "}";
  } catch (e) {
    return "ERR|Could not read the selection: " + String(e);
  }
}
