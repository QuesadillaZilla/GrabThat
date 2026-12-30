// Draws annotations with Konva. Each builder returns one node; custom shapes read their
// annotation from the node's `ann` attribute, so a drag handle can update it live with
// `node.setAttr("ann", ...)` before the change is committed to the document.

import { beside, centerAt, leaderTo, reach } from "./labelSpot";
import { barWidth, headDepth, headLen, tight, trimFor, type Tight } from "./tight";
import { ART_LINE, STAMP_COLOR, stampOf } from "./stamps";
import { around, clearOf, foldOf, headOf, wordsOf } from "./callout";
import { shadowRoom, shadowVec } from "./shadow";
import { isShaped, outlines, trace, type Form } from "./region";
import { ownStampId, picture } from "./pictures";
import { pieceSource, redactPatch } from "./redact";
import { maskedPiece } from "./selection";
import Konva from "konva";
import { Context as KonvaContext, type Context } from "konva/lib/Context";
import {
  bounds,
  fontCss,
  hasLabel,
  inkOn,
  type Ann,
  type CalloutAnn,
  type Dash,
  type Head,
  type LineAnn,
  type LineLabel,
  type MagnifyAnn,
  type Point,
  type Rect,
  type Shadow,
  type SpotlightAnn,
  type StepAnn,
  type TextAnn,
  turnedBox,
} from "./doc";

export type RenderCtx = {
  /** The image as this annotation sees it: anything redacted beneath it is already covered
   *  (see redact.ts). Never the raw capture when there are redactions. */
  base: HTMLCanvasElement | null;
  /** Where `base` starts, when the page has grown past the image's top or left. */
  at?: { x: number; y: number };
  /** The image before Select-tool patches: what lifted pieces show. */
  pixels?: HTMLCanvasElement | null;
  /** Image pixels per point (2 on Retina). */
  px: number;
  draggable: boolean;
  /** The exported area (crop plus padding), for effects that cover "everything else". */
  frame: Rect;
};


/** An empty canvas of exactly this size: `was`, when it fits. */
function exactCanvas(was: HTMLCanvasElement | undefined, w: number, h: number): HTMLCanvasElement {
  const c = was ?? document.createElement("canvas");
  if (c.width !== w || c.height !== h) {
    c.width = w; // also clears it
    c.height = h;
  } else {
    const x = c.getContext("2d")!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, w, h);
  }
  return c;
}

// The Mac's web view gets shadows wrong when only part of a canvas is drawn with one: it cuts the
// shadow off at the part's edge, and casts it from whatever else is on the canvas too. Konva does
// that for every shape with a fill, an outline and a shadow (steps, stamps), leaving squares and
// stray marks around them. So the part goes onto a canvas of its own first, and that's drawn whole.
type DeviceBuffer = { _canvas: HTMLCanvasElement; _isolationRect: { x: number; y: number; width: number; height: number } };
type Drawer = { _context: CanvasRenderingContext2D; _drawDeviceBuffer(b: DeviceBuffer): void };
let shadowScratch: HTMLCanvasElement | undefined;
const konvaDraw = KonvaContext.prototype as unknown as Drawer;
const drawBuffer = konvaDraw._drawDeviceBuffer;
konvaDraw._drawDeviceBuffer = function (b) {
  const c = this._context;
  const { x, y, width, height } = b._isolationRect;
  if (!c.shadowBlur && !c.shadowOffsetX && !c.shadowOffsetY) return drawBuffer.call(this, b);
  const own = (shadowScratch = exactCanvas(shadowScratch, width, height));
  own.getContext("2d")!.drawImage(b._canvas, 0, 0, width, height, 0, 0, width, height);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  c.drawImage(own, x, y);
};

const raw = (ctx: Context) => (ctx as unknown as { _context: CanvasRenderingContext2D })._context;

/** Current canvas scale, so raw shadows and filters match Konva's own. */
const scaleOf = (c: CanvasRenderingContext2D) => {
  const m = c.getTransform();
  return Math.hypot(m.a, m.b);
};

function rawShadow(c: CanvasRenderingContext2D, on: Shadow, px: number) {
  const v = shadowVec(on, px);
  if (!v) {
    c.shadowColor = "transparent";
    return;
  }
  const k = scaleOf(c);
  c.shadowColor = v.color;
  c.shadowBlur = v.blur * k;
  c.shadowOffsetX = v.x * k;
  c.shadowOffsetY = v.y * k;
}

export function dashArray(dash: Dash, w: number): number[] {
  if (dash === "dash") return [w * 2.6, w * 1.9];
  if (dash === "dot") return [0.001, w * 2];
  return [];
}

const shadowAttrs = (on: Shadow, px: number) => {
  const v = shadowVec(on, px);
  return v
    ? { shadowColor: v.color, shadowBlur: v.blur, shadowOffsetX: v.x, shadowOffsetY: v.y, shadowForStrokeEnabled: true }
    : { shadowEnabled: false };
};

// ---- Lines and arrowheads -----------------------------------------------------------------------

const unit = (x: number, y: number) => {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
};

function drawHead(c: CanvasRenderingContext2D, tip: Point, d: Point, kind: Head, w: number, s: number, color: string) {
  if (kind === "none") return;
  const n = { x: -d.y, y: d.x };
  const L = headLen(kind, w, s);
  const at = (along: number, side: number) => ({ x: tip.x - d.x * along + n.x * side, y: tip.y - d.y * along + n.y * side });
  c.setLineDash([]);
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineJoin = "round";
  c.lineCap = "round";
  c.beginPath();
  switch (kind) {
    case "arrow": {
      // A thin stroke in the same colour rounds the tip slightly. Its outer edge is where the
      // line ends, so the tip you see is what lines up with things.
      const round = Math.max(1, w * 0.25);
      const r = round / 2;
      const pts = [at(r, 0), at(L + r, L * 0.62), at(L * 0.72 + r, 0), at(L + r, -L * 0.62)];
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      c.lineWidth = round;
      c.stroke();
      break;
    }
    case "triangle": {
      const pts = [at(0, 0), at(L, L * 0.55), at(L, -L * 0.55)];
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      break;
    }
    case "open": {
      const a = at(L * 0.9, L * 0.6);
      const b = at(L * 0.9, -L * 0.6);
      // Its round corner ends where the line does.
      const t = at(w / 2, 0);
      c.moveTo(a.x, a.y);
      c.lineTo(t.x, t.y);
      c.lineTo(b.x, b.y);
      c.lineWidth = w;
      c.stroke();
      break;
    }
    case "circle":
      c.arc(tip.x, tip.y, L, 0, Math.PI * 2);
      c.fill();
      break;
    case "ring":
      c.arc(tip.x, tip.y, L * 0.8, 0, Math.PI * 2);
      c.lineWidth = Math.max(1.5, w * 0.6);
      c.stroke();
      break;
    case "square": {
      const pts = [at(-L, L), at(-L, -L), at(L, -L), at(L, L)];
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      break;
    }
    case "diamond": {
      const pts = [at(-L, 0), at(0, L * 0.7), at(L, 0), at(0, -L * 0.7)];
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      break;
    }
    case "bar": {
      // Its outer edge is where the line ends, so that's what lines up with things.
      const t = barWidth(w);
      const a = at(t / 2, L);
      const b = at(t / 2, -L);
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.lineWidth = t;
      c.stroke();
      break;
    }
  }
}

/** Point on a quadratic Bézier. */
const quad = (p0: Point, c: Point, p1: Point, t: number) => ({
  x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x,
  y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y,
});

type LineLook = Pick<LineAnn, "x1" | "y1" | "x2" | "y2" | "cx" | "cy" | "width" | "dash" | "start" | "end" | "headSize" | "startSize" | "taper" | "color" | "shadow" | "lx" | "ly" | "edge" | "stack" | "gap"> & Partial<LineLabel> & { /** How far a label is on its way from the line (0) to beside it (1), while it slides. */ side?: number; /** How much of it shows, from 0 to 1, while it comes in. */ pop?: number };

let measuring: CanvasRenderingContext2D | undefined;
const labelFont = (a: LineLook, size: number) => `${a.italic ? "italic " : ""}${a.bold ? "bold" : "normal"} ${size}px ${fontCss(a.font ?? "system")}`;

const depths = (a: LineLook) => [headDepth(a.start, a.width, a.startSize ?? a.headSize), headDepth(a.end, a.width, a.headSize)];
/** Where a line's label belongs: the middle of the line between its heads. Without a label, just
 *  the line's middle. One drawn from outside (tight.ts) has it at the end of its arrow. */
export function lineCenter(a: LineLook): Point {
  if (!hasLabel(a)) return lineMid(a);
  const out = tight(a);
  if (out) {
    const { w, h } = labelRoom(a);
    const far = reach(w, h, out.out);
    return { x: out.last.x + out.out.x * far, y: out.last.y + out.out.y * far };
  }
  const [start, end] = depths(a);
  const t = centerAt(Math.hypot(a.x2 - a.x1, a.y2 - a.y1), start, end);
  const c = a.cx != null && a.cy != null ? { x: a.cx, y: a.cy } : lineMid(a);
  return quad({ x: a.x1, y: a.y1 }, c, { x: a.x2, y: a.y2 }, t);
}
/** The label's own size, and whether the line is long enough to have it on it with both ends showing. */
function labelRoom(a: LineLook) {
  const c = (measuring ??= document.createElement("canvas").getContext("2d")!);
  const size = a.size ?? a.width * 4.8;
  c.font = labelFont(a, size);
  const words = c.measureText(a.text!).width / size;
  const [w, h] = [size * (a.label === "words" ? words + 0.5 : Math.max(1.86, words + (a.label === "pill" ? 1.2 : 0.78))), size * 1.86];
  const d = unit(a.x2 - a.x1, a.y2 - a.y1);
  const heads = [headLen(a.start, a.width, a.startSize ?? a.headSize), headLen(a.end, a.width, a.headSize)];
  const [start, end] = depths(a);
  const room = (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) - start - end) / 2 - a.width;
  /** How far the ends go to the sides. */
  const wide = Math.max(a.width / 2, ...[a.start, a.end].map((k, i) => heads[i] * (k === "bar" ? 1 : 0.6)));
  return { size, w, h, d, wide, fits: !!tight(a) || room >= reach(w, h, d) };
}
/** Whether a label is off its line by itself, as the line is too short for it. */
export const labelAside = (a: LineLook) => hasLabel(a) && a.lx == null && !labelRoom(a).fits;

/** Where a line's label goes, level, and the size of its words: on the line's middle, beside a line
 *  that's too short for it, or where it was dragged to. Null without a label. */
export function labelBox(a: LineLook): (Rect & { size: number }) | null {
  if (!hasLabel(a)) return null;
  const { size, w, h, d, wide, fits } = labelRoom(a);
  const side = a.side ?? (fits ? 0 : 1);
  const o = a.lx != null && a.ly != null ? { x: a.lx, y: a.ly } : side ? beside(d, w, h, wide + size * 0.9) : { x: 0, y: 0 };
  const k = a.lx != null ? 1 : side;
  const m = lineCenter(a);
  return { x: m.x + o.x * k - w / 2, y: m.y + o.y * k - h / 2, w, h, size };
}
/** How far a line's handles have to be from its middle to be off its label. */
export function labelReach(a: LineAnn): number {
  const b = labelBox(a);
  if (!b || tight(a) || leaderTo(lineCenter(a), b)) return 0;
  const d = unit(a.x2 - a.x1, a.y2 - a.y1);
  return reach(b.w, b.h, { x: -d.y, y: d.x });
}
/** Where the label's middle is, from the line's. */
export function labelOffset(a: LineAnn): Point | null {
  const b = labelBox(a);
  const m = lineCenter(a);
  return b && { x: b.x + b.w / 2 - m.x, y: b.y + b.h / 2 - m.y };
}
/** The dot a label's leader starts from, and that a label on the line grows out of. */
const dotRadius = (w: number, size: number) => Math.max(w * 0.9, size * 0.16);

type LabelLook = Rect & { size: number; /** How round its corners are. */ round: number; /** How much its box and its words show. */ alpha: number; ink: number; /** What's left of the dot, for words without a box. */ dot: number };
/** A line's label as it's drawn: whole, or while it comes in. On the line, a dot appears and swells
 *  into it. Going off beside the line, it grows on its way. None before it does. */
function labelLook(a: LineLook): LabelLook | null {
  const b = labelBox(a);
  const pop = a.pop ?? 1;
  if (!b || pop <= 0) return null;
  const round = a.label === "pill" ? b.h / 2 : b.size * (a.label === "square" ? 0.05 : 0.27);
  if (pop >= 1) return { ...b, round, alpha: 1, ink: 1, dot: 0 };
  const sized = (w: number, h: number) => ({ x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h });
  if (a.side) {
    const k = 0.6 + 0.4 * pop;
    return { ...sized(b.w * k, b.h * k), size: b.size * k, round: round * k, alpha: pop, ink: 1, dot: 0 };
  }
  const part = (from: number, to: number) => Math.max(0, Math.min(1, (pop - from) / (to - from)));
  const out = (t: number) => 1 - (1 - t) ** 3;
  const mix = (u: number, v: number, t: number) => u + (v - u) * t;
  // A little bigger than the leader's, to stand out from the line while it's there.
  const dot = dotRadius(a.width, b.size) * 1.3 * out(part(0, 0.4));
  const swell = out(part(0.35, 1));
  return { ...sized(mix(dot * 2, b.w, swell), mix(dot * 2, b.h, swell)), size: b.size, round: mix(dot, round, swell), alpha: 1, ink: part(0.6, 1), dot: dot * (1 - swell) };
}
/** The color of a label's words. */
export const labelInk = (a: LineLook) => a.textColor ?? (a.label === "words" ? a.color : inkOn(a.fill ?? a.color));

function drawLabel(c: CanvasRenderingContext2D, a: LineLook, b: LabelLook) {
  c.setLineDash([]);
  if (a.label !== "words") {
    c.fillStyle = a.fill ?? a.color;
    c.beginPath();
    c.roundRect(b.x, b.y, b.w, b.h, b.round);
    c.fill();
  } else if (b.dot) {
    c.fillStyle = a.color;
    c.beginPath();
    c.arc(b.x + b.w / 2, b.y + b.h / 2, b.dot, 0, Math.PI * 2);
    c.fill();
  }
  if (!b.ink) return;
  c.globalAlpha *= b.ink;
  c.font = labelFont(a, b.size);
  c.fillStyle = labelInk(a);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  // By its capitals, so it sits in the middle in any font.
  const y = b.y + b.h / 2 + c.measureText("H").actualBoundingBoxAscent / 2;
  c.fillText(a.text!, b.x + b.w / 2, y);
  if (a.underline) {
    const w = c.measureText(a.text!).width;
    c.fillRect(b.x + (b.w - w) / 2, y + b.size * 0.12, w, Math.max(1, b.size * 0.07));
  }
}

/** The parts of the curve that are drawn, as stretches from 0 to 1: all of it, or with a gap where a
 *  label without a solid box goes. */
function stretches(at: (t: number) => Point, b: Rect | null, room: number): [number, number][] {
  if (!b) return [[0, 1]];
  const inside = (t: number) => {
    const p = at(t);
    return p.x > b.x - room && p.x < b.x + b.w + room && p.y > b.y - room && p.y < b.y + b.h + room;
  };
  const N = 64;
  const steps = Array.from({ length: N + 1 }, (_, i) => i / N).filter(inside);
  if (!steps.length) return [[0, 1]];
  /** Where it crosses the box, between a place outside and one inside. */
  const edge = (out: number, within: number) => {
    for (let i = 0; i < 12; i++) {
      const t = (out + within) / 2;
      if (inside(t)) within = t;
      else out = t;
    }
    return out;
  };
  const [first, last] = [steps[0], steps.at(-1)!];
  return [...(first > 0 ? [[0, edge(first - 1 / N, first)] as [number, number]] : []), ...(last < 1 ? [[edge(last + 1 / N, last), 1] as [number, number]] : [])];
}

/** How far a line drawn from outside goes. */
const outside = (a: LineLook): Point[] => tight(a)?.ends.map((e) => e.tail ?? e.at) ?? [];

/** Scratch canvas for shadowed lines, reused between draws. */
let lineScratch: HTMLCanvasElement | undefined;

/** Draws a line or arrow (used for the arrow/line tools and for callout line tails). With a shadow,
 *  or when it's see-through, the line and its heads are drawn together first and the shadow is cast from the whole, so nothing
 *  doubles up where a head overlaps the line. */
export function drawLine(c: CanvasRenderingContext2D, a: LineLook, px: number) {
  if (!shadowVec(a.shadow, px) && c.globalAlpha === 1) return drawEdged(c, a, px);
  // The line's box on the device canvas: its points, plus room for the heads and the stroke.
  const pad = Math.max(headLen(a.start, a.width, a.startSize ?? a.headSize), headLen(a.end, a.width, a.headSize)) + a.width * 2;
  const b = labelBox(a);
  const pts = [
    { x: a.x1, y: a.y1 },
    { x: a.x2, y: a.y2 },
    ...outside(a),
    ...(b ? [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }] : []),
    ...(a.cx != null && a.cy != null ? [{ x: a.cx, y: a.cy }] : []),
  ];
  const m = c.getTransform();
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of pts)
    for (const [dx, dy] of [[-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]]) {
      const q = m.transformPoint(new DOMPoint(p.x + dx, p.y + dy));
      xs.push(q.x);
      ys.push(q.y);
    }
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(c.canvas.width, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(c.canvas.height, Math.ceil(Math.max(...ys)));
  if (x1 <= x0 || y1 <= y0) return;
  const off = (lineScratch = exactCanvas(lineScratch, x1 - x0, y1 - y0)); // exact: see above
  const o = off.getContext("2d")!;
  o.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  drawEdged(o, a, px);
  // Faded here, as the Mac's web view forgets an opacity from before `save` when it draws a
  // picture with a shadow. The shadow fades along with it.
  if (c.globalAlpha < 1) {
    o.save();
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = "destination-in";
    o.globalAlpha = c.globalAlpha;
    o.fillRect(0, 0, off.width, off.height);
    o.restore();
  }
  c.save();
  c.globalAlpha = 1;
  rawShadow(c, a.shadow, px);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(off, x0, y0);
  c.restore();
}

/** With its edge, if it has one: the whole of it in that color, a little off to every side, goes under it. */
function drawEdged(c: CanvasRenderingContext2D, a: LineLook, px: number) {
  if (a.edge) {
    const by = Math.max(px, a.width * 0.2);
    const under = { ...a, color: a.edge, fill: a.fill && a.edge, textColor: a.edge };
    for (let i = 0; i < 16; i++) {
      const at = (i / 8) * Math.PI;
      c.save();
      c.translate(Math.cos(at) * by, Math.sin(at) * by);
      drawLineBody(c, under);
      c.restore();
    }
  }
  drawLineBody(c, a);
}

/** One that's too short for its ends: each arrowhead comes from outside, on a line of its own. */
function drawOutside(c: CanvasRenderingContext2D, a: LineLook, { ends, last }: Tight) {
  c.save();
  for (const { at, out, tail, kind, size } of ends) {
    if (tail) {
      const by = trimFor(kind, a.width, size);
      c.strokeStyle = a.color;
      c.lineWidth = a.width;
      c.lineCap = "round";
      c.setLineDash([]);
      c.beginPath();
      c.moveTo(at.x + out.x * by, at.y + out.y * by);
      c.lineTo(tail.x, tail.y);
      c.stroke();
    }
    drawHead(c, at, tail ? { x: -out.x, y: -out.y } : out, kind, a.width, size, a.color);
  }
  drawLabelFrom(c, a, last);
  c.restore();
}

function drawLineBody(c: CanvasRenderingContext2D, a: LineLook) {
  const out = tight(a);
  if (out) return drawOutside(c, a, out);
  const p1 = { x: a.x1, y: a.y1 };
  const p2 = { x: a.x2, y: a.y2 };
  const ctrl = a.cx != null && a.cy != null ? { x: a.cx, y: a.cy } : null;
  const dEnd = unit(p2.x - (ctrl ?? p1).x, p2.y - (ctrl ?? p1).y);
  const dStart = unit(p1.x - (ctrl ?? p2).x, p1.y - (ctrl ?? p2).y);
  const w = a.width;
  const [s1, s2] = [a.startSize ?? a.headSize, a.headSize];
  const t1 = trimFor(a.start, w, s1);
  const t2 = trimFor(a.end, w, s2);
  const q1 = { x: p1.x - dStart.x * t1, y: p1.y - dStart.y * t1 };
  const q2 = { x: p2.x - dEnd.x * t2, y: p2.y - dEnd.y * t2 };

  const cp = ctrl ?? { x: (q1.x + q2.x) / 2, y: (q1.y + q2.y) / 2 };
  const box = labelLook(a);
  // Behind a see-through box the line would show.
  const open = box && (a.label === "words" || (a.fill ?? a.color).length > 7);
  const gap = open ? (a.label === "words" ? { ...box, y: box.y + box.h * 0.08, h: box.h * 0.84 } : box) : null;
  const parts = stretches((t) => quad(q1, cp, q2, t), gap, w / 2);

  c.save();
  c.strokeStyle = a.color;
  c.fillStyle = a.color;
  if (a.taper) {
    // Filled outline that widens from a quarter of the width to the full width.
    const N = 28;
    for (const [from, to] of parts) {
      const left: Point[] = [];
      const right: Point[] = [];
      for (let i = 0; i <= N; i++) {
        const t = from + ((to - from) * i) / N;
        const p = quad(q1, cp, q2, t);
        const p2b = quad(q1, cp, q2, Math.min(1, t + 0.01));
        const p0b = quad(q1, cp, q2, Math.max(0, t - 0.01));
        const d = unit(p2b.x - p0b.x, p2b.y - p0b.y);
        const half = (w * (0.22 + 0.78 * t)) / 2;
        left.push({ x: p.x - d.y * half, y: p.y + d.x * half });
        right.push({ x: p.x + d.y * half, y: p.y - d.x * half });
      }
      c.beginPath();
      left.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      right.reverse().forEach((p) => c.lineTo(p.x, p.y));
      c.closePath();
      c.fill();
    }
  } else {
    c.beginPath();
    for (const [from, to] of parts) {
      const [p, q] = [quad(q1, cp, q2, from), quad(q1, cp, q2, to)];
      // The part of a curve between two places on it is a curve too, with this in its middle.
      const mix = (u: number, v: number, z: number) => (1 - from) * (1 - to) * u + (from + to - 2 * from * to) * v + from * to * z;
      c.moveTo(p.x, p.y);
      if (ctrl) c.quadraticCurveTo(mix(q1.x, cp.x, q2.x), mix(q1.y, cp.y, q2.y), q.x, q.y);
      else c.lineTo(q.x, q.y);
    }
    c.lineWidth = w;
    c.lineCap = a.dash === "dash" ? "butt" : "round";
    c.lineJoin = "round";
    c.setLineDash(dashArray(a.dash, w));
    c.stroke();
  }
  drawHead(c, p2, dEnd, a.end, w, s2, a.color);
  drawHead(c, p1, dStart, a.start, a.taper ? w * 0.5 : w, s1, a.color);
  drawLabelFrom(c, a, lineCenter(a));
  c.restore();
}

/** Its label, with a leader from `m` if it isn't there. */
function drawLabelFrom(c: CanvasRenderingContext2D, a: LineLook, m: Point) {
  const box = labelLook(a);
  if (!box) return;
  const to = leaderTo(m, box);
  if (to) {
    c.strokeStyle = a.color;
    c.fillStyle = a.color;
    c.setLineDash([]);
    c.lineCap = "round";
    c.lineWidth = Math.max(a.width * 0.4, box.size * 0.08);
    c.beginPath();
    c.moveTo(m.x, m.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    c.beginPath();
    c.arc(m.x, m.y, dotRadius(a.width, box.size), 0, Math.PI * 2);
    c.fill();
  }
  c.save();
  c.globalAlpha *= box.alpha;
  drawLabel(c, a, box);
  c.restore();
}

/** Thin dashes from a tight arrow of a tolerance stack down to its real ends, as it's drawn beside them. */
function drawLift(c: CanvasRenderingContext2D, a: LineAnn, { ends }: Tight, px: number) {
  c.save();
  c.strokeStyle = "#8E8E93";
  c.lineWidth = Math.max(px, a.width * 0.25);
  c.setLineDash([4 * px, 3 * px]);
  c.beginPath();
  c.moveTo(a.x1, a.y1);
  c.lineTo(ends[0].at.x, ends[0].at.y);
  c.moveTo(a.x2, a.y2);
  c.lineTo(ends[1].at.x, ends[1].at.y);
  c.stroke();
  c.restore();
}

/** Thin dashes from a tolerance stack's gap to the ends it measures, where it isn't level with them. */
function drawReach(c: CanvasRenderingContext2D, a: LineAnn, px: number) {
  const { from, to } = a.gap!;
  c.save();
  c.strokeStyle = a.edge ? "#8E8E93" : a.color;
  c.lineWidth = Math.max(px, a.width * 0.25);
  c.setLineDash([4 * px, 3 * px]);
  c.beginPath();
  for (const [p, x, y] of [[from, a.x1, a.y1], [to, a.x2, a.y2]] as const) {
    if (Math.hypot(p.x - x, p.y - y) < a.width) continue;
    c.moveTo(p.x, p.y);
    c.lineTo(x, y);
  }
  c.stroke();
  c.restore();
}

/** A thin dashed line across a joint of a tolerance stack, from the tip before to this one's start.
 *  Where they touch, it goes past both sides. */
function drawJoint(c: CanvasRenderingContext2D, a: LineAnn, px: number) {
  const flat = Math.abs(a.x2 - a.x1) >= Math.abs(a.y2 - a.y1);
  const [u, v] = flat ? [a.joint!.y, a.y1] : [a.joint!.x, a.x1];
  const [mid, half] = [(u + v) / 2, Math.max(Math.abs(v - u) / 2, a.width * 7)];
  c.save();
  c.strokeStyle = "#8E8E93";
  c.lineWidth = Math.max(px, a.width * 0.25);
  c.setLineDash([4 * px, 3 * px]);
  c.beginPath();
  c.moveTo(flat ? a.x1 : mid - half, flat ? mid - half : a.y1);
  c.lineTo(flat ? a.x1 : mid + half, flat ? mid + half : a.y1);
  c.stroke();
  c.restore();
}

function lineNode(a: LineAnn, r: RenderCtx) {
  return new Konva.Shape({
    id: a.id,
    name: "ann",
    ann: a,
    draggable: r.draggable,
    opacity: a.opacity,
    stroke: a.color,
    strokeWidth: a.width,
    hitStrokeWidth: Math.max(a.width * 3, 14 * r.px),
    sceneFunc: (ctx, shape) => {
      const l = shape.getAttr("ann") as LineAnn;
      if (l.gap) drawReach(raw(ctx), l, r.px);
      if (l.joint) drawJoint(raw(ctx), l, r.px);
      const out = tight(l);
      if (out?.lifted) drawLift(raw(ctx), l, out, r.px);
      drawLine(raw(ctx), l, r.px);
    },
    hitFunc: (ctx, shape) => {
      const l = shape.getAttr("ann") as LineAnn;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      if (l.cx != null && l.cy != null) ctx.quadraticCurveTo(l.cx, l.cy, l.x2, l.y2);
      else ctx.lineTo(l.x2, l.y2);
      for (const { at, tail } of tight(l)?.ends ?? []) if (tail) (ctx.moveTo(at.x, at.y), ctx.lineTo(tail.x, tail.y));
      ctx.fillStrokeShape(shape);
      const b = labelBox(l);
      if (!b) return;
      const c = raw(ctx);
      c.fillStyle = shape.colorKey;
      c.fillRect(b.x, b.y, b.w, b.h);
    },
  });
}

/** Where the curve handle sits: the curve's midpoint. */
export function lineMid(a: Pick<LineAnn, "x1" | "y1" | "x2" | "y2" | "cx" | "cy">): Point {
  if (a.cx == null || a.cy == null) return { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 };
  return quad({ x: a.x1, y: a.y1 }, { x: a.cx, y: a.cy }, { x: a.x2, y: a.y2 }, 0.5);
}

/** The control point that makes the curve pass through `m` at its midpoint. */
export function ctrlThrough(a: LineAnn, m: Point): Point {
  return { x: 2 * m.x - (a.x1 + a.x2) / 2, y: 2 * m.y - (a.y1 + a.y2) / 2 };
}

// ---- Callouts -------------------------------------------------------------------------------------

/** `n` points the same way apart along a closed curve, given for angles all the way round. */
function evenly(n: number | ((round: number) => number), curve: (t: number) => number[]): number[][] {
  const K = 240;
  const ring = Array.from({ length: K + 1 }, (_, i) => curve((i / K) * Math.PI * 2));
  const far = [0];
  for (let i = 1; i <= K; i++) far.push(far[i - 1] + Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]));
  const count = typeof n === "number" ? n : n(far[K]);
  const pts: number[][] = [];
  for (let i = 0, j = 0; i < count; i++) {
    while (far[j] < (far[K] * i) / count) j++;
    pts.push(ring[j]);
  }
  return pts;
}

function cloudPath(c: CanvasRenderingContext2D | Context, w: number, h: number) {
  const pow = (v: number) => Math.sign(v) * Math.abs(v) ** 0.7;
  const pts = evenly(
    (round) => Math.max(9, Math.round(round / Math.max(1, h * 0.36))),
    (t) => [w / 2 + pow(Math.cos(t + 0.4)) * w * 0.46, h / 2 + pow(Math.sin(t + 0.4)) * h * 0.42],
  );
  const n = pts.length;
  c.moveTo(pts[0][0], pts[0][1]);
  pts.forEach(([x, y], i) => {
    const [u, v] = pts[(i + 1) % n];
    const d = Math.hypot(u - x, v - y) || 1;
    const r = d * 0.56;
    const back = Math.sqrt(r * r - (d / 2) ** 2);
    const [cx, cy] = [(x + u) / 2 - ((v - y) / d) * back, (y + v) / 2 + ((u - x) / d) * back];
    c.arc(cx, cy, r, Math.atan2(y - cy, x - cx), Math.atan2(v - cy, u - cx));
  });
  c.closePath();
}

function bodyPath(c: CanvasRenderingContext2D | Context, a: CalloutAnn, px: number) {
  const { w, h } = a;
  const run = (pts: number[][]) => {
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  };
  if (a.shape === "cloud") return cloudPath(c, w, h);
  if (a.shape === "burst") {
    const n = Math.min(24, Math.max(12, Math.round((w + h) / (22 * px))));
    // Spikes the same way apart and as long all the way round, or a wide one's sides turn to needles.
    const m = Math.min(w, h) / 2;
    return run(
      evenly(n * 2, (t) => [w / 2 + (Math.sin(t) * w) / 2, h / 2 - (Math.cos(t) * h) / 2]).map(([x, y], i) => {
        const [nx, ny] = [(x - w / 2) / (w * w), (y - h / 2) / (h * h)];
        const out = ((i % 2 ? -0.2 : -0.06 + 0.1 * Math.abs(Math.sin(i * 7.3))) * m) / (Math.hypot(nx, ny) || 1);
        return [x + nx * out, y + ny * out];
      }),
    );
  }
  if (a.shape === "sign") {
    const flat = a.points === "l" || a.points === "r";
    const [L, T] = flat ? [w, h] : [h, w];
    const k = headOf(T, L);
    const e = T * 0.17;
    // Pointing right, then turned the way it points, still clockwise.
    const right = [[0, e], [L - k, e], [L - k, 0], [L, T / 2], [L - k, T], [L - k, T - e], [0, T - e]];
    return run(right.map(([x, y]) => (a.points === "l" ? [w - x, h - y] : a.points === "d" ? [w - y, x] : a.points === "u" ? [y, h - x] : [x, y])));
  }
  if (a.shape === "folded") {
    const k = foldOf(w, h, a.size);
    const r = Math.min(3 * px, w / 4, h / 4);
    c.moveTo(r, 0);
    c.arcTo(w, 0, w, h, r);
    c.lineTo(w, h - k);
    c.lineTo(w - k, h);
    c.arcTo(0, h, 0, 0, r);
    c.arcTo(0, 0, w, 0, r);
    c.closePath();
    return;
  }
  if (a.shape === "oval") {
    c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return;
  }
  const r =
    a.shape === "pill" ? Math.min(w, h) / 2 : a.shape === "rect" ? Math.min(3 * px, Math.min(w, h) / 2) : Math.min(14 * px, Math.min(w, h) * 0.3);
  c.moveTo(r, 0);
  c.arcTo(w, 0, w, h, r);
  c.arcTo(w, h, 0, h, r);
  c.arcTo(0, h, 0, 0, r);
  c.arcTo(0, 0, w, 0, r);
  c.closePath();
}

/** Wedge tail from the body's centre to `t` (local coordinates). */
function wedgePath(c: CanvasRenderingContext2D | Context, a: CalloutAnn, t: Point) {
  const C = { x: a.w / 2, y: a.h / 2 };
  const d = unit(t.x - C.x, t.y - C.y);
  const n = { x: -d.y, y: d.x };
  const bw = Math.max(Math.min(a.w, a.h) * a.tailWidth, a.size * 0.9 * a.tailWidth * 2) / 2;
  // Wind the same way as the body (clockwise on screen): with the "nonzero" fill, a
  // triangle wound the other way cancels the body out where they overlap and cuts a hole.
  c.moveTo(C.x - n.x * bw, C.y - n.y * bw);
  c.lineTo(t.x, t.y);
  c.lineTo(C.x + n.x * bw, C.y + n.y * bw);
  c.closePath();
}

/** Thought-bubble tail: circles shrinking towards the tip. */
function bubblesPath(c: CanvasRenderingContext2D | Context, a: CalloutAnn, t: Point) {
  const C = { x: a.w / 2, y: a.h / 2 };
  const dx = t.x - C.x;
  const dy = t.y - C.y;
  // Where the centre→tip ray leaves the body's bounding ellipse.
  const exit = 1 / Math.hypot(dx / (a.w / 2), dy / (a.h / 2) || 0) || 1;
  const E = { x: C.x + dx * Math.min(exit, 1), y: C.y + dy * Math.min(exit, 1) };
  const m = Math.min(a.w, a.h);
  [
    [0.18, 0.13],
    [0.55, 0.09],
    [0.88, 0.055],
  ].forEach(([f, rr]) => {
    const x = E.x + (t.x - E.x) * f;
    const y = E.y + (t.y - E.y) * f;
    c.moveTo(x + m * rr, y);
    c.arc(x, y, m * rr, 0, Math.PI * 2);
  });
}

function calloutNode(a: CalloutAnn, r: RenderCtx) {
  const g = new Konva.Group({ id: a.id, name: "ann", x: a.x, y: a.y, rotation: a.rotation ?? 0, draggable: r.draggable, opacity: a.opacity });
  // The tips stay put when the body turns, so they're turned back in its coordinates.
  const t = (-(a.rotation ?? 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(t), Math.sin(t)];
  const local = () => a.tails.map(({ x, y }) => ({ x: (x - a.x) * cos - (y - a.y) * sin, y: (x - a.x) * sin + (y - a.y) * cos }));
  const body = new Konva.Shape({
    width: a.w,
    height: a.h,
    fill: a.fill,
    sceneFunc: (ctx) => {
      const c = raw(ctx);
      const tails = local();
      c.save();
      if (a.tail === "line") {
        const lw = Math.max(a.width, 2.5 * r.px);
        for (const t of tails)
          drawLine(
            c,
            { x1: a.w / 2, y1: a.h / 2, x2: t.x, y2: t.y, cx: null, cy: null, width: lw, dash: a.dash, start: "none", end: a.head, headSize: 1, taper: false, color: a.width > 0 ? a.color : a.fill, shadow: a.shadow },
            r.px,
          );
      }
      const shapes = () => {
        c.beginPath();
        bodyPath(c, a, r.px);
        if (a.tail === "wedge") for (const t of tails) wedgePath(c, a, t);
        if (a.tail === "bubbles") for (const t of tails) bubblesPath(c, a, t);
      };
      // Shadow first, then a double-width outline, then the fill over it: the fill hides the
      // inner half of the outline, so body and tails read as one outlined shape.
      c.fillStyle = a.fill;
      if (a.shadow) {
        rawShadow(c, a.shadow, r.px);
        shapes();
        c.fill("nonzero");
        rawShadow(c, false, r.px);
      }
      if (a.width > 0) {
        shapes();
        c.strokeStyle = a.color;
        c.lineWidth = a.width * 2;
        c.lineJoin = "round";
        c.lineCap = a.dash === "dash" ? "butt" : "round";
        c.setLineDash(dashArray(a.dash, a.width * 2));
        c.stroke();
        c.setLineDash([]);
      }
      shapes();
      c.fill("nonzero");
      if (a.shape === "folded") {
        // The corner that's turned up: flat, a little darker than the paper, its tip slightly rounded.
        const k = foldOf(a.w, a.h, a.size);
        const [x, y] = [a.w - k, a.h - k];
        c.beginPath();
        c.moveTo(a.w, y);
        c.arcTo(x, y, x, a.h, Math.min(3 * r.px, k / 3));
        c.lineTo(x, a.h);
        c.closePath();
        c.fillStyle = "rgba(0,0,0,0.12)";
        c.fill();
      }
      c.restore();
    },
    hitFunc: (ctx, shape) => {
      ctx.beginPath();
      bodyPath(ctx, a, r.px);
      ctx.fillStrokeShape(shape);
    },
  });
  const room = wordsOf(a);
  const text = new Konva.Text({
    x: room.x,
    y: room.y,
    // A hair more than its words need: rounding must not cost it a line.
    width: room.w + 0.01,
    height: room.h + 0.01,
    ...lettering(a),
    align: a.align,
    verticalAlign: "middle",
    wrap: "word",
    fill: a.textColor,
    listening: false,
  });
  g.add(body, text);
  return g;
}

/** The words and their look, the same wherever they're drawn or measured. */
const lettering = (a: TextAnn | CalloutAnn) => ({
  text: a.text,
  fontFamily: fontCss(a.font),
  fontSize: a.size,
  fontStyle: `${a.italic ? "italic " : ""}${a.bold ? "bold" : "normal"}`,
  textDecoration: [a.underline && "underline", a.strike && "line-through"].filter(Boolean).join(" "),
  lineHeight: a.spacing,
});
/** The room between a text's words and the edge of the box behind them. */
export const textPad = (a: { bg: string | null; size: number }) => (a.bg ? a.size * 0.35 : 0);
/** Points a new callout's words can take before they wrap. */
export const CALLOUT_MAX = 420;

/** Size a callout's body to fit its text, wrapping past CALLOUT_MAX. */
export function fitCallout(a: CalloutAnn, px: number): { w: number; h: number } {
  const pad = a.space;
  const base = { ...lettering(a), text: a.text || " " };
  const maxW = CALLOUT_MAX * px;
  const natural = new Konva.Text({ ...base, wrap: "none" });
  let w = Math.ceil(natural.width()) + 2;
  let h = natural.height();
  if (w > maxW) {
    const wrapped = new Konva.Text({ ...base, width: maxW, wrap: "word" });
    w = maxW;
    h = wrapped.height();
    wrapped.destroy();
  }
  natural.destroy();
  if (a.shape === "burst") {
    // Wrapped sooner, down to its longest word, so it stays about twice as wide as it's tall.
    const t = new Konva.Text({ ...base, width: w, wrap: "word" });
    const longest = Math.max(...base.text.split(/\s+/).map((s) => t.measureSize(s).width + Math.max(0, s.length - 1) * t.letterSpacing()));
    while (w + pad * 2 > (h + pad * 2) * 2.4 && w > longest + 2) {
      w = Math.max(longest + 2, w * 0.9);
      t.width(w);
      h = t.height();
    }
    t.destroy();
  }
  // With the least room, a word still gets a box and not a sliver.
  const [cw, ch] = [Math.max(w + pad * 2, a.size * 1.4), Math.max(h + pad * 2, a.size * 1.2)];
  // A burst around a short word is still wider than it's tall.
  return around(a, a.shape === "burst" ? Math.max(cw, ch * 1.36) : cw, ch);
}

/** The size of a text's box before it's turned. */
export function textSize(a: TextAnn): { w: number; h: number } {
  const node = buildNode({ ...a, shadow: false }, "", { base: null, px: 1, draggable: false, frame: { x: 0, y: 0, w: 0, h: 0 } });
  const r = node.getClientRect({ skipTransform: true, skipStroke: true });
  node.destroy();
  return { w: r.width, h: r.height };
}

/** Height the callout's text needs at its current width. */
export function calloutTextHeight(a: CalloutAnn): number {
  const t = new Konva.Text({ ...lettering(a), text: a.text || " ", wrap: "word" });
  let h = 0;
  // A taller signpost has a longer head, which leaves its words less room: they may wrap again.
  for (let i = 0; i < 4; i++) {
    const b = { ...a, h: Math.max(a.h, h) };
    t.width(wordsOf(b).w);
    const need = around(a, clearOf(b).w, t.height() + a.space * 2).h;
    if (need <= b.h + 0.01) {
      h = i ? b.h : need;
      break;
    }
    h = need;
  }
  t.destroy();
  return h;
}

// ---- Steps ------------------------------------------------------------------------------------------

export function stepLabel(seq: StepAnn["seq"], n: number): string {
  if (seq === "123") return String(n);
  let s = "";
  let k = n;
  while (k > 0) {
    k--;
    s = String.fromCharCode(65 + (k % 26)) + s;
    k = Math.floor(k / 26);
  }
  return seq === "abc" ? s.toLowerCase() : s;
}

function stepNode(a: StepAnn, label: string, r: RenderCtx) {
  const g = new Konva.Group({ id: a.id, name: "ann", x: a.x, y: a.y, rotation: a.rotation ?? 0, draggable: r.draggable, opacity: a.opacity });
  const rad = a.size * 0.85;
  const look = { fill: a.color, stroke: "#FFFFFF", strokeWidth: Math.max(1.5 * r.px, a.size * 0.09), ...shadowAttrs(a.shadow, r.px) };
  if (a.shape === "circle") g.add(new Konva.Circle({ radius: rad, ...look }));
  else if (a.shape === "square") g.add(new Konva.Rect({ x: -rad, y: -rad, width: rad * 2, height: rad * 2, cornerRadius: rad * 0.28, ...look }));
  else
    g.add(
      new Konva.Shape({
        ...look,
        sceneFunc: (ctx, shape) => {
          // Map pin: a circle drawn into a point below it.
          ctx.beginPath();
          ctx.arc(0, 0, rad, Math.PI * 0.78, Math.PI * 0.22, false);
          ctx.lineTo(0, rad * 2);
          ctx.closePath();
          ctx.fillStrokeShape(shape);
        },
      }),
    );
  g.add(
    new Konva.Text({
      text: label,
      fontSize: a.size * (label.length > 2 ? 0.75 : 1),
      fontStyle: "bold",
      fontFamily: fontCss("system"),
      fill: a.textColor ?? inkOn(a.color),
      width: rad * 2,
      height: rad * 2,
      x: -rad,
      y: -rad,
      align: "center",
      verticalAlign: "middle",
      listening: false,
    }),
  );
  return g;
}

// ---- Stamps -----------------------------------------------------------------------------------------

function iconParts(value: string, shadow: Record<string, unknown>): Konva.Shape[] {
  const W = "#FFFFFF";
  const stroke = (data: string, color = W, width = 0.17) => new Konva.Path({ data, stroke: color, strokeWidth: width, lineCap: "round", lineJoin: "round" });
  const disc = (fill: string) => new Konva.Circle({ radius: 1, fill, stroke: W, strokeWidth: 0.09, ...shadow });
  switch (value) {
    case "icon:check":
      return [disc("#30D158"), stroke("M-0.45 0.02 L-0.13 0.33 L0.47 -0.3")];
    case "icon:cross":
      return [disc("#FF3B30"), stroke("M-0.34 -0.34 L0.34 0.34 M0.34 -0.34 L-0.34 0.34")];
    case "icon:warning":
      return [
        new Konva.Path({ data: "M0 -0.9 L0.98 0.78 L-0.98 0.78 Z", fill: "#FFD60A", stroke: "#FFD60A", strokeWidth: 0.16, lineJoin: "round", ...shadow }),
        stroke("M0 -0.32 L0 0.2", "#1C1C1E", 0.16),
        new Konva.Circle({ y: 0.48, radius: 0.09, fill: "#1C1C1E" }),
      ];
    case "icon:info":
      return [disc("#0A84FF"), new Konva.Circle({ y: -0.45, radius: 0.1, fill: W }), stroke("M0 -0.12 L0 0.5")];
    case "icon:question":
      return [disc("#BF5AF2"), stroke("M-0.3 -0.28 C-0.3 -0.72 0.32 -0.72 0.32 -0.3 C0.32 -0.02 0 0 0 0.22"), new Konva.Circle({ y: 0.52, radius: 0.09, fill: W })];
    case "icon:star":
      return [new Konva.Star({ numPoints: 5, innerRadius: 0.46, outerRadius: 1, fill: "#FFD60A", stroke: "#FF9F0A", strokeWidth: 0.07, lineJoin: "round", ...shadow })];
    case "icon:heart":
      return [
        new Konva.Path({
          data: "M0 0.85 C-1.1 0.1 -1 -0.75 -0.5 -0.8 C-0.2 -0.83 0 -0.6 0 -0.45 C0 -0.6 0.2 -0.83 0.5 -0.8 C1 -0.75 1.1 0.1 0 0.85 Z",
          fill: "#FF375F",
          ...shadow,
        }),
      ];
    case "icon:block":
      return [disc("#FF3B30"), new Konva.Rect({ x: -0.55, y: -0.13, width: 1.1, height: 0.26, cornerRadius: 0.06, fill: W })];
    case "icon:pointer":
      return [
        new Konva.Path({
          data: "M-0.5 -0.9 L-0.5 0.6 L-0.15 0.28 L0.1 0.85 L0.32 0.75 L0.08 0.2 L0.52 0.2 Z",
          fill: "#1C1C1E",
          stroke: W,
          strokeWidth: 0.09,
          lineJoin: "round",
          ...shadow,
        }),
      ];
    case "icon:new":
      return [
        new Konva.Rect({ x: -1.25, y: -0.55, width: 2.5, height: 1.1, cornerRadius: 0.3, fill: "#FF3B30", stroke: W, strokeWidth: 0.08, ...shadow }),
        new Konva.Text({ text: "NEW", fontSize: 70, fontStyle: "bold", fontFamily: fontCss("rounded"), fill: W, width: 250, height: 110, align: "center", verticalAlign: "middle", x: -1.25, y: -0.55, scaleX: 0.01, scaleY: 0.01 }),
      ];
  }
  return [];
}

/** Lines and shapes in a box of 24 by 24, drawn from the bottom up. The first one casts the shadow. */
type Layer = { d: string; fill?: string; stroke?: string; width?: number };
const HAND = stampOf("art:hand")!.art!.d;
const IBEAM = "M8 3c2.3 0 4 .7 4 2.5C12 3.7 13.7 3 16 3M8 21c2.3 0 4-.7 4-2.5 0 1.8 1.7 2.5 4 2.5M12 5.5v13M10 13.5h4";
const [DARK, EDGE] = ["#1C1C1E", "#FFFFFF"];
/** The Mac's other pointers, in black and white like the arrow above. */
const MAC: Record<string, Layer[]> = {
  "icon:hand": [{ d: HAND, fill: EDGE, stroke: EDGE, width: 4 }, { d: HAND, fill: EDGE, stroke: DARK, width: 1.6 }, { d: "M12.5 15v3.5M15 15v3.5M17.5 15v3.5", stroke: DARK, width: 1 }],
  "icon:text": [{ d: IBEAM, stroke: EDGE, width: 4 }, { d: IBEAM, stroke: DARK, width: 1.7 }],
  "icon:crosshair": [{ d: "M12 2.5v19M2.5 12h19", stroke: EDGE, width: 4 }, { d: "M12 2.5v19M2.5 12h19", stroke: DARK, width: 1.7 }],
};

/** What a one-color drawing is made of. */
function artLayers(value: string, color: string): Layer[] | null {
  const art = stampOf(value)?.art;
  if (!art) return MAC[value] ?? null;
  if (art.look === "line") return [{ d: art.d, stroke: color, width: ART_LINE }];
  if (art.look === "solid") return [{ d: art.d, fill: color, stroke: color, width: 1.2 }];
  return [{ d: art.d, fill: EDGE, stroke: EDGE, width: 3.2 }, { d: art.d, fill: color }];
}

/** Words in a filled label, as tall as the "New" badge. */
function badgeParts(text: string, color: string, size: number, shadow: Record<string, unknown>): Konva.Shape[] {
  const h = size * 0.55;
  const words = new Konva.Text({ text, fontSize: size * 0.35, fontStyle: "bold", fontFamily: fontCss("rounded"), fill: inkOn(color), height: h, y: -h / 2, verticalAlign: "middle" });
  const w = words.width() + size * 0.36;
  words.x(-words.width() / 2);
  return [new Konva.Rect({ x: -w / 2, y: -h / 2, width: w, height: h, cornerRadius: size * 0.15, fill: color, stroke: EDGE, strokeWidth: size * 0.04, ...shadow }), words];
}

export function stampNode(a: { id?: string; x: number; y: number; size: number; value: string; color?: string; rotation?: number; opacity?: number; shadow: Shadow }, r: RenderCtx) {
  const g = new Konva.Group({ id: a.id, name: "ann", x: a.x, y: a.y, rotation: a.rotation ?? 0, draggable: r.draggable, opacity: a.opacity ?? 1 });
  const half = a.size / 2;
  const own = ownStampId(a.value);
  if (own) {
    // The longer side is the stamp's size. If its file is gone, an empty box keeps its place.
    const img = picture(own);
    const k = img ? a.size / Math.max(img.width, img.height) : 0;
    const [w, h] = img ? [img.width * k, img.height * k] : [a.size, a.size];
    const box = { x: -w / 2, y: -h / 2, width: w, height: h };
    g.add(
      img
        ? new Konva.Image({ ...box, image: img, ...shadowAttrs(a.shadow, r.px) })
        : new Konva.Rect({ ...box, fill: "rgba(142,142,147,0.25)", stroke: "#8E8E93", strokeWidth: 1.5 * r.px, dash: [6 * r.px, 4 * r.px] }),
      new Konva.Rect({ ...box, fill: "rgba(0,0,0,0.001)" }), // easy to click, see-through parts too
    );
    return g;
  }
  const color = a.color ?? STAMP_COLOR;
  const layers = artLayers(a.value, color);
  if (layers) {
    const k = a.size / 24;
    // The shadow's sizes are in the drawing's, too.
    const v = shadowVec(a.shadow, r.px);
    const shadow = v ? { shadowColor: v.color, shadowBlur: v.blur / k, shadowOffsetX: v.x / k, shadowOffsetY: v.y / k } : {};
    const inner = new Konva.Group({ scaleX: k, scaleY: k, x: -half, y: -half });
    inner.add(...layers.map((l, i) => new Konva.Path({ data: l.d, fill: l.fill, stroke: l.stroke, strokeWidth: l.width ?? 0, lineCap: "round", lineJoin: "round", ...(i ? {} : shadow) })));
    g.add(inner);
  } else if (a.value.startsWith("badge:")) {
    g.add(...badgeParts(a.value.slice(6), color, a.size, shadowAttrs(a.shadow, r.px)));
  } else if (a.value.startsWith("icon:")) {
    const inner = new Konva.Group({ scaleX: half, scaleY: half });
    // Shadow sizes are in the icon's unit space, so divide by its scale.
    const sv = shadowVec(a.shadow, r.px);
    const shadow = sv ? { shadowColor: sv.color, shadowBlur: sv.blur / half, shadowOffsetX: sv.x / half, shadowOffsetY: sv.y / half } : {};
    inner.add(...iconParts(a.value, shadow));
    g.add(inner);
  } else {
    g.add(
      new Konva.Text({
        text: a.value,
        fontSize: a.size * 0.86,
        width: a.size * 1.3,
        height: a.size,
        x: -a.size * 0.65,
        y: -half,
        align: "center",
        verticalAlign: "middle",
        fontFamily: "'Apple Color Emoji', sans-serif",
        ...shadowAttrs(a.shadow, r.px),
      }),
    );
  }
  // An invisible square so the whole stamp is easy to click and transform.
  g.add(new Konva.Rect({ x: -half, y: -half, width: a.size, height: a.size, fill: "rgba(0,0,0,0.001)" }));
  return g;
}

// ---- Spotlight and magnify -------------------------------------------------------------------------

/** Every spotlight on the picture shares one dimmed background, with a hole for each. The last of
 *  them draws it, from where they all are now, so it's right while one is dragged or pulled. */
/** How much of a new magnifier or spotlight is there, from 0 to 1, while it comes in (`Scene.come`). */
const there = (shape: Konva.Shape): number => shape.getAttr("there") ?? 1;

function spotlightNode(a: SpotlightAnn, r: RenderCtx) {
  return new Konva.Shape({
    id: a.id,
    name: "ann",
    spot: a,
    x: a.x,
    y: a.y,
    width: a.w,
    height: a.h,
    draggable: r.draggable,
    fill: "black",
    sceneFunc: (ctx, shape) => {
      const all = (shape.getParent()?.getChildren((n) => !!n.getAttr("spot") && n.visible()) ?? [shape]) as Konva.Shape[];
      if (all.at(-1) !== shape) return;
      const c = raw(ctx);
      const F = r.frame;
      c.save();
      // Back to the page's own coordinates.
      const [m0, m1, m2, m3, m4, m5] = shape.getTransform().copy().invert().getMatrix();
      c.transform(m0, m1, m2, m3, m4, m5);
      // Outside every hole: one after another, so holes that overlap stay open.
      for (const n of all) {
        const [k0, k1, k2, k3, k4, k5] = n.getTransform().getMatrix();
        const inv = n.getTransform().copy().invert().getMatrix();
        for (const hole of outlines(n.getAttr("spot") as SpotlightAnn, n.width(), n.height(), r.px)) {
          c.beginPath();
          c.rect(F.x, F.y, F.w, F.h);
          c.transform(k0, k1, k2, k3, k4, k5);
          hole(c);
          c.transform(inv[0], inv[1], inv[2], inv[3], inv[4], inv[5]);
          c.clip("evenodd");
        }
      }
      // A new one dims the picture little by little.
      c.globalAlpha *= there(shape);
      if (a.blur > 0 && r.base) {
        c.filter = `blur(${a.blur * r.px * scaleOf(c)}px)`;
        c.drawImage(r.base, r.at?.x ?? 0, r.at?.y ?? 0);
        c.filter = "none";
      }
      c.globalAlpha *= a.dimOpacity;
      c.fillStyle = a.dim;
      c.fillRect(F.x, F.y, F.w, F.h);
      c.restore();
    },
    hitFunc: hitArea(a, r.px),
  });
}

/** Clicks land on what's covered, not between the strips. */
const hitArea = (a: Form, px: number) => (ctx: Context, shape: Konva.Shape) => {
  ctx.beginPath();
  trace(ctx, a, shape.width(), shape.height(), px);
  ctx.fillStrokeShape(shape);
};

function magnifyNode(a: MagnifyAnn, r: RenderCtx) {
  const R = a.sr * a.zoom;
  return new Konva.Shape({
    id: a.id,
    name: "ann",
    ann: a,
    x: a.x,
    y: a.y,
    draggable: r.draggable,
    fill: "black",
    sceneFunc: (ctx, shape) => {
      const m = shape.getAttr("ann") as MagnifyAnn;
      const Rr = m.sr * (1 + (m.zoom - 1) * there(shape));
      const c = raw(ctx);
      const S = { x: m.sx - shape.x(), y: m.sy - shape.y() };
      // The view, which slides out of the source while it's new.
      const k = there(shape);
      const V = { x: S.x * (1 - k), y: S.y * (1 - k) };
      const outline = (cx: number, cy: number, rad: number) => {
        c.beginPath();
        if (m.shape === "circle") c.arc(cx, cy, rad, 0, Math.PI * 2);
        else {
          const k = Math.min(8 * r.px, rad * 0.2);
          c.roundRect(cx - rad, cy - rad, rad * 2, rad * 2, k);
        }
      };
      c.save();
      c.strokeStyle = m.color;
      c.lineWidth = Math.max(1, m.width * 0.5);
      if (m.connect && k > 0) {
        // Lines along the outer tangents between the source and the view.
        const d = unit(V.x - S.x, V.y - S.y);
        const n = { x: -d.y, y: d.x };
        c.beginPath();
        for (const sgn of [1, -1]) {
          c.moveTo(S.x + n.x * m.sr * sgn, S.y + n.y * m.sr * sgn);
          c.lineTo(V.x + n.x * Rr * sgn, V.y + n.y * Rr * sgn);
        }
        c.stroke();
      }
      c.setLineDash([m.width, m.width]);
      outline(S.x, S.y, m.sr);
      c.stroke();
      c.setLineDash([]);
      if (k <= 0) return c.restore();
      if (m.shadow) {
        rawShadow(c, m.shadow, r.px);
        outline(V.x, V.y, Rr);
        c.fillStyle = "#000";
        c.fill();
        rawShadow(c, false, r.px);
      }
      if (r.base) {
        c.save();
        outline(V.x, V.y, Rr);
        c.clip();
        c.imageSmoothingEnabled = m.zoom < 3;
        c.drawImage(r.base, m.sx - m.sr - (r.at?.x ?? 0), m.sy - m.sr - (r.at?.y ?? 0), m.sr * 2, m.sr * 2, V.x - Rr, V.y - Rr, Rr * 2, Rr * 2);
        c.restore();
      }
      outline(V.x, V.y, Rr);
      c.lineWidth = m.width;
      c.stroke();
      c.restore();
    },
    hitFunc: (ctx, shape) => {
      ctx.beginPath();
      if (a.shape === "circle") ctx.arc(0, 0, R, 0, Math.PI * 2);
      else ctx.rect(-R, -R, R * 2, R * 2);
      ctx.fillStrokeShape(shape);
    },
  });
}

// ---- Size on the page --------------------------------------------------------------------------------


/** The box around any annotation, effects on the image included, for selecting. */
export function boxOf(a: Ann, px: number): Rect {
  const r = extent(a, px)?.core ?? ("w" in a ? { x: a.x, y: a.y, w: a.w, h: a.h } : null);
  if (r) return r;
  if (a.type !== "pen") return { x: 0, y: 0, w: 0, h: 0 };
  // A highlighter stroke: as wide as it's drawn.
  const b = bounds(a.points);
  return { x: b.x - a.width / 2, y: b.y - a.width / 2, w: b.w + a.width, h: b.h + a.width };
}

/** The box an item is lined up by: what you see of it, turned or not. A callout goes by its
 *  body, since its tail can point anywhere, and a line without a label that's off it. */
export const lineBox = (a: Ann, px: number): Rect =>
  a.type === "callout" ? turnedBox(a) : boxOf(a.type === "line" && leads(a) ? { ...a, label: "none" } : a, px);
/** Whether a line's label is off it, with a leader. */
const leads = (a: LineAnn) => {
  const b = labelBox(a);
  return !!b && !!leaderTo(lineCenter(a), b);
};

/** Everything an annotation draws on, with room to spare for its shadow, line and heads. Null when
 *  that can't be told: a spotlight dims the whole page, a magnifier reaches back to its source. */
export function roomOf(a: Ann | undefined, px: number): Rect | null {
  if (!a || a.type === "spotlight" || a.type === "magnify") return null;
  const b = extent(a, px)?.full ?? boxOf(a, px);
  const more = 16 * px + ("width" in a ? a.width * 4 : 0);
  return { x: b.x - more, y: b.y - more, w: b.w + more * 2, h: b.h + more * 2 };
}

/** The room an annotation takes, for growing the page; null for marks on the image itself. */
export function extent(a: Ann, px: number): { core: Rect; full: Rect } | null {
  let core: Rect;
  let edge = 0;
  switch (a.type) {
    case "blur":
    case "highlight":
    case "spotlight":
      return null;
    case "pen":
      if (a.highlight) return null;
      core = bounds(a.points);
      edge = a.width / 2;
      break;
    case "line": {
      const bend = a.cx != null && a.cy != null ? [(a.x1 + 2 * a.cx + a.x2) / 4, (a.y1 + 2 * a.cy + a.y2) / 4] : [];
      const b = labelBox(a);
      core = bounds([a.x1, a.y1, a.x2, a.y2, ...bend, ...outside(a).flatMap((p) => [p.x, p.y]), ...(b ? [b.x, b.y, b.x + b.w, b.y + b.h] : [])]);
      edge = a.width * 2;
      break;
    }
    case "shape": {
      edge = a.width / 2;
      if (a.shape === "polygon") core = bounds(a.points);
      else {
        if (a.shape === "ellipse") {
          const t = (a.rotation * Math.PI) / 180;
          const [cos, sin] = [Math.cos(t), Math.sin(t)];
          const [rx, ry] = [Math.hypot((a.w / 2) * cos, (a.h / 2) * sin), Math.hypot((a.w / 2) * sin, (a.h / 2) * cos)];
          core = { x: a.x + a.w / 2 - rx, y: a.y + a.h / 2 - ry, w: rx * 2, h: ry * 2 };
        } else core = turnedBox(a);
      }
      break;
    }
    case "callout":
      core = turnedBox(a);
      core = bounds([core.x, core.y, core.x + core.w, core.y + core.h, ...(a.tail === "none" ? [] : a.tails).flatMap((t) => [t.x, t.y])]);
      edge = 2 * px;
      break;
    case "magnify": {
      const R = a.sr * a.zoom;
      core = { x: a.x - R, y: a.y - R, w: R * 2, h: R * 2 };
      edge = a.width / 2;
      break;
    }
    case "piece":
    case "picture":
      core = turnedBox(a);
      break;
    default: {
      // Text, stamps and steps: measured as drawn.
      const node = buildNode(a, "1", { base: null, px, draggable: false, frame: { x: 0, y: 0, w: 0, h: 0 } });
      const r = node.getClientRect({ skipShadow: true });
      node.destroy();
      core = { x: r.x, y: r.y, w: r.width, h: r.height };
    }
  }
  if ("shadow" in a && a.shadow) edge += shadowRoom(a.shadow) * px;
  return { core, full: { x: core.x - edge, y: core.y - edge, w: core.w + edge * 2, h: core.h + edge * 2 } };
}

// ---- Everything --------------------------------------------------------------------------------------

export function buildNode(a: Ann, stepText: string, r: RenderCtx): Konva.Group | Konva.Shape {
  const common = { id: a.id, name: "ann", draggable: r.draggable };
  switch (a.type) {
    case "line":
      return lineNode(a, r);
    case "shape": {
      const look = {
        ...common,
        stroke: a.width > 0 ? a.color : undefined,
        strokeWidth: a.width,
        fill: a.fill ?? undefined,
        dash: dashArray(a.dash, a.width),
        lineCap: a.dash === "dot" ? ("round" as const) : ("butt" as const),
        lineJoin: "round" as const,
        opacity: a.opacity,
        hitStrokeWidth: Math.max(a.width * 2, 12 * r.px),
        ...shadowAttrs(a.shadow, r.px),
      };
      if (a.shape === "ellipse")
        return new Konva.Ellipse({ ...look, x: a.x + a.w / 2, y: a.y + a.h / 2, radiusX: a.w / 2, radiusY: a.h / 2, rotation: a.rotation });
      if (a.shape === "polygon") return new Konva.Line({ ...look, points: a.points, closed: true });
      return new Konva.Rect({
        ...look,
        x: a.x,
        y: a.y,
        width: a.w,
        height: a.h,
        rotation: a.rotation,
        cornerRadius: a.shape === "rounded" ? Math.min(Math.max(a.width * 2, 8 * r.px), Math.min(a.w, a.h) / 2) : 0,
      });
    }
    case "text": {
      const label = new Konva.Label({ ...common, x: a.x, y: a.y, rotation: a.rotation, opacity: a.opacity });
      label.add(
        new Konva.Tag({
          fill: a.bg ?? "rgba(0,0,0,0)",
          cornerRadius: a.size * 0.25,
          ...(a.bg ? shadowAttrs(a.shadow, r.px) : {}),
        }),
      );
      label.add(
        new Konva.Text({
          ...lettering(a),
          align: a.align,
          padding: textPad(a),
          ...(a.wrap ? { width: a.wrap + textPad(a) * 2, wrap: "word" } : {}),
          fill: a.color,
          stroke: a.outline && a.outlineWidth > 0 ? a.outline : undefined,
          strokeWidth: a.outlineWidth * 2,
          fillAfterStrokeEnabled: true,
          lineJoin: "round",
          ...(a.bg ? {} : shadowAttrs(a.shadow, r.px)),
        }),
      );
      return label;
    }
    case "callout":
      return calloutNode(a, r);
    case "step":
      return stepNode(a, stepText, r);
    case "stamp":
      return stampNode(a, r);
    case "piece": {
      const pixels = pieceSource((r.pixels ?? r.base) as HTMLCanvasElement, a, r.px);
      // A shaped piece is pre-cut to its outline, so its shadow follows the shape too.
      const img = a.mask
        ? { image: maskedPiece(pixels, a.src, a.mask) }
        : { image: pixels, crop: { x: a.src.x, y: a.src.y, width: a.src.w, height: a.src.h } };
      return new Konva.Image({
        ...common,
        ...img,
        x: a.x,
        y: a.y,
        width: a.w,
        height: a.h,
        rotation: a.rotation ?? 0,
        opacity: a.opacity,
        ...shadowAttrs(a.shadow, r.px),
      });
    }
    case "picture": {
      const box = { ...common, x: a.x, y: a.y, width: a.w, height: a.h, rotation: a.rotation ?? 0 };
      const img = picture(a.picture);
      // Its file is gone: an empty box keeps its place.
      if (!img) return new Konva.Rect({ ...box, fill: "rgba(142,142,147,0.25)", stroke: "#8E8E93", strokeWidth: 1.5 * r.px, dash: [6 * r.px, 4 * r.px] });
      const mirrored = (ctx: Context) => {
        const c = raw(ctx);
        c.save();
        c.transform(-1, 0, 0, 1, a.w, 0);
        c.drawImage(img, 0, 0, a.w, a.h);
        c.restore();
      };
      return new Konva.Image({ ...box, image: img, opacity: a.opacity, ...shadowAttrs(a.shadow, r.px), ...(a.flip ? { sceneFunc: mirrored } : {}) });
    }
    case "pen":
      return new Konva.Line({
        ...common,
        points: a.points,
        stroke: a.color,
        strokeWidth: a.width,
        lineCap: "round",
        lineJoin: "round",
        tension: 0.35,
        dash: dashArray(a.dash, a.width),
        opacity: a.highlight ? 0.7 : a.opacity,
        globalCompositeOperation: a.highlight ? "multiply" : "source-over",
        hitStrokeWidth: Math.max(18 * r.px, a.width),
        ...(a.highlight ? {} : shadowAttrs(a.shadow, r.px)),
      });
    case "highlight":
      return new Konva.Shape({
        ...common,
        x: a.x,
        y: a.y,
        width: a.w,
        height: a.h,
        fill: a.color,
        opacity: 0.75,
        globalCompositeOperation: "multiply",
        sceneFunc: hitArea(a, r.px),
      });
    case "blur": {
      const at = { x: a.x, y: a.y, width: a.w, height: a.h };
      if (a.mode === "solid") return isShaped(a) ? new Konva.Shape({ ...common, ...at, fill: a.color, sceneFunc: hitArea(a, r.px) }) : new Konva.Rect({ ...common, ...at, fill: a.color });
      // Made at image resolution, so exports are covered at full size too.
      const cover = r.base && a.w > 0 && a.h > 0 ? redactPatch(r.base, { ...a, x: a.x - (r.at?.x ?? 0), y: a.y - (r.at?.y ?? 0) }, r.px) : undefined;
      return new Konva.Image({ ...common, ...at, image: cover, ...(isShaped(a) ? { hitFunc: hitArea(a, r.px) } : {}) });
    }
    case "spotlight":
      return spotlightNode(a, r);
    case "magnify":
      return magnifyNode(a, r);
  }
}
