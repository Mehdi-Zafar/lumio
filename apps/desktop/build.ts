import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build, type BuildOptions } from "esbuild";

// Bundles the desktop app into dist/: the main process, the preload script and the three local pages.
// Everything except Electron itself is bundled in, so the installer carries no node_modules.
const dist = new URL("./dist/", import.meta.url);
rmSync(dist, { recursive: true, force: true });
mkdirSync(new URL("panels/", dist), { recursive: true });

const node: BuildOptions = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: true,
  external: ["electron"],
  logLevel: "warning",
};

await build({ ...node, entryPoints: ["src/main/index.ts"], outfile: "dist/main.cjs" });
await build({ ...node, entryPoints: ["src/preload/index.ts"], outfile: "dist/preload.cjs" });
await build({
  entryPoints: { mini: "src/panels/mini.ts", picker: "src/panels/picker.ts", setup: "src/panels/setup.ts" },
  outdir: "dist/panels",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome140",
  sourcemap: false,
  logLevel: "warning",
});

copyFileSync(new URL("../../packages/ui/src/tokens.css", import.meta.url), new URL("panels/tokens.css", dist));
copyFileSync(new URL("src/panels/panel.css", import.meta.url), new URL("panels/panel.css", dist));
copyFileSync(new URL("../web/public/icons/icon-512.png", import.meta.url), new URL("icon.png", dist));

const page = (title: string, script: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src data:" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="stylesheet" href="tokens.css" />
    <link rel="stylesheet" href="panel.css" />
  </head>
  <body>
    <script src="${script}.js"></script>
  </body>
</html>
`;
writeFileSync(new URL("panels/mini.html", dist), page("Lumio call controls", "mini"));
writeFileSync(new URL("panels/picker.html", dist), page("Share your screen", "picker"));
writeFileSync(new URL("panels/setup.html", dist), page("Lumio", "setup"));

// What this build points at, if the person building it chose to say (both are optional).
writeFileSync(
  new URL("app-config.json", dist),
  JSON.stringify({ serverUrl: process.env.LUMIO_BUILD_SERVER_URL ?? null, updateUrl: process.env.LUMIO_BUILD_UPDATE_URL ?? null }, null, 2),
);
console.info("Desktop app bundled to dist/");
