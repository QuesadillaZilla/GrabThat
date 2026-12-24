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

// ---- Adjusting a selection after the drag --------------------------------------------------------

/** An edge or corner to pull, by compass point. */
export type Handle = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
export const HANDLES: Handle[] = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];

/** As small as pulling an edge makes a selection, in points (unless it began smaller). */
const LEAST = 10;

/** A selection with one edge or corner pulled by some way. The opposite side stays where it is,
 *  and the pulled one stops at the screen's edge. `square` (⇧ held) is for the corners. */
export function resized(r: Rect, handle: Handle, by: Point, square: boolean, width: number, height: number): Rect {
  const [west, east, north, south] = ["w", "e", "n", "s"].map((d) => handle.includes(d));
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  // The most each side can grow to before the screen ends.
  const mostW = west ? right : width - r.x;
  const mostH = north ? bottom : height - r.y;
  let w = clamp(r.w + (west ? -by.x : east ? by.x : 0), Math.min(LEAST, r.w), mostW);
  let h = clamp(r.h + (north ? -by.y : south ? by.y : 0), Math.min(LEAST, r.h), mostH);
  if (square && (west || east) && (north || south)) w = h = Math.min(Math.max(w, h), mostW, mostH);
  return { x: west ? right - w : r.x, y: north ? bottom - h : r.y, w, h };
}

/** A selection moved whole, kept on the screen. */
export function shifted(r: Rect, by: Point, width: number, height: number): Rect {
  return { ...r, x: clamp(r.x + by.x, 0, Math.max(0, width - r.w)), y: clamp(r.y + by.y, 0, Math.max(0, height - r.h)) };
}

/** Where the controls sit on a selection: the middle of the capture button, and whether the label
 *  goes under it. Below the selection if there's room, else above it, else inside at the bottom. */
export function controlsAt(r: Rect, width: number, height: number): Point & { place: "below" | "above" | "inside" } {
  const GAP = 60; // from the selection's edge to the middle of the button
  const REACH = 92; // from there to the far side of the label
  const HALF = 150; // half the controls' width, and a little air
  const x = clamp(r.x + r.w / 2, HALF, Math.max(HALF, width - HALF));
  const bottom = r.y + r.h;
  if (bottom + GAP + REACH <= height) return { x, y: bottom + GAP, place: "below" };
  if (r.y - GAP - REACH >= 0) return { x, y: r.y - GAP, place: "above" };
  return { x, y: Math.min(bottom, height) - GAP, place: "inside" };
}
