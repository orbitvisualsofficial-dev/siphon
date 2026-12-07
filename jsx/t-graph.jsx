/* Siphon graph editor host side (ES3). Entry: siphonGraphApply("x1=.25;y1=.1;x2=.25;y2=1") -> "OK|msg" or "ERR|msg".
   Self-contained: evaluated again on every call, so no globals are relied upon.

   MATHS (read this before touching it)
   Segment between selected keys A (t0,v0) and B (t1,v1): dt = t1-t0 (seconds), dv = v1-v0 (property units, signed).
   Editor curve is a CSS-style cubic bezier P0=(0,0) P1=(x1,y1) P2=(x2,y2) P3=(1,1) with x = normalised time, y = normalised value.
   AE ease handle of a key = (influence %, speed). AE draws the outgoing handle of A at
       time  t0 + (infOut/100)*dt        value v0 + speedOut*(infOut/100)*dt
   and the incoming handle of B at
       time  t1 - (infIn/100)*dt         value v1 - speedIn*(infIn/100)*dt
   Equate with P1 and P2 in real units (P1.x*dt, P1.y*dv) and (dt*(1-x2), dv*(1-y2)):
       infOut  = x1*100                 speedOut = (y1*dv) / (x1*dt)     = (y1/x1) * dv/dt
       infIn   = (1-x2)*100             speedIn  = ((1-y2)*dv) / ((1-x2)*dt) = ((1-y2)/(1-x2)) * dv/dt
   Speed sign: AE speed is the signed rate of change of the value, positive when the value rises with time, for BOTH in and out
   ease (the incoming speed is the speed at which the value arrives at B, so a normal ease-out into B has speedIn ~ 0). So
   speed = slope * dv/dt with dv signed; no extra negation for the incoming side.
   Units: speed is property units per second (px/s, %/s, deg/s ...), dv in the same units, dt in seconds.
   Overshoot: y1>1, y2<0 etc. just produce larger/negative speeds, which AE allows. x1,x2 are clamped to 0..1.
   Influence clamped to 0.1..100 (AE limits). Slopes use denominator max(x,0.001) so x=0 stays finite.
   Dimensions: non-spatial props (scale, rotation, opacity, colour, separated position dims) take one KeyframeEase per
   dimension, each with its own dv. Spatial props (Position, anchor, 3D points) take ONE ease whose speed is the path speed:
   |dv| as the straight-line distance (an approximation when the spatial path is curved), always positive. */

function siphonGraphClamp(v, a, b) { if (v < a) return a; if (v > b) return b; return v; }

/* pure: returns {outInf, inInf, outSpeed:[...], inSpeed:[...]} for deltas dv (array, signed) over dt. spatial -> one speed = distance. */
function siphonGraphEase(x1, y1, x2, y2, dv, dt, spatial) {
    var xa = siphonGraphClamp(x1, 0, 1), xb = siphonGraphClamp(x2, 0, 1);
    var sOut = y1 / Math.max(xa, 0.001);
    var sIn = (1 - y2) / Math.max(1 - xb, 0.001);
    var r = { outInf: siphonGraphClamp(xa * 100, 0.1, 100), inInf: siphonGraphClamp((1 - xb) * 100, 0.1, 100), outSpeed: [], inSpeed: [] };
    var d = dv, i, s;
    if (spatial) {
        s = 0;
        for (i = 0; i < dv.length; i++) s += dv[i] * dv[i];
        d = [Math.sqrt(s)];
    }
    for (i = 0; i < d.length; i++) {
        r.outSpeed.push(sOut * d[i] / dt);
        r.inSpeed.push(sIn * d[i] / dt);
    }
    return r;
}

function siphonGraphParse(s) {
    var o = {}, parts = String(s || "").split(";"), i, kv;
    for (i = 0; i < parts.length; i++) {
        kv = parts[i].split("=");
        if (kv.length == 2) o[kv[0]] = parseFloat(kv[1]);
    }
    return o;
}

function siphonGraphAsArray(v) {
    var a = [], i;
    if (v instanceof Array) { for (i = 0; i < v.length; i++) a.push(v[i]); } else { a.push(v); }
    return a;
}

function siphonGraphEaseArr(speeds, inf) {
    var a = [], i;
    for (i = 0; i < speeds.length; i++) a.push(new KeyframeEase(speeds[i], inf));
    return a;
}

function siphonGraphIsAE() { return (typeof app !== "undefined") && (typeof app.beginUndoGroup === "function"); }

/* collect properties that have selected keys */
function siphonGraphProps(comp) {
    var out = [], sel = comp.selectedProperties, i, p;
    for (i = 0; i < sel.length; i++) {
        p = sel[i];
        if (p.propertyType === PropertyType.PROPERTY && p.selectedKeys && p.selectedKeys.length > 0) out.push(p);
    }
    return out;
}

function siphonGraphApplyAE(c) {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) return "ERR|Open a composition";
    var props = siphonGraphProps(comp);
    if (props.length === 0) return "ERR|Select keyframes first";
    var pairs = 0, k, p, keys, n, a, b, kA, kB, dt, dv, va, vb, j, spatial, dims, e, outE = {}, inE = {}, idx, curIn, curOut, changed = 0;
    app.beginUndoGroup("Siphon graph ease");
    try {
        for (k = 0; k < props.length; k++) {
            p = props[k];
            keys = [];
            for (j = 0; j < p.selectedKeys.length; j++) keys.push(p.selectedKeys[j]);
            keys.sort(function (m, q) { return m - q; });
            if (keys.length < 2) continue;
            spatial = false;
            try { spatial = p.isSpatial === true; } catch (e1) {}
            outE = {}; inE = {};
            /* compute eases per key first, BEFORE changing interpolation (values do not change, but be safe) */
            for (n = 0; n < keys.length - 1; n++) {
                kA = keys[n]; kB = keys[n + 1];
                dt = p.keyTime(kB) - p.keyTime(kA);
                if (dt <= 0) continue;
                va = siphonGraphAsArray(p.keyValue(kA)); vb = siphonGraphAsArray(p.keyValue(kB));
                if (typeof va[0] !== "number" || typeof vb[0] !== "number") continue; /* shapes, text, markers: no numeric ease */
                dv = [];
                for (j = 0; j < va.length; j++) dv.push(vb[j] - va[j]);
                e = siphonGraphEase(c.x1, c.y1, c.x2, c.y2, dv, dt, spatial);
                outE[kA] = siphonGraphEaseArr(e.outSpeed, e.outInf);
                inE[kB] = siphonGraphEaseArr(e.inSpeed, e.inInf);
                pairs++;
            }
            for (n = 0; n < keys.length; n++) {
                idx = keys[n];
                if (!outE[idx] && !inE[idx]) continue;
                /* set BEZIER first, otherwise AE ignores/overwrites the ease */
                /* only touch the sides we ease; the outer sides of the first/last key keep their type */
                p.setInterpolationTypeAtKey(idx,
                    inE[idx] ? KeyframeInterpolationType.BEZIER : p.keyInInterpolationType(idx),
                    outE[idx] ? KeyframeInterpolationType.BEZIER : p.keyOutInterpolationType(idx));
                curIn = inE[idx] ? inE[idx] : p.keyInTemporalEase(idx);
                curOut = outE[idx] ? outE[idx] : p.keyOutTemporalEase(idx);
                p.setTemporalEaseAtKey(idx, curIn, curOut);
                changed++;
            }
        }
        app.endUndoGroup();
    } catch (err) {
        try { app.endUndoGroup(); } catch (e2) {}
        return "ERR|Could not apply ease: " + err.toString();
    }
    if (pairs === 0) return "ERR|Select at least 2 keyframes on a property";
    return "OK|Eased " + pairs + (pairs === 1 ? " segment" : " segments") + " (" + changed + " keys)";
}

/* Premiere: ExtendScript has NO API to set bezier handles or ease influence, and no API to read selected keyframes.
   What exists: Property.setInterpolationTypeAtKey(time, type, updateUI). Mode numbers from the Premiere SDK:
   0 linear, 1 time, 4 hold, 5 bezier. So: put every keyframe of Motion/Opacity on the selected clips into Bezier. */
function siphonGraphApplyPpro(c) {
    if (typeof app === "undefined" || !app.project || !app.project.activeSequence) return "ERR|Open a sequence";
    var seq = app.project.activeSequence, sel, i, t, tr, clip, ci, comp, pi, prop, keys, ki, n = 0, clips = 0, tracks, ti, ci2;
    var list = [];
    try {
        sel = seq.getSelection();
        for (i = 0; i < sel.length; i++) { if (sel[i] && sel[i].components) list.push(sel[i]); }
    } catch (e0) {}
    if (list.length === 0) return "ERR|Select a clip with keyframes";
    try {
        for (i = 0; i < list.length; i++) {
            clip = list[i]; clips++;
            for (ci = 0; ci < clip.components.numItems; ci++) {
                comp = clip.components[ci];
                for (pi = 0; pi < comp.properties.numItems; pi++) {
                    prop = comp.properties[pi];
                    try {
                        if (!prop.isTimeVarying()) continue;
                        keys = prop.getKeys();
                        for (ki = 0; ki < keys.length; ki++) { prop.setInterpolationTypeAtKey(keys[ki], 5, 1); n++; }
                    } catch (e1) {}
                }
            }
        }
    } catch (err) {
        return "ERR|Could not apply: " + err.toString();
    }
    if (n === 0) return "ERR|No keyframes found on the selected clips";
    return "OK|Set " + n + " keys to Bezier (Premiere cannot script the curve)";
}

function siphonGraphApply(args) {
    var c = siphonGraphParse(args);
    if (isNaN(c.x1) || isNaN(c.y1) || isNaN(c.x2) || isNaN(c.y2)) return "ERR|Bad curve values";
    try {
        if (siphonGraphIsAE()) return siphonGraphApplyAE(c);
        return siphonGraphApplyPpro(c);
    } catch (e) {
        return "ERR|Graph editor failed: " + e.toString();
    }
}
