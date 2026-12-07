import { AbsoluteFill, Sequence, Series, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { Captions, voDuration } from "./ui/Captions";
import { Hook } from "./scenes/Hook";
import { Arithmetic } from "./scenes/Arithmetic";
import { Demo, type Segment } from "./scenes/Demo";
import { Settle } from "./scenes/Settle";
import { BuiltFor, Close } from "./scenes/Close";
import demoPlan from "./demo-plan.json";
import { FPS } from "./theme";

const f = (s: number) => Math.round(s * FPS);
const LEAD = 0.3; // seconds of picture before the voice starts

export const SCENES = (() => {
  const voEnd = demoPlan.vo.reduce((a: number, v: { at: number; id: string }) => Math.max(a, v.at + voDuration(v.id)), 0) + 1.0;
  const cuts = (demoPlan.segments as Segment[]).reduce((a, x) => a + x.dur, 0);
  const d3 = Math.max(voEnd, cuts);
  return [
    { id: "hook", dur: 8.0 },
    { id: "math", dur: voDuration("s2") + 1.0 },
    { id: "demo", dur: d3 },
    { id: "settle", dur: Math.max(15, voDuration("s4") + 1.2) },
    { id: "built", dur: voDuration("s5") + 1.2 },
    { id: "close", dur: Math.max(5, voDuration("s6") + 2.2) },
  ];
})();
export const TOTAL_FRAMES = SCENES.reduce((a, s) => a + f(s.dur), 0);

const Vo: React.FC<{ id: string; at?: number }> = ({ id, at = LEAD }) => (
  <Sequence from={f(at)} layout="none">
    <Audio src={staticFile(`vo/${id}.wav`)} />
  </Sequence>
);

export const WickShieldVideo: React.FC<{ url: string; repo: string }> = ({ url, repo }) => {
  const dur = Object.fromEntries(SCENES.map((s) => [s.id, f(s.dur)]));
  return (
    <AbsoluteFill style={{ background: "#090B0F" }}>
      <Audio src={staticFile("audio/bed.mp3")} volume={0.55} />
      <Series>
        <Series.Sequence durationInFrames={dur.hook} name="Hook">
          <Hook />
          <Sequence from={76} layout="none"><Audio src={staticFile("audio/hit.wav")} volume={0.9} /></Sequence>
          <Sequence from={182} layout="none"><Audio src={staticFile("audio/chime.wav")} volume={0.6} /></Sequence>
          <Vo id="s1" />
          <Captions id="s1" offsetSec={LEAD} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={dur.math} name="Arithmetic">
          <Arithmetic />
          <Vo id="s2" />
          <Captions id="s2" offsetSec={LEAD} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={dur.demo} name="Demo">
          <Demo segments={demoPlan.segments as Segment[]} />
          {demoPlan.vo.map((v: { id: string; at: number }) => (
            <Sequence key={v.id} from={f(v.at)} layout="none">
              <Audio src={staticFile(`vo/${v.id}.wav`)} />
              <Captions id={v.id} />
            </Sequence>
          ))}
        </Series.Sequence>
        <Series.Sequence durationInFrames={dur.settle} name="Settle">
          <Settle />
          <Vo id="s4" />
          <Captions id="s4" offsetSec={LEAD} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={dur.built} name="BuiltFor">
          <BuiltFor />
          <Vo id="s5" />
          <Captions id="s5" offsetSec={LEAD} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={dur.close} name="Close">
          <Close url={url} repo={repo} />
          <Vo id="s6" at={0.6} />
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
};
