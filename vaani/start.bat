@echo off
rem Local Transcriber launcher: starts the server on 127.0.0.1:8765 and opens the browser.
cd /d "%~dp0"
title Local Transcriber
if not exist ".venv\Scripts\python.exe" (
  echo The Python environment .venv was not found in %cd%
  pause
  exit /b 1
)
start "" cmd /c "timeout /t 4 /nobreak >nul & start http://127.0.0.1:8765"
echo Local Transcriber is starting at http://127.0.0.1:8765  (close this window to stop it)
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8765
echo.
echo The server stopped. If you see an error above, the port 8765 may already be in use.
pause
