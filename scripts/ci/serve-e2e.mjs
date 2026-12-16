// Use built assets to exclude HMR and lazy dependency scans from browser checks.
// The mocked entry never goes into desktop/dist.
import path from "node:path";
import { build, preview } from "vite";

for (const [app, port, entry] of [["browser-harness", 4173, "index.html"], ["desktop", 4174, "e2e/index.html"]]) {
  const root = path.resolve("apps", app);
  const outDir = path.resolve("test-results", "e2e-build", app);
  const config = { root, build: { outDir, rollupOptions: { input: path.join(root, entry) } } };
  await build(config);
  await preview({ ...config, preview: { host: "127.0.0.1", port, strictPort: true } });
}
