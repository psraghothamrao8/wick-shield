import { loadFont as loadGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { Easing } from "remotion";

export const grotesk = loadGrotesk("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;

export const C = {
  bg: "#090B0F",
  panel: "#12161F",
  panel2: "#171C27",
  line: "#222938",
  ink: "#E6EDF3",
  ink2: "#A7B0C0",
  ink3: "#6B7486",
  wick: "#FF3B5C",
  shield: "#00E599",
  pyth: "#F5A623",
};

export const FPS = 30;
/** Expo-out snap with no bounce (Gemini's motion note). */
export const snap = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
