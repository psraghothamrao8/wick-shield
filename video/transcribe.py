"""Word-level timestamps for the voiceover clips (faster-whisper small.en, CPU).
usage: python -I transcribe.py <wav> [<wav> ...]  -> prints JSON {file: {duration, words:[...]}}"""
import json, sys, wave
import numpy as np
from scipy.signal import resample_poly
from faster_whisper import WhisperModel

sys.stdout.reconfigure(encoding="utf-8")
model = WhisperModel("small.en", device="cpu", compute_type="int8")

def load(path):
    with wave.open(path, "rb") as w:
        sr = w.getframerate(); n = w.getnframes()
        a = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float32) / 32768.0
    if sr != 16000:
        a = resample_poly(a, 16000, sr).astype(np.float32)
    return a, n / sr

out = {}
for p in sys.argv[1:]:
    audio, dur = load(p)
    segs, _ = model.transcribe(audio, word_timestamps=True, language="en")
    words = [{"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3)} for s in segs for w in s.words]
    out[p] = {"duration": round(dur, 3), "text": " ".join(x["w"] for x in words), "words": words}
print(json.dumps(out, ensure_ascii=False))
