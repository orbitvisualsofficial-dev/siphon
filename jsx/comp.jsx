/* Siphon Comp (AE): Uncomp / Precomp / Purge. ES3 only. Every entry takes ONE string "key=value;key=value" (values encodeURIComponent'd) and returns "OK|msg" or "ERR|msg".
   siphonUncomp(""), siphonPrecomp("name=Precomp"), siphonPurge(""). One undo group each, always ended.
   Uncomp: copies the layers of each selected precomp layer into the parent comp (times mapped through the precomp layer's start time, stretch and in/out), keeps their order and parent links,
   then removes the precomp layer. If the precomp layer only offsets position (scale 100, rotation 0, static) the offset is folded into the copied layers' Position. Otherwise a temporary
   null carrying the precomp layer's transform parents the copies and is KEPT (a null cannot be removed without the layers jumping). One level only: nested precomps stay precomps.
   siphonCompTestComp (global, tests only) overrides the active comp. */

var siphonCompTestComp = null;

function siphonCompIsAE() { return (typeof app !== "undefined") && (typeof app.beginUndoGroup === "function"); }
function siphonCompArgs(s) {
  var o = {}, parts = String(s || "").split(";"), i, k;
  for (i = 0; i < parts.length; i++) {
    k = parts[i].indexOf("=");
    if (k > 0) { try { o[parts[i].substring(0, k)] = decodeURIComponent(parts[i].substring(k + 1)); } catch (e) { o[parts[i].substring(0, k)] = parts[i].substring(k + 1); } }
  }
  return o;
}
function siphonCompErr(e) { return "ERR|Script failed: " + e.toString() + (e.line ? " (line " + e.line + ")" : ""); }
function siphonCompActive() {
  if (siphonCompTestComp) return siphonCompTestComp;
  var c = app.project ? app.project.activeItem : null;
  if (c && (c instanceof CompItem)) return c;
  return null;
}
function siphonCompEnd() { try { app.endUndoGroup(); } catch (e) {} }

/* ---------- Purge ---------- */
function siphonPurge(a) {
  if (!siphonCompIsAE()) return "ERR|After Effects only";
  app.beginUndoGroup("Siphon: Purge caches");
  try {
    app.purge(PurgeTarget.ALL_CACHES);
    siphonCompEnd();
    return "OK|Purged all caches (undo, image, disk cache and snapshots)";
  } catch (e) { siphonCompEnd(); return siphonCompErr(e); }
}

/* ---------- Precomp ---------- */
function siphonPrecomp(a) {
  if (!siphonCompIsAE()) return "ERR|After Effects only";
  var o = siphonCompArgs(a), name = String(o.name || "").replace(/^\s+|\s+$/g, "");
  if (name === "") name = "Precomp";
  var comp = siphonCompActive();
  if (!comp) return "ERR|Open a comp and select the layers to precompose";
  var sel = comp.selectedLayers, idx = [], i;
  if (!sel || sel.length === 0) return "ERR|Select the layers to precompose";
  for (i = 0; i < sel.length; i++) idx.push(sel[i].index);
  idx.sort(function (x, y) { return x - y; });
  app.beginUndoGroup("Siphon: Precomp");
  try {
    var nc = comp.layers.precompose(idx, name, true);
    try { siphonCompTrim(comp, nc); } catch (e4) {}
    siphonCompEnd();
    return "OK|Precomposed " + idx.length + (idx.length === 1 ? " layer" : " layers") + " into \"" + name + "\"";
  } catch (e) { siphonCompEnd(); return siphonCompErr(e); }
}

/* Trims precomp nc to the span of its layers: layers move so the span starts at 0, duration and work area shrink to the span, and the precomp layer in `comp`
   starts at the old span start, so everything stays at the same parent time. Returns the new duration in seconds, or -1 when nothing changed. */
function siphonCompTrim(comp, nc) {
  var i, l, tmin = 1e9, tmax = -1e9, outer = null, fr = 1 / nc.frameRate;
  if (nc.numLayers < 1) return -1;
  for (i = 1; i <= comp.numLayers; i++) { var srcI = comp.layer(i).source; if (srcI && (srcI === nc || srcI.id === nc.id)) { outer = comp.layer(i); break; } }
  if (!outer) return -1;
  for (i = 1; i <= nc.numLayers; i++) { l = nc.layer(i); if (l.inPoint < tmin) tmin = l.inPoint; if (l.outPoint > tmax) tmax = l.outPoint; }
  if (tmax - tmin < fr) tmax = tmin + fr;
  if (Math.abs(tmin) < 0.00001 && Math.abs(tmax - nc.duration) < 0.00001) return -1;
  if (Math.abs(tmin) > 0.00001) { for (i = 1; i <= nc.numLayers; i++) { l = nc.layer(i); l.startTime = l.startTime - tmin; } }
  nc.duration = tmax - tmin;
  nc.workAreaStart = 0; nc.workAreaDuration = nc.duration;
  outer.startTime = tmin; outer.inPoint = tmin; outer.outPoint = tmax;
  return nc.duration;
}

/* ---------- Sep comp: one precomp per selected layer, named after the layer, comp sized to the layer's bounds ---------- */
/* Crops precomp nc (one layer inside) to that layer's bounds in comp space, sampled at the in point, out point and every Position/Scale/Rotation/Anchor key.
   The inner layer is shifted so nothing moves visually, and the outer precomp layer is moved back. Returns true when resized. */
function siphonCompFit(comp, nc) {
  var inner, outer = null, i, t, ts = [], k, minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, props, P, tr, ids, fps = nc.frameRate;
  if (nc.numLayers !== 1) return false;
  inner = nc.layer(1);
  if (!inner.hasVideo || inner.threeDLayer || inner.adjustmentLayer || inner.parent) return false;
  for (i = 1; i <= comp.numLayers; i++) { var srcI = comp.layer(i).source; if (srcI && (srcI === nc || srcI.id === nc.id)) { outer = comp.layer(i); break; } }
  if (!outer) return false;
  tr = inner.property("ADBE Transform Group");
  ids = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z"];
  props = [];
  for (i = 0; i < ids.length; i++) props.push(tr.property(ids[i]));
  if (props[1].dimensionsSeparated || props[1].expressionEnabled) return false;
  for (i = 0; i < props.length; i++) { if (props[i].expressionEnabled) return false; }
  var tin = inner.inPoint, tout = Math.min(inner.outPoint, nc.duration) - 1 / fps;
  if (tout < tin) tout = tin;
  ts.push(tin); ts.push(tout);
  for (i = 0; i < props.length; i++) {
    for (k = 1; k <= props[i].numKeys; k++) { t = props[i].keyTime(k); if (t >= tin && t <= tout) ts.push(t); }
  }
  if (ts.length > 60) { var th = []; for (i = 0; i < ts.length; i += Math.ceil(ts.length / 60)) th.push(ts[i]); th.push(tout); ts = th; }
  for (i = 0; i < ts.length; i++) {
    t = ts[i];
    var r = inner.sourceRectAtTime(t, false), a = props[0].valueAtTime(t, false), p = props[1].valueAtTime(t, false), s = props[2].valueAtTime(t, false), rot = props[3].valueAtTime(t, false) * Math.PI / 180;
    var cs = Math.cos(rot), sn = Math.sin(rot), cx = [r.left, r.left + r.width], cy = [r.top, r.top + r.height], u, v, x, y, qx, qy;
    for (u = 0; u < 2; u++) {
      for (v = 0; v < 2; v++) {
        x = (cx[u] - a[0]) * s[0] / 100; y = (cy[v] - a[1]) * s[1] / 100;
        qx = x * cs - y * sn + p[0]; qy = x * sn + y * cs + p[1];
        if (qx < minx) minx = qx; if (qx > maxx) maxx = qx; if (qy < miny) miny = qy; if (qy > maxy) maxy = qy;
      }
    }
  }
  minx = Math.floor(minx); miny = Math.floor(miny);
  var w = Math.ceil(maxx) - minx, h = Math.ceil(maxy) - miny;
  if (!(w >= 4 && h >= 4 && w <= 30000 && h <= 30000)) return false;
  nc.width = w; nc.height = h;
  siphonCompOffsetPos(inner, -minx, -miny);
  outer.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([w / 2, h / 2]);
  outer.property("ADBE Transform Group").property("ADBE Position").setValue([minx + w / 2, miny + h / 2]);
  return true;
}
function siphonSepComp(a) {
  if (!siphonCompIsAE()) return "ERR|After Effects only";
  var comp = siphonCompActive();
  if (!comp) return "ERR|Open a comp and select the layers";
  var sel = comp.selectedLayers, idx = [], i, made = 0, skipped = 0, fitted = 0, names = [];
  if (!sel || sel.length === 0) return "ERR|Select the layers to precompose separately";
  for (i = 0; i < sel.length; i++) { idx.push(sel[i].index); names.push(sel[i].name); }
  /* indices stay valid: one layer becomes one precomp layer at the same index. Go bottom-up anyway. */
  var order = [], k;
  for (i = 0; i < idx.length; i++) order.push(i);
  order.sort(function (x, y) { return idx[y] - idx[x]; });
  app.beginUndoGroup("Siphon: Sep comp");
  try {
    for (k = 0; k < order.length; k++) {
      var nc = null;
      try { nc = comp.layers.precompose([idx[order[k]]], names[order[k]], true); made++; } catch (e1) { skipped++; }
      if (nc) {
        try { if (siphonCompFit(comp, nc)) fitted++; } catch (e2) {}
        try { siphonCompTrim(comp, nc); } catch (e3) {}
      }
    }
    siphonCompEnd();
  } catch (e) { siphonCompEnd(); return siphonCompErr(e); }
  if (made === 0) return "ERR|Could not precompose the selected layers";
  return "OK|Made " + made + (made === 1 ? " comp" : " comps") + ", " + fitted + " sized to the layer" + (skipped ? " (" + skipped + " skipped)" : "");
}

/* ---------- Uncomp ---------- */
function siphonCompStatic(p) {
  if (!p) return false;
  try { if (p.numKeys > 0) return false; if (p.expressionEnabled) return false; } catch (e) { return false; }
  return true;
}
function siphonCompNear(x, y) { return Math.abs(x - y) < 0.0001; }

/* 'fold' (offset only, dx/dy), 'null' (needs a temporary null), 'skip' (3D / unsupported). */
function siphonCompPlan(pl, src) {
  var t = pl.property("ADBE Transform Group"), anc, pos, scl, rot, j, sl, pp, r = { mode: "null", dx: 0, dy: 0, why: "" };
  if (pl.threeDLayer) { r.mode = "skip"; r.why = "3D precomp layer"; return r; }
  anc = t.property("ADBE Anchor Point"); pos = t.property("ADBE Position"); scl = t.property("ADBE Scale"); rot = t.property("ADBE Rotate Z");
  if (pos.dimensionsSeparated) { r.mode = "skip"; r.why = "separated position"; return r; }
  if (!(siphonCompStatic(anc) && siphonCompStatic(pos) && siphonCompStatic(scl) && siphonCompStatic(rot))) { r.why = "animated transform"; return r; }
  if (!(siphonCompNear(scl.value[0], 100) && siphonCompNear(scl.value[1], 100) && siphonCompNear(rot.value, 0))) { r.why = "scale or rotation"; return r; }
  r.dx = pos.value[0] - anc.value[0]; r.dy = pos.value[1] - anc.value[1];
  if (siphonCompNear(r.dx, 0) && siphonCompNear(r.dy, 0)) { r.mode = "fold"; return r; }
  for (j = 1; j <= src.numLayers; j++) {
    sl = src.layer(j);
    if (sl.parent) continue;
    pp = sl.property("ADBE Transform Group").property("ADBE Position");
    if (!pp || pp.dimensionsSeparated || pp.expressionEnabled) { r.why = "children with expressions or separated position"; return r; }
  }
  r.mode = "fold";
  return r;
}
function siphonCompOffsetPos(layer, dx, dy) {
  var p = layer.property("ADBE Transform Group").property("ADBE Position"), k, v, nv, m;
  if (!p) return;
  function shift(v) { nv = []; for (m = 0; m < v.length; m++) nv.push(v[m]); nv[0] = nv[0] + dx; nv[1] = nv[1] + dy; return nv; }
  if (p.numKeys > 0) { for (k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, shift(p.keyValue(k))); }
  else p.setValue(shift(p.value));
}
function siphonCompCopyProp(from, to, id) {
  var sp = from.property("ADBE Transform Group").property(id), dp = to.property("ADBE Transform Group").property(id), k;
  if (sp.numKeys > 0) { for (k = 1; k <= sp.numKeys; k++) dp.setValueAtTime(sp.keyTime(k), sp.keyValue(k)); }
  else dp.setValue(sp.value);
  if (sp.expressionEnabled) { dp.expression = sp.expression; }
}

/* returns the number of layers copied, or -1 when skipped (reason pushed to notes) */
function siphonUncompOne(comp, pl, out, notes) {
  var src = pl.source, n = src.numLayers, nm = pl.name, ps, lo, hi, plan, map = {}, dead = {}, locks = {}, j, sl, nl, ni, no, nul, count = 0, plStart, pars = {}, failName = "";
  if (n === 0) { notes.push(nm + ": comp is empty"); return -1; }
  if (pl.timeRemapEnabled) { notes.push(nm + ": has Time Remap (skipped)"); return -1; }
  ps = pl.stretch / 100;
  if (ps <= 0) { notes.push(nm + ": reversed time stretch (skipped)"); return -1; }
  plan = siphonCompPlan(pl, src);
  if (plan.mode === "skip") { notes.push(nm + ": " + plan.why + " (skipped)"); return -1; }
  lo = pl.inPoint; hi = pl.outPoint; plStart = pl.startTime;

  /* 1. copy every layer (order is fixed later with moveBefore). NOTE: layer.parent = x COMPENSATES the layer values (keeps world position); setParentWithJump keeps the local values, which is what a copy needs */
  /* AE refuses to copy a parented layer while an undo group is open: unlink in the source comp, copy, and always relink */
  for (j = 1; j <= n; j++) { sl = src.layer(j); if (sl.parent) { pars[j] = sl.parent; sl.setParentWithJump(null); } }
  /* the paste position is not predictable (it follows the selection), so each source layer gets a temporary comment marker that the copy inherits; the copy is found by it */
  var cmts = {}, mk, q, found;
  try {
    for (j = n; j >= 1; j--) {
      sl = src.layer(j); failName = sl.name;
      cmts[j] = sl.comment; mk = "__siphon_uc_" + j + "_" + (new Date()).getTime();
      sl.comment = mk;
      sl.copyToComp(comp);
      found = null;
      for (q = 1; q <= comp.numLayers; q++) { if (comp.layer(q).comment === mk) { found = comp.layer(q); break; } }
      sl.comment = cmts[j];
      if (!found) throw new Error("pasted layer not found");
      found.comment = cmts[j]; map[j] = found;
    }
    failName = "";
  } catch (ec) {
    for (j = 1; j <= n; j++) { try { src.layer(j).comment = (cmts[j] === undefined) ? src.layer(j).comment : cmts[j]; } catch (e7) {} }
    for (j = 1; j <= n; j++) { if (pars[j]) { try { src.layer(j).setParentWithJump(pars[j]); } catch (e5) {} } }
    for (j = 1; j <= n; j++) { if (map[j]) { try { map[j].remove(); } catch (e6) {} } }
    notes.push(nm + ": could not copy layer \"" + failName + "\" (" + String(ec.message || ec).replace(/^.*After Effects error:\s*/, "") + ")");
    return -1;
  }
  for (j = 1; j <= n; j++) { if (pars[j]) { src.layer(j).setParentWithJump(pars[j]); } }
  for (j = 1; j <= n; j++) { locks[j] = src.layer(j).locked; map[j].locked = false; }

  /* 2. time: stretch, start, in/out clipped to the precomp layer's own in/out */
  for (j = 1; j <= n; j++) {
    sl = src.layer(j); nl = map[j];
    if (sl.stretch <= 0) { dead[j] = false; }
    try { if (!siphonCompNear(ps, 1) || sl.stretch !== 100) nl.stretch = sl.stretch * ps; } catch (e1) {}
    nl.startTime = plStart + sl.startTime * ps;
    if (sl.stretch > 0) {
      ni = plStart + sl.inPoint * ps; no = plStart + sl.outPoint * ps;
      if (ni < lo) ni = lo;
      if (no > hi) no = hi;
      if (no - ni < 0.00001) { dead[j] = true; continue; }
      try { nl.inPoint = ni; nl.outPoint = no; } catch (e2) {}
    }
  }

  /* 3. transform: fold an offset into Position, or a temporary null that carries the precomp layer's transform */
  nul = null;
  if (plan.mode === "null") {
    nul = comp.layers.addNull();
    nul.name = nm + " transform";
    siphonCompCopyProp(pl, nul, "ADBE Anchor Point");
    siphonCompCopyProp(pl, nul, "ADBE Position");
    siphonCompCopyProp(pl, nul, "ADBE Scale");
    siphonCompCopyProp(pl, nul, "ADBE Rotate Z");
    nul.moveBefore(pl);
  }
  for (j = 1; j <= n; j++) {
    sl = src.layer(j); nl = map[j];
    if (sl.parent) {
      if (!dead[sl.parent.index]) nl.setParentWithJump(map[sl.parent.index]);
      else nl.setParentWithJump(null);
    } else if (nul) {
      nl.setParentWithJump(nul);
    } else if (!dead[j] && (plan.dx !== 0 || plan.dy !== 0)) {
      siphonCompOffsetPos(nl, plan.dx, plan.dy);
    }
  }

  /* 4. order: put the copies where the precomp layer was, keeping their order */
  for (j = 1; j <= n; j++) { if (!dead[j]) map[j].moveBefore(pl); }
  for (j = 1; j <= n; j++) {
    nl = map[j];
    if (dead[j]) { nl.remove(); continue; }
    nl.locked = locks[j];
    out.push(nl); count++;
  }

  /* 5. warn about what a precomp layer carries that cannot be carried over */
  try {
    var lost = [];
    if (pl.effect && pl.effect.numProperties > 0) lost.push("effects");
    if (pl.mask && pl.mask.numProperties > 0) lost.push("masks");
    if (pl.opacity.value < 100 || pl.opacity.numKeys > 0) lost.push("opacity");
    if (pl.blendingMode !== BlendingMode.NORMAL) lost.push("blend mode");
    if (pl.hasTrackMatte) lost.push("track matte");
    if (lost.length) notes.push(nm + ": its " + lost.join(", ") + " not carried over");
  } catch (e3) {}
  if (nul) notes.push("kept null \"" + nul.name + "\" (" + plan.why + ")");
  pl.remove();
  return count;
}

function siphonUncomp(a) {
  if (!siphonCompIsAE()) return "ERR|After Effects only";
  var comp = siphonCompActive();
  if (!comp) return "ERR|Open a comp and select the precomp layer(s)";
  var sel = comp.selectedLayers, targets = [], i, r, done = 0, total = 0, notes = [], out = [], msg, cur;
  if (!sel) sel = [];
  for (i = 0; i < sel.length; i++) { if (sel[i].source && (sel[i].source instanceof CompItem)) targets.push(sel[i]); }
  if (!targets.length) return "ERR|Select one or more precomp layers";
  app.beginUndoGroup("Siphon: Uncomp");
  try {
    for (i = 0; i < targets.length; i++) {
      r = siphonUncompOne(comp, targets[i], out, notes);
      if (r >= 0) { done++; total += r; }
    }
    cur = comp.selectedLayers;
    for (i = 0; i < cur.length; i++) { try { cur[i].selected = false; } catch (e0) {} }
    for (i = 0; i < out.length; i++) { try { out[i].selected = true; } catch (e1) {} }
    siphonCompEnd();
  } catch (e) { siphonCompEnd(); return siphonCompErr(e); }
  if (done === 0) return "ERR|" + (notes.length ? notes.join(" | ") : "Nothing to uncomp");
  msg = "Uncomped " + done + (done === 1 ? " precomp into " : " precomps into ") + total + (total === 1 ? " layer" : " layers");
  if (notes.length) msg += ". " + notes.join(" | ");
  return "OK|" + msg;
}
