// Siphon host script - runs inside Premiere Pro / After Effects (ExtendScript, ES3)

function siphonHost() {
  try { return app.name; } catch (e) { return "unknown"; }
}

function siphonNorm(p) {
  return String(p).replace(/\\/g, "/").toLowerCase();
}

// Search every bin (recursively) for the project item whose media path is p
function siphonFindItem(bin, norm) {
  for (var i = 0; i < bin.children.numItems; i++) {
    var it = bin.children[i];
    var isBin = false;
    try { isBin = (it.type === ProjectItemType.BIN); } catch (e0) {}
    if (isBin) {
      var sub = siphonFindItem(it, norm);
      if (sub) return sub;
      continue;
    }
    try {
      var mp = it.getMediaPath();
      if (mp && siphonNorm(mp) === norm) return it;
    } catch (e) {}
  }
  return null;
}

// Index of the track that is targeted (the one with its lit-up target button), else 0
function siphonTargetIndex(tracks) {
  for (var i = 0; i < tracks.numTracks; i++) {
    try { if (tracks[i].isTargeted()) return i; } catch (e) {}
  }
  return 0;
}

// True if any clip on this track overlaps the time range [a, b] (seconds)
function siphonTrackBusy(track, a, b) {
  try {
    for (var i = 0; i < track.clips.numItems; i++) {
      var c = track.clips[i];
      if (c.start.seconds < b && c.end.seconds > a) return true;
    }
  } catch (e) { return true; }
  return false;
}

// Video track index to drop the clip on without touching other layers:
// the topmost track if it is empty where the clip will sit, otherwise a brand-new track added above everything. -1 on failure.
function siphonTopFreeVideoTrack(seq, item, pos) {
  var len = 5;
  try { var d = item.getOutPoint().seconds - item.getInPoint().seconds; if (d > 0 && d < 36000) len = d; } catch (e0) {}
  var a = pos.seconds, b = pos.seconds + len;
  var n = seq.videoTracks.numTracks;
  if (n > 0 && !siphonTrackBusy(seq.videoTracks[n - 1], a, b)) return n - 1;
  // QE's addTracks(numVideo, afterVideoTrackIndex, numAudio, ...) is undocumented, so try the likely forms and verify the track count each time
  var tries = [[1, n - 1, 0], [1, n, 0], [1, n - 1, 0, 0, 0, 0], [1, n, 0, 0, 0, 0]];
  try { app.enableQE(); } catch (e1) { return -1; }
  for (var t = 0; t < tries.length; t++) {
    try {
      var qs = qe.project.getActiveSequence();
      var a2 = tries[t];
      if (a2.length === 3) qs.addTracks(a2[0], a2[1], a2[2]); else qs.addTracks(a2[0], a2[1], a2[2], a2[3], a2[4], a2[5]);
    } catch (e2) { continue; }
    var s2 = app.project.activeSequence;
    if (s2.videoTracks.numTracks > n) return s2.videoTracks.numTracks - 1;
  }
  return -1;
}

// Full path of the open project file ("" if the project has never been saved)
function siphonProjectPath() {
  try {
    if (typeof app.beginUndoGroup === "function") return app.project.file ? app.project.file.fsName : "";
    return app.project.path ? String(app.project.path) : "";
  } catch (e) { return ""; }
}

function siphonImport(p, addToTimeline) {
  try {
    // Detect the app by capability, not by name (app.name can come back empty or different in newer Premiere builds).
    // After Effects has app.beginUndoGroup; Premiere Pro does not.
    var isAE = (typeof app.beginUndoGroup === "function");

    // ---------------- Premiere Pro ----------------
    if (!isAE) {
      var bin = app.project.getInsertionBin();
      var ok = app.project.importFiles([p], true, bin, false);
      if (!ok) return "ERR|Premiere refused the import";
      if (!addToTimeline) return "OK|Imported to project";

      var seq = app.project.activeSequence;
      if (!seq) return "OK|Imported to project (no active sequence to add to)";

      var item = siphonFindItem(app.project.rootItem, siphonNorm(p));
      if (!item) return "ERR|Imported, but could not find the clip in the project to place it";

      var pos = seq.getPlayerPosition();            // playhead
      var vIdx = siphonTopFreeVideoTrack(seq, item, pos);
      if (vIdx < 0) return "ERR|Imported, but could not add a new video track above your other layers";
      seq = app.project.activeSequence;
      var aIdx = siphonTargetIndex(seq.audioTracks);
      try {
        seq.overwriteClip(item, pos, vIdx, aIdx);
      } catch (e1) {
        // some versions want the time as a ticks string
        seq.overwriteClip(item, String(pos.ticks), vIdx, aIdx);
      }
      return "OK|Added to timeline at playhead (V" + (vIdx + 1) + ")";
    }

    // ---------------- After Effects ----------------
    app.beginUndoGroup("Siphon Import");
    var io = new ImportOptions(new File(p));
    var footage = app.project.importFile(io);
    var msg = "Imported to project";
    if (addToTimeline) {
      var comp = app.project.activeItem;
      if (comp && comp instanceof CompItem) {
        var layer = comp.layers.add(footage);
        layer.startTime = comp.time;                // current-time indicator
        msg = "Added to comp at current time";
      } else {
        msg = "Imported to project (open a comp to add it)";
      }
    }
    app.endUndoGroup();
    return "OK|" + msg;
  } catch (e) {
    try { app.endUndoGroup(); } catch (e2) {}
    return "ERR|" + e.toString();
  }
}

try { $.evalFile(File($.fileName).parent.fsName + "/tools.jsx"); } catch (e) {}
