"""Local speech and delivery measurements. Input is bounded media on stdin."""
import io
import json
from pathlib import Path
import re
import sys
import av
import numpy as np

RATE = 16000


def decode(data, limit, mode):
    if mode == "pcm":
        return np.frombuffer(data, dtype="<i2").astype("float32") / 32768
    frames = []
    total = 0
    with av.open(io.BytesIO(data), format="webm", mode="r") as media:
        if len(media.streams.audio) != 1 or len(media.streams.video) != int(mode == "video"):
            raise ValueError("Unexpected tracks")
        converter = av.AudioResampler(format="flt", layout="mono", rate=RATE)
        for frame in media.decode(audio=0):
            for mono in converter.resample(frame):
                total += mono.samples
                if total > RATE * (limit + 0.5):
                    raise ValueError("Recording over time")
                frames.append(mono.to_ndarray().reshape(-1))
        frames.extend(f.to_ndarray().reshape(-1) for f in converter.resample(None))
    return np.concatenate(frames)


def measure(samples, spans, text):
    # No leading/trailing silence in speech duration, pace or pause counts.
    duration = len(samples) / RATE
    if not spans:
        return dict(duration=round(duration, 2), speech=0)
    gaps = [(b["start"] - a["end"]) / RATE for a, b in zip(spans, spans[1:])]
    span = (spans[-1]["end"] - spans[0]["start"]) / RATE
    levels = []
    for chunk in spans:
        voiced = samples[chunk["start"]:chunk["end"]]
        frames = voiced[:len(voiced)//1600*1600].reshape(-1, 1600)
        levels.extend(10*np.log10(np.maximum(1e-10, np.mean(frames**2, axis=1))))
    words = re.findall(r"[a-z]+(?:['’][a-z]+)*|\d+", text.lower())
    return dict(duration=round(duration, 2), speech=round(span, 2),
                pace=round(len(words)*60/span) if words else None,
                pauses=len(gaps), pauseSeconds=round(sum(gaps), 2),
                continuity=round(100*(span-sum(gaps))/span, 1),
                fillers=sum(bool(re.fullmatch(r"u+m+|u+h+|e+rm+|e+r+", w)) for w in words) if words else None,
                volume=round(float(np.std(levels)), 1) if len(levels)>1 else None)


def analyse(samples):
    from faster_whisper import WhisperModel
    from faster_whisper.vad import get_speech_timestamps, VadOptions
    spans = get_speech_timestamps(samples, VadOptions(min_silence_duration_ms=400,
                                  speech_pad_ms=0, min_speech_duration_ms=160))
    text = ""
    status = "no speech detected"
    if spans:
        try:
            model = WhisperModel(str(Path(__file__).parent / ".speech" / "small.en"),
                                 device="cpu", compute_type="int8", cpu_threads=6, local_files_only=True)
            parts, _ = model.transcribe(samples, language="en", beam_size=3,
                                        condition_on_previous_text=False, vad_filter=True)
            text = " ".join(s.text.strip() for s in parts).strip()
            status = "Whisper small.en" if text else "no transcript"
        except Exception:
            status = "transcription unavailable"
    return {"text": text, "metrics": {**measure(samples, spans, text), "source": status}}


if __name__ == "__main__":
    raw = sys.stdin.buffer.read(24*1024*1024+1)
    audio = decode(raw, int(sys.argv[1]), sys.argv[2])
    if not len(audio) or not np.isfinite(audio).all():
        raise ValueError("Invalid audio")
    print(json.dumps(analyse(audio), ensure_ascii=True))
