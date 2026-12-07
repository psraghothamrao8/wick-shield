import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, clamp, grotesk, mono, snap } from "../theme";

/** S5: who it's for, without a sponsor grid. */
export const BuiltFor: React.FC = () => {
  const frame = useCurrentFrame();
  const words = ["FOMC week", "CPI print", "thin Sunday books"];
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center" }}>
      <div style={{ fontFamily: grotesk, fontWeight: 600, fontSize: 76, color: C.ink, textAlign: "center",
        opacity: interpolate(frame, [0, 10], [0, 1], clamp), translate: interpolate(frame, [0, 11], ["0px 24px", "0px 0px"], { ...clamp, easing: snap }) }}>
        Your perp never leaves Phoenix.
      </div>
      <div style={{ display: "flex", gap: 28, marginTop: 64 }}>
        {words.map((w, i) => {
          const at = [150, 186, 213][i];
          return (
            <div key={w} style={{ fontFamily: mono, fontSize: 40, color: C.wick, border: `1px solid ${C.line}`, background: C.panel, padding: "16px 30px", borderRadius: 12,
              opacity: interpolate(frame, [at, at + 8], [0, 1], clamp), translate: interpolate(frame, [at, at + 11], ["0px 18px", "0px 0px"], { ...clamp, easing: snap }) }}>
              {w}
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", bottom: 170, fontFamily: grotesk, fontSize: 28, color: C.ink3, opacity: interpolate(frame, [205, 220], [0, 1], clamp) }}>
        Built on PREDICT's pm-AMM and Pyth's on-chain price.
      </div>
    </AbsoluteFill>
  );
};

/** S6: logo and line. */
export const Close: React.FC<{ url: string; repo: string }> = ({ url, repo }) => {
  const frame = useCurrentFrame();
  const draw = interpolate(frame, [0, 22], [0, 1], { ...clamp, easing: snap });
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center" }}>
      <svg width={180} height={180} viewBox="0 0 32 32">
        <path d="M16 4 L27 8.5 V16 C27 22.5 22 26.6 16 28.5 C10 26.6 5 22.5 5 16 V8.5 Z" fill="none" stroke={C.shield} strokeWidth={1.6}
          strokeDasharray={80} strokeDashoffset={80 * (1 - draw)} />
        <path d="M16 8.5 V23.5" stroke={C.wick} strokeWidth={1.8} strokeLinecap="round" strokeDasharray={16} strokeDashoffset={16 * (1 - interpolate(frame, [12, 24], [0, 1], clamp))} />
      </svg>
      <div style={{ fontFamily: grotesk, fontWeight: 600, fontSize: 104, color: C.ink, marginTop: 28, opacity: interpolate(frame, [10, 22], [0, 1], clamp) }}>
        Wick Shield
      </div>
      <div style={{ fontFamily: grotesk, fontSize: 52, color: C.ink2, marginTop: 10, opacity: interpolate(frame, [30, 42], [0, 1], clamp) }}>
        Keep the perp. <span style={{ color: C.shield }}>Insure the wick.</span>
      </div>
      <div style={{ fontFamily: mono, fontSize: 30, color: C.ink3, marginTop: 56, opacity: interpolate(frame, [50, 62], [0, 1], clamp), display: "grid", gap: 10, textAlign: "center" }}>
        <span>{url}</span>
        <span>{repo}</span>
      </div>
    </AbsoluteFill>
  );
};
