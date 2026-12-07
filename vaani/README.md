# Vaani (Local Transcriber)

Vaani turns a video or audio file into captions on your own PC. Drop a file in, it transcribes with Whisper large-v3-turbo on your GPU, you can fix any line, and you download SRT / VTT / TXT / JSON. Nothing leaves your PC. No Docker, no internet needed.

## Setup (from this folder, PowerShell)
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# download the faster-whisper large-v3-turbo model (~1.5 GB) into models\large-v3-turbo
.\.venv\Scripts\python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('deepdml/faster-whisper-large-v3-turbo-ct2', local_dir='models/large-v3-turbo')"
.\.venv\Scripts\python.exe install.py
```
An NVIDIA GPU is recommended; it falls back to CPU automatically.

## Open it
Press the Windows key, type **Vaani**, press Enter. It opens in its own window with its own icon. Right-click it in Start (or on the taskbar while it is open) and choose **Pin to taskbar** / **Pin to Start**.
Closing the window stops the engine and frees the GPU.

Fallback: double-click `start.bat` (opens http://127.0.0.1:8765 in your normal browser; close the black window to stop).

## Install / uninstall
- Install (per user, no admin): `.\.venv\Scripts\python.exe install.py` (add `--desktop` for a Desktop shortcut). Adds the Start menu entry and the entry in Settings > Apps > Installed apps.
- Uninstall: Settings > Apps > Installed apps > Vaani > Uninstall. It asks before deleting the program folder (the model is about 1.5 GB). Your videos and subtitle files are never touched.

## Where things are
- `vaani.pyw` launcher (no console), `install.py` / `uninstall.pyw`, `winshell.py` taskbar helpers, `assets\` icon.
- `app\main.py` server (FastAPI), `app\engine.py` Whisper + GPU/CPU fallback, `app\subtitles.py` caption/SRT code, `app\audio.py` ffmpeg, `app\static\index.html` the page, `app\version.py` name and version.
- `models\large-v3-turbo` the model (not in the repo, see Setup). Set `TRANSCRIBER_MODEL_DIR` to use another folder.
- `tmp\` temporary uploads (deleted after each job). `tests\` pytest tests.
- Use a Python 3.12 virtual environment in `.venv` (see Setup).
- Vaani's own logs and window profile: `%LOCALAPPDATA%\Vaani` (`logs\launcher.log`, `logs\server.log`).

## Commands (PowerShell, from this folder)
- Tests: `.\.venv\Scripts\python.exe -m pytest tests -q`
- Server by hand: `.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8765`

## Notes
- The first transcription after opening loads the model (a few seconds).
- If the GPU is busy (a game) or fails, the job restarts on CPU automatically and the page says so.
- If Vaani says port 8765 is in use, another copy is running (for example `start.bat`); close it and try again.

## Closing
Click **Quit Vaani** (top right of the page) to stop the engine, free the GPU memory and close the window. Closing the window with the X does the same when it is the last Vaani window. If anything ever stays running, stop every process whose command line contains pp.main:app, aani.pyw or Vaani\browser-profile.

