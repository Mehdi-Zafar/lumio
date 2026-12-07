import { THEME_STORAGE_KEY } from "./theme.ts";

/**
 * Tiny script inlined into <head> by the web app's Vite config. It runs before any CSS-dependent
 * paint, so the first frame already uses the right theme (no flash). Keep it dependency-free.
 */
export const themeBootScript = `(function(){try{var m=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(m!=="light"&&m!=="dark")m="system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.dataset.theme=d?"dark":"light";r.dataset.themeMode=m;var p=JSON.parse(localStorage.getItem("lumio.prefs")||"null");if(p&&typeof p==="object"){if(typeof p.accent==="string"&&/^#[0-9a-f]{6}$/i.test(p.accent))r.style.setProperty("--accent",p.accent);if(typeof p.radiusScale==="number")r.style.setProperty("--radius-scale",String(p.radiusScale));if(typeof p.density==="number")r.style.setProperty("--density",String(p.density));}}catch(e){document.documentElement.dataset.theme="light";}})();`;
