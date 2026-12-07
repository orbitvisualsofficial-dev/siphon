import os, sys
import pytest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import subtitles as st


def seg(words, start=0.0, step=0.4, text=None):
    ws, t = [], start
    for w in words:
        ws.append({"start": round(t, 3), "end": round(t + step, 3), "word": " " + w})
        t += step
    return {"start": start, "end": round(t, 3), "text": text if text is not None else " ".join(words), "words": ws}


def test_time_formatting():
    assert st.format_srt_time(0) == "00:00:00,000"
    assert st.format_srt_time(1.5) == "00:00:01,500"
    assert st.format_srt_time(3661.007) == "01:01:01,007"
    assert st.format_srt_time(59.9996) == "00:01:00,000"   # rounds up without breaking the clock
    assert st.format_srt_time(0.9996) == "00:00:01,000"
    assert st.format_srt_time(-3) == "00:00:00,000"
    assert st.format_vtt_time(1.5) == "00:00:01.500"


def test_short_segment_is_one_caption():
    caps = st.build_captions([seg(["hello", "there", "friend"])])
    assert len(caps) == 1 and caps[0]["text"] == "hello there friend" and caps[0]["lines"] == ["hello there friend"]


def test_long_text_wraps_to_two_lines_max_42():
    words = ("this is a fairly long caption sentence made of many small words").split()
    caps = st.build_captions([seg(words, step=0.2)])
    assert len(caps) == 1
    assert len(caps[0]["lines"]) == 2 and all(len(l) <= 42 for l in caps[0]["lines"])


def test_splits_into_several_captions_over_limit():
    words = ["word%02d" % i for i in range(40)]
    caps = st.build_captions([seg(words, step=0.1)])
    assert len(caps) > 1
    assert all(len(c["text"]) <= 84 for c in caps)
    assert " ".join(c["text"] for c in caps) == " ".join(words)   # no text lost


def test_max_duration_split():
    words = ["a%d" % i for i in range(30)]
    caps = st.build_captions([seg(words, step=0.5)], max_duration=6.0)
    assert len(caps) >= 3
    assert all(c["end"] - c["start"] <= 6.0 + 1e-6 for c in caps)


def test_empty_text_skipped():
    caps = st.build_captions([{"start": 0, "end": 2, "text": "   ", "words": []}, seg(["hi"], start=3)])
    assert len(caps) == 1 and caps[0]["text"] == "hi"


def test_no_overlap_and_positive_duration():
    a = seg(["first", "one", "here"], start=0.0, step=1.0)
    b = seg(["second", "one"], start=1.5, step=1.0)     # starts before a ends
    caps = st.build_captions([a, b])
    for x, y in zip(caps, caps[1:]):
        assert x["end"] <= y["start"] + 1e-9
    assert all(c["end"] > c["start"] for c in caps)


def test_min_duration_extended_when_room():
    caps = st.build_captions([seg(["ok"], start=1.0, step=0.1), seg(["later"], start=5.0)], min_duration=0.3)
    assert caps[0]["end"] - caps[0]["start"] >= 0.3 - 1e-9


def test_edited_text_is_used_and_timed_inside_segment():
    s = seg(["hello", "world"], start=2.0, step=1.0, text="hello brave new world")
    caps = st.build_captions([s])
    assert caps[0]["text"] == "hello brave new world"
    assert caps[0]["start"] >= 2.0 - 1e-9 and caps[0]["end"] <= 4.0 + 1e-9


def test_hindi_text_kept():
    words = ["\u0928\u092e\u0938\u094d\u0924\u0947", "\u0926\u094b\u0938\u094d\u0924\u094b\u0902."]
    caps = st.build_captions([seg(words)])
    assert caps[0]["text"] == " ".join(words)
    assert "\u0928\u092e\u0938\u094d\u0924\u0947" in st.to_srt(caps)


def test_srt_exact_format():
    caps = st.build_captions([seg(["hello", "world"], start=0.0, step=0.5), seg(["bye"], start=2.0, step=0.5)])
    assert st.to_srt(caps) == "1\n00:00:00,000 --> 00:00:01,000\nhello world\n\n2\n00:00:02,000 --> 00:00:02,500\nbye\n"


def test_vtt_txt_json():
    s = [seg(["hello", "world"]), seg(["bye"], start=2.0)]
    caps = st.build_captions(s)
    assert st.to_vtt(caps).startswith("WEBVTT\n\n00:00:00.000 --> ")
    assert st.to_txt(s) == "hello world\nbye\n"
    assert '"text": "hello world"' in st.to_json(s)


def test_empty_input():
    assert st.build_captions([]) == [] and st.to_srt([]) == ""

def test_words_per_line_one_line_captions():
    caps = st.build_captions([seg(["one", "two", "three", "four", "five", "six", "seven"], step=0.3)], max_words=3, max_lines=1)
    assert [c["text"] for c in caps] == ["one two three", "four five six", "seven"]
    assert all(len(c["lines"]) == 1 for c in caps)


def test_words_per_line_two_lines_balanced():
    caps = st.build_captions([seg(["a", "b", "c", "d", "e"], step=0.3)], max_words=3, max_lines=2)
    assert len(caps) == 1 and caps[0]["lines"] == ["a b c", "d e"]


def test_words_per_line_off_by_default():
    caps = st.build_captions([seg(list("abcdefgh"), step=0.3)])
    assert len(caps) == 1 and caps[0]["lines"] == ["a b c d e f g h"]


def test_words_per_line_never_exceeded_and_no_words_lost():
    words = ["w%d" % i for i in range(23)]
    caps = st.build_captions([seg(words, step=0.2)], max_words=4, max_lines=2)
    assert " ".join(c["text"] for c in caps) == " ".join(words)
    assert all(len(l.split()) <= 4 for c in caps for l in c["lines"]) and all(len(c["lines"]) <= 2 for c in caps)


def test_small_gaps_are_closed():
    a = seg(["hello", "there"], start=0.0, step=0.5)    # ends 1.0
    b = seg(["next", "one"], start=1.4, step=0.5)       # gap 0.4
    caps = st.build_captions([a, b])
    assert caps[0]["end"] == caps[1]["start"] == 1.4


def test_big_gaps_are_kept():
    a = seg(["hello", "there"], start=0.0, step=0.5)    # ends 1.0
    b = seg(["next", "one"], start=3.0, step=0.5)       # gap 2.0
    caps = st.build_captions([a, b])
    assert caps[0]["end"] == 1.0 and caps[1]["start"] == 3.0


def test_gap_threshold_adjustable_and_can_be_off():
    a = seg(["hello"], start=0.0, step=1.0)
    b = seg(["bye"], start=1.5, step=1.0)               # gap 0.5
    assert st.build_captions([a, b], close_gaps_under=0.4)[0]["end"] == 1.0
    assert st.build_captions([a, b], close_gaps_under=0.6)[0]["end"] == 1.5
    assert st.build_captions([a, b], close_gaps_under=0)[0]["end"] == 1.0


def test_srt_no_tiny_gaps_but_pause_kept():
    segs = [seg(["one", "two"], start=0.0, step=0.5), seg(["three"], start=1.2, step=0.5), seg(["after", "pause"], start=5.0, step=0.5)]
    srt = st.to_srt(st.build_captions(segs))
    assert "00:00:00,000 --> 00:00:01,200" in srt
    assert "00:00:01,200 --> 00:00:01,700" in srt
    assert "00:00:05,000 --> 00:00:06,000" in srt

def capcut_frames(srt_text, fps):
    """Simulate CapCut's SRT import: start and duration are each rounded DOWN to whole frames (checked against a real project)."""
    import re
    def ms(t):
        return ((int(t[:2]) * 60 + int(t[3:5])) * 60 + int(t[6:8])) * 1000 + int(t[9:])
    out = []
    for a, b in re.findall(r"(\d\d:\d\d:\d\d,\d{3}) --> (\d\d:\d\d:\d\d,\d{3})", srt_text):
        s, e = ms(a), ms(b)
        sf = s * fps // 1000
        out.append((sf, sf + (e - s) * fps // 1000))
    return out


def irregular_segment(n=40, start=0.0):
    ws, t = [], start
    for i in range(n):
        d = 0.21 + (i * 7 % 5) * 0.037
        ws.append({"start": round(t, 3), "end": round(t + d, 3), "word": " w%d" % i})
        t += d
    return {"start": start, "end": round(t, 3), "text": " ".join("w%d" % i for i in range(n)), "words": ws}


def test_without_frame_alignment_capcut_model_shows_gaps():
    caps = st.build_captions([irregular_segment()], max_words=2, max_lines=1)
    fr = capcut_frames(st.to_srt(caps), 30)
    gaps = [fr[i + 1][0] - fr[i][1] for i in range(len(fr) - 1)]
    assert sum(g > 0 for g in gaps) >= 3          # the bug: 1-frame holes between contiguous captions


@pytest.mark.parametrize("fps", [24, 25, 30, 50, 60])
def test_frame_alignment_makes_capcut_contiguous(fps):
    caps = st.build_captions([irregular_segment(60)], max_words=2, max_lines=1, fps=fps)
    fr = capcut_frames(st.to_srt(caps), fps)
    assert len(fr) > 20
    assert all(fr[i + 1][0] - fr[i][1] == 0 for i in range(len(fr) - 1))
    assert all(e - s >= 1 for s, e in fr)


def test_frame_alignment_keeps_pauses_and_moves_less_than_a_frame():
    segs = [irregular_segment(8), irregular_segment(8, start=12.0)]
    plain = st.build_captions(segs, max_words=3, max_lines=1)
    aligned = st.build_captions(segs, max_words=3, max_lines=1, fps=30)
    assert len(plain) == len(aligned)
    assert all(abs(a["start"] - p["start"]) <= 0.0501 for a, p in zip(aligned, plain))
    fr = capcut_frames(st.to_srt(aligned), 30)
    assert max(fr[i + 1][0] - fr[i][1] for i in range(len(fr) - 1)) > 60      # the real pause survives


def test_fps_zero_leaves_times_untouched():
    segs = [irregular_segment(12)]
    assert st.build_captions(segs, max_words=2, max_lines=1) == st.build_captions(segs, max_words=2, max_lines=1, fps=0)

@pytest.mark.parametrize("fps", [24, 25, 30, 50, 60])
def test_frame_alignment_never_overlaps_and_lands_on_whole_frames(fps):
    import re
    caps = st.build_captions([irregular_segment(60)], max_words=2, max_lines=1, fps=fps)
    def ms(x):
        return ((int(x[:2]) * 60 + int(x[3:5])) * 60 + int(x[6:8])) * 1000 + int(x[9:])
    times = [(ms(a), ms(b)) for a, b in re.findall(r"(\d\d:\d\d:\d\d,\d{3}) --> (\d\d:\d\d:\d\d,\d{3})", st.to_srt(caps))]
    assert len(times) > 20
    assert all(times[i][1] <= times[i + 1][0] for i in range(len(times) - 1))      # no overlap: CapCut keeps ONE track
    assert all(s * fps % 1000 == 0 and e * fps % 1000 == 0 for s, e in times)      # exact whole frames


def test_awkward_frame_rates_are_left_alone():
    caps = st.build_captions([irregular_segment(12)], max_words=2, max_lines=1)
    assert st.build_captions([irregular_segment(12)], max_words=2, max_lines=1, fps=23.976) == caps