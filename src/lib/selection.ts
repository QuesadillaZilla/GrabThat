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

// ---- Exact sizes and delays --------------------------------------------------------------------

/** In pixels of the finished picture. */
export type Size = { w: number; h: number };

/** Sizes people are asked for: video, social posts and link previews. */
export const SIZES: (Size & { name: string })[] = [
  { w: 1280, h: 720, name: "HD video" },
  { w: 1920, h: 1080, name: "Full HD video" },
  { w: 1080, h: 1080, name: "Square post" },
  { w: 1200, h: 630, name: "Link preview" },
];

/** The longest delay, in seconds; timed.rs keeps to the same. */
export const MAX_DELAY = 60;

/** A typed number that can be used: whole, and at least 1. */
export const whole = (n: number | null | undefined) => Number.isInteger(n) && n! >= 1;
export const fits = (s: Size, max: Size) => s.w <= max.w && s.h <= max.h;

/**
 * A box of an exact size around the pointer, kept on the screen. `perPoint` is how many of the
 * finished picture's pixels a point makes, and `scale` how many the screen has: the corner sits
 * on a whole screen pixel, so rounding can't change the size.
 */
export function sizedRect(size: Size, at: Point, perPoint: number, scale: number, width: number, height: number): Rect {
  const w = size.w / perPoint;
  const h = size.h / perPoint;
  const snap = (v: number) => Math.round(v * scale) / scale;
  return { x: snap(clamp(at.x - w / 2, 0, Math.max(0, width - w))), y: snap(clamp(at.y - h / 2, 0, Math.max(0, height - h))), w, h };
}
