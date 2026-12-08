# Contributing to Siphon

Thanks for helping. Siphon is a plain HTML/JS/ExtendScript CEP panel with no build step.

## Setup
1. Install the panel as described in [INSTALL.md](INSTALL.md).
2. For quick iteration, symlink or copy your working tree to the CEP extensions folder as `com.siphon.panel` and reload the panel.
3. Debug with Chrome DevTools on `http://localhost:8088` (After Effects) or `8089` (Premiere); see INSTALL.md.

## Layout
- `index.html`, `css/`, `js/` — panel UI and logic. `js/platform.js` holds all OS differences.
- `jsx/` — ExtendScript that runs inside After Effects / Premiere.
- `helper/` — Windows shortcut helper. `vaani/` — optional local transcriber.

## Guidelines
- Keep Windows behaviour unchanged when adding macOS code; put OS logic in `js/platform.js`.
- Never commit secrets, cookies, API keys or personal paths. User data lives outside the repo (`%APPDATA%\Siphon`, `~/Library/Application Support/Siphon`).
- Do not add dev-only logging integrations.
- Syntax-check changed JS (`node --check file.js`) and test in the real host app.
- Open an issue first for large changes. Use focused pull requests with a short description and how you tested.
