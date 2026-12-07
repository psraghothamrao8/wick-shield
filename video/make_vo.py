"""Voiceover pipeline: Gemini TTS -> Whisper word timings -> cut the spoken style cue -> trim -> captions JSON.

Gemini's Flash TTS speaks the style cue before the line, but the cue still sets the delivery,
so we keep it and cut it off at the first word of the script.

usage: python -I make_vo.py [voice] [only_id ...]
"""
import json, os, re, subprocess, sys, wave
import numpy as np
from scipy.signal import resample_poly
from faster_whisper import WhisperModel

sys.stdout.reconfigure(encoding="utf-8")
here = os.path.dirname(os.path.abspath(__file__))
voice = sys.argv[1] if len(sys.argv) > 1 else "Charon"
only = set(sys.argv[2:])
cfg = json.load(open(os.path.join(here, "vo_script.json"), encoding="utf-8"))
vo = os.path.join(here, "public", "vo")
model = WhisperModel("small.en", device="cpu", compute_type="int8")
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def load16k(path):
    with wave.open(path, "rb") as w:
        sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return resample_poly(a, 16000, sr).astype(np.float32) if sr != 16000 else a


def words(path):
    segs, _ = model.transcribe(load16k(path), word_timestamps=True, language="en")
    return [{"w": w.word.strip(), "s": w.start, "e": w.end} for s in segs for w in s.words]


captions = {}
cap_path = os.path.join(here, "src", "captions.json")
if os.path.exists(cap_path):
    captions = json.load(open(cap_path, encoding="utf-8"))

for line in cfg["lines"]:
    if only and line["id"] not in only:
        continue
    raw = os.path.join(vo, f"{line['id']}.raw.wav")
    final = os.path.join(vo, f"{line['id']}.wav")
    for attempt in range(3):
        import time
        for _try in range(4):
            r = subprocess.run([sys.executable, "-I", os.path.join(here, "tts.py"), os.environ.get("TTS_MODEL", "gemini-2.5-flash-preview-tts"), voice, line["id"]],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if r.returncode == 0:
                break
            time.sleep(45)
        else:
            raise SystemExit("TTS kept failing (quota?)")
        os.replace(final, raw)
        ws = words(raw)
        # The cue ends with "no hype"; the script starts on the next word.
        hype = [i for i, x in enumerate(ws) if norm(x["w"]) == "hype"]
        idx = hype[0] + 1 if hype else 0  # 2.5 models usually obey the cue silently
        import difflib, time
        got_tail = norm("".join(x["w"] for x in ws[idx:]))[-14:] if idx is not None else ""
        want_tail = norm(line["text"])[-14:]
        tail_ok = idx is not None and len(ws) > idx and difflib.SequenceMatcher(None, got_tail, want_tail).ratio() >= 0.55
        if tail_ok:
            break
        print(line["id"], "bad take, retrying:", " ".join(x["w"] for x in ws)[:160])
    else:
        raise SystemExit(f"could not get a clean take for {line['id']}")
    start = max(0.0, ws[idx]["s"] - 0.06)
    end = ws[-1]["e"] + 0.25
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-ss", f"{start:.3f}", "-to", f"{end:.3f}",
                    "-af", "afade=t=in:d=0.02,areverse,afade=t=in:d=0.06,areverse,loudnorm=I=-16:TP=-1.5:LRA=7",
                    "-ar", "48000", "-ac", "1", final], check=True)
    os.remove(raw)
    kept = [{"w": x["w"], "s": round(x["s"] - start, 3), "e": round(x["e"] - start, 3)} for x in ws[idx:]]
    with wave.open(final, "rb") as w:
        dur = w.getnframes() / w.getframerate()
    captions[line["id"]] = {"duration": round(dur, 3), "words": kept}
    json.dump(captions, open(cap_path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(line["id"], f"{dur:.2f}s", " ".join(x["w"] for x in kept), flush=True)

json.dump(captions, open(cap_path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print("captions ->", cap_path)
