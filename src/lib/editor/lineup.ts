// Lining things up: the guides an item snaps to while it's drawn, dragged or resized, and the panel's
// align and space-evenly buttons. Only numbers here, in image pixels; ./scene.svelte.ts draws.

import { bounds, dragRect, type Point, type Rect } from "./doc";

type Axis = "x" | "y";
/** A line things snap to: an edge or the middle of something, and how far that something reaches. */
export type Line = { axis: Axis; at: number; from: number; to: number; mid: boolean; /** The picture's own, not an item's. */ page: boolean };
export type Guide = { axis: Axis; at: number; from: number; to: number; page: boolean };
export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";

const LEN = { x: "w", y: "h" } as const;
const across = (a: Axis): Axis => (a === "x" ? "y" : "x");
const EDGES = [0, 0.5, 1];

/** One box around several. */
export const around = (all: Rect[]): Rect => bounds(all.flatMap((r) => [r.x, r.y, r.x + r.w, r.y + r.h]));

/** The edges and middles of `boxes`, to snap to: items, or the picture itself (`page`). */
export function linesOf(boxes: Rect[], page = false): Line[] {
  return boxes.flatMap((r) =>
    (["x", "y"] as const).flatMap((axis) => {
      const o = across(axis);
      return EDGES.map((f) => ({ axis, at: r[axis] + r[LEN[axis]] * f, from: r[o], to: r[o] + r[LEN[o]], mid: f === 0.5, page }));
    }),
  );
}

type Spot = { at: number; mid: boolean };
/** How far to the nearest line, if any is within `tol`: middles go to middles and edges to edges,
 *  or there'd be something to snap to everywhere. Of equals, the middle wins. */
function nearest(axis: Axis, spots: Spot[], lines: Line[], tol: number): { off: number; at: number } | null {
  let best: { off: number; at: number; mid: boolean } | null = null;
  for (const l of lines) {
    if (l.axis !== axis) continue;
    for (const s of spots) {
      if (l.mid !== s.mid) continue;
      const off = l.at - s.at;
      const far = Math.abs(off);
      if (far > tol) continue;
      const gain = best ? Math.abs(best.off) - far : Infinity;
      if (gain > 1e-6 || (gain > -1e-6 && l.mid && !best!.mid)) best = { off, at: l.at, mid: l.mid };
    }
  }
  return best;
}

/** The guide to show at `at`: it reaches over everything that lines up there. It counts as the
 *  picture's when that's among them. */
function guide(axis: Axis, at: number, box: Rect, lines: Line[]): Guide {
  const o = across(axis);
  let [from, to] = [box[o], box[o] + box[LEN[o]]];
  let page = false;
  for (const l of lines)
    if (l.axis === axis && Math.abs(l.at - at) < 0.01) {
      from = Math.min(from, l.from);
      to = Math.max(to, l.to);
      page ||= l.page;
    }
  return { axis, at, from, to, page };
}

/** What to add to a box being dragged so it lines up, and the guides that show it. */
export function snapMove(box: Rect, lines: Line[], tol: number): { dx: number; dy: number; guides: Guide[] } {
  const hit = (axis: Axis) => nearest(axis, EDGES.map((f) => ({ at: box[axis] + box[LEN[axis]] * f, mid: f === 0.5 })), lines, tol);
  const [x, y] = [hit("x"), hit("y")];
  const [dx, dy] = [x?.off ?? 0, y?.off ?? 0];
  const now = { ...box, x: box.x + dx, y: box.y + dy };
  return { dx, dy, guides: [...(x ? [guide("x", x.at, now, lines)] : []), ...(y ? [guide("y", y.at, now, lines)] : [])] };
}

/** A box being resized, turned by `rotation` radians around its top left corner. */
export type Turned = Rect & { rotation: number };
export type Resize = {
  /** Which way the handle in use pulls: -1 for left or top, 1 for right or bottom, 0 for neither. */
  sx: number;
  sy: number;
  /** Keeps its proportions. */
  ratio: boolean;
  /** Grows from its middle. */
  centered: boolean;
  /** An ellipse, which reaches less far than its box when it's turned. */
  round: boolean;
};

/** The upright box around a turned one. */
function seen(b: Turned, round: boolean): Rect {
  const [cos, sin] = [Math.cos(b.rotation), Math.sin(b.rotation)];
  const at = (u: number, v: number) => [b.x + u * cos - v * sin, b.y + u * sin + v * cos];
  if (!round) return bounds([[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]].flatMap(([u, v]) => at(u, v)));
  const [cx, cy] = at(b.w / 2, b.h / 2);
  const [rx, ry] = [Math.hypot((b.w / 2) * cos, (b.h / 2) * sin), Math.hypot((b.w / 2) * sin, (b.h / 2) * cos)];
  return { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 };
}

/** `b` made bigger, with the side or corner across from the handle staying where it is. */
function grow(b: Turned, { sx, sy, centered }: Resize, dw: number, dh: number): Turned {
  const [cos, sin] = [Math.cos(b.rotation), Math.sin(b.rotation)];
  const u = -dw * (centered ? 0.5 : sx < 0 ? 1 : 0);
  const v = -dh * (centered ? 0.5 : sy < 0 ? 1 : 0);
  return { ...b, x: b.x + u * cos - v * sin, y: b.y + u * sin + v * cos, w: b.w + dw, h: b.h + dh };
}

/** A box being resized, with the edges that move put on a line that's near. Turned, or keeping
 *  its proportions, one edge moves the others along, so only the nearest line counts. */
export function snapResize(box: Turned, how: Resize, lines: Line[], tol: number): { box: Turned; guides: Guide[] } {
  const EPS = 0.01;
  const corner = !!how.sx && !!how.sy;
  const size = Math.hypot(box.w, box.h) || 1;
  /** The ways it can change size. */
  const ways = corner && how.ratio ? [[box.w / size, box.h / size]] : [...(how.sx ? [[1, 0]] : []), ...(how.sy ? [[0, 1]] : [])];
  const edge = (b: Turned, axis: Axis, end: number) => {
    const r = seen(b, how.round);
    return r[axis] + (end ? r[LEN[axis]] : 0);
  };
  /** How to change its size so that an edge gets to `at`: the smallest change that does. */
  const reach = (b: Turned, axis: Axis, end: number, at: number): number[] | null => {
    const now = edge(b, axis, end);
    const g = ways.map(([w, h]) => (edge(grow(b, how, w * EPS, h * EPS), axis, end) - now) / EPS);
    const sum = g.reduce((t, v) => t + v * v, 0);
    if (sum < 1e-6) return null; // this edge stays put
    const k = (at - now) / sum;
    return [0, 1].map((i) => ways.reduce((t, w, j) => t + w[i] * g[j] * k, 0));
  };

  type Hit = { axis: Axis; end: number; at: number; off: number };
  const hits: Hit[] = [];
  for (const axis of ["x", "y"] as const) {
    let best: Hit | null = null;
    for (const end of [0, 1]) {
      const hit = nearest(axis, [{ at: edge(box, axis, end), mid: false }], lines, tol);
      if (!hit || (best && Math.abs(best.off) <= Math.abs(hit.off))) continue;
      const by = reach(box, axis, end, hit.at);
      // A shallow turn can take a big change to move an edge a little: that would jump.
      if (by && Math.hypot(by[0], by[1]) <= tol * 3) best = { axis, end, ...hit };
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => Math.abs(a.off) - Math.abs(b.off));
  const apart = Math.abs(Math.sin(2 * box.rotation)) < 1e-6 && !(corner && how.ratio);
  let now = box;
  const used = apart ? hits : hits.slice(0, 1);
  for (const h of used)
    // Twice: an ellipse's edges don't move evenly with its size.
    for (let i = 0; i < 2; i++) {
      const by = reach(now, h.axis, h.end, h.at);
      if (by) now = grow(now, how, by[0], by[1]);
    }
  if (now.w < 1 || now.h < 1) return { box, guides: [] };
  return { box: now, guides: used.map((h) => guide(h.axis, h.at, seen(now, how.round), lines)) };
}

/** Where a point goes so it lines up: an end of a line, or a corner of a box that's being drawn.
 *  A corner is only an edge, so it leaves the middles alone, as resizing does. */
export function snapPoint(p: Point, lines: Line[], tol: number, corner = false): { p: Point; guides: Guide[] } {
  const { dx, dy, guides } = snapMove({ ...p, w: 0, h: 0 }, corner ? lines.filter((l) => !l.mid) : lines, tol);
  return { p: { x: p.x + dx, y: p.y + dy }, guides };
}

/** The corner a box is being drawn to, from the one at `from`. A `square` one stays square. */
export function snapCorner(from: Point, p: Point, square: boolean, lines: Line[], tol: number): { p: Point; guides: Guide[] } {
  if (!square) return snapPoint(p, lines, tol, true);
  const r = dragRect(from.x, from.y, p.x, p.y, true);
  const [sx, sy] = [p.x < from.x ? -1 : 1, p.y < from.y ? -1 : 1];
  const { box, guides } = snapResize({ ...r, rotation: 0 }, { sx, sy, ratio: true, centered: false, round: false }, lines, tol);
  return { p: { x: from.x + sx * box.w, y: from.y + sy * box.h }, guides };
}

/** The end of a line that keeps its direction from `from`: it goes along it to the nearest guide. */
export function snapAlong(from: Point, p: Point, lines: Line[], tol: number): { p: Point; guides: Guide[] } {
  const len = Math.hypot(p.x - from.x, p.y - from.y);
  if (!len) return { p, guides: [] };
  const way = { x: (p.x - from.x) / len, y: (p.y - from.y) / len };
  let best: { axis: Axis; at: number; by: number } | null = null;
  for (const axis of ["x", "y"] as const) {
    if (Math.abs(way[axis]) < 0.01) continue; // it runs along these lines
    const hit = nearest(axis, [{ at: p[axis], mid: false }, { at: p[axis], mid: true }], lines, tol);
    const by = hit && hit.off / way[axis];
    if (by != null && (!best || Math.abs(by) < Math.abs(best.by))) best = { axis, at: hit!.at, by };
  }
  if (!best) return { p, guides: [] };
  const to = { x: p.x + way.x * best.by, y: p.y + way.y * best.by };
  return { p: to, guides: [guide(best.axis, best.at, { ...to, w: 0, h: 0 }, lines)] };
}

/** How far each box goes to line up with the others, within the box around them all. */
export function alignMoves(boxes: Rect[], to: AlignTo): { dx: number; dy: number }[] {
  const all = around(boxes);
  const axis: Axis = to === "left" || to === "center" || to === "right" ? "x" : "y";
  const f = to === "left" || to === "top" ? 0 : to === "center" || to === "middle" ? 0.5 : 1;
  return boxes.map((b) => {
    const by = all[axis] + all[LEN[axis]] * f - (b[axis] + b[LEN[axis]] * f);
    return axis === "x" ? { dx: by, dy: 0 } : { dx: 0, dy: by };
  });
}

/** How far each box goes so the gaps between them are the same. The first and last stay. */
export function spaceMoves(boxes: Rect[], axis: Axis): { dx: number; dy: number }[] {
  const len = LEN[axis];
  const order = boxes.map((b, i) => ({ b, i })).sort((p, q) => p.b[axis] + p.b[len] / 2 - (q.b[axis] + q.b[len] / 2));
  const moves = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (order.length < 3) return moves;
  const [first, last] = [order[0].b, order[order.length - 1].b];
  const gap = (last[axis] + last[len] - first[axis] - boxes.reduce((t, b) => t + b[len], 0)) / (boxes.length - 1);
  let at = first[axis];
  for (const { b, i } of order) {
    moves[i][axis === "x" ? "dx" : "dy"] = at - b[axis];
    at += b[len] + gap;
  }
  return moves;
}

/** Where something from another picture goes when it's pasted in place: how far to move `box`.
 *  `from` and `to` are the parts of the two pictures that show. Where the new one is smaller,
 *  what would land outside goes to the nearest spot inside. */
export function placeMove(box: Rect, from: Rect, to: Rect): { dx: number; dy: number } {
  const by = (axis: Axis) => {
    const len = LEN[axis];
    const shift = to[axis] - from[axis];
    if (to[len] >= from[len]) return shift;
    const at = Math.max(to[axis], Math.min(box[axis] + shift, to[axis] + to[len] - box[len]));
    return at - box[axis];
  };
  return { dx: by("x"), dy: by("y") };
}
