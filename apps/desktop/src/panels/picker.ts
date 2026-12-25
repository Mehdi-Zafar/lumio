import { el, followSystemTheme, type PickerSource } from "./panel-api";

followSystemTheme();

let selected: string | null = null;
const share = el("button", { class: "btn accent", type: "button" }, "Share");
share.disabled = true;
const cancel = el("button", { class: "btn", type: "button" }, "Cancel");
const scroll = el("div", { class: "scroll" });

document.body.append(
  el(
    "div",
    { class: "picker" },
    el("header", {}, el("h1", { id: "heading" }, "Share your screen"), el("p", {}, "Choose what everyone in the meeting will see.")),
    scroll,
    el("footer", {}, cancel, share),
  ),
);

function choose(id: string | null): void {
  window.lumioPanel.choose(id);
}

function section(heading: string, sources: PickerSource[]): HTMLElement | null {
  if (sources.length === 0) {
    return null;
  }
  const group = el("section", { "aria-label": heading }, el("h2", {}, heading));
  const grid = el("div", { class: "grid" });
  for (const source of sources) {
    const card = el(
      "button",
      { class: "source", type: "button", "aria-pressed": "false", "data-id": source.id },
      el("img", { src: source.thumbnail, alt: "" }),
      el("span", { title: source.name }, source.name),
    );
    card.addEventListener("click", () => {
      selected = source.id;
      share.disabled = false;
      for (const other of scroll.querySelectorAll<HTMLElement>(".source")) {
        other.setAttribute("aria-pressed", String(other.dataset.id === source.id));
      }
    });
    card.addEventListener("dblclick", () => choose(source.id));
    grid.append(card);
  }
  group.append(grid);
  return group;
}

window.lumioPanel.onSources((sources) => {
  const parts = [
    section(
      "Screens",
      sources.filter((source) => source.kind === "screen"),
    ),
    section(
      "Windows",
      sources.filter((source) => source.kind === "window"),
    ),
  ].filter((part): part is HTMLElement => part !== null);
  scroll.replaceChildren(...(parts.length > 0 ? parts : [el("p", { class: "empty" }, "Nothing is available to share.")]));
  scroll.querySelector<HTMLElement>(".source")?.focus();
});

share.addEventListener("click", () => choose(selected));
cancel.addEventListener("click", () => choose(null));
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    choose(null);
  }
});
