import type { LayoutMode } from "./call-store";

export type ResolvedLayout = Exclude<LayoutMode, "auto">;

/** "auto" shows a grid for small calls and the speaker layout once there is a share or a group. */
export function resolveLayout(mode: LayoutMode, tileCount: number, hasScreenShare: boolean): ResolvedLayout {
  if (mode !== "auto") {
    return mode;
  }
  if (hasScreenShare) {
    return "speaker";
  }
  return tileCount <= 2 ? "grid" : "speaker";
}

/** How many tiles of at least `minWidth` × `minWidth * 9/16` fit, capped for performance. */
export function tilesPerPage(width: number, height: number, minWidth: number, gap = 16, cap = 25): number {
  if (width <= 0 || height <= 0) {
    return 1;
  }
  const minHeight = (minWidth * 9) / 16;
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
  const rows = Math.max(1, Math.floor((height + gap) / (minHeight + gap)));
  return Math.max(1, Math.min(cap, columns * rows));
}

export function paginate<T>(items: readonly T[], pageSize: number, page: number): { items: T[]; page: number; pages: number } {
  const size = Math.max(1, pageSize);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const clamped = Math.min(Math.max(0, page), pages - 1);
  return { items: items.slice(clamped * size, clamped * size + size), page: clamped, pages };
}

/**
 * Picks who is on the main stage: a pinned tile, else the newest screen share, else the person speaking
 * (sticky: it stays on the last speaker during silence and prefers remote people over yourself).
 */
export function pickMain(input: {
  pinned: string | null;
  keys: readonly string[];
  screenKeys: readonly string[];
  speakingRemoteKey: string | null;
  previousKey: string | null;
  firstRemoteKey: string | null;
  /** Your own camera tile: never kept on the main stage just for having been there while you were alone. */
  localKey?: string | null;
}): string | null {
  const exists = (key: string | null): key is string => key !== null && input.keys.includes(key);
  if (exists(input.pinned)) {
    return input.pinned;
  }
  const newestScreen = input.screenKeys[input.screenKeys.length - 1] ?? null;
  if (exists(newestScreen)) {
    return newestScreen;
  }
  if (exists(input.speakingRemoteKey)) {
    return input.speakingRemoteKey;
  }
  const previousIsSelf = input.previousKey !== null && input.previousKey === input.localKey && exists(input.firstRemoteKey);
  if (exists(input.previousKey) && !previousIsSelf) {
    return input.previousKey;
  }
  if (exists(input.firstRemoteKey)) {
    return input.firstRemoteKey;
  }
  return input.keys[0] ?? null;
}

/** Orders raised hands by the time they went up; returns identity -> 1-based position. */
export function handQueue(raised: ReadonlyArray<{ identity: string; at: number }>): Map<string, number> {
  const sorted = [...raised].sort((a, b) => a.at - b.at);
  return new Map(sorted.map((entry, index) => [entry.identity, index + 1]));
}
