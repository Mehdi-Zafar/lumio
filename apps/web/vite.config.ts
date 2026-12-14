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

const EXCALIDRAW_FONTS = fileURLToPath(new URL("./node_modules/@excalidraw/excalidraw/dist/prod/fonts", import.meta.url));

/**
 * Serves the whiteboard's fonts from this app, in development and in the build, so that drawing text never
 * fetches anything from a third party.
 */
function excalidrawFonts(): Plugin {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  return {
    name: "lumio-excalidraw-fonts",
    configureServer(server) {
      server.middlewares.use("/excalidraw/fonts", (request, response, next) => {
        const path = decodeURIComponent((request.url ?? "/").split("?")[0] ?? "/");
        const file = resolve(EXCALIDRAW_FONTS, `.${path}`);
        if (!file.startsWith(EXCALIDRAW_FONTS + sep) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        response.setHeader("Content-Type", "font/woff2");
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const file of files(EXCALIDRAW_FONTS)) {
        const name = relative(EXCALIDRAW_FONTS, file).split(sep).join("/");
        this.emitFile({ type: "asset", fileName: `excalidraw/fonts/${name}`, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig({
  // Relative base so the same build loads from file:// inside the Electron app.
  base: process.env.LUMIO_BASE ?? "/",
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    themeBoot(),
    excalidrawFonts(),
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
