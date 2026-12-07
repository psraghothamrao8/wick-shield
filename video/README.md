# Wick Shield launch video

Built in [Remotion](https://remotion.dev). 1920×1080, 30 fps.

- `src/scenes/` — the six scenes (hook, the arithmetic, the live devnet demo, settlement, who it's for, close)
- `public/demo/` — the real devnet screen recording (`recorder/record.mjs`) and the Solana Explorer capture
- `public/vo/` — the voiceover, generated with Gemini TTS ("Charon") by `make_vo.py`; captions are timed from Whisper word timestamps (`recaption.py`)
- `public/audio/` — a procedural score from `music.py` (no samples)

```bash
npm install
npx remotion studio            # preview
npx remotion render WickShield out/wick-shield.mp4
```
