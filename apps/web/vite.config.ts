import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { themeBootScript } from "../../packages/ui/src/theme-boot.ts";

const API_TARGET = process.env.LUMIO_API_URL ?? "http://localhost:3001";

/** Inlines the theme boot script into <head> so the right theme paints on the first frame. */
function themeBoot(): Plugin {
  return {
    name: "lumio-theme-boot",
    transformIndexHtml: {
      order: "pre",
      handler: () => [{ tag: "script", children: themeBootScript, injectTo: "head-prepend" }],
    },
  };
}

/**
 * Serves a folder from a dependency as part of this app, in development and in the build, so that nothing is
 * fetched from a third party: the whiteboard's fonts and the background-effect runtime.
 */
function vendored(prefix: string, folder: string, contentType: (file: string) => string): Plugin {
  const root = fileURLToPath(new URL(folder, import.meta.url));
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  return {
    name: `lumio-vendored-${prefix}`,
    configureServer(server) {
      server.middlewares.use(`/${prefix}`, (request, response, next) => {
        const path = decodeURIComponent((request.url ?? "/").split("?")[0] ?? "/");
        const file = resolve(root, `.${path}`);
        if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        response.setHeader("Content-Type", contentType(file));
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const file of files(root)) {
        const name = relative(root, file).split(sep).join("/");
        this.emitFile({ type: "asset", fileName: `${prefix}/${name}`, source: readFileSync(file) });
      }
    },
  };
}

const excalidrawFonts = () => vendored("excalidraw/fonts", "./node_modules/@excalidraw/excalidraw/dist/prod/fonts", () => "font/woff2");

const visionRuntime = () =>
  vendored("vision/wasm", "./node_modules/@mediapipe/tasks-vision/wasm", (file) =>
    file.endsWith(".wasm") ? "application/wasm" : "text/javascript",
  );

export default defineConfig({
  // Relative base so the same build loads from file:// inside the Electron app.
  base: process.env.LUMIO_BASE ?? "/",
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    themeBoot(),
    excalidrawFonts(),
    visionRuntime(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: false },
      "/ws": { target: API_TARGET.replace(/^http/, "ws"), ws: true },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: false },
      "/ws": { target: API_TARGET.replace(/^http/, "ws"), ws: true },
    },
  },
  build: { target: "es2023", sourcemap: true },
});
