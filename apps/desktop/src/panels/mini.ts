import type { CallShellState } from "@lumio/shared";
import { el, followSystemTheme, icon } from "./panel-api";

followSystemTheme();

const MIC = [
  "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z",
  "M19 10v2a7 7 0 0 1-14 0v-2",
  ["line", { x1: "12", x2: "12", y1: "19", y2: "22" }],
] as const;
const MIC_OFF = [
  ["line", { x1: "2", x2: "22", y1: "2", y2: "22" }],
  "M18.89 13.23A7.12 7.12 0 0 0 19 12v-2",
  "M5 10v2a7 7 0 0 0 12 5",
  "M15 9.34V5a3 3 0 0 0-5.68-1.33",
  "M9 9v3a3 3 0 0 0 5.12 2.12",
  ["line", { x1: "12", x2: "12", y1: "19", y2: "22" }],
] as const;
const VIDEO = ["m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5", ["rect", { x: "2", y: "6", width: "14", height: "12", rx: "2" }]] as const;
const VIDEO_OFF = [
  "M10.66 5H14a2 2 0 0 1 2 2v2.34l1 1L22 7v10",
  "M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2l10 10Z",
  ["line", { x1: "2", x2: "22", y1: "2", y2: "22" }],
] as const;
const LEAVE = [
  "M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91",
  ["line", { x1: "22", x2: "2", y1: "2", y2: "22" }],
] as const;
const EXPAND = [
  ["polyline", { points: "15 3 21 3 21 9" }],
  ["polyline", { points: "9 21 3 21 3 15" }],
  ["line", { x1: "21", x2: "14", y1: "3", y2: "10" }],
  ["line", { x1: "3", x2: "10", y1: "21", y2: "14" }],
] as const;

const title = el("div", { class: "title" });
const sub = el("div", { class: "sub" });
const mute = el("button", { class: "btn", type: "button" });
const camera = el("button", { class: "btn", type: "button" });
const leave = el("button", { class: "btn danger", type: "button", "aria-label": "Leave meeting", title: "Leave meeting" }, icon(LEAVE));
const expand = el("button", { class: "btn", type: "button", "aria-label": "Back to Lumio", title: "Back to Lumio" }, icon(EXPAND));

mute.addEventListener("click", () => window.lumioPanel.command("toggle-mute"));
camera.addEventListener("click", () => window.lumioPanel.command("toggle-camera"));
leave.addEventListener("click", () => window.lumioPanel.command("leave"));
expand.addEventListener("click", () => window.lumioPanel.command("expand"));

document.body.append(
  el("div", { class: "mini", role: "group", "aria-label": "Call controls" }, el("div", { class: "info" }, title, sub), el("div", { class: "controls" }, mute, camera, leave, expand)),
);

let state: CallShellState | null = null;

function elapsed(since: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function render(): void {
  if (!state) {
    return;
  }
  title.textContent = state.title;
  sub.textContent = `${state.speaker ? `${state.speaker} speaking · ` : ""}${elapsed(state.startedAt)}`;
  mute.replaceChildren(icon(state.muted ? MIC_OFF : MIC));
  mute.setAttribute("aria-label", state.muted ? "Unmute" : "Mute");
  mute.setAttribute("title", state.muted ? "Unmute" : "Mute");
  mute.dataset.off = String(state.muted);
  camera.replaceChildren(icon(state.cameraOn ? VIDEO : VIDEO_OFF));
  camera.setAttribute("aria-label", state.cameraOn ? "Turn camera off" : "Turn camera on");
  camera.setAttribute("title", state.cameraOn ? "Turn camera off" : "Turn camera on");
  camera.dataset.off = String(!state.cameraOn);
}

window.lumioPanel.onState((next) => {
  state = next;
  render();
});
window.setInterval(render, 1000);
