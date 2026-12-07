import os, sys, threading
from types import SimpleNamespace as NS
import numpy as np
import pytest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import engine


def fake_seg(i):
    return NS(start=float(i), end=float(i) + 0.9, text=" seg %d " % i, words=[NS(start=float(i), end=float(i) + 0.9, word=" seg")])


class FakeModel:
    def __init__(self, device):
        self.device = device

    def transcribe(self, audio, **kw):
        info = NS(language="en", language_probability=0.99, duration=10.0)
        def gen():
            yield fake_seg(0)
            if self.device == "cuda":
                raise RuntimeError("CUDA failed with error out of memory")
            yield fake_seg(1)
            yield fake_seg(2)
        return gen(), info


@pytest.fixture
def fake_env(monkeypatch):
    monkeypatch.setattr(engine, "manager", engine.ModelManager())
    monkeypatch.setattr(engine, "_load_model", lambda device, compute: FakeModel(device))
    monkeypatch.setattr(engine, "load_audio", lambda p: np.zeros(engine.SAMPLE_RATE * 10, dtype=np.float32))


def test_gpu_failure_falls_back_to_cpu(fake_env):
    events = []
    segs = engine.transcribe_file("x.wav", engine.Options(), lambda k, d: events.append((k, d)))
    kinds = [k for k, _ in events]
    assert "restart" in kinds and kinds[-1] == "done"
    assert len(segs) == 3 and engine.manager.device == "cpu" and engine.manager.cpu_only
    after_restart = kinds[kinds.index("restart"):]
    assert after_restart.count("segment") == 3          # UI clears and gets all 3 again


def test_cancel_stops_job(fake_env):
    cancel = threading.Event()
    def emit(k, d):
        if k == "segment":
            cancel.set()
    with pytest.raises(engine.Cancelled):
        engine.transcribe_file("x.wav", engine.Options(), emit, cancel=cancel)


def test_delete_input_even_on_error(fake_env, tmp_path, monkeypatch):
    f = tmp_path / "up.bin"; f.write_bytes(b"x")
    monkeypatch.setattr(engine, "load_audio", lambda p: (_ for _ in ()).throw(RuntimeError("bad file")))
    with pytest.raises(RuntimeError):
        engine.transcribe_file(str(f), engine.Options(), lambda k, d: None, delete_input=True)
    assert not f.exists()


def test_missing_model_gives_clear_error(monkeypatch):
    monkeypatch.setattr(engine, "manager", engine.ModelManager())
    monkeypatch.setattr(engine, "MODEL_DIR", r"C:\nope\none")
    with pytest.raises(FileNotFoundError):
        engine.manager.get()