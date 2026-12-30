// How long a line's ends are, and what happens when an arrow of a tolerance stack, or its gap, is too
// short for both: as on a drawing, its arrowheads go outside and point in at what it measures. Other
// lines never do that. Only numbers here; render.ts draws.
import type { Head, LineAnn, Point } from "./doc";
import { outward } from "./labelSpot";

export function headLen(kind: Head, w: number, s: number) {
  const base = Math.max(w * 3.2, 9) * s;
  switch (kind) {
    case "arrow":
    case "triangle":
    case "open":
      return base;
    case "circle":
    case "ring":
    case "square":
      return Math.max(w * 1.5, 4) * s;
    case "diamond":
      return Math.max(w * 2, 5) * s;
    case "bar":
      return Math.max(w * 2.4, 6) * s;
    default:
      return 0;
  }
}

export const barWidth = (w: number) => Math.max(1.5, w * 0.8);

/** How far in from the end of the line a head goes. */
export function headDepth(kind: Head, w: number, s: number) {
  const L = headLen(kind, w, s);
  return kind === "bar" ? barWidth(w) : kind === "open" ? L * 0.9 + w / 2 : kind === "ring" ? L * 0.8 + w * 0.3 : L;
}

/** How far the line stops short of its end so it doesn't poke through the head. */
export function trimFor(kind: Head, w: number, s: number) {
  const L = headLen(kind, w, s);
  switch (kind) {
    case "arrow":
      return L * 0.7;
    case "triangle":
      return L * 0.9;
    case "open":
      return w / 2;
    case "ring":
      return L;
    case "circle":
    case "square":
    case "diamond":
      return L * 0.6;
    case "bar":
      // The line's round end is level with the bar's outer edge.
      return Math.max(w, barWidth(w)) / 2;
    default:
      return 0;
  }
}

type Line = Pick<LineAnn, "x1" | "y1" | "x2" | "y2" | "cx" | "cy" | "width" | "start" | "end" | "startSize" | "headSize"> & { size?: number; stack?: unknown; gap?: unknown; side?: number };
/** One end: where it is, which way is out from the line, and how far out the line behind its
 *  arrowhead goes. Null for one that doesn't point, as a bar, which stays as it is. */
type End = { at: Point; out: Point; tail: Point | null; kind: Head; size: number };
export type Tight = { ends: [End, End]; /** Where its label goes on from, and which way. */ last: Point; out: Point; lifted: boolean };

const points = (k: Head) => k === "arrow" || k === "triangle" || k === "open";
/** How far out an arrowhead goes with the line behind it. */
export const tailLen = (k: Head, w: number, s: number) => headLen(k, w, s) + w * 3;

/** How a stack's arrow or gap is drawn when its two ends would run into each other. Null when they
 *  don't, for any other line, and while it's being drawn (`side`), so it doesn't flip as it gets longer. */
export function tight(a: Line): Tight | null {
  if (!(a.stack || a.gap) || a.cx != null || a.side !== undefined || a.start === "none" || a.end === "none" || !(points(a.start) || points(a.end))) return null;
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
  const [s1, s2] = [a.startSize ?? a.headSize, a.headSize];
  if (len < 1e-6 || len >= headDepth(a.start, a.width, s1) + headDepth(a.end, a.width, s2) + a.width) return null;
  const d = { x: (a.x2 - a.x1) / len, y: (a.y2 - a.y1) / len };
  // In a tolerance stack the ones before and after are in line with it, so it goes beside them.
  const n = outward(d);
  const up = a.stack ? (a.size ?? a.width * 4.8) * 2.4 : 0;
  const end = (x: number, y: number, k: 1 | -1, kind: Head, size: number): End => {
    const [at, out] = [{ x: x + n.x * up, y: y + n.y * up }, { x: d.x * k, y: d.y * k }];
    const far = tailLen(kind, a.width, size);
    return { at, out, kind, size, tail: points(kind) ? { x: at.x + out.x * far, y: at.y + out.y * far } : null };
  };
  // A vector's arrowhead still points the way it goes, so it comes in at the start and the bar goes to
  // the tip. The gap has one at each end and isn't a vector.
  const turn = !!a.stack && points(a.start) !== points(a.end);
  const [first, second] = [{ kind: a.start, size: s1 }, { kind: a.end, size: s2 }];
  const [p, q] = turn ? [second, first] : [first, second];
  const ends: [End, End] = [end(a.x1, a.y1, -1, p.kind, p.size), end(a.x2, a.y2, 1, q.kind, q.size)];
  const by = ends.find((e) => e.tail)!;
  return { ends, last: by.tail!, out: by.out, lifted: up > 0 };
}
