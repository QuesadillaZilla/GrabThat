// Turning and flipping (PRD ED-23, ED-10): the whole picture with everything on it, a quarter
// turn or a flip at a time, and single items to any angle. The document says how its picture is
// turned (`turn`), and everything else in it (items, cuts, holes, crop, torn sides) is kept in
// the coordinates of the turned picture, so the other tools needn't know about it.

import { cutSize, type Cut } from "./cutout";
import { angle, bounds, type Ann, type Doc, type Mask, type Patch, type Point, type Points, type Rect, type Turn } from "./doc";
import { rowsOf, type Form } from "./region";

export type TurnOp = "left" | "right" | "side" | "down";
export type Size = { w: number; h: number };
/** The size of a text's box, before it's turned (text doesn't store its size). */
export type Measure = (a: Extract<Ann, { type: "text" }>) => Size;

const quarter = (op: TurnOp) => op === "left" || op === "right";
export const turnSize = (op: TurnOp, s: Size): Size => (quarter(op) ? { w: s.h, h: s.w } : { w: s.w, h: s.h });

/** Where a point of a picture of size `s` goes. */
export function turnPoint(op: TurnOp, s: Size, p: Point): Point {
  if (op === "right") return { x: s.h - p.y, y: p.x };
  if (op === "left") return { x: p.y, y: s.w - p.x };
  if (op === "side") return { x: s.w - p.x, y: p.y };
  return { x: p.x, y: s.h - p.y };
}

export function turnRect<R extends Rect>(op: TurnOp, s: Size, r: R): R {
  if (op === "right") return { ...r, x: s.h - r.y - r.h, y: r.x, w: r.h, h: r.w };
  if (op === "left") return { ...r, x: r.y, y: s.w - r.x - r.w, w: r.h, h: r.w };
  if (op === "side") return { ...r, x: s.w - r.x - r.w };
  return { ...r, y: s.h - r.y - r.h };
}

const turnFlat = (op: TurnOp, s: Size, pts: number[]) => {
  const out: number[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const p = turnPoint(op, s, { x: pts[i], y: pts[i + 1] });
    out.push(p.x, p.y);
  }
  return out;
};

/** A box with the shape inside it, such as a hole or the marquee. */
export function turnArea<R extends Rect & { mask?: Mask }>(op: TurnOp, s: Size, r: R): R {
  const out = turnRect(op, s, r);
  if (Array.isArray(r.mask)) out.mask = turnFlat(op, { w: 1, h: 1 }, r.mask);
  return out;
}

/** A highlight, blur or spotlight, with its corners or strips. */
function turnForm<R extends Rect & Form>(op: TurnOp, s: Size, r: R): R {
  const out = turnRect(op, s, r);
  const unit = { w: 1, h: 1 };
  if (r.pts) out.pts = turnFlat(op, unit, r.pts);
  if (r.rows) out.rows = rowsOf({ x: 0, y: 0, ...unit, rows: r.rows }).flatMap((b) => {
    const t = turnRect(op, unit, b);
    return [t.x, t.y, t.w, t.h];
  });
  return out;
}

// ---- How the picture is turned ----------------------------------------------------------------

/** `t` with one more turn or flip. A Turn is a sideways flip (or none), then quarters to the right. */
export function turnBy(t: Turn, op: TurnOp): Turn {
  const q = quarter(op) ? t.q + (op === "right" ? 1 : 3) : (op === "side" ? 4 : 6) - t.q;
  return { q: q % 4, flip: quarter(op) ? t.flip : !t.flip };
}

/** The steps that turn an untouched picture like `t`, and the ones that take that back. */
export const stepsTo = (t: Turn): TurnOp[] => [...(t.flip ? (["side"] as const) : []), ...Array<TurnOp>(t.q).fill("right")];
export const stepsBack = (t: Turn): TurnOp[] => [...Array<TurnOp>(t.q).fill("left"), ...(t.flip ? (["side"] as const) : [])];
export const sameTurn = (a: Turn, b: Turn) => a.q === b.q && a.flip === b.flip;

/** Does `f` for each step, with the picture's size before it. Returns the size after them all. */
export function eachStep(ops: TurnOp[], s: Size, f: (op: TurnOp, s: Size) => void): Size {
  for (const op of ops) {
    f(op, s);
    s = turnSize(op, s);
  }
  return s;
}

/** The picture after `ops`, on a new canvas. Every pixel lands whole, so nothing is lost and
 *  turning back gives the same picture. */
export function turnImage(src: HTMLCanvasElement, ops: TurnOp[]): HTMLCanvasElement {
  const from = { w: src.width, h: src.height };
  const at = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
  const { w, h } = eachStep(ops, from, (op, s) => at.forEach((p, i) => (at[i] = turnPoint(op, s, p))));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const [o, x, y] = at;
  ctx.setTransform(x.x - o.x, x.y - o.y, y.x - o.x, y.y - o.y, o.x, o.y);
  ctx.drawImage(src, 0, 0);
  return c;
}

const CYCLE = "trbl";
export function turnSides(op: TurnOp, sides: string): string {
  const to = (s: string) => {
    const i = CYCLE.indexOf(s);
    if (quarter(op)) return CYCLE[(i + (op === "right" ? 1 : 3)) % 4];
    return (i % 2 === 1) === (op === "side") ? CYCLE[(i + 2) % 4] : s;
  };
  const now = [...sides].map(to);
  return [...CYCLE].filter((s) => now.includes(s)).join("");
}

/** A cut on a picture that was `s` before it. */
function turnCut(op: TurnOp, s: Size, c: Cut): Cut {
  const rows = c.axis === "y";
  // Whether positions across the seam, and along it, now count from the other end.
  const across = op === (rows ? "right" : "left") || op === (rows ? "down" : "side");
  const along = op === (rows ? "left" : "right") || op === (rows ? "side" : "down");
  const { swap, back, ...rest } = c;
  const out: Cut = { ...rest, axis: quarter(op) ? (rows ? "x" : "y") : c.axis };
  if (across) out.at = (rows ? s.h : s.w) - c.at - c.size;
  if (!!swap !== across) out.swap = true;
  if (!!back !== along) out.back = true;
  return out;
}

// ---- Items ------------------------------------------------------------------------------------

export const rotate = (p: Point, deg: number): Point => {
  // Quarter turns exactly, so a picture turned all the way round is the same again.
  const q = ((deg % 360) + 360) % 360;
  if (q % 90 === 0) return [p, { x: -p.y, y: p.x }, { x: -p.x, y: -p.y }, { x: p.y, y: -p.x }][q / 90];
  const t = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(t) - p.y * Math.sin(t), y: p.x * Math.sin(t) + p.y * Math.cos(t) };
};

/** Flat points turned by `deg` around `c`. */
export const spin = (pts: number[], c: Point, deg: number) =>
  pts.map((_, i) => {
    const p = rotate({ x: pts[i - (i % 2)] - c.x, y: pts[i - (i % 2) + 1] - c.y }, deg);
    return i % 2 ? c.y + p.y : c.x + p.x;
  });

/** Items with an angle of their own. Blurs, spotlights, highlights and magnifiers sit on the
 *  picture and stay level; lines, pen strokes and polygons turn by their points. */
export type Turnable = Extract<Ann, { type: "shape" | "text" | "callout" | "step" | "stamp" | "piece" | "picture" }>;
export const hasAngle = (a: Ann): a is Turnable =>
  a.type === "text" || a.type === "callout" || a.type === "step" || a.type === "stamp" || a.type === "piece" || a.type === "picture" || (a.type === "shape" && a.shape !== "polygon");

/** Kept by their middle: the others are kept by their top left corner, which turns with them. */
const byMiddle = (a: Turnable) => a.type === "step" || a.type === "stamp";
const sizeOf = (a: Exclude<Turnable, { type: "step" | "stamp" }>, measure: Measure): Size => (a.type === "text" ? measure(a) : { w: a.w, h: a.h });

/** An item's middle. */
export function middle(a: Turnable, measure: Measure): Point {
  if (byMiddle(a)) return { x: a.x, y: a.y };
  const s = sizeOf(a as Exclude<Turnable, { type: "step" | "stamp" }>, measure);
  const half = { x: s.w / 2, y: s.h / 2 };
  const d = a.type === "shape" && a.shape === "ellipse" ? half : rotate(half, a.rotation ?? 0);
  return { x: a.x + d.x, y: a.y + d.y };
}

/** What puts an item's middle at `m`, turned to `deg`, with its size now `s`. */
function placed(a: Turnable, m: Point, deg: number, s: Size): { x: number; y: number; rotation: number } {
  const rotation = angle(deg);
  if (byMiddle(a)) return { ...m, rotation };
  const half = { x: s.w / 2, y: s.h / 2 };
  const d = a.type === "shape" && a.shape === "ellipse" ? half : rotate(half, rotation);
  return { x: m.x - d.x, y: m.y - d.y, rotation };
}

/** The change that turns one item to `deg` around its middle. A callout's tails stay put. */
export const setAngle = (a: Turnable, deg: number, measure: Measure) =>
  placed(a, middle(a, measure), deg, byMiddle(a) ? { w: 0, h: 0 } : sizeOf(a as Exclude<Turnable, { type: "step" | "stamp" }>, measure));

/** Moves an item along with the picture, in place. Words and stamps turn with it, but a flip only
 *  moves them to the mirrored spot, so they can still be read. */
export function turnAnn(op: TurnOp, s: Size, a: Ann, measure: Measure) {
  const by = op === "right" ? 90 : op === "left" ? -90 : 0;
  const pt = (x: number, y: number) => turnPoint(op, s, { x, y });
  /** Its angle after: a flip turns it the other way. */
  const deg = (r: number | undefined) => (by ? (r ?? 0) + by : -(r ?? 0));
  /** Same picture either way up, so it keeps its angle and swaps its width and height. */
  const swapped = (b: Extract<Ann, { type: "shape" | "piece" }>) => {
    const m = middle(b, measure);
    const size = turnSize(op, b);
    Object.assign(b, size, placed(b, pt(m.x, m.y), by ? (b.rotation ?? 0) : -(b.rotation ?? 0), size));
  };
  switch (a.type) {
    case "line": {
      const [p, q] = [pt(a.x1, a.y1), pt(a.x2, a.y2)];
      if (a.cx != null && a.cy != null) ({ x: a.cx, y: a.cy } = pt(a.cx, a.cy));
      Object.assign(a, { x1: p.x, y1: p.y, x2: q.x, y2: q.y });
      if (a.lx != null && a.ly != null) {
        const [o, l] = [pt(0, 0), pt(a.lx, a.ly)];
        Object.assign(a, { lx: l.x - o.x, ly: l.y - o.y });
      }
      return;
    }
    case "pen":
      a.points = turnFlat(op, s, a.points);
      return;
    case "shape":
      a.points = turnFlat(op, s, a.points);
      if (a.shape === "polygon") Object.assign(a, bounds(a.points));
      else swapped(a);
      return;
    case "piece": {
      swapped(a);
      const { mask, ...src } = turnArea(op, s, { ...a.src, mask: a.mask });
      a.src = src;
      if (mask) a.mask = mask;
      a.redact = a.redact?.map((b) => turnForm(op, s, b));
      return;
    }
    case "blur":
    case "highlight":
    case "spotlight":
      Object.assign(a, turnForm(op, s, a));
      return;
    case "magnify": {
      const [p, q] = [pt(a.x, a.y), pt(a.sx, a.sy)];
      Object.assign(a, { x: p.x, y: p.y, sx: q.x, sy: q.y });
      return;
    }
    case "picture": {
      // An image, so it's mirrored like the one it's on.
      const m = middle(a, measure);
      if (!by) {
        if (a.flip) delete a.flip;
        else a.flip = true;
      }
      Object.assign(a, placed(a, pt(m.x, m.y), deg(a.rotation) + (op === "down" ? 180 : 0), a));
      return;
    }
    case "step":
      if (a.shape === "pin") {
        // A pin goes on pointing at the same thing.
        const tip = (r: number) => rotate({ x: 0, y: a.size * 1.7 }, r);
        const [was, now] = [tip(a.rotation ?? 0), tip(deg(a.rotation))];
        const p = pt(a.x + was.x, a.y + was.y);
        Object.assign(a, { x: p.x - now.x, y: p.y - now.y, rotation: angle(deg(a.rotation)) });
        return;
      }
    // falls through
    case "stamp":
      Object.assign(a, pt(a.x, a.y), { rotation: angle(deg(a.rotation)) });
      return;
    case "text":
    case "callout": {
      const m = middle(a, measure);
      if (a.type === "callout") {
        a.tails = a.tails.map((t) => pt(t.x, t.y));
        // Its words aren't mirrored, but a signpost points the other way.
        if (op === "side") a.points = { r: "l", l: "r", u: "u", d: "d" }[a.points] as Points;
        if (op === "down") a.points = { r: "r", l: "l", u: "d", d: "u" }[a.points] as Points;
      }
      Object.assign(a, placed(a, pt(m.x, m.y), deg(a.rotation), sizeOf(a, measure)));
    }
  }
}

/** A hole, or a painted part with its pixels and what was flattened into it. */
function turnPatch(op: TurnOp, s: Size, p: Patch, measure: Measure): Patch {
  const out = turnArea(op, s, p);
  if (!p.painted) return out;
  out.turn = turnBy(p.turn ?? { q: 0, flip: false }, op);
  if (p.bend) {
    // From the other end: pairs of where in it, and where that is now.
    const back = (k: number[] | undefined) => {
      if (!k) return undefined;
      const [from, to] = [k[k.length - 2], k[k.length - 1]];
      return Array.from({ length: k.length / 2 }, (_, i) => k.length - 2 - i * 2).flatMap((i) => [from - k[i], to - k[i + 1]]);
    };
    const { x, y } = p.bend;
    out.bend = op === "right" ? { x: back(y), y: x } : op === "left" ? { x: y, y: back(x) } : op === "side" ? { x: back(x), y } : { x, y: back(y) };
  }
  if (p.items) {
    out.items = JSON.parse(JSON.stringify(p.items)) as Ann[];
    for (const a of out.items) turnAnn(op, s, a, measure);
  }
  return out;
}

/** Turns or flips the whole document, in place. `whole` is the picture's size before any cuts,
 *  as it's turned now. */
export function turnDoc(d: Doc, op: TurnOp, whole: Size, measure: Measure) {
  let s = whole;
  /** The picture's size before each cut, and after them all. */
  const sizes = [s];
  d.cuts = d.cuts.map((c) => {
    const out = turnCut(op, s, c);
    const now = cutSize(c, s.w, s.h);
    s = { w: Math.max(1, Math.round(now.w)), h: Math.max(1, Math.round(now.h)) };
    sizes.push(s);
    return out;
  });
  d.patches = d.patches.map((p) => turnPatch(op, sizes[p.at ?? d.cuts.length] ?? s, p, measure));
  if (d.crop) d.crop = turnRect(op, s, d.crop);
  for (const a of d.anns) turnAnn(op, s, a, measure);
  d.canvas.tornSides = turnSides(op, d.canvas.tornSides);
  // What was stretched up is now stretched across.
  if (quarter(op) && d.canvas.stretch !== 1) {
    d.canvas.scale *= d.canvas.stretch;
    d.canvas.stretch = 1 / d.canvas.stretch;
  }
  d.turn = turnBy(d.turn, op);
}
