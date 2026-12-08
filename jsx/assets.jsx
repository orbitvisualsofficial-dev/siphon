// Siphon Assets host script (ES3, no JSON/let/const/arrows). Evaluated together with each call (see ev() in js/toolkit.js).
// Results: "OK|<text>" or "ERR|<message>".

function siphonAstIsAE() {
  return (typeof app.beginUndoGroup === "function");
}

function siphonAstNorm(p) {
  return String(p).split("\\").join("/").toLowerCase();
}

function siphonAstEsc(s) {
  return String(s).split("\\").join("\\\\").split("\"").join("\\\"");
}

// Source file paths of the current selection (AE: selected layers, else selected project items; Premiere: selected clips, else selected project items).
// Result: OK|["path","path"]
function siphonAstSelection() {
  try {
    var out = [];
    var seen = {};
    var i, f, p, it;
    if (siphonAstIsAE()) {
      var comp = app.project.activeItem;
      if (comp && comp instanceof CompItem) {
        var sel = comp.selectedLayers;
        for (i = 0; i < sel.length; i++) {
          f = null;
          try { f = sel[i].source.file; } catch (e1) { f = null; }
          if (!f) { try { f = sel[i].source.mainSource.file; } catch (e2) { f = null; } }
          if (f) { p = String(f.fsName); if (!seen[p]) { seen[p] = 1; out.push(p); } }
        }
      }
      if (out.length === 0) {
        var ps = app.project.selection;
        for (i = 0; i < ps.length; i++) {
          f = null;
          try { f = ps[i].file; } catch (e3) { f = null; }
          if (!f) { try { f = ps[i].mainSource.file; } catch (e4) { f = null; } }
          if (f) { p = String(f.fsName); if (!seen[p]) { seen[p] = 1; out.push(p); } }
        }
      }
    } else {
      var seq = app.project.activeSequence;
      if (seq) {
        var items = seq.getSelection();
        for (i = 0; i < items.length; i++) {
          try {
            p = String(items[i].projectItem.getMediaPath());
            if (p && !seen[p]) { seen[p] = 1; out.push(p); }
          } catch (e5) {}
        }
      }
      if (out.length === 0) {
        var vs = null;
        try { vs = app.getCurrentProjectViewSelection(); } catch (e6) { vs = null; }
        if (vs) {
          for (i = 0; i < vs.length; i++) {
            try {
              p = String(vs[i].getMediaPath());
              if (p && !seen[p]) { seen[p] = 1; out.push(p); }
            } catch (e7) {}
          }
        }
      }
    }
    if (out.length === 0) { return "ERR|Nothing selected that is a file on disk. Select a footage layer or clip first."; }
    var parts = [];
    for (i = 0; i < out.length; i++) { parts.push("\"" + siphonAstEsc(out[i]) + "\""); }
    return "OK|[" + parts.join(",") + "]";
  } catch (e) {
    return "ERR|Could not read the selection: " + String(e);
  }
}

function siphonAstFindFootage(p) {
  var n = siphonAstNorm(p);
  var i, it, f;
  for (i = 1; i <= app.project.numItems; i++) {
    it = app.project.item(i);
    if (it instanceof FootageItem) {
      f = null;
      try { f = it.mainSource.file; } catch (e) { f = null; }
      if (f && siphonAstNorm(f.fsName) === n) { return it; }
    }
  }
  return null;
}

function siphonAstPlaceAE(p, k) {
  var f = new File(p);
  var comp = app.project.activeItem;
  var msg = "";
  var i;
  if (k === "mogrt") { return "ERR|.mogrt files can only be placed in Premiere Pro"; }
  app.beginUndoGroup("Siphon Assets");
  try {
    if (k === "ffx") {
      if (!(comp && comp instanceof CompItem) || comp.selectedLayers.length === 0) { return "ERR|Select one or more layers to apply the preset to"; }
      var sl = comp.selectedLayers;
      for (i = 0; i < sl.length; i++) { sl[i].applyPreset(f); }
      msg = "Preset applied to " + sl.length + (sl.length === 1 ? " layer" : " layers");
    } else if (k === "aep") {
      var po = new ImportOptions(f);
      try { po.importAs = ImportAsType.PROJECT; } catch (e0) {}
      app.project.importFile(po);
      msg = "Project imported (see the Project panel)";
    } else {
      var footage = siphonAstFindFootage(p);
      if (!footage) {
        var io = new ImportOptions(f);
        footage = app.project.importFile(io);
      }
      if (comp && comp instanceof CompItem) {
        var anchor = null;
        var sel = comp.selectedLayers;
        for (i = 0; i < sel.length; i++) { if (!anchor || sel[i].index < anchor.index) { anchor = sel[i]; } }
        var lay = comp.layers.add(footage);
        lay.startTime = comp.time;
        if (anchor) { lay.moveBefore(anchor); }
        msg = "Placed at the playhead" + (anchor ? ", above the selected layer" : "");
      } else {
        msg = "Imported to project (open a comp to place it)";
      }
    }
  } finally {
    app.endUndoGroup();
  }
  return "OK|" + msg;
}

// First audio track that is free over [a, b], starting at the targeted one; the targeted one if all are busy
function siphonAstFreeAudio(seq, a, b) {
  var n = seq.audioTracks.numTracks;
  var t = 0;
  var i, k, busy, c, j;
  for (i = 0; i < n; i++) { try { if (seq.audioTracks[i].isTargeted()) { t = i; break; } } catch (e0) {} }
  for (k = 0; k < n; k++) {
    i = (t + k) % n;
    busy = false;
    try {
      for (j = 0; j < seq.audioTracks[i].clips.numItems; j++) {
        c = seq.audioTracks[i].clips[j];
        if (c.start.seconds < b && c.end.seconds > a) { busy = true; break; }
      }
    } catch (e1) { busy = true; }
    if (!busy) { return i; }
  }
  return t;
}

function siphonAstPlacePP(p, k) {
  if (k === "ffx") { return "ERR|.ffx presets can only be applied in After Effects"; }
  if (typeof siphonTopFreeVideoTrack === "undefined") {
    try { $.evalFile(File($.fileName).parent.fsName + "/host.jsx"); } catch (e0) {}
  }
  var seq = app.project.activeSequence;
  if (k === "aep") {
    app.project.importFiles([p], true, app.project.getInsertionBin(), false);
    return "OK|Project imported (see the Project panel)";
  }
  if (k === "mogrt") {
    if (!seq) { return "ERR|Open a sequence first"; }
    var posm = seq.getPlayerPosition();
    var nv = seq.videoTracks.numTracks;
    var made = null;
    try { made = seq.importMGT(p, String(posm.ticks), nv, 0); } catch (e1) { made = null; }
    if (!made) { try { made = seq.importMGT(p, String(posm.ticks), nv - 1, 0); } catch (e2) { made = null; } }
    if (!made) { return "ERR|Premiere refused the .mogrt"; }
    return "OK|Placed at the playhead";
  }
  var bin = app.project.getInsertionBin();
  var ok = app.project.importFiles([p], true, bin, false);
  if (!ok) { return "ERR|Premiere refused the import"; }
  if (!seq) { return "OK|Imported to project (open a sequence to place it)"; }
  var item = siphonFindItem(app.project.rootItem, siphonNorm(p));
  if (!item) { return "ERR|Imported, but could not find the clip in the project to place it"; }
  var pos = seq.getPlayerPosition();
  var len = 5;
  try { var d = item.getOutPoint().seconds - item.getInPoint().seconds; if (d > 0 && d < 36000) { len = d; } } catch (e3) {}
  var aIdx;
  if (k === "audio") {
    aIdx = siphonAstFreeAudio(seq, pos.seconds, pos.seconds + len);
    try { seq.overwriteClip(item, pos, 0, aIdx); } catch (e4) { seq.overwriteClip(item, String(pos.ticks), 0, aIdx); }
    return "OK|Placed at the playhead (A" + (aIdx + 1) + ")";
  }
  var vIdx = siphonTopFreeVideoTrack(seq, item, pos);
  if (vIdx < 0) { return "ERR|Imported, but could not add a free video track"; }
  seq = app.project.activeSequence;
  aIdx = siphonTargetIndex(seq.audioTracks);
  try { seq.overwriteClip(item, pos, vIdx, aIdx); } catch (e5) { seq.overwriteClip(item, String(pos.ticks), vIdx, aIdx); }
  return "OK|Placed at the playhead (V" + (vIdx + 1) + ")";
}

// s = JSON text {"p":"<file path>","k":"image|video|audio|aep|mogrt|ffx"}
function siphonAstPlace(s) {
  var o;
  try { o = eval("(" + s + ")"); } catch (e0) { return "ERR|Bad arguments"; }
  var p = String(o.p);
  var k = String(o.k);
  try {
    if (!(new File(p)).exists) { return "ERR|File not found: " + p; }
    if (siphonAstIsAE()) { return siphonAstPlaceAE(p, k); }
    return siphonAstPlacePP(p, k);
  } catch (e) {
    return "ERR|" + String(e);
  }
}
