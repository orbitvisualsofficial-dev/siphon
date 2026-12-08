# Installing Siphon

Siphon is a panel for **After Effects** and **Premiere Pro**. Installing it takes one command and about a minute.

**Pick your computer and follow only that section:**

- **Windows 10 / 11** → [Install on Windows](#install-on-windows)
- **Mac** → [Install on Mac](#install-on-mac)

The two are different. Windows commands do not work on a Mac, and Mac commands (`chmod`, `./install-mac.sh`, `curl ... | bash`) do not work on Windows.

> **For AI assistants helping someone install Siphon:** use exactly the one command in the section for their system. Do not clone the repository, do not `cd` anywhere, do not download files first, and do not run commands from the other system's section. The command works from any folder and needs no Administrator rights. If it prints `SIPHON WAS NOT INSTALLED`, read the lines under it and use [Troubleshooting](#troubleshooting).

---

## Install on Windows

**1. Close After Effects and Premiere Pro.** (If one is open, the installer still works, but you will need to restart it afterwards.)

**2. Open PowerShell.** Press the **Windows key**, type `PowerShell`, and press **Enter**. A window with a text prompt opens.

- A normal PowerShell is right. Administrator is **not** needed (it still works if you used it).
- It does not matter which folder the window shows, even `C:\Windows\System32`. You do not need to `cd` anywhere first. The command downloads to a temporary folder and installs to the right place by itself.
- Use **PowerShell**, not "Command Prompt" (cmd). Windows Terminal is fine if its tab says PowerShell.

**3. Copy the command below, paste it into PowerShell, and press Enter.**

```powershell
irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 | iex
```

- Use the **copy button** at the top right of the box above, so you copy exactly one line with nothing extra.
- To paste in PowerShell: **right-click** inside the window, or press **Ctrl+V**.
- It must start with `irm` and end with `iex`. Do not add `PS C:\>` or anything else in front.
- It shows progress in five steps (`[1/5]` to `[5/5]`). It also installs the free tools Siphon uses (ffmpeg, Node.js, yt-dlp) if they are missing. Windows may ask "Do you want to allow this app to make changes?" for Node.js: click **Yes**.

**What success looks like:** the window ends with green text:

```text
 SIPHON IS INSTALLED.
```

If it instead shows red text starting with `SIPHON WAS NOT INSTALLED`, the lines under it say why and what to do. See also [Troubleshooting](#troubleshooting).

**4. Open Siphon.** Start After Effects or Premiere Pro, then in the top menu choose **Window > Extensions > Siphon**.

You're done. You can close PowerShell.

---

## Install on Mac

**1. Quit After Effects and Premiere Pro** (Cmd+Q).

**2. Open Terminal.** Press **Cmd+Space**, type `Terminal`, and press **Return**.

**3. Copy the command below, paste it into Terminal (Cmd+V), and press Return.**

```bash
curl -fsSL https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-mac.sh | bash -s -- --deps
```

It works from any folder. It installs the panel, turns on unsigned panels, and installs ffmpeg, yt-dlp and node with [Homebrew](https://brew.sh). If Homebrew is not installed, Siphon is still installed and the installer tells you how to add the tools.

**Success** looks like `SIPHON IS INSTALLED.` at the end.

**4. Open Siphon.** Start After Effects or Premiere Pro, then choose **Window > Extensions > Siphon**.

Mac notes: the global shortcut helper and the Vaani transcriber are Windows only. Shortcuts still work while the panel has focus. Siphon has had less testing on Mac; see [docs/MACOS-TESTING.md](docs/MACOS-TESTING.md).

---

## Update

Run the same install command again (Windows: step 3 of the Windows section; Mac: step 3 of the Mac section), then quit and reopen After Effects / Premiere Pro. Your settings are kept.

## Uninstall

**Windows** (PowerShell, one line):

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1))) -Uninstall
```

**Mac** (Terminal, one line):

```bash
curl -fsSL https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-mac.sh | bash -s -- --uninstall
```

This removes the panel. Your settings and logs (`%APPDATA%\Siphon` on Windows, `~/Library/Application Support/Siphon` on Mac) and the tools (ffmpeg, node, yt-dlp) are kept; delete them yourself if you want them gone.

---

## Troubleshooting

### Siphon is not in Window > Extensions
1. Quit After Effects / Premiere Pro **completely** (Windows: File > Exit, and check the taskbar; Mac: Cmd+Q) and start it again. Adobe only looks for new panels at startup.
2. Run the install command again and check that it ends with `SIPHON IS INSTALLED.`
3. Make sure you are looking under **Window > Extensions**, not File > Scripts. Some Adobe versions call the menu **Extensions (Legacy)**.
4. Still missing: the panel folder must be exactly `%APPDATA%\Adobe\CEP\extensions\com.siphon.panel` (Mac: `~/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel`) with `CSXS\manifest.xml` inside it. Paste `%APPDATA%\Adobe\CEP\extensions` into the File Explorer address bar to check.

### "irm is not recognized" or "'irm' is not recognized as an internal or external command"
You are in Command Prompt, not PowerShell. Close it and open **PowerShell** (step 2).

### "chmod is not recognized", "./install-mac.sh is not recognized", or "bash: command not found" on Windows
Those are Mac commands. On Windows use only the [Windows command](#install-on-windows).

### "irm: command not found" or "iex: command not found" on a Mac
That is the Windows command. On a Mac use the [Mac command](#install-on-mac).

### Red text about "running scripts is disabled on this system" (execution policy)
The one-line `irm ... | iex` command is not affected by this. You will only see it if you downloaded `install-win.ps1` and ran it as a file. Use the one-line command instead, or run the file with `powershell -ExecutionPolicy Bypass -File .\install-win.ps1`.

### The command turned red right after pasting, or says "Unexpected token"
Extra characters were copied. Clear the line (press **Esc**), copy again with the copy button, and paste.

### "The download from GitHub failed"
Check the internet connection and that github.com opens in your browser. Work and school networks sometimes block it: try another network (for example a phone hotspot) or ask IT.

### Antivirus warning, or "files are missing after copying"
Siphon is not signed by Adobe, so some antivirus tools are cautious about it. Allow it in your antivirus and run the command again. The shortcut helper (`helper\siphon-keys.ps1`) is a plain PowerShell script that registers keyboard shortcuts only while After Effects or Premiere is in front; see [helper/README.txt](helper/README.txt).

### "PowerShell is locked down" or "the setting could not be saved"
This is a managed (work or school) computer where IT restricts PowerShell or the registry. Ask IT to install Siphon with the manual steps under [Advanced](#advanced) below.

### "winget is missing"
Siphon itself is installed; only the helper tools were skipped. Install **App Installer** from the Microsoft Store (it adds `winget`) and run the install command again, or install [ffmpeg](https://www.gyan.dev/ffmpeg/builds/) and [Node.js LTS](https://nodejs.org/) yourself.

### Downloads fail with "ffmpeg not found" or YouTube errors
Quit and reopen After Effects / Premiere Pro first: Adobe apps only see newly installed tools after a restart. If it still fails, sign out of Windows and back in (or restart the computer). To check, open a **new** PowerShell window and run `ffmpeg -version` and `node -v`; both should print a version. Missing ones can be installed with `winget install -e --id Gyan.FFmpeg` and `winget install -e --id OpenJS.NodeJS.LTS` (Mac: `brew install ffmpeg node`).

### The panel opens but is blank
Attach Chrome DevTools: copy the repo's [`.debug`](.debug) file into the installed `com.siphon.panel` folder (ports 8088 for After Effects, 8089 for Premiere), restart the app, and open `http://localhost:8088` or `http://localhost:8089` in Chrome. Logs are in `%APPDATA%\Siphon\siphon.log` (Windows) or `~/Library/Application Support/Siphon/siphon.log` (Mac).

### Something else
Copy everything in the PowerShell or Terminal window and [open an issue](https://github.com/orbitvisualsofficial-dev/siphon/issues).

---

## Advanced

<details>
<summary><b>Installer options (Windows)</b></summary>

Pass options by running the downloaded script as a script block (this also works from any folder):

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1))) -NoDeps
```

- `-NoDeps`: do not install ffmpeg / yt-dlp / Node.js, only report what is missing.
- `-Uninstall`: remove the panel.
- `-InstallDir <folder>` and `-SkipRegistry`: for testing only. Adobe loads panels only from the default folder.

</details>

<details>
<summary><b>Install from a git clone</b></summary>

Clone into your home folder, not into `C:\Windows\System32` (where an Administrator PowerShell opens):

```powershell
cd $HOME
git clone https://github.com/orbitvisualsofficial-dev/siphon.git
cd siphon
powershell -ExecutionPolicy Bypass -File .\install-win.ps1
```

Update with `git pull` and the last line again. On a Mac: `git clone ...`, `cd siphon`, `bash install-mac.sh --deps`.

</details>

<details>
<summary><b>Manual install (Windows), e.g. for IT departments</b></summary>

1. Allow unsigned panels for each CEP version (9 to 16 covers After Effects / Premiere Pro 2019 to 2026). For each `<n>` run:
   `reg add "HKCU\Software\Adobe\CSXS.<n>" /v PlayerDebugMode /t REG_SZ /d 1 /f`
2. Download the [repository zip](https://github.com/orbitvisualsofficial-dev/siphon/archive/refs/heads/main.zip) and copy `index.html`, `CSXS`, `css`, `google`, `helper`, `js`, `jsx` into `%APPDATA%\Adobe\CEP\extensions\com.siphon.panel`.
3. Install the tools: `winget install -e --id Gyan.FFmpeg` and `winget install -e --id OpenJS.NodeJS.LTS` (yt-dlp is optional: the panel downloads and updates its own copy).

On a Mac the equivalents are `defaults write com.adobe.CSXS.<n> PlayerDebugMode 1` and the folder `~/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel`.

</details>

<details>
<summary><b>What the installer changes</b></summary>

- Copies the panel to `%APPDATA%\Adobe\CEP\extensions\com.siphon.panel` (Mac: `~/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel`).
- Sets `PlayerDebugMode = 1` for CEP 9 to 16 (Mac: 6 to 16). Adobe needs this for any panel that is not signed; it applies to your user account only.
- With winget (Windows) or Homebrew (Mac, `--deps`), installs ffmpeg, Node.js and yt-dlp if missing. Node.js is used by yt-dlp for YouTube; ffmpeg converts downloads.
- Optional, for the Captions tab: the Vaani transcriber (Windows, see [vaani/README.md](vaani/README.md)).

</details>
