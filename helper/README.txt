Siphon shortcut helper (R0 owns this folder).

What it is
  siphon-keys.ps1  thin launcher. Compiles overlay.cs with Add-Type (Windows PowerShell 5.1, C# 5) and runs it.
  overlay.cs       the whole helper: hidden message window, RegisterHotKey, wheel overlay, FX search box, JSON/stdout protocol.
  Started and stopped by js/hotkeys.js (window.SiphonKeys). Dies when the panel closes (owner pid watch) or when its stdin closes.

Why it should not look like a keylogger
  - Uses RegisterHotKey (the normal Windows shortcut API). It never installs a keyboard hook and never sees keys you did not register.
  - Registers the shortcuts ONLY while After Effects or Premiere is the foreground app (checked every 250 ms), so the same keys behave normally elsewhere.
  - While the wheel is held it polls only the held key (GetAsyncKeyState on that one key, and Esc to cancel).
  - Mouse side buttons (shortcut "XButton1" = back, "XButton2" = forward, also with Ctrl/Alt/Shift): RegisterHotKey cannot take mouse buttons, so the
    helper polls the state of those two buttons (and the four modifier keys) every 15 ms, ONLY while After Effects/Premiere is in front and ONLY if one
    of your shortcuts uses a side button. No mouse hook, no raw input, no pointer position is read for this. The click is not swallowed: it still
    reaches the app (AE and Premiere ignore Back/Forward). If your mouse software already turns the button into a keyboard key, use that key instead.
  - Capture ("Press a key or mouse button" on a shortcut button): after you click the button, the helper reports the next key combo or side button
    you press, then stops. It listens for at most 15 seconds, only after you asked, and sends nothing but the resulting combo name to the panel.
  - No network, no file writes. Add-Type itself writes a temp .cs/.dll in %TEMP% (this is what PowerShell does for any inline C#).
  - The process shows as powershell.exe (command line contains siphon-keys.ps1). Turn it off in Settings > General > "Siphon shortcut helper".

Protocol  (stdin: one JSON object per line, panel -> helper)
  {"type":"bind","hosts":["AfterFX","Adobe Premiere Pro"],"binds":[{"id":"wheel","mods":6,"vk":32,"mode":"hold","overlay":"wheel"}]}
      mods = Alt 1 | Ctrl 2 | Shift 4 | Win 8.  "mouse":1 or 2 = side button (vk 5/6) polled instead of registered.  hosts ["*"] = any app (testing).  overlay: "wheel" | "fx" | "" .
  {"type":"theme","accent":"#0a84ff","bg":"#101010","panel":"#232323","text":"#f5f5f7"}
  {"type":"wheel","slices":[{"id":"null","label":"Null","icon":"null"}, ...]}      icons: null adj solid shape text camera, else first letter
  {"type":"fxresults","items":[{"id":"0","name":"Gaussian Blur","tag":"Blur & Sharpen"}, ...]}   answer to every fx|q event (top 8 shown)
  {"type":"capture"}  next key combo or side button -> captured|<combo> ; {"type":"capturecancel"}
  {"type":"close"}  {"type":"ping"}  {"type":"quit"}
Events (stdout, helper -> panel, fields split by '|', text of fx|q is the last field and may contain '|')
  captured|<combo> (empty = Backspace/Delete pressed, clear) | capture|cancel (Esc or 15 s) | ready | bound|<id>|ok or fail | binds|<n> | fg|<process>|1 or 0 | pong | log|<text>
  key|<id>|down  key|<id>|up
  wheel|<sliceId>  or  wheel|cancel          (sent when the held key is released)
  fx|open   fx|q|<text>   fx|apply|<item id>   fx|close
js/hotkeys.js turns these into SiphonKeys.onEvent strings: wheel:<id>, fx:open, fx:query|<text>, fx:apply|name|kind|key, fx:close, key:<id>|down.

Behaviour
  Wheel: hold the key, the cursor jumps to the screen centre and a wheel appears; move onto a slice; release = pick. Centre or Esc = cancel.
         The cursor goes back to where it was. Wheel always uses hold semantics.
  FX box: press the key, type, Up/Down/Tab move, Enter applies, Esc or clicking elsewhere closes; focus returns to the app.

Tests
  powershell -STA -File siphon-keys.ps1 -SelfTest        compiles, checks maths, renders the wheel, round-trips RegisterHotKey. Prints SELFTEST OK.
  node helper/test-hotkeys.js                              panel side (combo parsing, event translation) with a mock window.
  Set SIPHON_SELFTEST_PNG=<file.png> to also save the rendered wheel.
