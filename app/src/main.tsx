import "./polyfills";
import "./styles/tokens.css";
import "./styles/app.css";

// Buffer must exist before any Solana module is evaluated, so the app loads after the polyfill.
import("./boot").then(({ boot }) => boot());
