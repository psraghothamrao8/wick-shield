"""Generate the voiceover with Gemini TTS, one WAV per scene.

usage: python -I tts.py [model] [voice] [only_id ...]
"""
import json, os, sys, time, wave
from google import genai
from google.genai import types

sys.stdout.reconfigure(encoding="utf-8")
here = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(here, "vo_script.json"), encoding="utf-8"))
model = sys.argv[1] if len(sys.argv) > 1 else "gemini-2.5-pro-preview-tts"
voice = sys.argv[2] if len(sys.argv) > 2 else "Charon"
only = set(sys.argv[3:])
out_dir = os.path.join(here, "public", "vo")
os.makedirs(out_dir, exist_ok=True)
client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])

for line in cfg["lines"]:
    if only and line["id"] not in only:
        continue
    prompt = f"{cfg['cue']}: {line['text']}"
    for attempt in range(4):
        try:
            r = client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["AUDIO"],
                    speech_config=types.SpeechConfig(
                        voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice))
                    ),
                ),
            )
            pcm = r.candidates[0].content.parts[0].inline_data.data
            break
        except Exception as e:  # rate limits / transient errors
            print(line["id"], "retry", attempt, str(e)[:120])
            time.sleep(8 * (attempt + 1))
    else:
        raise SystemExit(f"failed: {line['id']}")
    path = os.path.join(out_dir, f"{line['id']}.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm)
    print(line["id"], f"{len(pcm) / 48000:.2f}s", path)
