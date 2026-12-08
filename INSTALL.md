# Installing Siphon

Siphon is an unsigned Adobe CEP panel. Installing it means two things: copy the panel into the per-user CEP extensions folder as `com.siphon.panel`, and turn on `PlayerDebugMode` so Adobe loads unsigned panels. This guide is written so a person or an AI assistant can follow it step by step.

## Requirements
- After Effects and/or Premiere Pro (CEP 9+, recent CC versions)
- [ffmpeg](https://ffmpeg.org/) on `PATH` (the installers can install it for you)
- yt-dlp: the panel downloads and updates its own copy, so nothing to install. The installers can also put one on `PATH`.
- Node.js is recommended: yt-dlp uses it to solve YouTube challenges
- Optional, for the Captions tab: the bundled Vaani transcriber (Windows, see [vaani/README.md](vaani/README.md))

## Windows 10/11

Follow these four steps. Everything happens in **PowerShell** (not Command Prompt).

1. **Close** After Effects and Premiere Pro.
2. Press the **Windows key**, type `PowerShell`, and press Enter. A blue window opens.
3. **Copy this one line, paste it into the PowerShell window, and press Enter:**

   ```powershell
   irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 | iex
   ```

   It downloads Siphon, installs it, turns on unsigned panels, and installs ffmpeg and yt-dlp if you don't have them. Wait until it says `Now fully restart After Effects / Premiere Pro`.
4. **Open** After Effects or Premiere Pro, then go to **Window > Extensions > Siphon**.

That's it. The `chmod` and `install-mac.sh` commands further down are for Mac only; ignore them on Windows.

<details>
<summary><b>Advanced (Windows): no tool install, install from a clone, or install by hand</b></summary>

**Skip installing ffmpeg / yt-dlp:** download the script, then run it with `-NoDeps`:

```powershell
irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 -OutFile install-win.ps1
powershell -ExecutionPolicy Bypass -File .\install-win.ps1 -NoDeps
```

**Install from a clone.** Do not clone inside `C:\Windows\System32` (where an Administrator PowerShell starts); go to your home folder first:

```powershell
cd $HOME
git clone https://github.com/orbitvisualsofficial-dev/siphon.git
cd siphon
powershell -ExecutionPolicy Bypass -File .\install-win.ps1
```

The script copies the panel to `%APPDATA%\Adobe\CEP\extensions\com.siphon.panel` and sets `PlayerDebugMode=1` for `CSXS.9` to `CSXS.12`.

**Manual install:**
1. For each of 9, 10, 11, 12 run: `reg add "HKCU\Software\Adobe\CSXS.<n>" /v PlayerDebugMode /t REG_SZ /d 1 /f`
2. Copy `index.html`, `CSXS`, `css`, `google`, `helper`, `js`, `jsx` into `%APPDATA%\Adobe\CEP\extensions\com.siphon.panel`.
3. Install the tools: `winget install yt-dlp.yt-dlp Gyan.FFmpeg OpenJS.NodeJS`

The `helper/` folder holds the Windows shortcut helper (global hotkeys, mouse side buttons). It is started by the panel and can be switched off in Settings.

</details>

## macOS 11+ (use Terminal, Mac only)

> These commands are for a Mac. On Windows use the section above.

```bash
git clone https://github.com/orbitvisualsofficial-dev/siphon.git
cd siphon
chmod +x install-mac.sh
./install-mac.sh --deps
```

`install-mac.sh` copies the panel to `~/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel`, runs `defaults write com.adobe.CSXS.<6..12> PlayerDebugMode 1`, and (with `--deps`) installs ffmpeg, yt-dlp and node with Homebrew. Update with `git pull && ./install-mac.sh`; remove with `./install-mac.sh --uninstall`.

Mac notes: the global shortcut helper and the Vaani transcriber are Windows only; shortcuts still work while the panel has focus. For a Mac test checklist see [docs/MACOS-TESTING.md](docs/MACOS-TESTING.md).

## After installing
1. Fully quit (Cmd+Q on Mac) and restart After Effects / Premiere Pro.
2. Open **Window > Extensions > Siphon**.
3. If downloads fail, make sure `ffmpeg -version` works in a new terminal window (restart the Adobe app after installing it so it sees the updated PATH).

## Troubleshooting
- **Siphon is missing from Window > Extensions:** `PlayerDebugMode` is not set for your CEP version, or the folder name is not exactly `com.siphon.panel`. The panel must sit directly in the extensions folder with `CSXS/manifest.xml` inside it.
- **Blank panel:** attach Chrome DevTools. Copy the repo's `.debug` file into the installed `com.siphon.panel` folder (it sets ports 8088 for After Effects and 8089 for Premiere), restart the app, then open `http://localhost:8088` or `http://localhost:8089` in Chrome. Logs are in `%APPDATA%\Siphon\siphon.log` (Windows) or `~/Library/Application Support/Siphon/siphon.log` (Mac).
- **ffmpeg not found:** install it (`winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on Mac), then restart the Adobe app.
