import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { C, clamp, grotesk, mono, snap } from "../theme";

// Deterministic candles: a long that's working, one wick through liquidation, then the recovery it never saw.
const NM = 28, NR = 5, N = NM + 1 + NR; // pre-wick, the wick candle, post-wick
function rand(i: number) { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }
type K = { o: number; c: number; h: number; l: number };
const candles = (() => {
  const out: K[] = [];
  const push = (o: number, c: number, i: number) => out.push({ o, c, h: Math.max(o, c) + rand(i + 100) * 0.3, l: Math.min(o, c) - rand(i + 200) * 0.3 });
  let p = 58.4;
  for (let i = 0; i < NM; i++) {
    const c = Math.min(62.1, Math.max(57.4, p + 0.13 + (rand(i) - 0.5) * 0.75));
    push(p, c, i);
    p = c;
  }
  out.push({ o: p, c: p - 0.5, h: p + 0.15, l: p - 0.8 }); // the wick candle: opens, stabs, closes almost where it opened
  p -= 0.5;
  for (let i = 0; i < NR; i++) { const c = p + 0.28 + rand(i + 300) * 0.3; push(p, c, i + 400); p = c; }
  return out;
})();
const LIQ = 51.04;
const W = 1600, H = 640, X0 = 160, Y0 = 210;
const lo = 49.6, hi = 64.8;
const y = (v: number) => Y0 + (1 - (v - lo) / (hi - lo)) * H;
const cw = W / N;

const Chart: React.FC<{ frame: number; start: number; shield: boolean }> = ({ frame, start, shield }) => {
  const f = frame - start;
  const pre = Math.floor(interpolate(f, [0, 52], [6, NM + 1], { ...clamp, easing: Easing.out(Easing.cubic) }));
  const post = Math.floor(interpolate(f, [68, 100], [0, NR], clamp));
  const shown = pre + post;
  const wickK = candles[NM];
  // the stab goes down fast and the candle snaps back: a wick, not a crash
  const stab = interpolate(f, [56, 60], [wickK.l, LIQ - 0.75], { ...clamp, easing: Easing.in(Easing.cubic) });
  const lineColor = shield ? C.shield : C.wick;
  const hitGlow = shield ? interpolate(f, [60, 64, 90], [0, 1, 0.35], clamp) : 0;
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      {/* grid */}
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1={X0} x2={X0 + W} y1={Y0 + (i * H) / 4} y2={Y0 + (i * H) / 4} stroke={C.line} strokeWidth={1} />
      ))}
      {/* liquidation / shield line */}
      <line x1={X0} x2={X0 + W} y1={y(LIQ)} y2={y(LIQ)} stroke={lineColor} strokeWidth={shield ? 4 : 2.5}
        strokeDasharray={shield ? "0" : "14 10"} opacity={interpolate(f, [8, 24], [0, 1], clamp)} />
      {shield && <rect x={X0} width={W} y={y(LIQ) - 26} height={52} fill={C.shield} opacity={0.10 + hitGlow * 0.22} />}
      <text x={X0} y={y(LIQ) - 16} textAnchor="start" fill={lineColor} fontFamily={mono} fontSize={30}
        opacity={interpolate(f, [12, 28], [0, 1], clamp)}>
        {shield ? "shield at $51.04" : "liquidation $51.04"}
      </text>
      {candles.slice(0, shown).map((k, i) => {
        const isLast = i === NM;
        const up = k.c >= k.o;
        const col = up ? "#5C6B80" : "#8A95A8";
        const low = isLast && f >= 56 ? stab : k.l;
        const wickBottom = shield && isLast && f >= 60 ? Math.max(low, LIQ - 0.75) : low;
        const x = X0 + i * cw + cw / 2;
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={y(k.h)} y2={y(wickBottom)} stroke={isLast && f >= 56 ? C.wick : col} strokeWidth={isLast && f >= 56 ? 5 : 2.4} />
            <rect x={x - cw * 0.3} width={cw * 0.6} y={y(Math.max(k.o, k.c))} height={Math.max(3, y(Math.min(k.o, k.c)) - y(Math.max(k.o, k.c)))} fill={col} rx={2} />
          </g>
        );
      })}
    </svg>
  );
};

const Stamp: React.FC<{ frame: number; at: number; text: string; color: string }> = ({ frame, at, text, color }) => {
  const f = frame - at;
  if (f < 0) return null;
  return (
    <div style={{
      position: "absolute", left: 0, right: 0, top: 96, display: "flex", justifyContent: "center",
      opacity: interpolate(f, [0, 6], [0, 1], clamp),
      scale: interpolate(f, [0, 11], [1.12, 1], { ...clamp, easing: snap }),
    }}>
      <div style={{ fontFamily: mono, fontWeight: 600, fontSize: 96, color, letterSpacing: "-0.02em", border: `3px solid ${color}`, padding: "10px 34px", borderRadius: 14, background: "rgba(9,11,15,0.88)" }}>
        {text}
      </div>
    </div>
  );
};

export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const CUT = 150;
  const second = frame >= CUT;
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: grotesk }}>
      <Chart frame={frame} start={second ? CUT - 30 : 20} shield={second} />
      {/* one-frame crimson flash on the stab */}
      {frame === 80 && <AbsoluteFill style={{ background: C.wick, opacity: 0.12 }} />}
      {!second && <Stamp frame={frame} at={82} text="LIQUIDATED  −$20.00" color={C.wick} />}
      {second && <Stamp frame={frame} at={CUT + 32} text="+$20.00  REFUNDED" color={C.shield} />}
      <div style={{ position: "absolute", left: X0, top: Y0 + H + 24, fontFamily: mono, fontSize: 28, color: C.ink3,
        opacity: interpolate(frame, [0, 12], [0, 1], clamp) }}>
        SOL-PERP 5x long, margin $20
      </div>
    </AbsoluteFill>
  );
};
