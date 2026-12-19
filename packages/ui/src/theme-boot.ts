import { APPEARANCE_STORAGE_KEY, THEME_STORAGE_KEY } from "./theme.ts";

/**
 * Tiny script inlined into <head> by the web app's Vite config. It runs before any CSS-dependent
 * paint, so the first frame already uses the right theme and appearance (no flash). Keep it dependency-free.
 */
export const themeBootScript = `(function(){try{var m=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(m!=="light"&&m!=="dark")m="system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.dataset.theme=d?"dark":"light";r.dataset.themeMode=m;var p=JSON.parse(localStorage.getItem(${JSON.stringify(
  APPEARANCE_STORAGE_KEY,
)})||"null");if(p&&typeof p==="object"){var hex=function(v){return typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v)};if(hex(p.accent)&&hex(p.onAccent)&&hex(p.accentTextDark)&&hex(p.accentTextLight)){r.style.setProperty("--accent",p.accent);r.style.setProperty("--on-accent",p.onAccent);r.style.setProperty("--accent-text-dark",p.accentTextDark);r.style.setProperty("--accent-text-light",p.accentTextLight);r.dataset.accent="custom";}if(typeof p.radiusScale==="number")r.style.setProperty("--radius-scale",String(p.radiusScale));if(typeof p.density==="number")r.style.setProperty("--density-choice",String(p.density));if(typeof p.ambience==="string")r.dataset.ambience=p.ambience;if(typeof p.dock==="string")r.dataset.dock=p.dock;}}catch(e){document.documentElement.dataset.theme="light";}})();`;
