// Cut out a section (PRD ED-16): removes a horizontal or vertical band from the image and joins
// the two sides, either flush or with a wavy or zigzag gap that shows something was cut. Cuts
// are kept in the document (the original image is untouched) and applied in order; each one is
// in the coordinates left by the cuts before it, the same space the annotations live in.

import { LONG } from "./effects";
import { fromCorners, fromRows, rowsOf, type Form } from "./region";
import { turnedBox, type Ann, type Doc, type Rect } from "./doc";

export type Seam = "straight" | "wave" | "zigzag" | "torn";
export const SEAMS: [Seam, string][] = [["straight", "Straight"], ["wave", "Wave"], ["zigzag", "Zigzag"], ["torn", "Torn"]];

export type Cut = {
  /** "y" removes rows (a horizontal band, joining top and bottom); "x" removes columns. */
  axis: "x" | "y";
  /** Where the band starts, and how long it is along the axis, in image pixels. */
  at: number;
  size: number;
  seam: Seam;
  /** Space left between the two sides (0 for a straight seam). */
  gap: number;
  /** Depth of the wave or zigzag teeth. */
  depth: number;
  /** How long each wave or tooth is, in depths. Not there before 0.4.2: OLD_LONG. */
  long?: number;
  /** The picture was turned or flipped since: the teeth's two sides trade places, or run from
   *  the seam's other end, so it looks the same as it did (turn.ts). */
  swap?: boolean;
  back?: boolean;
};

/** Teeth sizes for a styled seam, from the image's pixels per point. */
const OLD_LONG = 3.2;
export function seamSize(seam: Seam, px: number): { gap: number; depth: number; long?: number } {
  return seam === "straight" ? { gap: 0, depth: 0 } : { gap: Math.round(5 * px), depth: Math.round(6 * px), ...(seam === "torn" ? {} : { long: LONG[seam] }) };
}

/** How far a point moves along the axis. Points in the band collapse onto the seam. */
export function mapPos(c: Cut, p: number): number {
  if (p <= c.at) return p;
  if (p >= c.at + c.size) return p - c.size + c.gap;
  return c.at + c.gap / 2;
}

/** The reverse of `mapPos`, for taking cuts away again. */
export function unmapPos(c: Cut, p: number): number {
  if (p <= c.at) return p;
  if (p >= c.at + c.gap) return p + c.size - c.gap;
  return p + (p - c.at >= c.gap / 2 ? c.size - c.gap : 0);
}

/** The image size after a cut. */
export function cutSize(c: Cut, w: number, h: number): { w: number; h: number } {
  return c.axis === "y" ? { w, h: h - c.size + c.gap } : { w: w - c.size + c.gap, h };
}

/** Moves a rectangle's edges through a cut. Null when it was wholly inside the band. */
export function mapRect(c: Cut, r: Rect, f = mapPos): Rect | null {
  const horiz = c.axis === "y";
  const a = horiz ? r.y : r.x;
  const len = horiz ? r.h : r.w;
  const lo = Math.min(a, a + len);
  const hi = Math.max(a, a + len);
  const nlo = f(c, lo);
  const nhi = f(c, hi);
  if (f === mapPos && lo >= c.at && hi <= c.at + c.size) return null;
  return horiz ? { ...r, y: nlo, h: nhi - nlo } : { ...r, x: nlo, w: nhi - nlo };
}

/** Moves an annotation through a cut, in place. Returns false if it was wholly inside the band. */
export function mapAnn(c: Cut, a: Ann, f = mapPos): boolean {
  const horiz = c.axis === "y";
  const inBand = (v: number) => f === mapPos && v >= c.at && v <= c.at + c.size;
  // Moves one coordinate pair (only the coordinate along the axis changes).
  const pt = (x: number, y: number): [number, number] => (horiz ? [x, f(c, y)] : [f(c, x), y]);
  const along = (x: number, y: number) => (horiz ? y : x);
  const pts = (arr: number[]) => {
    for (let i = 0; i + 1 < arr.length; i += 2) [arr[i], arr[i + 1]] = pt(arr[i], arr[i + 1]);
  };
  const box = (b: { x: number; y: number; w: number; h: number }) => {
    const r = mapRect(c, b, f);
    if (!r) return false;
    Object.assign(b, { x: r.x, y: r.y, w: r.w, h: r.h });
    return true;
  };

  /** A highlight, blur or spotlight. A strip that's cut away waits at the seam, and is back over
   *  all of the band when the cut is taken away, so what a blur hid never shows. */
  const area = (b: Rect & Form) => {
    const [rows, pts] = [rowsOf(b), b.pts?.map((v, i) => (i % 2 ? b.y + v * b.h : b.x + v * b.w))];
    if (!box(b)) return false;
    if (pts) {
      for (let i = 0; i + 1 < pts.length; i += 2) [pts[i], pts[i + 1]] = pt(pts[i], pts[i + 1]);
      Object.assign(b, fromCorners(pts));
    }
    if (b.rows)
      Object.assign(
        b,
        fromRows(
          rows.map((r) => {
            const [lo, hi] = horiz ? [r.y, r.y + r.h] : [r.x, r.x + r.w];
            const seam = c.at + c.gap / 2;
            // Rounding aside: strips are kept as parts of a box.
            const here = f === mapPos ? lo >= c.at && hi <= c.at + c.size : lo >= c.at - 0.01 && hi <= c.at + c.gap + 0.01;
            if (!here) return mapRect(c, r, f) ?? r;
            const [to, len] = f === mapPos ? [seam, 0] : [c.at, c.size];
            return horiz ? { ...r, y: to, h: len } : { ...r, x: to, w: len };
          }),
        ),
      );
    return true;
  };

  /** Moves something with what it sits on, without squashing it. */
  const shift = (b: Rect & { rotation?: number }) => {
    const was = turnedBox(b);
    const r = mapRect(c, was, f);
    if (!r) return false;
    b.x += r.x - was.x;
    b.y += r.y - was.y;
    return true;
  };

  switch (a.type) {
    case "piece": {
      if (!(a.rotation ? shift(a) : box(a))) return false;
      const r = mapRect(c, a.src, f);
      if (!r) return false;
      a.src = r;
      a.redact = a.redact?.flatMap((b) => {
        const m = { ...b };
        return area(m) ? [m] : [];
      });
      return true;
    }
    case "picture":
      return shift(a);
    case "line": {
      if (inBand(along(a.x1, a.y1)) && inBand(along(a.x2, a.y2))) return false;
      [a.x1, a.y1] = pt(a.x1, a.y1);
      [a.x2, a.y2] = pt(a.x2, a.y2);
      if (a.cx != null && a.cy != null) [a.cx, a.cy] = pt(a.cx, a.cy);
      return true;
    }
    case "pen": {
      let all = true;
      for (let i = 0; i + 1 < a.points.length; i += 2) if (!inBand(along(a.points[i], a.points[i + 1]))) all = false;
      if (all) return false;
      pts(a.points);
      return true;
    }
    case "shape":
      if (!box(a)) return false;
      pts(a.points);
      return true;
    case "callout":
      if (!(a.rotation ? shift(a) : box(a))) return false;
      for (const t of a.tails) [t.x, t.y] = pt(t.x, t.y);
      return true;
    case "highlight":
    case "blur":
    case "spotlight":
      return area(a);
    case "text":
    case "step":
    case "stamp":
      if (inBand(along(a.x, a.y))) return false;
      [a.x, a.y] = pt(a.x, a.y);
      return true;
    case "magnify":
      if (inBand(along(a.sx, a.sy))) return false;
      [a.sx, a.sy] = pt(a.sx, a.sy);
      [a.x, a.y] = pt(a.x, a.y);
      return true;
  }
}

/** Applies a cut to the document: records it and moves the annotations and crop. Returns how
 *  many annotations were inside the band and removed. */
export function applyCut(d: Doc, c: Cut): number {
  const before = d.anns.length;
  d.anns = d.anns.filter((a) => mapAnn(c, a));
  if (d.crop) d.crop = mapRect(c, d.crop);
  d.patches = d.patches.flatMap((p) => {
    const r = mapRect(c, p);
    return r ? [{ ...p, ...r }] : [];
  });
  d.cuts.push(c);
  return before - d.anns.length;
}

/** Takes every cut away, moving annotations and the crop back onto the original image. */
export function removeCuts(d: Doc) {
  for (const c of [...d.cuts].reverse()) {
    for (const a of d.anns) mapAnn(c, a, unmapPos);
    if (d.crop) d.crop = mapRect(c, d.crop, unmapPos);
    d.patches = d.patches.flatMap((p) => {
      const r = mapRect(c, p, unmapPos);
      return r ? [{ ...p, ...r }] : [];
    });
  }
  d.cuts = [];
}

/** Moves a box found on the original image (smart redact) through the document's cuts. */
export function mapThroughCuts(cuts: Cut[], r: Rect): Rect | null {
  let out: Rect | null = r;
  for (const c of cuts) if (out) out = mapRect(c, out);
  return out;
}

/** Height of the teeth (0–1) at distance `s` along the seam. */
function tooth(seam: Seam, s: number, period: number): number {
  if (seam === "torn") {
    // Teeth of any height, the same every time, a third as wide as a zigzag.
    const at = (i: number) => Math.abs(Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1;
    const u = (s / period) * 3;
    const i = Math.floor(u);
    return at(i) + (at(i + 1) - at(i)) * (u - i);
  }
  const t = (((s / period) % 1) + 1) % 1;
  return seam === "wave" ? (1 - Math.cos(t * Math.PI * 2)) / 2 : 1 - Math.abs(t * 2 - 1);
}

/** The image with every cut applied. The gap of a styled seam is left transparent, like torn
 *  edges, so the canvas background (or nothing) shows through. */
export function cutImage(src: HTMLCanvasElement, cuts: Cut[]): HTMLCanvasElement {
  let cur = src;
  for (const c of cuts) {
    const { w, h } = cutSize(c, cur.width, cur.height);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(w));
    out.height = Math.max(1, Math.round(h));
    const ctx = out.getContext("2d")!;
    const horiz = c.axis === "y";
    const L = horiz ? cur.width : cur.height; // length of the seam
    const at = c.at;
    const rest = c.at + c.size; // where the far side starts in the source
    const shift = c.size - c.gap; // how far the far side moves back

    // Near side: everything before the band, its edge cut by the teeth (they bite inwards).
    // Far side: everything after, moved back, its edge following the same teeth one gap later.
    const edge = (side: 0 | 1) => {
      ctx.beginPath();
      if (c.seam === "straight" || c.depth <= 0) {
        if (side === 0) horiz ? ctx.rect(0, 0, L, at) : ctx.rect(0, 0, at, L);
        else horiz ? ctx.rect(0, at, L, out.height - at) : ctx.rect(at, 0, out.width - at, L);
        return;
      }
      const period = c.depth * (c.long ?? OLD_LONG);
      // A zigzag's points are only sharp if each is drawn at its tip.
      const step = c.seam === "zigzag" && c.long ? period / 2 : Math.max(1, c.depth / 4);
      const bite = (s: number) => (c.swap ? 1 - tooth(c.seam, s, period) : tooth(c.seam, s, period));
      const off = (s: number) => (side === 0 ? at - c.depth * bite(s) : at + c.gap + c.depth * (1 - bite(s)));
      const along = (s: number) => (c.back ? L - s : s);
      const P = (s: number, v: number) => (horiz ? ctx.lineTo(s, v) : ctx.lineTo(v, s));
      const far = side === 0 ? 0 : horiz ? out.height : out.width;
      horiz ? ctx.moveTo(along(0), far) : ctx.moveTo(far, along(0));
      for (let s = 0; s <= L + step; s += step) P(along(Math.min(s, L)), off(Math.min(s, L)));
      P(along(L), far);
      ctx.closePath();
    };

    ctx.save();
    edge(0);
    ctx.clip();
    ctx.drawImage(cur, 0, 0);
    ctx.restore();

    ctx.save();
    edge(1);
    ctx.clip();
    if (horiz) ctx.drawImage(cur, 0, rest, cur.width, cur.height - rest, 0, rest - shift, cur.width, cur.height - rest);
    else ctx.drawImage(cur, rest, 0, cur.width - rest, cur.height, rest - shift, 0, cur.width - rest, cur.height);
    ctx.restore();
    cur = out;
  }
  return cur;
}
