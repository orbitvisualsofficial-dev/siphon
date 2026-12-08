#!/bin/bash
# Siphon for macOS: installs the CEP panel for After Effects / Premiere Pro. No git needed.
#
# Install or update (paste into Terminal, any folder):
#   curl -fsSL https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-mac.sh | bash -s -- --deps
# Without installing ffmpeg / yt-dlp / node:   ... | bash
# Uninstall:                                   ... | bash -s -- --uninstall
# From a cloned repo:  bash install-mac.sh [--deps | --uninstall]
#
# The panel is unsigned, so this also turns on CEP PlayerDebugMode (needed for any unsigned panel).
set -e

REPO_ZIP="https://github.com/orbitvisualsofficial-dev/siphon/archive/refs/heads/main.zip"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel"
DATA="$HOME/Library/Application Support/Siphon"
HELP="https://github.com/orbitvisualsofficial-dev/siphon/blob/main/INSTALL.md#troubleshooting"

fail() {
  echo
  echo "SIPHON WAS NOT INSTALLED: $1"
  shift
  for l in "$@"; do echo "  - $l"; done
  echo "  More help: $HELP"
  exit 1
}

echo
echo "=== Siphon installer for After Effects / Premiere Pro (macOS) ==="

if [ "$(uname)" != "Darwin" ]; then
  fail "this is the Mac installer and this computer is not a Mac." "On Windows, follow the Windows steps in INSTALL.md (PowerShell, one command)."
fi

MODE=""
for a in "$@"; do
  case "$a" in
    --deps) MODE="deps" ;;
    --uninstall) MODE="uninstall" ;;
    *) fail "unknown option: $a" "Use --deps, --uninstall, or nothing." ;;
  esac
done

if [ "$MODE" = "uninstall" ]; then
  rm -rf "$DEST"
  echo "  OK    Removed $DEST"
  echo "        Your settings and logs in $DATA were kept. Delete that folder too if you want them gone."
  echo
  echo "DONE. Quit After Effects / Premiere Pro (Cmd+Q) and reopen them."
  exit 0
fi

if pgrep -xq "After Effects" 2>/dev/null || pgrep -fq "Adobe Premiere Pro" 2>/dev/null; then
  echo "  NOTE  After Effects or Premiere Pro is open. Installing anyway: quit it with Cmd+Q and reopen it afterwards."
fi

# ---- 1. get the files: the folder this script is in if it is a Siphon clone, else download --------
echo
echo "[1/4] Getting the Siphon files"
SRC=""
# When piped from curl, $0 is "bash" (not a file), so the download branch runs.
if [ -f "$0" ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  if [ -f "$here/index.html" ] && [ -f "$here/CSXS/manifest.xml" ]; then SRC="$here"; fi
fi
TMP=""
if [ -n "$SRC" ]; then
  echo "  OK    Using the files next to this script: $SRC"
else
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/siphon.XXXXXX")"
  trap 'rm -rf "$TMP"' EXIT
  echo "        Downloading from GitHub..."
  curl -fsSL "$REPO_ZIP" -o "$TMP/siphon.zip" || fail "the download from GitHub failed." \
    "Check that this Mac is online and that https://github.com opens in a browser." \
    "On a work network a firewall or proxy may block it: try another network or ask IT."
  unzip -q "$TMP/siphon.zip" -d "$TMP" || fail "the downloaded file could not be unpacked."
  SRC="$TMP/siphon-main"
  [ -f "$SRC/CSXS/manifest.xml" ] || fail "the download is incomplete (CSXS/manifest.xml is missing)."
  echo "  OK    Downloaded"
fi

# ---- 2. copy the panel ---------------------------------------------------------------------------
echo
echo "[2/4] Installing the panel"
echo "        Folder: $DEST"
mkdir -p "$DEST" || fail "could not create $DEST"
rsync -a --delete \
  --exclude '.git' --exclude '.github' --exclude 'vaani' --exclude 'screenshots' --exclude 'helper' \
  --exclude 'scripts' --exclude 'docs' --exclude '_backup*' --exclude '*.md' --exclude 'install-mac.sh' \
  --exclude 'install-win.ps1' --exclude '.debug' --exclude '.DS_Store' \
  "$SRC/" "$DEST/" || fail "files could not be copied into $DEST" "Quit After Effects and Premiere Pro, then run the command again."
[ -f "$DEST/CSXS/manifest.xml" ] && [ -f "$DEST/index.html" ] || fail "panel files are missing after copying."
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true
echo "  OK    Panel files copied and checked"

# ---- 3. allow unsigned panels --------------------------------------------------------------------
echo
echo "[3/4] Allowing Adobe to load Siphon (PlayerDebugMode)"
for v in 6 7 8 9 10 11 12 13 14 15 16; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1 || fail "could not save the setting com.adobe.CSXS.$v PlayerDebugMode."
done
killall cfprefsd 2>/dev/null || true   # make sure the new prefs are read
echo "  OK    Turned on for CEP 6 to 16"

mkdir -p "$DATA"

# ---- 4. tools ------------------------------------------------------------------------------------
echo
echo "[4/4] Checking the helper tools (ffmpeg, yt-dlp, node)"
BREW=""
for b in brew /opt/homebrew/bin/brew /usr/local/bin/brew; do command -v "$b" >/dev/null 2>&1 && BREW="$b" && break; done
if [ "$MODE" = "deps" ]; then
  if [ -z "$BREW" ]; then
    echo "  NOTE  Homebrew is not installed, so the tools were not installed."
    echo "        Install Homebrew from https://brew.sh, then run the Siphon command again."
  else
    echo "        Installing with Homebrew (this can take a few minutes)..."
    "$BREW" install ffmpeg yt-dlp node || echo "  NOTE  Homebrew reported a problem; see the tool check below."
  fi
fi
missing=""
for t in ffmpeg yt-dlp node; do
  p=""
  for d in /opt/homebrew/bin /usr/local/bin /opt/local/bin /usr/bin; do [ -x "$d/$t" ] && p="$d/$t" && break; done
  if [ -n "$p" ]; then echo "  OK    $t  ($p)"; else echo "  NOTE  $t is missing (brew install $t)"; missing="$missing $t"; fi
done

echo
echo "====================================================================="
echo " SIPHON IS INSTALLED."
echo "====================================================================="
echo " Next:"
echo "  1. Quit After Effects / Premiere Pro completely (Cmd+Q), if they are open."
echo "  2. Start After Effects or Premiere Pro again."
echo "  3. In the top menu choose  Window > Extensions > Siphon."
[ -n "$missing" ] && echo "  Some tools are missing:$missing. Run the command again with --deps, or: brew install$missing"
echo " Panel data and logs live in: $DATA"
echo
