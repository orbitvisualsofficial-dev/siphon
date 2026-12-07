"""Small Windows helpers using only ctypes: taskbar identity (AppUserModelID) and window lookup.

Why: Vaani runs in a browser app window. Giving that window and the Start-menu shortcut the same
AppUserModelID makes Windows treat them as one app: one taskbar icon, pinning works, the icon is Vaani's.
"""
import ctypes
from ctypes import wintypes as wt

_IID_PROPERTY_STORE = "{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}"
_PKEY_APPUSERMODEL_ID = ("{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}", 5)
_VT_LPWSTR = 31
GPS_READWRITE = 0x2


class GUID(ctypes.Structure):
    _fields_ = [("Data1", ctypes.c_ulong), ("Data2", ctypes.c_ushort),
                ("Data3", ctypes.c_ushort), ("Data4", ctypes.c_ubyte * 8)]

    def __init__(self, text=None):
        super().__init__()
        if text:
            ctypes.oledll.ole32.CLSIDFromString(ctypes.c_wchar_p(text), ctypes.byref(self))


class PROPERTYKEY(ctypes.Structure):
    _fields_ = [("fmtid", GUID), ("pid", wt.DWORD)]


class PROPVARIANT(ctypes.Structure):
    _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort),
                ("r3", ctypes.c_ushort), ("p", ctypes.c_void_p), ("p2", ctypes.c_void_p)]


def _vcall(obj, index, restype, argtypes, *args):
    """Call method number `index` of a COM object (obj is the interface pointer as an int)."""
    vtbl = ctypes.cast(ctypes.cast(obj, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    return ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)(vtbl[index])(obj, *args)


def _key():
    return PROPERTYKEY(GUID(_PKEY_APPUSERMODEL_ID[0]), _PKEY_APPUSERMODEL_ID[1])


def _store_set_appid(store, appid):
    key, pv = _key(), PROPVARIANT()
    text = ctypes.c_void_p()
    ctypes.OleDLL("shlwapi").SHStrDupW(ctypes.c_wchar_p(appid), ctypes.byref(text))   # CoTaskMem copy of the string
    pv.vt, pv.p = _VT_LPWSTR, text.value                                              # VT_LPWSTR; PropVariantClear frees it
    try:
        _vcall(store, 6, ctypes.HRESULT, [ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT)],
               ctypes.byref(key), ctypes.byref(pv))                       # IPropertyStore::SetValue
        _vcall(store, 7, ctypes.HRESULT, [])                              # Commit
    finally:
        ctypes.oledll.ole32.PropVariantClear(ctypes.byref(pv))


def _store_get_appid(store):
    key, pv = _key(), PROPVARIANT()
    _vcall(store, 5, ctypes.HRESULT, [ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT)],
           ctypes.byref(key), ctypes.byref(pv))                           # GetValue
    try:
        return ctypes.wstring_at(pv.p) if pv.vt == _VT_LPWSTR and pv.p else None
    finally:
        ctypes.oledll.ole32.PropVariantClear(ctypes.byref(pv))


def _release(store):
    _vcall(store, 2, ctypes.c_ulong, [])


def _init_com():
    ctypes.windll.ole32.CoInitialize(None)     # needed once per thread; "already initialised" is fine


def _window_store(hwnd):
    _init_com()
    ppv, iid = ctypes.c_void_p(), GUID(_IID_PROPERTY_STORE)
    fn = ctypes.OleDLL("shell32").SHGetPropertyStoreForWindow
    fn.argtypes = [wt.HWND, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
    fn(hwnd, ctypes.byref(iid), ctypes.byref(ppv))
    return ppv.value


def set_window_appid(hwnd, appid):
    store = _window_store(hwnd)
    try:
        _store_set_appid(store, appid)
    finally:
        _release(store)


def get_window_appid(hwnd):
    store = _window_store(hwnd)
    try:
        return _store_get_appid(store)
    finally:
        _release(store)


def _file_store(path, flags):
    _init_com()
    ppv, iid = ctypes.c_void_p(), GUID(_IID_PROPERTY_STORE)
    fn = ctypes.OleDLL("shell32").SHGetPropertyStoreFromParsingName
    fn.argtypes = [ctypes.c_wchar_p, ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
    fn(path, None, flags, ctypes.byref(iid), ctypes.byref(ppv))
    return ppv.value


def set_file_appid(path, appid):
    """Stamp a .lnk shortcut with an AppUserModelID."""
    store = _file_store(path, GPS_READWRITE)
    try:
        _store_set_appid(store, appid)
    finally:
        _release(store)


def get_file_appid(path):
    store = _file_store(path, 0)
    try:
        return _store_get_appid(store)
    finally:
        _release(store)


def find_windows(title):
    """Visible top-level windows whose title is exactly `title`. Returns a list of hwnd values."""
    user32, found = ctypes.windll.user32, []
    proc_type = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

    def callback(hwnd, _lparam):
        if user32.IsWindowVisible(hwnd):
            n = user32.GetWindowTextLengthW(hwnd)
            if n:
                buf = ctypes.create_unicode_buffer(n + 1)
                user32.GetWindowTextW(hwnd, buf, n + 1)
                if buf.value == title:
                    found.append(hwnd)
        return True

    user32.EnumWindows(proc_type(callback), 0)
    return found


def message_box(text, title="Vaani", yes_no=False, error=True):
    """Native message box. Returns True for OK/Yes."""
    flags = 0x24 if yes_no else (0x10 if error else 0x40)   # YESNO+question | error icon | info icon
    return ctypes.windll.user32.MessageBoxW(0, text, title, flags) in (1, 6)


def close_windows(title):
    """Ask every visible window with this exact title to close (same as clicking its X)."""
    for hwnd in find_windows(title):
        ctypes.windll.user32.PostMessageW(hwnd, 0x0010, 0, 0)   # WM_CLOSE