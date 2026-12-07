/* Siphon FX console host side. ES3 only. One string arg "key=value;key=value" (values URI-encoded), returns "OK|..." or "ERR|...". */
function siphonFxIsAE() { return typeof app.beginUndoGroup === "function"; }

function siphonFxArgs(s) {
    var o = {}, p = String(s || "").split(";"), i, k, v;
    for (i = 0; i < p.length; i++) {
        k = p[i].indexOf("=");
        if (k > 0) {
            v = p[i].substr(k + 1);
            try { v = decodeURIComponent(v); } catch (e) {}
            o[p[i].substr(0, k)] = v;
        }
    }
    return o;
}

function siphonFxClean(s) { return String(s === undefined || s === null ? "" : s).replace(/[\t\r\n]+/g, " "); }

/* Collect .ffx files under a folder. out = array of lines. depth-limited, capped. */
function siphonFxScan(folder, root, label, out, seen, depth) {
    var items, i, f, rel, nm, key;
    if (depth > 6 || out.length > 4000) return;
    try { items = folder.getFiles(); } catch (e) { return; }
    if (!items) return;
    for (i = 0; i < items.length; i++) {
        f = items[i];
        if (f instanceof Folder) {
            siphonFxScan(f, root, label, out, seen, depth + 1);
        } else if (/\.ffx$/i.test(f.name)) {
            key = f.fsName;
            if (seen[key]) continue;
            seen[key] = 1;
            nm = f.name;
            try { nm = decodeURI(nm); } catch (e2) {}
            nm = nm.replace(/\.ffx$/i, "");
            rel = f.parent ? f.parent.fsName : "";
            if (rel.indexOf(root) === 0) rel = rel.substr(root.length);
            rel = rel.replace(/\\/g, "/").replace(/^\/+/, "");
            out.push("P\t" + siphonFxClean(nm) + "\t" + siphonFxClean(f.fsName) + "\t" + siphonFxClean(label + (rel ? "/" + rel : "")));
        }
    }
}

function siphonFxList(args) {
    var out = [], i, n, e, a;
    try {
        if (siphonFxIsAE()) {
            n = app.effects.length;
            for (i = 0; i < n; i++) {
                e = app.effects[i];
                if (!e || !e.matchName || !e.displayName) continue;
                if (String(e.matchName).indexOf("Pseudo/") === 0) continue;
                out.push("E\t" + siphonFxClean(e.displayName) + "\t" + siphonFxClean(e.matchName) + "\t" + siphonFxClean(e.category));
            }
            var seen = {}, roots = [], r, adobe, kids, root;
            try { roots.push([new Folder(Folder.appPackage.fsName + "/Presets"), "Presets"]); } catch (e1) {}
            try {
                adobe = new Folder(Folder.myDocuments.fsName + "/Adobe");
                kids = adobe.getFiles();
                for (i = 0; kids && i < kids.length; i++) {
                    if (kids[i] instanceof Folder && /^After Effects/i.test(kids[i].name)) {
                        roots.push([new Folder(kids[i].fsName + "/User Presets"), "User"]);
                    }
                }
            } catch (e2) {}
            for (i = 0; i < roots.length; i++) {
                root = roots[i][0];
                if (root.exists) siphonFxScan(root, root.fsName, roots[i][1], out, seen, 0);
            }
        } else {
            app.enableQE();
            var v = qe.project.getVideoEffectList(), au = qe.project.getAudioEffectList();
            for (i = 0; v && i < v.length; i++) { if (v[i]) out.push("V\t" + siphonFxClean(v[i]) + "\t\t"); }
            for (i = 0; au && i < au.length; i++) { if (au[i]) out.push("A\t" + siphonFxClean(au[i]) + "\t\t"); }
        }
    } catch (err) {
        return "ERR|Could not read effect list: " + err.toString();
    }
    return "OK|" + out.join("\n");
}

function siphonFxApplyAE(a) {
    var comp = app.project.activeItem, sel, i, layer, par, ok = 0, skipped = 0, missing = 0, failed = 0, label, file, p;
    if (!comp || !(comp instanceof CompItem)) return "ERR|Open a comp first";
    sel = comp.selectedLayers;
    if (!sel || sel.length === 0) return "ERR|Select a layer first";
    label = a.name || a.match || "effect";
    if (a.kind === "P") {
        file = new File(a.path || "");
        if (!file.exists) return "ERR|Preset file not found. Refresh the list";
    } else if (!a.match) {
        return "ERR|No effect given";
    }
    app.beginUndoGroup("Siphon FX: " + label);
    try {
        for (i = 0; i < sel.length; i++) {
            layer = sel[i];
            try {
                if (a.kind === "P") {
                    layer.applyPreset(file);
                    ok++;
                } else {
                    par = layer.property("ADBE Effect Parade");
                    if (!par) { skipped++; continue; }
                    if (!par.canAddProperty(a.match)) { missing++; continue; }
                    par.addProperty(a.match);
                    ok++;
                }
            } catch (e1) { failed++; }
        }
    } catch (e) {
        try { app.endUndoGroup(); } catch (e3) {}
        return "ERR|" + e.toString();
    }
    app.endUndoGroup();
    if (ok === 0) {
        if (missing > 0) return "ERR|" + label + " is not available. Not installed, or its plugin is missing";
        if (skipped > 0) return "ERR|This layer type cannot take effects";
        if (failed > 0) return "ERR|Could not apply " + label + " (wrong layer type?)";
        return "ERR|Nothing applied";
    }
    p = "Applied " + label + " to " + ok + (ok === 1 ? " layer" : " layers");
    if (missing + skipped + failed > 0) p += " (" + (missing + skipped + failed) + " skipped)";
    return "OK|" + p;
}

function siphonFxApplyPP(a) {
    var seq, sel, qeSeq, fx, isAudio, i, j, t, c, tr, it, ok = 0, skipped = 0, nTr, hit, label;
    label = a.name || "effect";
    if (a.kind === "P") return "ERR|Presets work in After Effects only";
    try {
        app.enableQE();
        seq = app.project.activeSequence;
        if (!seq) return "ERR|Open a sequence first";
        sel = seq.getSelection();
        if (!sel || sel.length === 0) return "ERR|Select a clip first";
        isAudio = (a.kind === "A");
        if (isAudio) fx = qe.project.getAudioEffectByName(a.name);
        else fx = qe.project.getVideoEffectByName(a.name);
        if (!fx) return "ERR|" + label + " not found. Not installed, or a third-party plugin";
        qeSeq = qe.project.getActiveSequence();
        if (isAudio) nTr = qeSeq.numAudioTracks; else nTr = qeSeq.numVideoTracks;
        for (i = 0; i < sel.length; i++) {
            c = sel[i];
            if (!c || !c.start) { skipped++; continue; }
            if (isAudio && String(c.mediaType) !== "Audio") { skipped++; continue; }
            if (!isAudio && String(c.mediaType) === "Audio") { skipped++; continue; }
            hit = false;
            for (t = 0; t < nTr && !hit; t++) {
                if (isAudio) tr = qeSeq.getAudioTrackAt(t); else tr = qeSeq.getVideoTrackAt(t);
                for (j = 0; j < tr.numItems; j++) {
                    it = tr.getItemAt(j);
                    if (!it || !it.start) continue;
                    if (String(it.start.ticks) === String(c.start.ticks) && String(it.name) === String(c.name)) {
                        if (isAudio) it.addAudioEffect(fx); else it.addVideoEffect(fx);
                        ok++; hit = true;
                        break;
                    }
                }
            }
            if (!hit) skipped++;
        }
    } catch (e) {
        return "ERR|" + e.toString();
    }
    if (ok === 0) return "ERR|No matching " + (isAudio ? "audio" : "video") + " clip selected";
    return "OK|Applied " + label + " to " + ok + (ok === 1 ? " clip" : " clips") + (skipped > 0 ? " (" + skipped + " skipped)" : "");
}

function siphonFxApply(args) {
    var a = siphonFxArgs(args);
    try {
        if (siphonFxIsAE()) return siphonFxApplyAE(a);
        return siphonFxApplyPP(a);
    } catch (e) {
        return "ERR|" + e.toString();
    }
}
