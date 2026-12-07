"""Local Transcriber API: FastAPI app, one worker thread, polling (no websockets).

Run:  .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8765
"""
import json
import os
import queue
import re
import subprocess
import threading
import time
import uuid
from contextlib import asynccontextmanager
from typing import List, Optional
from urllib.parse import quote, urlparse

import anyio.from_thread
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from app import engine, subtitles
from app.version import APP_NAME, VERSION

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "app", "static")
UPLOAD_DIR = os.path.join(BASE_DIR, "tmp")
os.makedirs(UPLOAD_DIR, exist_ok=True)

HOST, PORT = "127.0.0.1", 8765
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
MAX_UPLOAD_BYTES = 20 * 1024 ** 3          # 20 GB, streamed to disk
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
ACTIVE = ("preparing", "loading_model", "transcribing")
FINISHED = ("done", "error", "cancelled")
LANG_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")

@asynccontextmanager
async def lifespan(_app):
    """On start-up remove upload files left behind by a crash (only our own job-id files)."""
    for name in os.listdir(UPLOAD_DIR):
        if re.match(r"^[0-9a-f]{12}(\.\w{1,8})?$", name):
            engine._safe_remove(os.path.join(UPLOAD_DIR, name))
    yield


app = FastAPI(title="Local Transcriber", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

JOBS = {}                  # job id -> job dict (in memory only)
ORDER = []                 # job ids in submit order
LOCK = threading.RLock()
QUEUE = queue.Queue()      # job ids waiting for the single worker
_worker_started = False


def _host_ok(value):
    h = (value or "").strip().lower()
    if h.startswith("["):
        name = h[1:h.find("]")] if "]" in h else h
    else:
        name = h.rsplit(":", 1)[0] if h.count(":") == 1 else h
    return name in LOCAL_HOSTS


@app.middleware("http")
async def local_only(request: Request, call_next):
    """Block other hosts (DNS rebinding) and other websites (cross-origin requests)."""
    origin = request.headers.get("origin")
    if not _host_ok(request.headers.get("host")) or (origin and (urlparse(origin).hostname or "") not in LOCAL_HOSTS):
        return JSONResponse({"detail": "Forbidden: this tool only answers on localhost."}, status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


_GPU = {"t": 0.0, "v": None}


def gpu_free_mb():
    if time.time() - _GPU["t"] < 5:
        return _GPU["v"]
    value = None
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=4,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if out.returncode == 0:
            value = int(out.stdout.strip().splitlines()[0])
    except Exception:  # noqa: BLE001
        value = None
    _GPU.update(t=time.time(), v=value)
    return value


@app.post("/api/quit")
def quit_app():
    """Quit button: stop the whole server (this frees the GPU memory). The launcher then closes the window."""
    def _bye():
        time.sleep(0.5)                       # let this response reach the page first
        for job in list(JOBS.values()):       # remove any upload still on disk
            p = job.get("path") if isinstance(job, dict) else getattr(job, "path", None)
            if isinstance(p, str):
                engine._safe_remove(p)
        os._exit(0)
    threading.Thread(target=_bye, daemon=True).start()
    return {"ok": True}

@app.get("/api/health")
def health():
    ffmpeg_ok = False
    try:
        from app.audio import find_ffmpeg
        ffmpeg_ok = bool(find_ffmpeg())
    except Exception:  # noqa: BLE001
        ffmpeg_ok = False
    return {"app": {"name": APP_NAME, "version": VERSION},
            "engine": engine.manager.state(),
            "model_exists": os.path.exists(os.path.join(engine.MODEL_DIR, "model.bin")),
            "ffmpeg": ffmpeg_ok, "gpu_free_mb": gpu_free_mb(),
            "default_prompt": engine.DEFAULT_PROMPT}


@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"), media_type="text/html")


@app.get("/icon.png")
def icon_png():
    return FileResponse(os.path.join(ASSETS_DIR, "icon.png"), media_type="image/png")


@app.get("/favicon.ico")
def favicon():
    return FileResponse(os.path.join(ASSETS_DIR, "vaani.ico"), media_type="image/x-icon")


# ---------------------------------------------------------------- worker

def _make_emit(job):
    def emit(kind, data):
        with LOCK:
            if kind == "status":
                if data in ACTIVE and job["state"] in ACTIVE:
                    job["state"] = data
            elif kind == "info":
                job["info"] = data
            elif kind == "segment":
                job["segments"].append(data)
            elif kind == "progress":
                job["progress"] = float(data)
            elif kind == "restart":
                job["epoch"] += 1
                job["segments"] = []
                job["progress"] = 0.0
                job["message"] = data.get("reason", "Restarting on CPU.")
    return emit


def _run_job(job):
    outcome, error = "done", None
    try:
        engine.transcribe_file(job["path"], job["opts"], _make_emit(job), cancel=job["cancel"], delete_input=True)
    except engine.Cancelled:
        outcome = "cancelled"
    except Exception as e:  # noqa: BLE001
        outcome, error = "error", (str(e) or e.__class__.__name__)
    engine._safe_remove(job["path"])          # belt and braces: the upload never stays on disk
    with LOCK:
        job["state"], job["error"], job["finished"] = outcome, error, time.time()
        if outcome == "done":
            job["progress"] = 1.0
            job["message"] = job["message"] if job["epoch"] else ""


def _worker():
    while True:
        jid = QUEUE.get()
        job = JOBS.get(jid)
        if job is None:
            continue
        with LOCK:
            if job["state"] != "queued":      # cancelled while waiting
                continue
            job["state"], job["started"] = "preparing", time.time()
        _run_job(job)


def _ensure_worker():
    global _worker_started
    with LOCK:
        if not _worker_started:
            threading.Thread(target=_worker, name="transcribe-worker", daemon=True).start()
            _worker_started = True


def _prune():
    """Keep memory small: forget the oldest finished jobs."""
    with LOCK:
        while len(ORDER) > 30:
            old = next((j for j in ORDER if JOBS.get(j, {}).get("state") in FINISHED or j not in JOBS), None)
            if old is None:
                break
            ORDER.remove(old)
            JOBS.pop(old, None)


def _bool(value, default=True):
    if value is None:
        return default
    return str(value).strip().lower() not in ("false", "0", "off", "no", "")


def _safe_name(filename):
    name = os.path.basename((filename or "audio").replace("\\", "/")).strip() or "audio"
    return name[:150]


# ---------------------------------------------------------------- jobs API

@app.post("/api/jobs")
def create_job(request: Request, file: UploadFile = File(...), language: str = Form("auto"),
               task: str = Form("transcribe"), initial_prompt: Optional[str] = Form(None),
               vad_filter: str = Form("true"), beam_size: int = Form(5)):
    lang = (language or "auto").strip()
    lang = None if lang.lower() == "auto" else lang
    if lang is not None and not LANG_RE.match(lang):
        raise HTTPException(400, "Unknown language code.")
    if task not in ("transcribe", "translate"):
        raise HTTPException(400, "Task must be transcribe or translate.")
    if not 1 <= beam_size <= 10:
        raise HTTPException(400, "Beam size must be between 1 and 10.")
    # FastAPI reports an empty form field as "missing", so check the parsed form: a field that was
    # sent but empty means "no hint"; a field that was not sent at all means "use the default hint".
    form = anyio.from_thread.run(request.form)
    if "initial_prompt" not in form:
        prompt = engine.DEFAULT_PROMPT
    else:
        prompt = (initial_prompt or "").strip()[:1000] or None
    opts = engine.Options(language=lang, task=task, initial_prompt=prompt,
                          vad_filter=_bool(vad_filter), beam_size=beam_size)

    jid = uuid.uuid4().hex[:12]
    ext = re.sub(r"[^A-Za-z0-9]", "", os.path.splitext(file.filename or "")[1])[:8].lower()
    path = os.path.join(UPLOAD_DIR, jid + ("." + ext if ext else ""))
    size = 0
    try:
        with open(path, "wb") as out:           # streamed in 1 MB pieces, never held in RAM
            while True:
                chunk = file.file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "File is too large (limit 20 GB).")
                out.write(chunk)
    except HTTPException:
        engine._safe_remove(path)
        raise
    except OSError as e:
        engine._safe_remove(path)
        raise HTTPException(500, "Could not save the upload: %s" % e)
    if size == 0:
        engine._safe_remove(path)
        raise HTTPException(400, "The file is empty.")

    job = {"id": jid, "name": _safe_name(file.filename), "path": path, "opts": opts, "state": "queued",
           "progress": 0.0, "segments": [], "epoch": 0, "info": None, "error": None, "message": "",
           "created": time.time(), "started": None, "finished": None, "cancel": threading.Event()}
    with LOCK:
        JOBS[jid] = job
        ORDER.append(jid)
    _prune()
    _ensure_worker()
    QUEUE.put(jid)
    return {"id": jid}


def _get_job(jid):
    job = JOBS.get(jid)
    if job is None:
        raise HTTPException(404, "Job not found (the server may have been restarted).")
    return job


def _queue_position(job):
    if job["state"] != "queued":
        return 0
    with LOCK:
        ahead = 0
        for other_id in ORDER:
            if other_id == job["id"]:
                break
            other = JOBS.get(other_id)
            if other is not None and other["state"] not in FINISHED:
                ahead += 1
    return max(1, ahead)


@app.get("/api/jobs/{jid}")
def job_status(jid: str, since: int = 0, epoch: Optional[int] = None):
    job = _get_job(jid)
    with LOCK:
        reset = epoch is not None and epoch != job["epoch"]
        start = 0 if reset else max(0, since)
        end = job["finished"] or time.time()
        return {"id": jid, "name": job["name"], "state": job["state"], "progress": job["progress"],
                "segments": job["segments"][start:], "total": len(job["segments"]), "epoch": job["epoch"],
                "reset": reset, "info": job["info"], "error": job["error"], "message": job["message"],
                "elapsed": (end - job["started"]) if job["started"] else None,
                "queue_position": _queue_position(job)}


@app.post("/api/jobs/{jid}/cancel")
def cancel_job(jid: str):
    job = _get_job(jid)
    with LOCK:
        if job["state"] == "queued":
            job["cancel"].set()
            job["state"], job["finished"] = "cancelled", time.time()
            engine._safe_remove(job["path"])
        elif job["state"] in ACTIVE:
            job["cancel"].set()
            job["message"] = "Cancelling..."
        return {"id": jid, "state": job["state"]}


# ---------------------------------------------------------------- export

class ExportBody(BaseModel):
    segments: Optional[List[dict]] = None
    max_chars: int = Field(42, ge=10, le=100)
    max_lines: int = Field(2, ge=1, le=3)
    max_duration: float = Field(6.0, ge=1.0, le=15.0)
    max_words: int = Field(0, ge=0, le=20)                 # words per line, 0 = automatic (by characters)
    close_gaps_under: float = Field(1.0, ge=0.0, le=10.0)  # gaps shorter than this (seconds) are closed, 0 = keep all
    fps: float = Field(30.0, ge=0.0, le=120.0)             # editor project frame rate (CapCut 30); 0 = do not align to frames


FORMATS = {"srt": ("application/x-subrip; charset=utf-8", "srt"),
           "vtt": ("text/vtt; charset=utf-8", "vtt"),
           "txt": ("text/plain; charset=utf-8", "txt"),
           "json": ("application/json; charset=utf-8", "json")}


def _clean_segments(raw):
    out = []
    for s in raw:
        try:
            start, end, text = float(s["start"]), float(s["end"]), s["text"]
        except (KeyError, TypeError, ValueError):
            raise HTTPException(400, "Each segment needs start, end and text.")
        if not isinstance(text, str) or start < 0 or end < start:
            raise HTTPException(400, "Each segment needs start, end and text.")
        seg = {"id": len(out), "start": start, "end": end, "text": text}
        words = s.get("words")
        seg["words"] = words if isinstance(words, list) else []
        out.append(seg)
    return out


def _download_name(job, ext):
    stem = os.path.splitext(job["name"])[0]
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", stem).strip(" .") or "transcript"
    return stem + "." + ext


@app.post("/api/jobs/{jid}/export")
def export_job(jid: str, format: str = "srt", body: Optional[ExportBody] = None):
    job = _get_job(jid)
    if format not in FORMATS:
        raise HTTPException(400, "Format must be srt, vtt, txt or json.")
    body = body or ExportBody()
    with LOCK:
        segments = _clean_segments(body.segments) if body.segments is not None else list(job["segments"])
    if not segments:
        raise HTTPException(400, "There is nothing to export yet.")
    if format in ("srt", "vtt"):
        captions = subtitles.build_captions(segments, max_chars=body.max_chars, max_lines=body.max_lines,
                                            max_duration=body.max_duration,
                                            max_words=body.max_words,
                                            close_gaps_under=body.close_gaps_under,
                                            fps=body.fps)
        text = subtitles.to_srt(captions) if format == "srt" else subtitles.to_vtt(captions)
    elif format == "txt":
        text = subtitles.to_txt(segments)
    else:
        text = subtitles.to_json(segments)
    if not isinstance(text, str):
        text = json.dumps(text, ensure_ascii=False, indent=2)
    media_type, ext = FORMATS[format]
    name = _download_name(job, ext)
    ascii_name = name.encode("ascii", "replace").decode("ascii").replace("?", "_")
    disposition = 'attachment; filename="%s"; filename*=UTF-8\'\'%s' % (ascii_name, quote(name))
    return Response(text.encode("utf-8"), media_type=media_type, headers={"Content-Disposition": disposition})


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=HOST, port=PORT)
