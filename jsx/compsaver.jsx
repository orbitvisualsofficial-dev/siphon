/* Siphon Comp saver (AE). Disk library of comps: each entry is a COPY of the last-saved project file (comp.aep) plus a thumbnail.
   The open project is NEVER saved, renamed or re-pointed: siphonCsSave only copies the project file on disk (File.copy) and writes a PNG of the active comp.
   Import brings that copy in with importFile(PROJECT), keeps only the saved comp and what it depends on (nested comps + footage), moves them into a new folder
   and deletes the rest of the imported project. Entry points take ONE string "key=value;key=value" (values encodeURIComponent'd) and return "OK|<json or msg>" / "ERR|msg".
   ES3 only. No JSON object in ExtendScript: JSON is built by hand. */

function siphonCsArgs(s) {
  var o = {}, parts = String(s).split(";"), i, k, p, v;
  for (i = 0; i < parts.length; i++) {
    p = parts[i]; k = p.indexOf("=");
    if (k < 0) continue;
    v = p.substring(k + 1);
    try { v = decodeURIComponent(v); } catch (e) {}
    o[p.substring(0, k)] = v;
  }
  return o;
}
function siphonCsQ(s) {
  s = String(s);
  s = s.split("\\").join("\\\\").split("\"").join("\\\"").split("\r").join("\\n").split("\n").join("\\n").split("\t").join("\\t");
  return "\"" + s + "\"";
}
function siphonCsComps(folder, out) {
  var i, it;
  for (i = 1; i <= folder.numItems; i++) {
    it = folder.item(i);
    if (it instanceof FolderItem) siphonCsComps(it, out);
    else if (it instanceof CompItem) out.push(it);
  }
}

/* Save the active comp (or its selected layers) to the library entry folder.
   args: dir=<entry folder, created here>;thumb=<png path>;mode=comp|layers */
function siphonCsSave(args) {
  try {
    var a = siphonCsArgs(args), comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) return "ERR|Open a comp and make it the active one first";
    var pf = app.project.file;
    if (!pf) return "ERR|Save your project once first (File > Save). Comp saver copies the saved project file";
    if (!pf.exists) return "ERR|The project file was not found on disk. Save the project first";
    var layers = [], i;
    if (a.mode === "layers") {
      var sl = comp.selectedLayers;
      if (!sl || sl.length === 0) return "ERR|Select the layers to save, or switch to Whole comp";
      for (i = 0; i < sl.length; i++) layers.push(sl[i].index);
    }
    var all = [], ord = 0, n = 0;
    siphonCsComps(app.project.rootFolder, all);
    for (i = 0; i < all.length; i++) {
      if (all[i].name === comp.name) { if (all[i].id === comp.id) { ord = n; } n++; }
    }
    var dir = new Folder(a.dir);
    if (!dir.exists) dir.create();
    if (!dir.exists) return "ERR|Could not create the library folder";
    /* thumbnail first (renders the frame at the playhead; harmless to the project) */
    var thumbOk = false;
    try {
      var tf = new File(a.thumb);
      if (tf.exists) tf.remove();
      comp.saveFrameToPng(comp.time, tf);
      thumbOk = tf.exists && tf.length > 0;
    } catch (e1) { thumbOk = false; }
    /* copy of the last-saved project file; the open project stays as it is */
    var dst = new File(a.dir + "/comp.aep");
    if (dst.exists) dst.remove();
    if (!pf.copy(dst.fsName)) return "ERR|Could not copy the project file (" + (pf.error || "disk error") + ")";
    var mod = 0;
    try { mod = pf.modified.getTime(); } catch (e2) {}
    var j = "{";
    j += "\"comp\":" + siphonCsQ(comp.name);
    j += ",\"ord\":" + ord;
    j += ",\"layers\":[" + layers.join(",") + "]";
    j += ",\"w\":" + comp.width + ",\"h\":" + comp.height;
    j += ",\"fps\":" + comp.frameRate + ",\"dur\":" + comp.duration;
    j += ",\"numLayers\":" + comp.numLayers;
    j += ",\"project\":" + siphonCsQ(pf.name);
    j += ",\"projectModified\":" + mod;
    j += ",\"size\":" + dst.length;
    j += ",\"thumb\":" + (thumbOk ? "true" : "false");
    j += "}";
    return "OK|" + j;
  } catch (e) {
    return "ERR|Comp saver failed: " + e.toString() + " (line " + e.line + ")";
  }
}

/* Import a library entry. args: file=<comp.aep>;comp=<name>;ord=<n>;layers=1,2,3 (or empty);label=<folder name>;place=0|1 (default 1: add to the open comp at the playhead, above the top selected layer, else at the top) */
function siphonCsImport(args) {
  var started = false;
  try {
    var a = siphonCsArgs(args), f = new File(a.file);
    if (!f.exists) return "ERR|The saved comp file is missing from the library";
    var target = app.project.activeItem;
    if (!(target instanceof CompItem)) target = null;
    var above = null, si;
    if (target) {
      var sels = target.selectedLayers;
      for (si = 0; si < sels.length; si++) { if (!above || sels[si].index < above.index) above = sels[si]; }
    }
    app.beginUndoGroup("Siphon: Import saved comp"); started = true;
    var io = new ImportOptions(f);
    io.importAs = ImportAsType.PROJECT;
    var root = app.project.importFile(io);
    if (!root) { app.endUndoGroup(); return "ERR|After Effects could not import the saved project"; }
    var comps = [], i, c = null, n = 0, want = parseInt(a.ord, 10);
    if (isNaN(want)) want = 0;
    siphonCsComps(root, comps);
    for (i = 0; i < comps.length; i++) {
      if (comps[i].name === a.comp) { if (n === want) { c = comps[i]; break; } n++; }
    }
    if (!c) {
      for (i = 0; i < comps.length; i++) { if (comps[i].name === a.comp) { c = comps[i]; break; } }
    }
    if (!c) { root.remove(); app.endUndoGroup(); return "ERR|The comp \"" + a.comp + "\" was not found inside the saved file"; }
    /* keep only the saved layers */
    if (a.layers && String(a.layers).length > 0) {
      var keep = {}, kl = String(a.layers).split(",");
      for (i = 0; i < kl.length; i++) keep["i" + parseInt(kl[i], 10)] = 1;
      for (i = c.numLayers; i >= 1; i--) { if (!keep["i" + i]) { try { c.layer(i).remove(); } catch (er) {} } }
    }
    /* dependency closure: the comp, nested comps and footage its layers use */
    var items = [], seen = {};
    var stack = [c];
    while (stack.length) {
      var it = stack.pop();
      if (seen["i" + it.id]) continue;
      seen["i" + it.id] = 1; items.push(it);
      if (it instanceof CompItem) {
        var k, src;
        for (k = 1; k <= it.numLayers; k++) {
          src = null;
          try { src = it.layer(k).source; } catch (e3) { src = null; }
          if (src) stack.push(src);
        }
      }
    }
    var label = a.label && a.label.length ? a.label : c.name;
    var nf = app.project.items.addFolder(label);
    for (i = 0; i < items.length; i++) { try { items[i].parentFolder = nf; } catch (e4) {} }
    try { root.remove(); } catch (e5) {}
    var msg = "Imported \"" + c.name + "\" into folder \"" + label + "\"";
    if (a.place !== "0" && target && target.id !== c.id) {
      try {
        var ly = target.layers.add(c);
        ly.startTime = target.time;
        if (above) { ly.moveBefore(above); }
        msg += " and added it to \"" + target.name + "\"";
      } catch (e6) { msg += " (could not add it to the open comp)"; }
    }
    app.endUndoGroup();
    return "OK|" + msg;
  } catch (e) {
    if (started) { try { app.endUndoGroup(); } catch (e7) {} }
    return "ERR|Import failed: " + e.toString() + " (line " + e.line + ")";
  }
}
