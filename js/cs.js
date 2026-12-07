/* Minimal CSInterface shim (only what Siphon needs) */
(function () {
  const cep = window.__adobe_cep__;
  window.CS = {
    eval: (script, cb) => { if (cep) cep.evalScript(script, cb || function () {}); else if (cb) cb('EvalScript error.'); },
    host: () => { try { return JSON.parse(cep.getHostEnvironment()).appName; } catch (e) { return 'BROWSER'; } },
    openURL: (u) => { try { cep.openURLInDefaultBrowser(u); } catch (e) {} },
    pickFolder: () => { try { const r = window.cep.fs.showOpenDialog(false, true, 'Choose folder', ''); return r && r.data && r.data[0] ? r.data[0] : null; } catch (e) { return null; } },
    pickFile: () => { try { const r = window.cep.fs.showOpenDialog(false, false, 'Choose file', ''); return r && r.data && r.data[0] ? r.data[0] : null; } catch (e) { return null; } }
  };
})();
