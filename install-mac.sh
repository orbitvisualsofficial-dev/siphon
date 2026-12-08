#!/bin/bash
# Siphon for macOS: installs the CEP panel for After Effects / Premiere Pro.
# Usage:  ./install-mac.sh            install or update
#         ./install-mac.sh --deps     also install ffmpeg + yt-dlp + node with Homebrew
#         ./install-mac.sh --uninstall
# The panel is unsigned, so this also turns on CEP PlayerDebugMode (needed for any unsigned panel).
set -e

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.siphon.panel"
DATA="$HOME/Library/Application Support/Siphon"

if [ "$(uname)" != "Darwin" ]; then echo "This installer is for macOS."; exit 1; fi

if [ "$1" = "--uninstall" ]; then
  rm -rf "$DEST"
  echo "Removed $DEST (your data in $DATA was kept)."
  exit 0
fi

if [ ! -f "$SRC/index.html" ] || [ ! -d "$SRC/CSXS" ]; then
  echo "Run this script from the Siphon repo folder (index.html and CSXS/ must be next to it)."; exit 1
fi

echo "==> Copying panel to: $DEST"
mkdir -p "$DEST"
rsync -a --delete \
  --exclude '.git' --exclude '.github' --exclude 'vaani' --exclude 'screenshots' --exclude 'helper' \
  --exclude 'scripts' --exclude '_backup*' --exclude '*.md' --exclude 'install-mac.sh' --exclude '.DS_Store' \
  "$SRC/" "$DEST/"

echo "==> Enabling unsigned CEP panels (PlayerDebugMode) for CSXS 6 to 12"
for v in 6 7 8 9 10 11 12; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done
killall cfprefsd 2>/dev/null || true   # make sure the new prefs are read

if [ "$1" = "--deps" ]; then
  if ! command -v brew >/dev/null 2>&1; then
    echo "Homebrew is missing. Install it from https://brew.sh then re-run with --deps."; exit 1
  fi
  echo "==> Installing ffmpeg, yt-dlp, node with Homebrew"
  brew install ffmpeg yt-dlp node || true
fi

mkdir -p "$DATA"

echo
echo "==> Tool check (Siphon also looks in /opt/homebrew/bin and /usr/local/bin)"
for t in ffmpeg yt-dlp node; do
  p=""
  for d in /opt/homebrew/bin /usr/local/bin /opt/local/bin /usr/bin; do [ -x "$d/$t" ] && p="$d/$t" && break; done
  if [ -n "$p" ]; then echo "  OK       $t  ($p)"; else echo "  MISSING  $t  (brew install $t, or re-run with --deps)"; fi
done

if command -v node >/dev/null 2>&1; then
  bad=0
  for f in "$DEST"/js/*.js; do node --check "$f" 2>/dev/null || { echo "  SYNTAX ERROR in $f"; bad=1; }; done
  [ $bad -eq 0 ] && echo "  OK       all panel scripts parse"
fi

echo
echo "Installed. NEXT STEPS:"
echo "  1. Quit After Effects / Premiere Pro completely (Cmd+Q) and start it again."
echo "  2. Open the panel: Window > Extensions > Siphon (After Effects) or Window > Extensions > Siphon (Premiere Pro)."
echo "  3. If the Extensions menu has no Siphon: re-run this script, restart the app, and check README-MAC.md > Troubleshooting."
echo "Panel data and logs live in: $DATA"
