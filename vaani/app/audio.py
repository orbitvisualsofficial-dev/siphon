"""Audio helpers: find ffmpeg and decode any media file to 16 kHz mono float32 (what Whisper wants)."""
import glob, os, shutil, subprocess
import numpy as np

SAMPLE_RATE = 16000
_WINGET_GLOB = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg*", "**", "bin", "ffmpeg.exe")


def find_ffmpeg():
    p = shutil.which("ffmpeg")
    if p:
        return p
    hits = glob.glob(_WINGET_GLOB, recursive=True)
    if hits:
        return hits[0]
    raise FileNotFoundError("ffmpeg not found. Install it with: winget install Gyan.FFmpeg")


def find_ffprobe():
    ff = find_ffmpeg()
    probe = os.path.join(os.path.dirname(ff), "ffprobe.exe")
    return probe if os.path.exists(probe) else None


def load_audio(path):
    """Decode any audio/video file to a float32 numpy array at 16 kHz mono."""
    cmd = [find_ffmpeg(), "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"]
    proc = subprocess.run(cmd, capture_output=True)
    if proc.returncode != 0 or not proc.stdout:
        lines = [ln.strip() for ln in proc.stderr.decode("utf-8", "ignore").splitlines() if ln.strip()]
        detail = lines[-1] if lines else "no audio found"
        detail = detail.replace(path, "the file")
        raise RuntimeError("Could not read audio from this file. It may not be a video or audio file, or it may be damaged or "
                           "have no sound. (%s)" % detail[:200])
    return np.frombuffer(proc.stdout, dtype=np.float32)
