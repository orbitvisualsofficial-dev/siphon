"""Generates the Vaani app icon (assets/vaani.ico + assets/icon.png). Pure Python, no extra packages.

Run:  .venv\\Scripts\\python.exe tools\\make_icon.py
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets")
SIZES = [16, 24, 32, 48, 64, 128, 256]

C1, C2 = (79, 124, 255), (162, 77, 255)           # gradient: blue -> violet
BARS = [(0.20, 0.20), (0.35, 0.44), (0.50, 0.66), (0.65, 0.38), (0.80, 0.20)]  # (x centre, height)
BAR_W = 0.095


def _rounded_rect(x, y, r=0.23):
    dx, dy = abs(x - 0.5) - (0.5 - r), abs(y - 0.5) - (0.5 - r)
    return math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - r <= 0


def _in_bar(x, y):
    for cx, h in BARS:
        r = BAR_W / 2
        top, bot = 0.5 - h / 2 + r, 0.5 + h / 2 - r
        py = min(max(y, top), bot)
        if math.hypot(x - cx, y - py) <= r:
            return True
    return False


def render(size):
    ss = 4 if size <= 64 else 3
    px = bytearray()
    for j in range(size):
        for i in range(size):
            a = w = 0
            for sj in range(ss):
                for si in range(ss):
                    x, y = (i + (si + 0.5) / ss) / size, (j + (sj + 0.5) / ss) / size
                    if _rounded_rect(x, y):
                        a += 1
                        if _in_bar(x, y):
                            w += 1
            if a == 0:
                px += b"\x00\x00\x00\x00"
                continue
            t = ((i + 0.5) + (j + 0.5)) / (2 * size)
            base = [C1[k] + (C2[k] - C1[k]) * t for k in range(3)]
            wf = w / a                                   # white share of the covered samples
            rgb = [round(base[k] * (1 - wf) + 255 * wf) for k in range(3)]
            px += bytes(rgb) + bytes([round(255 * a / (ss * ss))])
    return bytes(px)


def png(size, rgba):
    raw = b"".join(b"\x00" + rgba[r * size * 4:(r + 1) * size * 4] for r in range(size))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    os.makedirs(OUT, exist_ok=True)
    images = [(s, png(s, render(s))) for s in SIZES]
    with open(os.path.join(OUT, "icon.png"), "wb") as f:
        f.write(images[-1][1])
    head = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries, blobs = b"", b""
    for s, data in images:
        entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(data), offset + len(blobs))
        blobs += data
    with open(os.path.join(OUT, "vaani.ico"), "wb") as f:
        f.write(head + entries + blobs)
    print("wrote", os.path.join(OUT, "vaani.ico"), "and icon.png")


if __name__ == "__main__":
    main()
