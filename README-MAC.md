# Siphon on macOS: install and test guide

This file is written for an AI assistant (Claude Code or similar) helping a Mac user install and test **Siphon**, an Adobe CEP panel for After Effects and Premiere Pro. It was built on Windows and **has never been run on a Mac**, so your job is to install it, exercise it, and report exactly what works and what does not.

## 0. What you need
- macOS 11 or newer, After Effects and/or Premiere Pro 2022 or newer (CEP 9+; older may work).
- Homebrew (https://brew.sh) for ffmpeg, yt-dlp and node.
- This repo, branch `mac-support`.

## 1. Install
```bash
git clone -b mac-support https://github.com/orbitvisualsofficial-dev/siphon.git
cd siphon
chmod +x install-mac.sh
./install-mac.sh --deps        # installs ffmpeg, yt-dlp, node via Homebrew, copies the panel, enables unsigned panels
```
What the script does: copies the panel to `~/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel`, runs `defaults write com.adobe.CSXS.<6..12> PlayerDebugMode 1` (required for unsigned panels), checks the tools, syntax-checks every script.

Then **fully quit (Cmd+Q) and restart** After Effects / Premiere. Open **Window > Extensions > Siphon**. A second panel, "Siphon Google", also exists.

Update later: `git pull && ./install-mac.sh`. Remove: `./install-mac.sh --uninstall`.

## 2. How Mac differences are handled (so you know what is expected)
- `js/platform.js` is the only place with OS logic: data folder `~/Library/Application Support/Siphon` (settings, logs `siphon.log`, caches, saved assets), tool lookup that also searches `/opt/homebrew/bin` and `/usr/local/bin` (Adobe apps launched from the Dock have a minimal PATH), process kill, Finder reveal (`open -R`).
- **Windows only, by design:** the global shortcut and mouse side-button helper (Settings > Shortcuts shows "Windows only"; shortcuts still work while the panel has focus), and the Vaani local transcriber (Transcribe tab) unless a Vaani engine is set up with `.venv/bin/python`. These show a message, not a crash.
- Windows behaviour was kept identical; Mac guards only run when `process.platform !== 'win32'`.

## 3. Debugging access
The repo ships a `.debug` file, so with the panel open you can attach Chrome DevTools: open `http://localhost:8088` (After Effects) or `http://localhost:8089` (Premiere) in Chrome and click the panel to see the console. Logs: `~/Library/Application Support/Siphon/siphon.log`.

## 4. Test checklist
Mark each line PASS / FAIL / SKIPPED with a one-line note and, for FAIL, the exact console error or the message shown in the panel. Test in a **throwaway project** (do not use real work). Keep audio low.

**A. Startup (both apps)**
1. Panel appears under Window > Extensions and the UI renders (dark theme, tabs visible, no blank panel).
2. Console has no red errors on load (check DevTools). Settings > Health (or the Download tab's health row) shows ffmpeg / yt-dlp / node versions, not "missing".
3. Panel can be resized narrow (~340 px) and wide with no horizontal scroll.

**B. Host bridge (the most likely failure)**
4. After Effects: open a comp, select a layer, use Tools > Align (align left). If it says "Could not find the panel folder" or "Script failed", the path handling is wrong: report `window.SiphonPlatform.extDir()` from the DevTools console.
5. Premiere: open a sequence; any Tools card that reads the host (for example Graph editor apply) runs without a script error.

**C. Download tab**
6. Search "test video" on YouTube; results and thumbnails load.
7. Paste a short YouTube URL, preview plays, download a clip (MP4). File lands in `~/Videos/Siphon` and is imported into the project.
8. Cancel a running download stops it (tests the process kill). "Show in folder" opens Finder.
9. Pinterest search: toggle All / Images only; import an image; double-click places it.

**D. Tools tab (After Effects)**
10. Align/Anchor, Bounce, Carousel, Motion, Proximity, Graph editor (drag a handle, hold Shift to lock horizontal), each applied to 2 to 3 test layers.
11. FX console and Layer wheel: opened from inside the panel. (Global hotkeys are Windows only; confirm the Shortcuts settings page says so.)
12. Comp card (Precomp / Uncomp), Decompose (text to words), Cut silence (needs ffmpeg; use a clip with silences), Comp saver (save the active comp, check a `.aep` and thumbnail appear in `~/Library/Application Support/Siphon/compsaver`, import it back).

**E. Text and Captions tabs**
13. Text tab: apply 3 presets to a text layer; preview animates. The font picker lists the fonts AE reports.
14. Captions tab: pick a style, load a transcript, create captions. Check the style file `caption-styles.json` appears in the data folder.

**F. Assets tab**
15. Add a few files, tag them, search, import, double-click places at the playhead. Sound design: set a root folder, put `Whoosh/Fast/x.wav` in it, Rescan, audition (hover), import.

**G. Transcribe tab**
16. Expect a clear "Vaani folder / Python missing" message on a Mac. That is correct; just confirm no crash.

**H. Premiere Pro**
17. Panel loads, Download imports a clip into the project, Tools greyed where After Effects only.

## 5. Reporting back
Write the results as a Markdown list (section letters above), with macOS version, app name and version, CPU (Apple silicon or Intel), and for every FAIL the console error and file name. If you can fix a Mac-only bug, edit the file, re-run `./install-mac.sh`, retest, and commit to a new branch `mac-fixes` with a clear message (do not push to `main`). Give the user the report to send to the project owner.

## Troubleshooting
- **No Siphon in Window > Extensions:** the panel is unsigned. Re-run `./install-mac.sh`, check `defaults read com.adobe.CSXS.12 PlayerDebugMode` prints `1`, then Cmd+Q the app and reopen. Check the folder exists: `ls ~/Library/Application\ Support/Adobe/CEP/extensions/com.siphon.panel/CSXS/manifest.xml`.
- **Blank panel:** open DevTools (section 3) and read the first red error.
- **"ffmpeg / yt-dlp not found":** `brew install ffmpeg yt-dlp node`. Siphon searches `/opt/homebrew/bin` and `/usr/local/bin` itself; you can also set full paths in Settings.
- **YouTube needs node:** `brew install node`.
- **Gatekeeper warning on a downloaded tool:** `xattr -d com.apple.quarantine <file>`.
