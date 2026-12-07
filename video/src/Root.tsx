import { Composition, Folder } from "remotion";
import { WickShieldVideo, TOTAL_FRAMES } from "./WickShieldVideo";
import { Hook } from "./scenes/Hook";
import { Arithmetic } from "./scenes/Arithmetic";
import { Settle } from "./scenes/Settle";
import { BuiltFor, Close } from "./scenes/Close";

const props = { url: "wick-shield (devnet app)", repo: "github.com/psraghothamrao8/wick-shield" };

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="WickShield" component={WickShieldVideo} width={1920} height={1080} fps={30} durationInFrames={TOTAL_FRAMES} defaultProps={props} />
    <Folder name="Scenes">
      <Composition id="Hook" component={Hook} width={1920} height={1080} fps={30} durationInFrames={200} />
      <Composition id="Arithmetic" component={Arithmetic} width={1920} height={1080} fps={30} durationInFrames={460} />
      <Composition id="Settle" component={Settle} width={1920} height={1080} fps={30} durationInFrames={470} />
      <Composition id="BuiltFor" component={BuiltFor} width={1920} height={1080} fps={30} durationInFrames={240} />
      <Composition id="Close" component={Close} width={1920} height={1080} fps={30} durationInFrames={160} defaultProps={props} />
    </Folder>
  </>
);
