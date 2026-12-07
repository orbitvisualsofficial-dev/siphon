"""Vaani launcher. Run with pythonw.exe (no console window).

1. starts the local server (unless one is already running) with output going to a log file
2. opens Vaani in its own app-style window (Edge/Brave/Chrome --app mode, separate profile)
3. gives that window the Vaani taskbar identity so pinning and icon grouping work
4. when the last Vaani window is closed, stops the server (frees the GPU memory)
"""
import os
import socket
import subprocess
import sys
import time
import urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from app.version import APP_NAME, AUMID, WINDOW_TITLE  # noqa: E402
import winshell  # noqa: E402

HOST, PORT = "127.0.0.1", 8765
URL = "http://%s:%d" % (HOST, PORT)
DATA = os.path.join(os.environ.get("LOCALAPPDATA", BASE), APP_NAME)
LOG_DIR = os.path.join(DATA, "logs")
PROFILE = os.path.join(DATA, "browser-profile")
PY = os.path.join(BASE, ".venv", "Scripts", "python.exe")
NO_WINDOW = 0x08000000


def log(msg):
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        with open(os.path.join(LOG_DIR, "launcher.log"), "a", encoding="utf-8") as f:
            f.write("%s  %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg))
    except OSError:
        pass


def server_up():
    try:
        with urllib.request.urlopen(URL + "/api/health", timeout=1.5) as r:
            return r.status == 200
    except Exception:  # noqa: BLE001
        return False


def port_busy():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex((HOST, PORT)) == 0


def find_browser():
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    local = os.environ.get("LOCALAPPDATA", "")
    for p in (pf86 + r"\Microsoft\Edge\Application\msedge.exe", pf + r"\Microsoft\Edge\Application\msedge.exe",
              pf + r"\BraveSoftware\Brave-Browser\Application\brave.exe",
              local + r"\BraveSoftware\Brave-Browser\Application\brave.exe",
              pf + r"\Google\Chrome\Application\chrome.exe", pf86 + r"\Google\Chrome\Application\chrome.exe",
              local + r"\Google\Chrome\Application\chrome.exe"):
        if p and os.path.exists(p):
            return p
    return None


def start_server():
    os.makedirs(LOG_DIR, exist_ok=True)
    path = os.path.join(LOG_DIR, "server.log")
    if os.path.exists(path) and os.path.getsize(path) > 1024 * 1024:
        os.remove(path)
    out = open(path, "ab")
    proc = subprocess.Popen([PY, "-m", "uvicorn", "app.main:app", "--host", HOST, "--port", str(PORT),
                             "--log-level", "warning"], cwd=BASE, stdout=out, stderr=out, creationflags=NO_WINDOW)
    for _ in range(120):                         # up to 60 s
        if server_up():
            return proc
        if proc.poll() is not None:
            break
        time.sleep(0.5)
    kill_tree(proc)
    return None


def kill_tree(proc):
    """The venv python.exe is a small launcher that starts the real one: end the whole tree."""
    try:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
    except Exception:  # noqa: BLE001
        proc.kill()


def tag_windows(tagged):
    """Give every Vaani window the taskbar identity (once per window)."""
    for hwnd in winshell.find_windows(WINDOW_TITLE):
        if hwnd not in tagged:
            try:
                winshell.set_window_appid(hwnd, AUMID)
                tagged.add(hwnd)
                log("window %s tagged with %s" % (hwnd, AUMID))
            except Exception as e:  # noqa: BLE001
                log("could not tag window %s: %s" % (hwnd, e))
                tagged.add(hwnd)


def main():
    owner = False
    server = None
    if not server_up():
        if port_busy():
            winshell.message_box("Port %d is used by another program, so %s cannot start.\n\nClose that program and try again." % (PORT, APP_NAME))
            return
        server = start_server()
        if server is None:
            winshell.message_box("%s could not start its engine.\n\nDetails are in:\n%s" % (APP_NAME, os.path.join(LOG_DIR, "server.log")))
            return
        owner = True
        log("server started (pid %s)" % server.pid)

    browser = find_browser()
    if not browser:
        winshell.message_box("No Edge, Brave or Chrome was found, so the %s window cannot open.\n\nOpen %s in any browser instead." % (APP_NAME, URL))
        if owner:
            kill_tree(server)
        return
    os.makedirs(PROFILE, exist_ok=True)
    proc = subprocess.Popen([browser, "--app=" + URL, "--user-data-dir=" + PROFILE, "--window-size=1180,940",
                             "--no-first-run", "--no-default-browser-check"])
    log("window opened with %s" % os.path.basename(browser))

    tagged, gone, started = set(), 0, time.time()
    while True:
        tag_windows(tagged)
        if not owner and time.time() - started > 30:      # a second launch only needs to tag its window
            return
        if owner and server.poll() is not None:           # engine stopped (Quit button): close the window too
            log("server stopped (exit code %s), closing the window" % server.returncode)
            winshell.close_windows(WINDOW_TITLE)
            if server.returncode not in (0, None):
                winshell.message_box("%s's engine stopped unexpectedly.\n\nDetails are in:\n%s" % (APP_NAME, os.path.join(LOG_DIR, "server.log")))
            time.sleep(1)
            break
        alive = proc.poll() is None
        gone = 0 if (alive or winshell.find_windows(WINDOW_TITLE)) else gone + 1
        if gone >= 4:
            break
        time.sleep(1)

    if owner:
        kill_tree(server)
        log("window closed, server stopped")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        log("launcher crashed: %r" % e)
        try:
            winshell.message_box("%s hit an unexpected error:\n%s" % (APP_NAME, e))
        except Exception:  # noqa: BLE001
            pass
