export interface Point { t: number; price: number; conf: number; pub?: number }

interface Props { points: Point[]; strike?: number; liq?: number; touched: boolean; below: boolean }

/** Live Pyth line with the cover strike. The strike line turns emerald once a touch is latched. */
export function PriceChart({ points, strike, liq, touched }: Props) {
  const W = 640, H = 260, P = 12;
  if (points.length < 2) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Waiting for Pyth prints">
        <text x={W / 2} y={H / 2} fill="var(--ink-3)" textAnchor="middle" fontFamily="var(--face-num)" fontSize="14">waiting for Pyth prints…</text>
      </svg>
    );
  }
  const prices = points.map((p) => p.price);
  const refs = [strike, liq].filter((v): v is number => typeof v === "number" && v > 0);
  let lo = Math.min(...prices, ...(strike ? [strike] : []));
  let hi = Math.max(...prices, ...(strike ? [strike] : []));
  const pad = Math.max((hi - lo) * 0.25, hi * 0.0004);
  lo -= pad; hi += pad;
  const x = (i: number) => P + (i / (points.length - 1)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const area = `${d} L${x(points.length - 1).toFixed(1)},${H - P} L${P},${H - P} Z`;
  void refs;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`SOL/USD ${last.price.toFixed(3)}${strike ? `, strike ${strike.toFixed(3)}` : ""}`}>
      <defs>
        <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--ink-2)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--ink-2)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#fill)" />
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="1.8" strokeLinejoin="round" />
      {strike && (
        <g>
          <line x1={P} x2={W - P} y1={y(strike)} y2={y(strike)} stroke={touched ? "var(--shield)" : "var(--wick)"} strokeWidth="1.6" strokeDasharray={touched ? "0" : "6 5"} />
          <text x={W - P} y={y(strike) - 6} fill={touched ? "var(--shield)" : "var(--wick)"} textAnchor="end" fontFamily="var(--face-num)" fontSize="12">
            {touched ? "latched" : "strike"} {strike.toFixed(3)}
          </text>
        </g>
      )}
      <circle cx={x(points.length - 1)} cy={y(last.price)} r="4" fill="var(--pyth)" />
    </svg>
  );
}
