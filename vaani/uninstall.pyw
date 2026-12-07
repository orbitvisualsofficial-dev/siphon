"""Vaani uninstaller (opened from Settings > Apps > Installed apps > Vaani > Uninstall).

Removes the Start menu / Desktop shortcuts, the Installed-apps entry and Vaani's own settings and logs.
It then asks whether to delete the program folder too (that includes the 1.5 GB speech model).
Your videos and subtitle files are never touched.
"""
import os
import shutil
import subprocess
import sys
import winreg

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from app.version import APP_NAME, WINDOW_TITLE  # noqa: E402
import winshell  # noqa: E402

START_MENU = os.path.join(os.environ["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs")
DESKTOP = os.path.join(os.environ["USERPROFILE"], "Desktop")
DATA = os.path.join(os.environ.get("LOCALAPPDATA", ""), APP_NAME)
KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\%s" % APP_NAME


def main():
    if winshell.find_windows(WINDOW_TITLE):
        winshell.message_box("Please close the %s window first, then run the uninstaller again." % APP_NAME, error=False)
        return
    if not winshell.message_box("Remove %s from this PC?\n\nThis removes the Start menu entry and the entry in Installed apps. "
                                "Your videos and subtitle files are not touched." % APP_NAME, yes_no=True):
        return
    for lnk in (os.path.join(START_MENU, APP_NAME + ".lnk"), os.path.join(DESKTOP, APP_NAME + ".lnk")):
        if os.path.exists(lnk):
            os.remove(lnk)
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, KEY)
    except OSError:
        pass
    if DATA and os.path.isdir(DATA):
        shutil.rmtree(DATA, ignore_errors=True)

    delete_files = winshell.message_box("Also delete the program folder?\n\n%s\n\nIt contains the speech model (about 1.5 GB) and the "
                                        "Python environment. Choose No to keep it, so you can install %s again later." % (BASE, APP_NAME),
                                        yes_no=True)
    if delete_files:
        # wait a moment so this process (which lives in that folder) can exit, then remove the folder
        subprocess.Popen(["cmd", "/c", 'ping -n 4 127.0.0.1 >nul & rmdir /s /q "%s"' % BASE],
                         creationflags=0x08000000 | 0x00000008, close_fds=True)
    winshell.message_box("%s was removed." % APP_NAME, error=False)


if __name__ == "__main__":
    main()
