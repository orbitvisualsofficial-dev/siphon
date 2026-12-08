# Siphon

A CEP panel for Windows and macOS, for **Adobe After Effects** and **Adobe Premiere Pro** that puts a download manager, motion tools, text animation, captions and a layer/effect launcher in one dockable panel.

> Screenshots are coming; see [`screenshots/`](screenshots/).

## Features

### Download tab
Search YouTube, Pinterest or images, or paste a link. Preview the video, set In/Out points on a zoomable timeline (full keyboard control: J/K/L, frame step, 0-9 jump, I/O), choose MP4 or WAV and quality up to 2160p, and download with yt-dlp. Finished files are auto-imported into the project and optionally added to the timeline/comp. Includes a download queue, cookies support for age-gated content and H.264 re-encode option.

### Tools tab (always-open, resizable cards)
- **Graph editor** - bezier easing editor with live preview, curve text input, and saved/favourite curves; works in AE and Premiere.
- **Align / Anchor** - align to the comp or to the selection, anchor point placement.
- **Bounce** - bounce / damped motion with Damping control (wall mode for bouncing off edges).
- **Carousel** - lay selected layers out in Column, Row, Circle, **Ring 3D** or **Sphere 3D**, with Radius, Scale and Offset controls; layers stay upright.
- **Proximity** - proximity-based scale/effects between layers.
- **Motion** - quick motion presets.
- **Layer wheel** - a radial menu (hold a shortcut) to create Null, Adjustment, Solid, Shape, Text, Camera layers.
- **FX console** - type-to-search launcher that ranks and applies effects (hold/press shortcut, type, Enter).

### Text tab
17 text animation presets: Soft Rise, Bloom, Focus Pull, Line Lift, Pop In, Word Spring, Spring Rise, Cascade, Drizzle, Settle, Tighten, Glint, Twirl In, Slant Slide, Flare, Type On, Mist. Each animates by word, line or character with adjustable duration, stagger, ease, blur, scale and drift.

### Captions tab
Transcribe audio/video with the bundled Vaani engine (local Whisper, nothing leaves your PC), edit words and lines, choose from caption style presets (Clean, Bold Pop, Boxed, Minimal and more) with saved custom styles, place captions on the timeline/comp, or export **SRT**.

### Assets, Sounds and Fonts
A saved-assets library (images, video, audio, `.aep`, `.mogrt`, `.ffx`) with tags, search and one-click import, plus a Sounds section for browsing and auditioning a folder of sound effects, and a font picker.

### More tools
Comp and precomp helpers, text decompose (to words), silence cutter (ffmpeg), comp saver with thumbnails, and a vertical-video mode.

### Grid tab
Build grid transitions from layers/clips.

### Image search
Image search inside the panel (Bing / DuckDuckGo by default; optional **Serper** or **SerpApi** keys for Google Images) including search-by-image / similar images.

### Settings and Shortcuts
Settings: download folder, quality, H.264 re-encode, auto-import, appearance themes (accent, colours) and the **Shortcuts** page where every action can be bound to a key combo or a mouse side button.

## Requirements
- Windows 10/11 or macOS 11+, After Effects and/or Premiere Pro (CEP 6+; tested on recent CC versions)
- [ffmpeg](https://ffmpeg.org/) on PATH. yt-dlp is downloaded and kept up to date by the panel itself (a copy is stored in the Siphon data folder); a yt-dlp already on PATH is used as a fallback.
- Optional, for the Captions tab: the bundled **Vaani** local transcriber in [`vaani/`](vaani/) (Whisper large-v3-turbo, Python 3.12, NVIDIA GPU recommended). Setup: [vaani/README.md](vaani/README.md). Siphon starts it automatically on `127.0.0.1:8765`; the folder is configurable in the Captions Advanced view (default `%USERPROFILE%\LocalTranscriber`, so copy or point it to the `vaani` folder).

## Install
Short version. **Windows:** open PowerShell (any folder, no Administrator needed) and run `irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 | iex`. **Mac:** open Terminal and run `curl -fsSL https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-mac.sh | bash -s -- --deps`. Then fully restart the Adobe app and open **Window > Extensions > Siphon**. Step-by-step guide, update, uninstall and troubleshooting: **[INSTALL.md](INSTALL.md)**.

## Shortcut helper (hotkeys and mouse side buttons)
`helper/` contains a small PowerShell/C# helper (`siphon-keys.ps1`, `overlay.cs`) started by the panel to power the layer wheel, FX console and global hotkeys. It uses the standard `RegisterHotKey` API (no keyboard hook; Windows only), only registers keys while After Effects or Premiere is in front, supports mouse side buttons (`XButton1` / `XButton2`) by polling their state, makes no network calls and writes no files. Disable it in **Settings > General > Siphon shortcut helper**. Details and protocol: [helper/README.txt](helper/README.txt).

## Data and privacy
Settings, caption styles and optional image-search API keys are stored in `%APPDATA%\Siphon\` (Windows) or `~/Library/Application Support/Siphon/` (macOS), never in this repo. Keys are sent only to their own API host.

## Disclaimer
Only download content you own or have permission to use, and respect each platform's terms.

## Contributing
Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
MIT - see [LICENSE](LICENSE).

