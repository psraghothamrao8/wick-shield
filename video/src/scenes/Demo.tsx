import { AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { C, clamp, grotesk, mono } from "../theme";

/** A camera target in recording pixels (1600x900): centre point and zoom. */
export interface Shot { at: number; x: number; y: number; scale: number }
/** One cut from a recording. `from` and `dur` in seconds of the source. */
export interface Segment { src: string; from: number; dur: number; shots: Shot[]; chip?: string; skip?: string }

const ease = Easing.bezier(0.16, 1, 0.3, 1);

const Cut: React.FC<{ seg: Segment }> = ({ seg }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  // pick current and previous shot, ease between them over 12 frames
  let i = 0;
  for (let k = 0; k < seg.shots.length; k++) if (t >= seg.shots[k].at) i = k;
  const cur = seg.shots[i], prev = seg.shots[Math.max(0, i - 1)];
  const k = i === 0 ? 1 : interpolate(frame, [cur.at * fps, cur.at * fps + 12], [0, 1], { ...clamp, easing: ease });
  const s = prev.scale + (cur.scale - prev.scale) * k;
  const px = prev.x + (cur.x - prev.x) * k, py = prev.y + (cur.y - prev.y) * k;
  // put (px, py) at the centre of the 1600x900 shell at scale s
  const tx = s * (800 - px), ty = s * (450 - py);
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", inset: 0, scale: `${s}`, translate: `${tx}px ${ty}px` }}>
        <Video src={staticFile(seg.src)} trimBefore={Math.round(seg.from * fps)} muted style={{ width: 1600, height: 900 }} />
      </div>
    </AbsoluteFill>
  );
};

export const Demo: React.FC<{ segments: Segment[] }> = ({ segments }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let start = 0;
  const placed = segments.map((seg) => { const p = { seg, from: Math.round(start * fps), len: Math.round(seg.dur * fps) }; start += seg.dur; return p; });
  const active = placed.find((p) => frame >= p.from && frame < p.from + p.len);
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 1600, height: 900, border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden", position: "relative", background: C.bg }}>
        {placed.map((p, idx) => (
          <Sequence key={idx} from={p.from} durationInFrames={p.len} layout="absolute-fill">
            <Cut seg={p.seg} />
          </Sequence>
        ))}
      </div>
      <div style={{ position: "absolute", top: 50, left: 160, display: "flex", gap: 14, fontFamily: grotesk, fontSize: 26, color: C.ink2 }}>
        <span style={{ border: `1px solid ${C.line}`, borderRadius: 999, padding: "6px 16px", background: C.bg }}>Live on Solana devnet, unedited</span>
        <span style={{ border: `1px solid ${C.line}`, borderRadius: 999, padding: "6px 16px", background: C.bg }}>Devnet auto-signer, Solflare-ready</span>
      </div>
      {active?.seg.chip && (
        <div style={{ position: "absolute", top: 46, right: 160, fontFamily: mono, fontSize: 26, color: C.bg, background: C.shield, borderRadius: 10, padding: "10px 20px",
          opacity: interpolate(frame, [active.from + 4, active.from + 10], [0, 1], clamp) }}>
          {active.seg.chip}
        </div>
      )}
      {active?.seg.skip && (
        <div style={{ position: "absolute", top: 112, right: 160, fontFamily: mono, fontSize: 28, color: C.ink, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: "8px 16px",
          opacity: interpolate(frame, [active.from, active.from + 6, active.from + 50, active.from + 60], [0, 1, 1, 0], clamp) }}>
          {active.seg.skip}
        </div>
      )}
    </AbsoluteFill>
  );
};
