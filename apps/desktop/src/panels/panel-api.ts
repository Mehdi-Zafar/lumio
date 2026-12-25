import type { CallShellState } from "@lumio/shared";

export type PickerSource = { id: string; name: string; kind: "screen" | "window"; thumbnail: string };

/** What the preload exposes to the app's local pages as `window.lumioPanel`. */
export type PanelApi = {
  onState(listener: (state: CallShellState | null) => void): () => void;
  command(command: "toggle-mute" | "toggle-camera" | "leave" | "expand"): void;
  onSources(listener: (sources: PickerSource[]) => void): () => void;
  choose(id: string | null): void;
  setupInfo(): Promise<{ server: string | null } | null>;
  saveServer(input: string): Promise<{ ok: boolean; error?: string }>;
  retry(): void;
};

declare global {
  interface Window {
    lumioPanel: PanelApi;
  }
}

/** The pages follow the system's light or dark setting, like the app's own "system" theme. */
export function followSystemTheme(): void {
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    document.documentElement.dataset.theme = query.matches ? "dark" : "light";
  };
  apply();
  query.addEventListener("change", apply);
}

/** A small DOM helper so pages build elements without innerHTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value !== undefined) {
      node.setAttribute(key, value);
    }
  }
  node.append(...children);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** An icon from path data (Lucide, ISC licence): each entry is the "d" of a path or a `[tag, attributes]` shape. */
export function icon(shapes: ReadonlyArray<string | readonly [string, Record<string, string>]>): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const shape of shapes) {
    const [tag, attributes] = typeof shape === "string" ? (["path", { d: shape }] as const) : shape;
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) {
      node.setAttribute(key, value);
    }
    svg.append(node);
  }
  return svg;
}
