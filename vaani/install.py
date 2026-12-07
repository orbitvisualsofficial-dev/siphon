"""Registers Vaani with Windows for the current user (no admin needed):
  - Start menu entry (so it shows in All apps, search, and can be pinned to Start / taskbar)
  - entry in Settings > Apps > Installed apps, with an uninstaller

Run:  .venv\\Scripts\\python.exe install.py [--desktop]
Safe to run again (it just refreshes everything).
"""
import datetime
import os
import subprocess
import sys
import winreg

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from app.version import APP_NAME, AUMID, PUBLISHER, TAGLINE, VERSION  # noqa: E402
import winshell  # noqa: E402

PYW = os.path.join(BASE, ".venv", "Scripts", "pythonw.exe")
ICON = os.path.join(BASE, "assets", "vaani.ico")
LAUNCHER = os.path.join(BASE, "vaani.pyw")
UNINSTALLER = os.path.join(BASE, "uninstall.pyw")
START_MENU = os.path.join(os.environ["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs")
DESKTOP = os.path.join(os.environ["USERPROFILE"], "Desktop")
KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\%s" % APP_NAME


def make_shortcut(path):
    ps = ("$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%s');"
          "$s.TargetPath='%s';$s.Arguments='\"%s\"';$s.WorkingDirectory='%s';"
          "$s.IconLocation='%s,0';$s.Description='%s';$s.Save()") % (path, PYW, LAUNCHER, BASE, ICON, TAGLINE)
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True, capture_output=True)
    winshell.set_file_appid(path, AUMID)                      # same taskbar identity as the running window
    print("shortcut:", path, "| taskbar id:", winshell.get_file_appid(path))


def folder_size_kb():
    total = 0
    for root, _dirs, files in os.walk(BASE):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total // 1024


def register_uninstall():
    values = {"DisplayName": APP_NAME, "DisplayVersion": VERSION, "Publisher": PUBLISHER,
              "DisplayIcon": ICON, "InstallLocation": BASE, "Comments": TAGLINE,
              "UninstallString": '"%s" "%s"' % (PYW, UNINSTALLER),
              "InstallDate": datetime.date.today().strftime("%Y%m%d")}
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, KEY) as k:
        for name, val in values.items():
            winreg.SetValueEx(k, name, 0, winreg.REG_SZ, val)
        for name, val in (("NoModify", 1), ("NoRepair", 1), ("EstimatedSize", folder_size_kb())):
            winreg.SetValueEx(k, name, 0, winreg.REG_DWORD, val)
    print("registered in Installed apps:", KEY)


def main():
    for path in (PYW, LAUNCHER, ICON, UNINSTALLER):
        if not os.path.exists(path):
            sys.exit("Missing file: " + path)
    make_shortcut(os.path.join(START_MENU, APP_NAME + ".lnk"))
    if "--desktop" in sys.argv:
        make_shortcut(os.path.join(DESKTOP, APP_NAME + ".lnk"))
    register_uninstall()
    print("Done. Look for '%s' in the Start menu (All apps)." % APP_NAME)


if __name__ == "__main__":
    main()
