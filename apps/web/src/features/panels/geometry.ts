import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, type FloatRect, type PanelSide } from "@lumio/shared";

export const FLOAT_MIN = { width: 280, height: 280 };
/** Space kept between a floating panel and the edge of the window. */
const MARGIN = 8;

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/** Keeps a floating panel inside the window, shrinking it if the window is smaller than it was. */
export function clampRect(rect: FloatRect, window: { width: number; height: number }): FloatRect {
  const width = between(rect.width, FLOAT_MIN.width, window.width - MARGIN * 2);
  const height = between(rect.height, FLOAT_MIN.height, window.height - MARGIN * 2);
  return {
    x: between(rect.x, MARGIN, window.width - width - MARGIN),
    y: between(rect.y, MARGIN, window.height - height - MARGIN),
    width,
    height,
  };
}

/** The docked panel's width after dragging its inner edge sideways. Never more than half the window. */
export function resizedWidth(width: number, dragX: number, side: PanelSide, windowWidth: number): number {
  const wanted = width + (side === "right" ? -dragX : dragX);
  return Math.round(between(wanted, PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, windowWidth / 2)));
}
