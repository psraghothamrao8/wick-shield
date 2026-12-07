import { useCurrentFrame, useVideoConfig } from "remotion";
import captions from "../captions.json";
import { C, grotesk } from "../theme";

/**
 * Burned-in captions. The words on screen are our script's own spelling (Pyth, pm-AMM, $20),
 * timed from Whisper's word timestamps on the real voiceover by character proportion.
 */
const SCRIPT: Record<string, string> = {
  s1: "You called the direction right. | A four-second wick still wiped out your margin.",
  s2: "5x long, $20 of margin. | A stop just above liquidation | still locks in a $16.70 loss. | Wick Shield insures the liquidation price itself. | A week of cover costs about a dollar, | and pays your $20 back the moment it's hit.",
  s3a: "Here it is, running on Solana devnet. | Enter the position you already hold. | Pick the cover at your liquidation price, | and sign once. | That buys one-touch YES shares | on PREDICT's pm-AMM.",
  s3b: "Now we watch Pyth's on-chain feed. | For this take, the strike sits just under spot, | so a real tick hits it on camera. | Price crosses. | record_touch latches YES, on-chain.",
  s3c: "pm-AMM markets only settle after expiry, | so our vault buys the latched YES | at 99 cents, right now. | Your $20 lands seconds after the wick.",
  s4: "No one resolves these markets by hand. | A program address owns every one of them. | A touch only counts if Pyth's update is fully verified, | inside the window, and tight on confidence. | The price comes from barrier math, | on PREDICT's pm-AMM.",
  s5: "Your perp never leaves Phoenix. | It's built for the weeks that wick: | FOMC, CPI, thin Sunday books.",
  s6: "Wick Shield. | Keep the perp. | Insure the wick.",
};

type Cap = { duration: number; words: { w: string; s: number; e: number }[] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Plainer re-recordings of three lines. Each one is used only once its new take is in captions.json
// (detected by a word only the new take contains), so captions always match the audio.
const SCRIPT_NEXT: Record<string, { marker: string; text: string }> = {
  s3b: { marker: "trigger", text: "Now we watch Pyth's live price. | For this demo, we set the trigger | just under the live price, | so a real move hits it on camera. | There. The hit is locked on-chain." },
  s3c: { marker: "wait", text: "You don't wait for the week to end. | Our vault buys your cover | at 99 cents on the dollar, right now. | Your $20 lands seconds after the wick." },
  s4: { marker: "decides", text: "No one decides who gets paid, not even us. | Our program owns every market. | A hit only counts if Pyth's price is verified, | fresh, and precise, | so a bad price can't trigger a payout. | And every cover is a real market | on PREDICT's pm-AMM." },
};
export const isNewTake = (id: string) => {
  const next = SCRIPT_NEXT[id];
  const cap = (captions as Record<string, Cap>)[id];
  return !!next && !!cap && cap.words.some((w) => norm(w.w) === next.marker);
};
const scriptFor = (id: string) => (isNewTake(id) ? SCRIPT_NEXT[id].text : SCRIPT[id]);

/** Seconds into a voice line where one of these words is first (or last) spoken. */
export function wordAt(id: string, words: string[], last = false): number | null {
  const cap = (captions as Record<string, Cap>)[id];
  if (!cap) return null;
  const hits = cap.words.filter((w) => words.includes(norm(w.w)));
  const h = last ? hits.at(-1) : hits[0];
  return h ? h.s : null;
}

function phrases(id: string) {
  const cap = (captions as Record<string, Cap>)[id];
  const parts = scriptFor(id).split("|").map((p) => p.trim());
  if (!cap || cap.words.length === 0) return [];
  // character timeline of what Whisper heard
  const chars: number[] = [];
  for (const w of cap.words) {
    const n = Math.max(1, norm(w.w).length);
    for (let i = 0; i < n; i++) chars.push(w.s + ((w.e - w.s) * i) / n);
  }
  const total = parts.reduce((a, p) => a + norm(p).length, 0);
  let acc = 0;
  return parts.map((p) => {
    const a = Math.floor((acc / total) * chars.length);
    acc += norm(p).length;
    const b = Math.min(chars.length - 1, Math.floor((acc / total) * chars.length) - 1);
    return { text: p, s: chars[a] ?? 0, e: (chars[b] ?? cap.duration) + 0.15 };
  });
}

export const Captions: React.FC<{ id: string; offsetSec?: number }> = ({ id, offsetSec = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - offsetSec;
  const ph = phrases(id).find((p) => t >= p.s - 0.05 && t <= p.e);
  if (!ph) return null;
  const k = Math.min(1, (t - (ph.s - 0.05)) / 0.12);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 64, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div
        style={{
          fontFamily: grotesk, fontWeight: 500, fontSize: 40, color: C.ink, letterSpacing: "-0.01em",
          background: "rgba(9,11,15,0.82)", padding: "12px 26px", borderRadius: 12, border: `1px solid ${C.line}`,
          opacity: k, translate: `0px ${(1 - k) * 10}px`, maxWidth: 1500, textAlign: "center",
        }}
      >
        {ph.text}
      </div>
    </div>
  );
};

export const voDuration = (id: string) => (captions as Record<string, Cap>)[id]?.duration ?? 5;
