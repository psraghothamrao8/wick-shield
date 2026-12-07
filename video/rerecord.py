"""Re-record the three plainer voice lines (s3b, s3c, s4) and make them fit the video.

usage: python -I rerecord.py

1. Puts the new text from vo_script.next.json into vo_script.json.
2. Records the three lines with Gemini TTS (make_vo.py), same voice and model as the rest.
3. Keeps each line inside its slot. s3b must end before s3c starts (14.0 s). s3c must end before
   the demo footage runs out (13.6 s). A take that runs long is sped up, by 12% at most, and the
   untouched take is kept as <id>.slow.wav. Anything still too long extends the last demo shot.
4. Rebuilds src/captions.json from the final WAVs.
Captions.tsx and Settle.tsx switch to the new wording and timing on their own once the new takes are in.
"""
import json, os, shutil, subprocess, sys, wave

sys.stdout.reconfigure(encoding="utf-8")
here = os.path.dirname(os.path.abspath(__file__))
vo = os.path.join(here, "public", "vo")
IDS = ["s3b", "s3c", "s4"]
LIMIT = {"s3b": 14.0, "s3c": 13.6}
MAX_SPEEDUP = 1.12


def dur(path):
    with wave.open(path, "rb") as w:
        return w.getnframes() / w.getframerate()


def run(*args):
    print("+", " ".join(args), flush=True)
    subprocess.run(args, check=True, cwd=here)


# 1. new script text (the old one is restored if recording fails, so captions keep matching the audio)
script = os.path.join(here, "vo_script.json")
shutil.copyfile(script, script + ".bak")
shutil.copyfile(os.path.join(here, "vo_script.next.json"), script)

# 2. record (make_vo.py replaces public/vo/<id>.wav only after a clean take)
try:
    run(sys.executable, "-I", "make_vo.py", "Charon", *IDS)
except subprocess.CalledProcessError:
    shutil.copyfile(script + ".bak", script)
    raise SystemExit("recording failed (TTS quota?); the old script is back in place")

# 3. fit the slots
extend = 0.0
for i, limit in LIMIT.items():
    f = os.path.join(vo, f"{i}.wav")
    d = dur(f)
    print(f"{i}: {d:.2f}s (limit {limit}s)")
    if d <= limit:
        continue
    speed = min(MAX_SPEEDUP, d / (limit - 0.2))
    slow = os.path.join(vo, f"{i}.slow.wav")
    shutil.copyfile(f, slow)
    run("ffmpeg", "-y", "-loglevel", "error", "-i", slow, "-af", f"atempo={speed:.4f}", "-ar", "48000", "-ac", "1", f)
    d2 = dur(f)
    print(f"{i}: sped up x{speed:.3f} -> {d2:.2f}s")
    if i == "s3c" and d2 > limit:
        extend = d2 - limit + 0.3
    if i == "s3b" and d2 > limit:
        raise SystemExit("s3b is still too long after speeding up; shorten its text in vo_script.next.json")

if extend:
    p = os.path.join(here, "src", "demo-plan.json")
    plan = json.load(open(p, encoding="utf-8"))
    plan["segments"][-1]["dur"] = round(plan["segments"][-1]["dur"] + extend, 2)
    json.dump(plan, open(p, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(f"extended the last demo shot by {extend:.2f}s")

# 4. captions from the final audio
run(sys.executable, "-I", "recaption.py")
for i in IDS:
    print(i, f"{dur(os.path.join(vo, f'{i}.wav')):.2f}s")
