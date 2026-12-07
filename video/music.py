"""Procedural score: a dark low pulse bed and a sub-hit for the wick. No samples, no licences.
usage: python -I music.py <seconds>"""
import sys, wave
import numpy as np

SR = 48000
dur = float(sys.argv[1]) if len(sys.argv) > 1 else 92.0
n = int(SR * dur)
t = np.arange(n) / SR
rng = np.random.default_rng(11)

def write(path, x):
    x = np.clip(x, -1, 1)
    st = np.stack([x, x * 0.98], axis=1)  # tiny width
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((st * 32767).astype(np.int16).tobytes())

def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x); acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc; y[i] = acc
    return y

# 1) pulse: a soft kick-like thump at 96 bpm on beats, quieter off-beats
bpm = 96; beat = 60 / bpm
pulse = np.zeros(n)
k_len = int(0.45 * SR); kt = np.arange(k_len) / SR
kick = np.sin(2 * np.pi * (42 + 38 * np.exp(-kt * 22)) * kt) * np.exp(-kt * 7.5)
for i, b in enumerate(np.arange(0, dur, beat)):
    s = int(b * SR); e = min(n, s + k_len)
    pulse[s:e] += kick[: e - s] * (0.9 if i % 2 == 0 else 0.45)

# 2) pad: detuned low fifths, slow swell, filtered noise air
pad = np.zeros(n)
for f, a in [(55.0, 0.5), (55.4, 0.35), (82.4, 0.28), (110.0, 0.12), (164.8, 0.06)]:
    pad += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28))
swell = 0.6 + 0.4 * np.sin(2 * np.pi * t / 16.0 - np.pi / 2)
air = lowpass(rng.normal(0, 1, n), 900) * 0.18
bed = 0.55 * pulse + 0.32 * pad * swell + air * swell

# fades + overall level (roughly −24 LUFS-ish under a −16 LUFS voice)
fade = np.minimum(1, t / 2.5) * np.minimum(1, (dur - t) / 3.0)
bed = bed * fade
bed = bed / (np.sqrt(np.mean(bed ** 2)) + 1e-9) * 0.055
write("public/audio/bed.wav", bed)
import os, subprocess
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "public/audio/bed.wav", "-c:a", "libmp3lame", "-b:a", "192k", "public/audio/bed.mp3"], check=True)
os.remove("public/audio/bed.wav")

# sub-hit for the wick stab
h_len = int(1.6 * SR); ht = np.arange(h_len) / SR
hit = np.sin(2 * np.pi * (36 + 60 * np.exp(-ht * 30)) * ht) * np.exp(-ht * 3.2)
hit += lowpass(rng.normal(0, 1, h_len), 2400) * np.exp(-ht * 25) * 0.35
write("public/audio/hit.wav", hit / np.max(np.abs(hit)) * 0.8)

# a soft rising tick for the shield catch / refund
c_len = int(0.9 * SR); ct = np.arange(c_len) / SR
chime = sum(np.sin(2 * np.pi * f * ct) * np.exp(-ct * d) for f, d in [(659.3, 5), (987.8, 6), (1318.5, 8)])
write("public/audio/chime.wav", chime / np.max(np.abs(chime)) * 0.35)
print("bed/hit/chime written", round(dur, 1), "s")
