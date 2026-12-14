/**
 * How the whiteboard is shared: every shape is one entry in a shared map, keyed by id. Shapes carry a version
 * number that rises on each change, so the newer copy wins wherever two meet.
 */
export type BoardElement = {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  /** Stacking order, as a sortable string. */
  index?: string | null;
};

/** Shapes a browser may put on the shared board. Embeds, images and frames of web pages are not accepted. */
const ALLOWED = new Set(["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text", "frame"]);

export const isAllowedElement = (element: BoardElement) => ALLOWED.has(element.type);

/** Same rule as the drawing library: higher version first, then the lower nonce breaks a tie. */
export function isNewer(candidate: BoardElement, current: BoardElement): boolean {
  return candidate.version > current.version || (candidate.version === current.version && candidate.versionNonce < current.versionNonce);
}

/** The shapes on this screen that the shared copy does not have yet. */
export function changedElements<T extends BoardElement>(local: readonly T[], shared: (id: string) => T | undefined): T[] {
  return local.filter((element) => {
    const known = shared(element.id);
    return isAllowedElement(element) && (!known || isNewer(element, known));
  });
}

/** What this screen should show after receiving the shared shapes, in stacking order. */
export function mergeElements<T extends BoardElement>(local: readonly T[], shared: Iterable<T>): T[] {
  const merged = new Map(local.map((element) => [element.id, element]));
  for (const element of shared) {
    const mine = merged.get(element.id);
    if (isAllowedElement(element) && (!mine || isNewer(element, mine))) {
      merged.set(element.id, element);
    }
  }
  const order = (element: T) => element.index ?? "";
  return [...merged.values()].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
}
