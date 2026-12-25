import { readFileSync } from "node:fs";
import { build } from "esbuild";

// Bundle the API and the workspace packages it imports (they ship TypeScript source);
// third-party dependencies stay external and are installed in the runtime image.
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  dependencies?: Record<string, string>;
};
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => !name.startsWith("@lumio/"));

await build({
  // Production applies migrations with the same image (see deploy/compose.yml).
  entryPoints: { index: "src/index.ts", migrate: "../../packages/db/src/migrate.ts" },
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  packages: "bundle",
  external: [...external, "drizzle-orm", "postgres"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.info("API bundled to dist/");
