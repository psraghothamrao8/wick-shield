import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  define: { "process.env": {} },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
