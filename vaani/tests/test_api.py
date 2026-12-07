import os, sys, threading, time
import pytest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from fastapi.testclient import TestClient
from app import engine, main

HOLD, GATE = threading.Event(), threading.Event()
STATE = {"fail": False, "restart": False, "calls": []}
SEGS = [{"id": 0, "start": 0.0, "end": 1.5, "text": "hello world", "words": [{"start": 0.0, "end": 0.7, "word": " hello"}, {"start": 0.7, "end": 1.5, "word": " world"}]},
        {"id": 1, "start": 2.0, "end": 3.0, "text": "second line", "words": []}]


def fake_transcribe(path, opts, emit, cancel=None, delete_input=False):
    STATE["calls"].append(opts)
    try:
        emit("status", "preparing")
        if HOLD.is_set():
            while not GATE.wait(0.02):
                if cancel is not None and cancel.is_set():
                    raise engine.Cancelled()
        if STATE["fail"]:
            raise RuntimeError("Could not read audio from this file: boom")
        emit("status", "transcribing")
        emit("info", {"language": "en", "language_probability": 0.9, "duration": 3.0, "device": "cuda", "compute_type": "int8_float16"})
        emit("segment", SEGS[0])
        if STATE["restart"]:
            emit("restart", {"reason": "GPU failed", "device": "cpu"})
            emit("segment", SEGS[0])
        emit("segment", SEGS[1])
        emit("progress", 1.0)
        emit("done", {"segments": 2, "seconds": 0.1})
        return SEGS
    finally:
        if delete_input:
            engine._safe_remove(path)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(engine, "transcribe_file", fake_transcribe)
    HOLD.clear(); GATE.clear()
    STATE.update(fail=False, restart=False, calls=[])
    main.JOBS.clear(); main.ORDER.clear()
    return TestClient(main.app, base_url="http://127.0.0.1:8765")


def submit(c, name="my video.mp4", data=b"data", **form):
    return c.post("/api/jobs", files={"file": (name, data, "video/mp4")}, data=form)


def wait_for(c, jid, states, timeout=5):
    end = time.time() + timeout
    d = {}
    while time.time() < end:
        d = c.get("/api/jobs/" + jid).json()
        if d["state"] in states:
            return d
        time.sleep(0.02)
    raise AssertionError("timeout, last state %s" % d.get("state"))


def test_health(client):
    d = client.get("/api/health").json()
    assert {"engine", "model_exists", "ffmpeg", "gpu_free_mb", "default_prompt"} <= set(d)


def test_index_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "Local Transcriber" in r.text


def test_full_flow_and_export(client):
    r = submit(client)
    assert r.status_code == 200
    jid = r.json()["id"]
    d = wait_for(client, jid, ("done",))
    assert d["total"] == 2 and len(d["segments"]) == 2 and d["progress"] == 1.0
    assert d["info"]["device"] == "cuda"
    srt = client.post("/api/jobs/%s/export?format=srt" % jid, json={})
    assert srt.status_code == 200 and srt.headers["content-type"].startswith("application/x-subrip")
    assert "hello world" in srt.text and "00:00:00,000 --> " in srt.text
    assert 'filename="my video.srt"' in srt.headers["content-disposition"]
    for fmt in ("vtt", "txt", "json"):
        assert client.post("/api/jobs/%s/export?format=%s" % (jid, fmt), json={}).status_code == 200
    assert not [f for f in os.listdir(main.UPLOAD_DIR) if f.startswith(jid)]   # upload deleted


def test_export_uses_edited_text(client):
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    edited = [{"start": 0.0, "end": 2.0, "text": "my fixed line", "words": SEGS[0]["words"]}]
    r = client.post("/api/jobs/%s/export?format=srt" % jid, json={"segments": edited})
    assert "my fixed line" in r.text and "hello world" not in r.text


def test_options_reach_engine(client):
    jid = submit(client, language="hi", task="translate", initial_prompt="", vad_filter="false", beam_size="3").json()["id"]
    wait_for(client, jid, ("done",))
    o = STATE["calls"][-1]
    assert (o.language, o.task, o.initial_prompt, o.vad_filter, o.beam_size) == ("hi", "translate", None, False, 3)
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    o = STATE["calls"][-1]
    assert o.language is None and o.initial_prompt == engine.DEFAULT_PROMPT


def test_empty_file_and_bad_options(client):
    assert submit(client, data=b"").status_code == 400
    assert submit(client, language="../x").status_code == 400
    assert submit(client, task="dance").status_code == 400
    assert submit(client, beam_size="99").status_code == 400


def test_error_state(client):
    STATE["fail"] = True
    jid = submit(client).json()["id"]
    d = wait_for(client, jid, ("error",))
    assert "boom" in d["error"]


def test_restart_resets_epoch(client):
    STATE["restart"] = True
    jid = submit(client).json()["id"]
    d = wait_for(client, jid, ("done",))
    assert d["epoch"] == 1 and d["total"] == 2
    again = client.get("/api/jobs/%s?since=2&epoch=0" % jid).json()
    assert again["reset"] is True and len(again["segments"]) == 2
    nxt = client.get("/api/jobs/%s?since=2&epoch=1" % jid).json()
    assert nxt["reset"] is False and nxt["segments"] == []


def test_cancel_queued_and_running(client):
    HOLD.set()
    a = submit(client, name="a.mp4").json()["id"]
    wait_for(client, a, ("preparing",))
    b = submit(client, name="b.mp4").json()["id"]
    d = client.get("/api/jobs/" + b).json()
    assert d["state"] == "queued" and d["queue_position"] >= 1
    assert client.post("/api/jobs/%s/cancel" % b).json()["state"] == "cancelled"
    client.post("/api/jobs/%s/cancel" % a)
    assert wait_for(client, a, ("cancelled",))["state"] == "cancelled"
    assert client.get("/api/jobs/" + b).json()["state"] == "cancelled"


def test_unknown_job_and_bad_format(client):
    assert client.get("/api/jobs/nope").status_code == 404
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    assert client.post("/api/jobs/%s/export?format=doc" % jid, json={}).status_code == 400
    assert client.post("/api/jobs/%s/export?format=srt" % jid, json={"segments": [{"x": 1}]}).status_code == 400
    assert client.post("/api/jobs/%s/export?format=srt" % jid, json={"max_chars": 5}).status_code == 422


def test_foreign_host_and_origin_blocked(client):
    assert client.get("/api/health", headers={"host": "evil.com"}).status_code == 403
    assert client.get("/api/health", headers={"origin": "http://evil.com"}).status_code == 403
    assert client.get("/api/health", headers={"origin": "http://localhost:8765"}).status_code == 200



def test_branding_and_version(client):
    d = client.get("/api/health").json()
    assert d["app"]["name"] == "Vaani" and d["app"]["version"]
    r = client.get("/icon.png")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content[:4] == b"\x89PNG"
    assert client.get("/favicon.ico").status_code == 200
    assert "Vaani" in client.get("/").text


def test_export_words_per_line_and_gap_options(client):
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    url = "/api/jobs/%s/export?format=srt" % jid
    default = client.post(url, json={"fps": 0}).text                       # gap 0.5 s is closed by default
    assert "00:00:00,000 --> 00:00:02,000" in default
    keep = client.post(url, json={"close_gaps_under": 0, "fps": 0}).text     # 0 = keep every gap
    assert "00:00:00,000 --> 00:00:01,500" in keep
    one = client.post(url, json={"max_words": 1, "max_lines": 1}).text
    assert one.count(" --> ") == 4                                  # hello / world / second / line
    vtt = client.post("/api/jobs/%s/export?format=vtt" % jid, json={"max_words": 1, "max_lines": 1}).text
    assert vtt.count(" --> ") == 4


def test_export_new_option_limits(client):
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    url = "/api/jobs/%s/export?format=srt" % jid
    assert client.post(url, json={"max_words": 99}).status_code == 422
    assert client.post(url, json={"max_words": -1}).status_code == 422
    assert client.post(url, json={"close_gaps_under": -0.5}).status_code == 422
    assert client.post(url, json={"close_gaps_under": 99}).status_code == 422

def test_export_default_is_frame_aligned_for_capcut(client):
    jid = submit(client).json()["id"]
    wait_for(client, jid, ("done",))
    url = "/api/jobs/%s/export?format=srt" % jid
    srt = client.post(url, json={}).text                      # default fps 30
    assert "00:00:00,000 --> 00:00:02,000" in srt             # touching captions stay touching, on the 100 ms grid
    assert all(int(x[-3:]) % 100 == 0 for x in __import__("re").findall(r"\d\d:\d\d:\d\d,\d{3}", srt))
    assert client.post(url, json={"fps": -1}).status_code == 422
    assert client.post(url, json={"fps": 500}).status_code == 422

def test_quit_stops_the_server(client, monkeypatch):
    called = []
    monkeypatch.setattr(main.os, "_exit", lambda code: called.append(code))
    r = client.post("/api/quit")
    assert r.status_code == 200 and r.json() == {"ok": True}
    end = time.time() + 3
    while not called and time.time() < end:
        time.sleep(0.05)
    assert called == [0]


def test_quit_refuses_other_websites(client, monkeypatch):
    called = []
    monkeypatch.setattr(main.os, "_exit", lambda code: called.append(code))
    assert client.post("/api/quit", headers={"origin": "http://evil.com"}).status_code == 403
    assert client.post("/api/quit", headers={"host": "evil.com"}).status_code == 403
    time.sleep(0.8)
    assert called == []


def test_page_has_quit_button(client):
    page = client.get("/").text
    assert 'id="quit"' in page and "/api/quit" in page