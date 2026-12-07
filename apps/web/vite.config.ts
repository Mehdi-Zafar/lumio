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

export default defineConfig({
  // Relative base so the same build loads from file:// inside the Electron app.
  base: process.env.LUMIO_BASE ?? "/",
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    themeBoot(),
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
