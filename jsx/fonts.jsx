// Siphon fonts host script (ES3). Lists every font the host reports, grouped by family with styles. No cap, no dedupe by name.
// Reply format: "OK|<json>" or "ERR|<msg>". Premiere / older AE (no app.fonts): returns n=0, the panel falls back to OS font folders.

function siphonFontsIsAE() {
  try { return (typeof app.beginUndoGroup === "function"); } catch (e) { return false; }
}

function siphonFontsEsc(s) {
  s = String(s);
  var out = "", i, c, code;
  for (i = 0; i < s.length; i++) {
    c = s.charAt(i); code = s.charCodeAt(i);
    if (c === "\\") { out += "\\\\"; }
    else if (c === "\"") { out += "\\\""; }
    else if (code < 32 || code > 126) { out += "\\u" + ("0000" + code.toString(16)).slice(-4); }
    else { out += c; }
  }
  return out;
}

// Walks app.fonts.allFonts. cb(famIndex, fontObj) is called for each font. Returns the number of families.
function siphonFontsWalk(cb) {
  var all = app.fonts.allFonts, i, j, fam;
  for (i = 0; i < all.length; i++) {
    fam = all[i];
    if (fam && typeof fam.length === "number") {
      for (j = 0; j < fam.length; j++) { cb(i, fam[j]); }
    } else if (fam) {
      cb(i, fam);   // some versions return a flat list of Font objects
    }
  }
  return all.length;
}

function siphonFontsList() {
  try {
    if (!siphonFontsIsAE() || typeof app.fonts === "undefined" || !app.fonts) { return "OK|{\"n\":0,\"fam\":[],\"host\":\"none\"}"; }
    var map = {}, order = [], n = 0, famName, ps, style, key, entry;
    siphonFontsWalk(function (idx, f) {
      ps = ""; famName = ""; style = "";
      try { ps = String(f.postScriptName); } catch (e0) {}
      try { famName = String(f.familyName); } catch (e1) {}
      try { style = String(f.styleName); } catch (e2) {}
      if (ps === "" || ps === "undefined") { ps = famName + "-" + style; }
      if (famName === "" || famName === "undefined") { famName = ps; }
      key = "f" + famName;
      entry = map[key];
      if (!entry) { entry = { name: famName, st: [] }; map[key] = entry; order.push(key); }
      entry.st.push("[\"" + siphonFontsEsc(style) + "\",\"" + siphonFontsEsc(ps) + "\"]");
      n++;
    });
    var parts = [], i;
    for (i = 0; i < order.length; i++) {
      entry = map[order[i]];
      parts.push("[\"" + siphonFontsEsc(entry.name) + "\",[" + entry.st.join(",") + "]]");
    }
    return "OK|{\"n\":" + n + ",\"host\":\"ae\",\"fam\":[" + parts.join(",") + "]}";
  } catch (e) {
    return "ERR|" + String(e);
  }
}

// Diagnostics: counts only, written to outPath (also returned).
function siphonFontsDiag(outPath) {
  try {
    if (!siphonFontsIsAE() || typeof app.fonts === "undefined" || !app.fonts) { return "OK|no app.fonts"; }
    var seen = {}, dupPs = 0, noPs = 0, total = 0, fams = {}, famCount = 0, ps, fn, famsOuter;
    famsOuter = siphonFontsWalk(function (idx, f) {
      total++;
      ps = ""; fn = "";
      try { ps = String(f.postScriptName); } catch (e0) {}
      try { fn = String(f.familyName); } catch (e1) {}
      if (ps === "" || ps === "undefined") { noPs++; }
      else if (seen["p" + ps]) { dupPs++; }
      else { seen["p" + ps] = 1; }
      if (!fams["f" + fn]) { fams["f" + fn] = 1; famCount++; }
    });
    var uniq = 0, k;
    for (k in seen) { uniq++; }
    var msg = "AE " + app.version + " allFonts.length(outer)=" + famsOuter + " totalFonts=" + total + " uniquePostScript=" + uniq + " duplicatePostScript=" + dupPs + " noPostScript=" + noPs + " distinctFamilyNames=" + famCount;
    if (outPath) { var f2 = new File(String(outPath)); f2.encoding = "UTF-8"; f2.open("w"); f2.write(msg); f2.close(); }
    return "OK|" + msg;
  } catch (e) {
    return "ERR|" + String(e);
  }
}
