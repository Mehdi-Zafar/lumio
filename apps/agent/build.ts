import { readFileSync } from "node:fs";
import { build } from "esbuild";

// Two entry points: the worker, and the job module it loads in child processes. Workspace packages are
// bundled; third-party dependencies (some with native binaries) stay external.
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  dependencies?: Record<string, string>;
};
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => !name.startsWith("@lumio/"));

await build({
  entryPoints: ["src/index.ts", "src/agent.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external,
});
console.info("Agent bundled to dist/");
