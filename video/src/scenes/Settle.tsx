import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, clamp, grotesk, mono, snap } from "../theme";
import { isNewTake, wordAt } from "../ui/Captions";

const LEAD = 0.3; // the voice starts this many seconds into the scene
// Frame where a word is spoken in the s4 voice line, or a fallback if Whisper missed it.
const at = (words: string[], fallback: number, shift = 0, last = false) => {
  const t = wordAt("s4", words, last);
  return t === null ? fallback : Math.round((LEAD + t + shift) * 30);
};
const T_CHECKS = [at(["verified"], 245), at(["inside", "fresh"], 282), at(["tight", "precise"], 316)];
const T_PRICE = at(["barrier", "barriermath", "cover"], 360, -0.5, true);


const NODES = [
  { t: "Pyth shows the hit", s: "SOL/USD, on-chain", c: C.pyth },
  { t: "Anyone reports it", s: "no special access", c: C.ink },
  { t: "Our program verifies", s: "it owns every market", c: C.shield },
  { t: "Vault pays you now", s: "99¢ per $1 of cover", c: C.shield },
  { t: "PREDICT settles", s: "vault collects $1 at the end", c: C.ink },
];

const Check: React.FC<{ on: number }> = ({ on }) => (
  <svg width={34} height={34} viewBox="0 0 34 34" style={{ flex: "none" }}>
    <circle cx={17} cy={17} r={15} fill="none" stroke={C.shield} strokeWidth={2} opacity={on} />
    <path d="M10 17.5 L15 22.5 L24.5 12" fill="none" stroke={C.shield} strokeWidth={3} strokeLinecap="round"
      strokeDasharray={24} strokeDashoffset={24 * (1 - on)} />
  </svg>
);

export const Settle: React.FC = () => {
  const frame = useCurrentFrame();
  const nodeW = 300, gap = 44, x0 = (1920 - (NODES.length * nodeW + (NODES.length - 1) * gap)) / 2;
  const checks = ["verified by Pyth", "fresh: inside your cover window", "precise to within 0.5%"];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <div style={{ position: "absolute", top: 110, left: 0, right: 0, textAlign: "center", fontFamily: grotesk, fontWeight: 600, fontSize: 64, color: C.ink,
        opacity: interpolate(frame, [0, 10], [0, 1], clamp) }}>
        No one decides who gets paid.
      </div>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {NODES.slice(0, -1).map((_, i) => {
          const at = 30 + i * 22;
          const x1 = x0 + (i + 1) * nodeW + i * gap;
          return <line key={i} x1={x1 + 6} x2={x1 + 6 + (gap - 12) * interpolate(frame, [at + 8, at + 18], [0, 1], { ...clamp, easing: snap })} y1={400} y2={400}
            stroke={C.ink3} strokeWidth={3} />;
        })}
      </svg>
      {NODES.map((n, i) => {
        const at = 30 + i * 22;
        return (
          <div key={n.t} style={{
            position: "absolute", left: x0 + i * (nodeW + gap), top: 330, width: nodeW, height: 140,
            background: C.panel, border: `1px solid ${C.line}`, borderTop: `3px solid ${n.c}`, borderRadius: 14, padding: "20px 22px",
            opacity: interpolate(frame, [at, at + 11], [0, 1], clamp),
            translate: interpolate(frame, [at, at + 11], ["0px 24px", "0px 0px"], { ...clamp, easing: snap }),
          }}>
            <div style={{ fontFamily: mono, fontSize: 26, color: n.c, fontWeight: 600 }}>{n.t}</div>
            <div style={{ fontFamily: grotesk, fontSize: 24, color: C.ink2, marginTop: 10 }}>{n.s}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", top: 560, left: 220, display: "grid", gap: 22 }}>
        {checks.map((c, i) => {
          const t0 = T_CHECKS[i];
          const on = interpolate(frame, [t0, t0 + 10], [0, 1], clamp);
          return (
            <div key={c} style={{ display: "flex", alignItems: "center", gap: 18, opacity: on }}>
              <Check on={on} />
              <span style={{ fontFamily: grotesk, fontSize: 38, color: C.ink }}>{c}</span>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", top: 560, right: 220, textAlign: "right",
        opacity: interpolate(frame, [T_PRICE, T_PRICE + 12], [0, 1], clamp), translate: interpolate(frame, [T_PRICE, T_PRICE + 11], ["0px 20px", "0px 0px"], { ...clamp, easing: snap }) }}>
        <div style={{ fontFamily: grotesk, fontSize: 30, color: C.ink2, marginBottom: 12, maxWidth: 700, marginLeft: "auto", lineHeight: 1.3 }}>{isNewTake("s4") ? "a live market on PREDICT’s pm‑AMM, priced at the odds of a touch" : "fair price of cover, from the odds of a touch"}</div>
        <div style={{ fontFamily: mono, fontSize: 54, color: C.ink }}>P = 2·Φ( ln(K/S) / σ√τ )</div>
        <div style={{ fontFamily: mono, fontSize: 40, color: C.shield, marginTop: 14, opacity: interpolate(frame, [T_PRICE + 40, T_PRICE + 48], [0, 1], clamp) }}>
          4.7% → $0.99 for $20 of cover
        </div>
      </div>
    </AbsoluteFill>
  );
};
