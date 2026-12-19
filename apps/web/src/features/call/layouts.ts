import type { LayoutName } from "@lumio/shared";

export const LAYOUTS: Array<{ value: LayoutName; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "grid", label: "Grid" },
  { value: "speaker", label: "Speaker" },
  { value: "sidebar", label: "Sidebar" },
  { value: "spotlight", label: "Spotlight" },
];
