import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, clamp, grotesk, mono, snap } from "../theme";

/** Steps a dollar figure over 10 frames (no fade), then flashes its colour for 6 frames before cooling. */
const Counter: React.FC<{ frame: number; at: number; to: number; sign?: string; color: string; size: number; prefix?: string }> = ({ frame, at, to, sign = "", color, size, prefix = "$" }) => {
  const f = frame - at;
  if (f < 0) return <span style={{ fontFamily: mono, fontSize: size, color: C.ink3, fontVariantNumeric: "tabular-nums" }}>{sign}{prefix}0.00</span>;
  const steps = Math.min(10, Math.floor(f));
  const v = (to * steps) / 10;
  const hot = f >= 10 && f < 16;
  return (
    <span style={{ fontFamily: mono, fontWeight: 600, fontSize: size, color: hot || f < 10 ? color : C.ink, fontVariantNumeric: "tabular-nums" }}>
      {sign}{prefix}{v.toFixed(2)}
    </span>
  );
};

const Card: React.FC<{ frame: number; at: number; children: React.ReactNode; accent: string }> = ({ frame, at, children, accent }) => (
  <div style={{
    background: C.panel, border: `1px solid ${C.line}`, borderTop: `3px solid ${accent}`, borderRadius: 18, padding: "40px 44px",
    width: 760, minHeight: 360,
    opacity: interpolate(frame, [at, at + 11], [0, 1], clamp),
    translate: interpolate(frame, [at, at + 11], ["0px 40px", "0px 0px"], { ...clamp, easing: snap }),
  }}>{children}</div>
);

export const Arithmetic: React.FC = () => {
  const frame = useCurrentFrame();
  const label = { fontFamily: grotesk, fontSize: 34, color: C.ink2, marginBottom: 18 } as const;
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", paddingTop: 120 }}>
      <div style={{
        display: "flex", gap: 18, fontFamily: mono, fontSize: 40, color: C.ink,
        opacity: interpolate(frame, [0, 10], [0, 1], clamp), translate: interpolate(frame, [0, 11], ["0px -20px", "0px 0px"], { ...clamp, easing: snap }),
      }}>
        {["5x long", "$20 margin", "liquidation $51.04"].map((t, i) => (
          <span key={t} style={{ border: `1px solid ${C.line}`, borderRadius: 999, padding: "10px 24px", color: i === 2 ? C.wick : C.ink, background: C.panel }}>{t}</span>
        ))}
      </div>
      <div style={{ display: "flex", gap: 48, marginTop: 64 }}>
        <Card frame={frame} at={85} accent={C.wick}>
          <div style={label}>Stop-loss at $51.55</div>
          <Counter frame={frame} at={160} to={16.7} sign="−" color={C.wick} size={120} />
          <div style={{ fontFamily: grotesk, fontSize: 34, color: C.ink2, marginTop: 18 }}>locked in as a loss, 83% of your margin</div>
        </Card>
        <Card frame={frame} at={225} accent={C.shield}>
          <div style={label}>Wick Shield, one week of cover</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 26 }}>
            <Counter frame={frame} at={320} to={0.99} color={C.ink} size={120} />
            <span style={{ fontFamily: grotesk, fontSize: 34, color: C.ink2 }}>to insure</span>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 14 }}>
            <Counter frame={frame} at={380} to={20} sign="+" color={C.shield} size={72} />
            <span style={{ fontFamily: grotesk, fontSize: 34, color: C.ink2 }}>back the moment it's hit</span>
          </div>
        </Card>
      </div>
      <div style={{ position: "absolute", bottom: 160, fontFamily: mono, fontSize: 24, color: C.ink3, opacity: interpolate(frame, [330, 350], [0, 1], clamp) }}>
        Worked example: SOL $61.87, 70% vol, 7-day cover, fair touch odds 4.7%. Price from our Python stress test.
      </div>
    </AbsoluteFill>
  );
};
