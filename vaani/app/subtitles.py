"""Subtitle formats: turn Whisper segments into SRT / VTT / TXT / JSON captions."""
import json
import re

SENTENCE_END = re.compile(r"[.!?\u0964\u2026]$")   # . ! ? danda ...


def _ms(seconds):
    return max(0, int(round(float(seconds) * 1000)))


def _fmt(seconds, sep):
    h, rem = divmod(_ms(seconds), 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return "%02d:%02d:%02d%s%03d" % (h, m, s, sep, ms)


def format_srt_time(seconds):
    return _fmt(seconds, ",")


def format_vtt_time(seconds):
    return _fmt(seconds, ".")


def _norm(text):
    return re.sub(r"\s+", " ", text or "").strip()


def _segment_words(seg):
    """Words with timings. Uses Whisper's word timestamps if the text was not edited, else spreads the edited text over the segment time."""
    text = _norm(seg.get("text", ""))
    if not text:
        return []
    toks = [(float(w["start"]), float(w["end"]), w["word"].strip()) for w in (seg.get("words") or []) if w.get("word", "").strip()]
    if toks and re.sub(r"\s", "", "".join(t[2] for t in toks)) == re.sub(r"\s", "", text):
        return toks
    parts = text.split(" ")
    start, end = float(seg["start"]), float(seg["end"])
    dur = max(end - start, 0.0)
    total = sum(len(p) for p in parts) or 1
    out, pos = [], start
    for p in parts:
        d = dur * len(p) / total
        out.append((pos, pos + d, p))
        pos += d
    return out


def wrap_text(text, max_chars):
    """Split text into lines of at most max_chars (balanced when it needs two lines)."""
    if len(text) <= max_chars:
        return [text]
    words = text.split(" ")
    lines, cur = [], ""
    for w in words:
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars:
            cur += " " + w
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    if len(lines) == 2:
        best = None
        for i in range(1, len(words)):
            a, b = " ".join(words[:i]), " ".join(words[i:])
            if len(a) <= max_chars and len(b) <= max_chars:
                score = abs(len(a) - len(b))
                if best is None or score < best[0]:
                    best = (score, [a, b])
        if best:
            lines = best[1]
    return lines


def wrap_words(words, max_words, max_lines):
    """Split words into lines of at most max_words words, sizes balanced (5 words at 3 per line -> 3 + 2)."""
    n = len(words)
    count = min(max_lines, max(1, -(-n // max_words)))
    base, extra = divmod(n, count)
    out, i = [], 0
    for k in range(count):
        size = base + (1 if k < extra else 0)
        out.append(" ".join(words[i:i + size]))
        i += size
    return out


def frame_align(caps, fps):
    """Snap caption times to a grid that an editor turns into whole frames exactly (no 1-frame holes, no overlaps).

    CapCut rounds an SRT start DOWN to a frame and the duration DOWN to frames separately, so captions that
    touch (end == next start) lose a frame whenever the two roundings disagree. Times that are an exact
    number of frames never disagree. One frame at 30 fps is 33.33 ms, so the smallest grid of whole
    milliseconds that is also whole frames is 100 ms (3 frames); 24 fps: 125 ms, 60 fps: 50 ms,
    25 fps: 40 ms, 50 fps: 20 ms. Every time moves to the nearest grid point (at most half a step), captions
    that touched keep touching, nothing overlaps (an overlap makes CapCut split captions over two tracks),
    real pauses stay. Frame rates whose grid would be coarser than 250 ms (23.976, 29.97) are left unaligned.
    """
    from fractions import Fraction
    if not caps or not fps or fps <= 0:
        return caps
    frame_ms = Fraction(1000) / Fraction(float(fps)).limit_denominator(1001)
    step = frame_ms.numerator            # whole milliseconds; frame_ms.denominator frames long
    if step < 1 or step > 250:
        return caps
    ks = []
    for c in caps:
        k = int(round(c["start"] * 1000.0 / step))
        ks.append(max(k, ks[-1] + 1) if ks else k)
    for i, c in enumerate(caps):
        ef = max(ks[i] + 1, int(round(c["end"] * 1000.0 / step)))
        if i + 1 < len(caps):
            ef = min(ef, ks[i + 1])
        c["end"] = ef * step / 1000.0
    for c, k in zip(caps, ks):
        c["start"] = k * step / 1000.0
    return caps

def build_captions(segments, max_chars=42, max_lines=2, max_duration=6.0, min_duration=0.3,
                   max_words=0, close_gaps_under=1.0, fps=0):
    """Return a list of captions: {start, end, text, lines}. Never overlapping, never empty.

    max_words:        words per line (0 = off, lines are limited by max_chars only).
    fps:              editor project frame rate (e.g. 30 for CapCut); times are aligned to its frames, 0 = off.
    close_gaps_under: a gap shorter than this many seconds between two captions is closed (the earlier
                      caption stays until the next one starts); longer gaps (real pauses) are kept.
                      0 keeps every gap.
    """
    limit = max_chars * max_lines
    word_limit = max_words * max_lines if max_words else 0
    caps, cur, cur_len = [], [], 0

    def flush():
        nonlocal cur, cur_len
        if cur:
            caps.append({"start": cur[0][0], "end": cur[-1][1], "text": " ".join(w for _, _, w in cur)})
        cur, cur_len = [], 0

    for seg in segments:
        for s, e, w in _segment_words(seg):
            if cur and ((word_limit and len(cur) + 1 > word_limit)
                        or cur_len + 1 + len(w) > limit or (e - cur[0][0]) > max_duration):
                flush()
            cur_len = cur_len + 1 + len(w) if cur else len(w)
            cur.append((s, e, w))
            if SENTENCE_END.search(w):
                if word_limit:
                    if len(cur) >= max(2, -(-word_limit * 2 // 5)):
                        flush()
                elif cur_len >= limit * 0.4:
                    flush()
        flush()  # a Whisper segment is a natural pause

    caps.sort(key=lambda c: c["start"])
    # fix overlaps and too-short captions
    i = 0
    while i < len(caps):
        c = caps[i]
        nxt = caps[i + 1] if i + 1 < len(caps) else None
        if c["end"] - c["start"] < min_duration:
            c["end"] = c["start"] + min_duration
        if nxt is not None and c["end"] > nxt["start"]:
            c["end"] = nxt["start"]
        if c["end"] <= c["start"]:
            if nxt is not None:      # zero-length: merge its text into the next caption
                nxt["text"] = c["text"] + " " + nxt["text"]
                nxt["start"] = c["start"]
                del caps[i]
                continue
            c["end"] = c["start"] + min_duration
        i += 1

    # close the small gaps (editors like CapCut show them as tiny holes); keep the big pauses
    if close_gaps_under and close_gaps_under > 0:
        for a, b in zip(caps, caps[1:]):
            if 0 < b["start"] - a["end"] < close_gaps_under:
                a["end"] = b["start"]

    for c in caps:
        if max_words:
            lines = wrap_words(c["text"].split(" "), max_words, max_lines)
        else:
            lines = wrap_text(c["text"], max_chars)
            if len(lines) > max_lines:   # a single huge word: keep the text, do not lose it
                lines = lines[:max_lines - 1] + [" ".join(lines[max_lines - 1:])]
        c["lines"] = lines
    return frame_align(caps, fps) if fps else caps


def to_srt(captions):
    blocks = []
    for n, c in enumerate(captions, 1):
        blocks.append("%d\n%s --> %s\n%s" % (n, format_srt_time(c["start"]), format_srt_time(c["end"]), "\n".join(c["lines"])))
    return "\n\n".join(blocks) + ("\n" if blocks else "")


def to_vtt(captions):
    blocks = []
    for c in captions:
        blocks.append("%s --> %s\n%s" % (format_vtt_time(c["start"]), format_vtt_time(c["end"]), "\n".join(c["lines"])))
    return "WEBVTT\n\n" + "\n\n".join(blocks) + ("\n" if blocks else "")


def to_txt(segments):
    lines = [_norm(s.get("text", "")) for s in segments]
    return "\n".join(l for l in lines if l) + "\n"


def to_json(segments):
    return json.dumps(segments, ensure_ascii=False, indent=2)
