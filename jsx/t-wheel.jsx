/* Siphon layer wheel (AE only), round 2.
   Args: "kind=null|adj|solid;color=RRGGBB". Returns "OK|msg" or "ERR|msg". ES3.
   Rules: with layers selected, the new layer takes their in/out range and sits above the top one.
   Null: placed at the centre of the selection and all selected layers are parented to it.
   Nothing selected: layer runs from the playhead to the comp end. */
function siphonWheelParse(s) {
    var o = {}, parts = String(s || "").split(";"), i, p, k;
    for (i = 0; i < parts.length; i++) {
        p = parts[i]; k = p.indexOf("=");
        if (k > 0) o[p.substring(0, k)] = p.substring(k + 1);
    }
    return o;
}
function siphonWheelFreeName(comp, base) {
    var used = {}, i, n = 1;
    for (i = 1; i <= comp.numLayers; i++) used[comp.layer(i).name] = true;
    while (used[base + " " + n]) n++;
    return base + " " + n;
}
function siphonWheelHex(h) {
    h = String(h || "").replace("#", "");
    if (h.length !== 6) return [0.5, 0.5, 0.5];
    var r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return [0.5, 0.5, 0.5];
    return [r / 255, g / 255, b / 255];
}
/* visual centre of a layer in comp space (x, y); falls back to its position for cameras, lights, etc. */
function siphonWheelCentre(layer, t) {
    var r, c, p;
    try {
        r = layer.sourceRectAtTime(t, false);
        c = layer.toComp([r.left + r.width / 2, r.top + r.height / 2]);
        if (c && !isNaN(c[0]) && !isNaN(c[1])) return [c[0], c[1]];
    } catch (e) {}
    try {
        p = layer.transform.position.value;
        return [p[0], p[1]];
    } catch (e2) {}
    return null;
}
/* comp-space point of the layer's anchor (used to detect a jump after parenting) */
function siphonWheelAnchorComp(layer, t) {
    try {
        var c = layer.toComp(layer.transform.anchorPoint.value, t);
        return [c[0], c[1]];
    } catch (e) {}
    return null;
}
function siphonWheelCanSet(prop) {
    try {
        if (prop.numKeys > 0) return false;
        if (prop.expressionEnabled) return false;
    } catch (e) { return false; }
    return true;
}
/* parent child to nullLayer without moving it on screen (skipped for animated positions) */
function siphonWheelParent(child, nullLayer, t) {
    var before = siphonWheelAnchorComp(child, t), after, dx, dy, pos, tr, px, py;
    child.parent = nullLayer;
    if (!before) return;
    after = siphonWheelAnchorComp(child, t);
    if (!after) return;
    dx = before[0] - after[0]; dy = before[1] - after[1];
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    tr = child.transform;
    try {
        if (tr.position.dimensionsSeparated) {
            px = tr.xPosition; py = tr.yPosition;
            if (siphonWheelCanSet(px) && siphonWheelCanSet(py)) {
                px.setValue(px.value + dx); py.setValue(py.value + dy);
            }
        } else if (siphonWheelCanSet(tr.position)) {
            pos = tr.position.value;
            if (pos.length > 2) tr.position.setValue([pos[0] + dx, pos[1] + dy, pos[2]]);
            else tr.position.setValue([pos[0] + dx, pos[1] + dy]);
        }
    } catch (e) {}
}
function siphonWheelMake(args) {
    var undoOpen = false;
    try {
        if (typeof app.beginUndoGroup !== "function") return "ERR|After Effects only";
        var a = siphonWheelParse(args), kind = a.kind || "null";
        var comp = app.project ? app.project.activeItem : null;
        if (!comp || !(comp instanceof CompItem)) return "ERR|Open a comp first";
        var sel = [], raw = comp.selectedLayers, i, ref = null, tin = null, tout = null, L;
        for (i = 0; i < raw.length; i++) {
            L = raw[i];
            sel.push(L);
            if (!ref || L.index < ref.index) ref = L;
            if (tin === null || L.inPoint < tin) tin = L.inPoint;
            if (tout === null || L.outPoint > tout) tout = L.outPoint;
        }
        var t = comp.time;
        if (t < 0 || t >= comp.duration) t = 0;
        app.beginUndoGroup("Wheel: " + kind);
        undoOpen = true;
        var lay, nm, minx = 0, maxx = 0, miny = 0, maxy = 0, n = 0, pt;
        if (kind === "null") {
            nm = siphonWheelFreeName(comp, "Null");
            lay = comp.layers.addNull(comp.duration);
            lay.label = 1;
            for (i = 0; i < sel.length; i++) {
                pt = siphonWheelCentre(sel[i], t);
                if (!pt) continue;
                if (n === 0) {
                    minx = pt[0]; maxx = pt[0]; miny = pt[1]; maxy = pt[1];
                } else {
                    if (pt[0] < minx) minx = pt[0];
                    if (pt[0] > maxx) maxx = pt[0];
                    if (pt[1] < miny) miny = pt[1];
                    if (pt[1] > maxy) maxy = pt[1];
                }
                n++;
            }
            if (n > 0) lay.transform.position.setValue([(minx + maxx) / 2, (miny + maxy) / 2]);
        } else if (kind === "adj") {
            nm = siphonWheelFreeName(comp, "Adjustment");
            lay = comp.layers.addSolid([1, 1, 1], nm, comp.width, comp.height, comp.pixelAspect, comp.duration);
            lay.adjustmentLayer = true;
        } else if (kind === "solid") {
            nm = siphonWheelFreeName(comp, "Solid");
            lay = comp.layers.addSolid(siphonWheelHex(a.color), nm, comp.width, comp.height, comp.pixelAspect, comp.duration);
        } else {
            app.endUndoGroup(); undoOpen = false;
            return "ERR|Unknown layer type";
        }
        lay.name = nm;
        /* auto trim: selection range, or playhead to comp end */
        if (sel.length > 0 && tout > tin) {
            lay.inPoint = tin; lay.outPoint = tout;
        } else {
            if (t > 0) lay.inPoint = t;
            lay.outPoint = comp.duration;
        }
        if (ref) lay.moveBefore(ref);
        if (kind === "null" && sel.length > 0) {
            for (i = 0; i < sel.length; i++) {
                if (sel[i] === lay) continue;
                siphonWheelParent(sel[i], lay, t);
            }
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        lay.selected = true;
        app.endUndoGroup(); undoOpen = false;
        if (kind === "null" && sel.length > 0) return "OK|Added " + nm + " and linked " + sel.length + (sel.length === 1 ? " layer" : " layers");
        return "OK|Added " + nm;
    } catch (e) {
        if (undoOpen) { try { app.endUndoGroup(); } catch (e2) {} }
        return "ERR|" + e.toString();
    }
}
