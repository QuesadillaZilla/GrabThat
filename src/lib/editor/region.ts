// What a highlight, blur or spotlight covers (PRD ED-31): a rectangle, an ellipse, a polygon, or
// a strip for each line of text. Corners and strips are kept as parts of the item's box, 0 to 1,
// so moving and resizing it need nothing more.

import type { Context } from "konva/lib/Context";
import type { Mask, Rect } from "./doc";
import { inMask } from "./selection";

export type AreaShape = "rect" | "rounded" | "ellipse" | "polygon";
export type Form = {
  /** None means a rectangle. */
  shape?: AreaShape;
  /** A polygon's corners: x, y, … */
  pts?: number[];
  /** Strips over lines of text: x, y, w, h, … They go before `shape`, which rounds them. */
  rows?: number[];
};

/** Room around the words when following them, for a line 1 tall. A blur has the most to spare. */
export const ROOM = { highlighter: 0.06, blur: 0.2, spotlight: 0.12 };

type Ctx = CanvasRenderingContext2D | Context;

/** Not simply its whole box. */
export const isShaped = (a: Form) => !!a.rows || a.shape === "ellipse" || (a.shape === "polygon" && !!a.pts) || a.shape === "rounded";

/** Whether text can be followed with this shape: strips are straight or rounded. */
export const canFollow = (shape: unknown) => shape === undefined || shape === "rect" || shape === "rounded";

/** The strips on the page. */
export function rowsOf(a: Rect & Form): Rect[] {
  const out: Rect[] = [];
  for (let i = 0; a.rows && i + 3 < a.rows.length; i += 4) out.push({ x: a.x + a.rows[i] * a.w, y: a.y + a.rows[i + 1] * a.h, w: a.rows[i + 2] * a.w, h: a.rows[i + 3] * a.h });
  return out;
}

/** The box around strips, and them as parts of it. */
export function fromRows(rows: Rect[]): Rect & { rows: number[] } {
  const x = Math.min(...rows.map((r) => r.x));
  const y = Math.min(...rows.map((r) => r.y));
  const w = Math.max(...rows.map((r) => r.x + r.w)) - x;
  const h = Math.max(...rows.map((r) => r.y + r.h)) - y;
  return { x, y, w, h, rows: rows.flatMap((r) => [(r.x - x) / (w || 1), (r.y - y) / (h || 1), r.w / (w || 1), r.h / (h || 1)]) };
}

/** The box around a polygon's corners on the page, and them as parts of it. */
export function fromCorners(pts: number[]): Rect & { pts: number[] } {
  const xs = pts.filter((_, i) => i % 2 === 0);
  const ys = pts.filter((_, i) => i % 2 === 1);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  return { x, y, w, h, pts: pts.map((v, i) => (i % 2 ? (v - y) / (h || 1) : (v - x) / (w || 1))) };
}

function box(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** The outlines that make up an area filling w × h, each to be added to a path. Strips may touch
 *  or overlap, so they're separate. */
export function outlines(a: Form, w: number, h: number, px: number): ((c: Ctx) => void)[] {
  const round = (most: number, bw: number, bh: number) => (a.shape === "rounded" ? Math.min(most * px, Math.min(Math.abs(bw), Math.abs(bh)) / 2) : 0);
  if (a.rows) return rowsOf({ x: 0, y: 0, w, h, rows: a.rows }).map((r) => (c) => box(c, r.x, r.y, r.w, r.h, round(5, r.w, r.h)));
  if (a.shape === "ellipse") return [(c) => (c.moveTo(w, h / 2), c.ellipse(w / 2, h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2))];
  const { pts } = a;
  if (a.shape === "polygon" && pts)
    return [
      (c) => {
        for (let i = 0; i + 1 < pts.length; i += 2) i ? c.lineTo(pts[i] * w, pts[i + 1] * h) : c.moveTo(pts[0] * w, pts[1] * h);
        c.closePath();
      },
    ];
  return [(c) => box(c, 0, 0, w, h, round(12, w, h))];
}

/** Adds the whole area to a path. */
export const trace = (c: Ctx, a: Form, w: number, h: number, px: number) => outlines(a, w, h, px).forEach((o) => o(c));

/** How much of a box the area covers, 0 to 1. */
export function covered(a: Rect & Form, r: Rect): number {
  const mask: Mask | undefined = a.shape === "ellipse" ? "ellipse" : a.shape === "polygon" ? a.pts : undefined;
  const rows = a.rows ? rowsOf(a) : null;
  const on = (x: number, y: number) => (rows ? rows.some((b) => inMask(b, undefined, x, y)) : inMask(a, mask, x, y));
  // A pixel in from the edge, where rounding could go either way.
  const [ix, iy] = [Math.min(1, r.w / 4), Math.min(1, r.h / 4)];
  let n = 0;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 4; j++) if (on(r.x + ix + ((r.w - ix * 2) * i) / 12, r.y + iy + ((r.h - iy * 2) * j) / 4)) n++;
  return n / 65;
}
