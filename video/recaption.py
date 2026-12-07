"""Rebuild src/captions.json from the final (already trimmed) WAVs in public/vo."""
import json, os, sys, wave
sys.argv = sys.argv[:1]
here = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(here, "make_vo.py"), encoding="utf-8").read().split("captions = {}")[0])
caps = {}
for line in cfg["lines"]:
    f = os.path.join(vo, f"{line['id']}.wav")
    ws = words(f)
    with wave.open(f, "rb") as w:
        dur = w.getnframes() / w.getframerate()
    caps[line["id"]] = {"duration": round(dur, 3), "words": [{"w": x["w"], "s": round(x["s"], 3), "e": round(x["e"], 3)} for x in ws]}
    print(line["id"], round(dur, 2), " ".join(x["w"] for x in ws)[:90], flush=True)
json.dump(caps, open(os.path.join(here, "src", "captions.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print("total", round(sum(v["duration"] for v in caps.values()), 1))
