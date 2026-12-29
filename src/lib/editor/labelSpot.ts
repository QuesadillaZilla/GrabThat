// Where a line's label goes, from the middle of what shows of the line between its ends: on it, beside it when the line is too short for
// it, or where it was dragged to. Off the line, a leader connects them. Only numbers here;
// render.ts draws.

import type { Point, Rect } from "./doc";

/** How far a box goes from its middle, along `d`. */
export const reach = (w: number, h: number, d: Point) => Math.min(w / 2 / (Math.abs(d.x) || 1e-9), h / 2 / (Math.abs(d.y) || 1e-9));

/** Straight out from a line that runs along `d`, on the side a label goes: above it, or right of
 *  one that's upright or nearly. */
export function outward(d: Point): Point {
  const n = { x: d.y, y: -d.x };
  const back = Math.abs(d.x) < 0.26 ? n.x < 0 : n.y > 0;
  return back ? { x: -n.x, y: -n.y } : n;
}

/** Beside the line, `clear` away from its middle. */
export function beside(d: Point, w: number, h: number, clear: number): Point {
  const n = outward(d);
  const far = (Math.abs(n.x) * w + Math.abs(n.y) * h) / 2 + clear;
  return { x: n.x * far, y: n.y * far };
}

/** Where a label being dragged goes: back on the line within `back` of its middle, or straight out
 *  from it when that's within `near` (0 to leave it where it is). */
export function caught(o: Point, d: Point, near: number, back: number): Point {
  if (Math.hypot(o.x, o.y) < back) return { x: 0, y: 0 };
  const n = outward(d);
  const far = o.x * n.x + o.y * n.y;
  const out = { x: n.x * far, y: n.y * far };
  return Math.hypot(o.x - out.x, o.y - out.y) < near && Math.abs(far) > near ? out : o;
}

/** Where the leader from `m` meets the label's box, or null when the label is on that point. */
export function leaderTo(m: Point, b: Rect): Point | null {
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const [dx, dy] = [c.x - m.x, c.y - m.y];
  const k = 1 - reach(b.w, b.h, { x: dx, y: dy });
  return k > 0.001 ? { x: m.x + dx * k, y: m.y + dy * k } : null;
}

/** How far along a line its label goes, from 0 to 1: halfway between the ends' inner sides, so the
 *  line that shows is as long on both sides of it. `start` and `end` are how far in each end goes. */
export const centerAt = (len: number, start: number, end: number) => (len ? Math.max(0.15, Math.min(0.85, 0.5 + (start - end) / 2 / len)) : 0.5);
