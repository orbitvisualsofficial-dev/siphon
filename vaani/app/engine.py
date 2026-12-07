"""Transcription engine: loads Whisper large-v3-turbo once, transcribes a file, reports progress.

Events sent to the `emit(kind, data)` callback:
  status    -> "preparing" | "loading_model" | "transcribing"
  info      -> {language, language_probability, duration, device, compute_type}
  segment   -> {id, start, end, text, words:[{start, end, word}]}
  progress  -> 0.0 .. 1.0
  restart   -> {reason, device}   (GPU failed, the job restarts on CPU; clear segments shown so far)
  done      -> {segments, seconds}
"""
import gc
import os
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional

from app.cuda_setup import setup_cuda_dlls

setup_cuda_dlls()  # must run before ctranslate2 / faster_whisper are imported

from app.audio import SAMPLE_RATE, load_audio  # noqa: E402

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_DIR = os.environ.get("TRANSCRIBER_MODEL_DIR", os.path.join(BASE_DIR, "models", "large-v3-turbo"))
DEFAULT_PROMPT = "Haan bhai, aaj hum video editing seekhenge. Sabse pehle effect lagayenge, phir preview dekhenge, toh chalo shuru karte hain."
_CUDA_HINTS = ("cuda", "cublas", "cudnn", "out of memory", "cudaerror")


class Cancelled(Exception):
    """Raised when the user cancels a job."""


@dataclass
class Options:
    language: Optional[str] = None      # None = auto-detect, "hi", "en", ...
    task: str = "transcribe"            # or "translate" (to English)
    initial_prompt: Optional[str] = DEFAULT_PROMPT  # empty string / None = no prompt
    vad_filter: bool = True
    beam_size: int = 5


def _load_model(device, compute_type):
    from faster_whisper import WhisperModel
    if not os.path.exists(os.path.join(MODEL_DIR, "model.bin")):
        raise FileNotFoundError("Model not found at %s (model.bin missing)." % MODEL_DIR)
    return WhisperModel(MODEL_DIR, device=device, compute_type=compute_type)


class ModelManager:
    """Loads the model lazily, once. Tries the GPU first, falls back to CPU and remembers that."""

    def __init__(self):
        self._lock = threading.Lock()
        self.model = None
        self.device = None
        self.compute_type = None
        self.status = "not_loaded"   # not_loaded | loading | loaded | error
        self.cpu_only = False
        self.fallback_reason = None
        self.error = None

    def get(self):
        with self._lock:
            if self.model is not None:
                return self.model
            self.status = "loading"
            plans = [("cpu", "int8")] if self.cpu_only else [("cuda", "int8_float16"), ("cpu", "int8")]
            last = None
            for device, compute_type in plans:
                try:
                    self.model = _load_model(device, compute_type)
                except FileNotFoundError:
                    self.status = "error"
                    raise
                except Exception as e:  # noqa: BLE001
                    last = e
                    continue
                self.device, self.compute_type = device, compute_type
                if device == "cpu" and not self.cpu_only:
                    self.cpu_only = True
                    self.fallback_reason = "GPU could not be used: %s" % last
                self.status, self.error = "loaded", None
                return self.model
            self.status, self.error = "error", str(last)
            raise RuntimeError("Could not load the model: %s" % last)

    def switch_to_cpu(self, reason):
        with self._lock:
            self.model = None
            self.cpu_only = True
            self.fallback_reason = reason
            self.status = "not_loaded"
        gc.collect()

    def state(self):
        return {"status": self.status, "device": self.device, "compute_type": self.compute_type,
                "cpu_only": self.cpu_only, "fallback_reason": self.fallback_reason,
                "error": self.error, "model_dir": MODEL_DIR}


manager = ModelManager()


def _is_cuda_error(e):
    msg = str(e).lower()
    return any(h in msg for h in _CUDA_HINTS)


def _seg_to_dict(i, seg):
    words = [{"start": round(float(w.start), 3), "end": round(float(w.end), 3), "word": w.word}
             for w in (getattr(seg, "words", None) or [])]
    return {"id": i, "start": round(float(seg.start), 3), "end": round(float(seg.end), 3),
            "text": seg.text.strip(), "words": words}


def _safe_remove(path):
    try:
        os.remove(path)
    except OSError:
        pass


def _run(audio, duration, opts, emit, cancel, t0):
    segments_out = []
    for attempt in range(2):
        if cancel is not None and cancel.is_set():
            raise Cancelled()
        if manager.model is None:
            emit("status", "loading_model")
        model = manager.get()
        emit("status", "transcribing")
        try:
            gen, info = model.transcribe(
                audio, beam_size=opts.beam_size, language=opts.language or None, task=opts.task,
                initial_prompt=opts.initial_prompt or None, vad_filter=opts.vad_filter, word_timestamps=True)
            emit("info", {"language": info.language, "language_probability": round(float(info.language_probability), 3),
                          "duration": round(duration, 2), "device": manager.device, "compute_type": manager.compute_type})
            for i, seg in enumerate(gen):
                if cancel is not None and cancel.is_set():
                    raise Cancelled()
                d = _seg_to_dict(i, seg)
                segments_out.append(d)
                emit("segment", d)
                emit("progress", min(1.0, float(seg.end) / duration))
            emit("progress", 1.0)
            emit("done", {"segments": len(segments_out), "seconds": round(time.time() - t0, 1)})
            return segments_out
        except Cancelled:
            raise
        except Exception as e:  # noqa: BLE001
            if attempt == 0 and manager.device == "cuda" and _is_cuda_error(e):
                manager.switch_to_cpu(str(e))
                segments_out = []
                emit("restart", {"reason": "GPU failed (%s). Restarting on CPU, this will be slower." % e, "device": "cpu"})
                continue
            raise
    raise RuntimeError("Transcription failed.")


def transcribe_file(path, opts, emit, cancel=None, delete_input=False):
    """Transcribe any audio/video file. Returns the list of segment dicts."""
    t0 = time.time()
    try:
        emit("status", "preparing")
        audio = load_audio(path)
        duration = len(audio) / SAMPLE_RATE
        if duration < 0.1:
            raise ValueError("No audio found in this file.")
        return _run(audio, duration, opts, emit, cancel, t0)
    finally:
        if delete_input:
            _safe_remove(path)