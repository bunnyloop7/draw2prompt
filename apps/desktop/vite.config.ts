import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  root: fileURLToPath(new URL(".", import.meta.url)),
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true
  },
  resolve: {
    alias: {
      "@draw2prompt/core": fileURLToPath(
        new URL("../../packages/core/src/index.ts", import.meta.url)
      )
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});
