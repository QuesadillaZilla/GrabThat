// The capture overlay's selection geometry (Overlay.svelte), kept apart from the page so it
// can be tested on its own. All in CSS pixels of the overlay window.

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
/** A window on the display, front to back as the overlay is given them. */
export type Win = { id: number; x: number; y: number; w: number; h: number; app: string; title: string };

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * The selection from where the drag started to the pointer (plus any arrow-key nudges), kept
 * on the screen. With `square` (⇧ held) the far corner moves out to the longer side, in the
 * direction the pointer went; a pointer still on the anchor squares out down and right.
 */
export function selectionRect(anchor: Point, mouse: Point, nudge: Point, square: boolean, width: number, height: number): Rect {
  let cx = mouse.x + nudge.x;
  let cy = mouse.y + nudge.y;
  if (square) {
    const side = Math.max(Math.abs(cx - anchor.x), Math.abs(cy - anchor.y));
    cx = anchor.x + Math.sign(cx - anchor.x || 1) * side;
    cy = anchor.y + Math.sign(cy - anchor.y || 1) * side;
  }
  const x1 = clamp(Math.min(anchor.x, cx), 0, width);
  const y1 = clamp(Math.min(anchor.y, cy), 0, height);
  const x2 = clamp(Math.max(anchor.x, cx), 0, width);
  const y2 = clamp(Math.max(anchor.y, cy), 0, height);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** An arrow key while dragging moves the whole selection by a point: the anchor and the far
 *  corner (the pointer plus the nudge) both shift by the step. */
export function nudged(anchor: Point, nudge: Point, step: Point): { anchor: Point; nudge: Point } {
  return {
    anchor: { x: anchor.x + step.x, y: anchor.y + step.y },
    nudge: { x: nudge.x + step.x, y: nudge.y + step.y },
  };
}

/** Space held while dragging: the anchor follows the pointer, so the selection moves whole. */
export function moved(anchor: Point, from: Point, to: Point): Point {
  return { x: anchor.x + to.x - from.x, y: anchor.y + to.y - from.y };
}

/** The frontmost window under a point (right and bottom edges are outside it). */
export function windowAt(windows: Win[], x: number, y: number): Win | null {
  return windows.find((w) => x >= w.x && x < w.x + w.w && y >= w.y && y < w.y + w.h) ?? null;
}
