// Select tool (PRD ED-20): filling the hole left when part of the image is moved or deleted.

import { CanvasStore, free } from "./canvasStore";
import type { Step } from "./adjust";
import { cutImage, type Cut } from "./cutout";
import { laid, put, recolored } from "./painted";
import { painted } from "./pictures";
import { bounds, type Mask, type Patch, type Rect } from "./doc";

/** A selection made of pixels, as the magic wand, and adding and subtracting, make it. Never kept in a document:
 *  what it leaves there is a painted part or a picture. */
export type Spots = { /** 1 for each pixel of its box, `w` by `h`, that's in it. */ on: Uint8Array; w: number; h: number; /** Its edge follows the picture's own, so what's half in it is too. */ soft: boolean; /** Its outlines, in pixels of the box. */ loops: number[][] };
export type Shape = Mask | Spots;
export const isSpots = (m: Shape | undefined): m is Spots => typeof m === "object" && !Array.isArray(m);

type RGBA = [number, number, number, number];

/** Whole-pixel version of a rect, kept inside a w×h image. */
export function snapRect(r: Rect, w: number, h: number): Rect {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  return { x, y, w: Math.max(0, Math.min(w, Math.ceil(r.x + r.w)) - x), h: Math.max(0, Math.min(h, Math.ceil(r.y + r.h)) - y) };
}

/** Pixels to fill `r` so it matches what's around it, like Snagit's auto-fill. The one-pixel
 *  ring just outside the rect is read; if it's all one colour (allowing for antialiasing)
 *  that colour is used, otherwise the four edges are blended across the hole (a Coons patch),
 *  which carries gradients and stripes straight through. */
export function autoFill(img: ImageData, r: Rect): ImageData {
  const { width: W, height: H, data } = img;
  const at = (x: number, y: number): RGBA => {
    const i = (y * W + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const x0 = r.x - 1;
  const x1 = r.x + r.w;
  const y0 = r.y - 1;
  const y1 = r.y + r.h;
  const cols = (y: number) => Array.from({ length: r.w }, (_, i) => at(r.x + i, y));
  const rows = (x: number) => Array.from({ length: r.h }, (_, i) => at(x, r.y + i));
  let top = y0 >= 0 ? cols(y0) : null;
  let bottom = y1 < H ? cols(y1) : null;
  let left = x0 >= 0 ? rows(x0) : null;
  let right = x1 < W ? rows(x1) : null;

  const out = new ImageData(Math.max(1, r.w), Math.max(1, r.h));
  const ring = [top, bottom, left, right].filter((e): e is RGBA[] => !!e).flat();
  if (!ring.length) return out; // the whole image: nothing around it, leave it clear

  // One colour all round: use it (the median of each channel ignores stray pixels).
  const median = (k: number) => ring.map((c) => c[k]).sort((a, b) => a - b)[ring.length >> 1];
  const mid: RGBA = [median(0), median(1), median(2), median(3)];
  const near = ring.filter((c) => Math.abs(c[0] - mid[0]) + Math.abs(c[1] - mid[1]) + Math.abs(c[2] - mid[2]) <= 9).length;
  if (near / ring.length > 0.9) {
    for (let i = 0; i < out.data.length; i += 4) out.data.set(mid, i);
    return out;
  }

  // Edges at the image border: borrow the opposite edge, or blend the sides across.
  const avg = (e: RGBA[]): RGBA => [0, 1, 2, 3].map((k) => e.reduce((s, c) => s + c[k], 0) / e.length) as RGBA;
  const mix = (a: RGBA, b: RGBA, t: number): RGBA => [0, 1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t) as RGBA;
  const span = (n: number, a: RGBA, b: RGBA) => Array.from({ length: n }, (_, i) => mix(a, b, n > 1 ? i / (n - 1) : 0.5));
  if (!left && !right) {
    left = span(r.h, avg(top ?? bottom!), avg(bottom ?? top!));
    right = left;
  }
  left ??= right!;
  right ??= left;
  if (!top && !bottom) {
    top = span(r.w, left[0], right[0]);
    bottom = span(r.w, left[r.h - 1], right[r.h - 1]);
  }
  top ??= bottom!;
  bottom ??= top;
  // Smooth each edge a little so one stray pixel (antialiased text touching the marquee)
  // doesn't streak right across the hole.
  const smooth = (e: RGBA[]): RGBA[] => {
    const k = Math.min(4, e.length >> 3);
    return e.map((_, i) => {
      const lo = Math.max(0, i - k);
      return avg(e.slice(lo, Math.min(e.length, i + k + 1)));
    });
  };
  [top, bottom, left, right] = [smooth(top), smooth(bottom), smooth(left), smooth(right)];

  const c00 = mix(top[0], left[0], 0.5);
  const c10 = mix(top[r.w - 1], right[0], 0.5);
  const c01 = mix(bottom[0], left[r.h - 1], 0.5);
  const c11 = mix(bottom[r.w - 1], right[r.h - 1], 0.5);
  const d = out.data;
  for (let y = 0; y < r.h; y++) {
    const v = (y + 1) / (r.h + 1);
    for (let x = 0; x < r.w; x++) {
      const u = (x + 1) / (r.w + 1);
      const i = (y * r.w + x) * 4;
      for (let k = 0; k < 4; k++) {
        const ruled = (1 - v) * top[x][k] + v * bottom[x][k] + (1 - u) * left[y][k] + u * right[y][k];
        const corners = (1 - u) * (1 - v) * c00[k] + u * (1 - v) * c10[k] + (1 - u) * v * c01[k] + u * v * c11[k];
        d[i + k] = ruled - corners;
      }
    }
  }
  return out;
}

/** Traces a mask's outline over the box x/y/w/h (a rectangle when there's no mask). */
export function traceMask(ctx: CanvasRenderingContext2D | Path2D, mask: Shape | undefined, x: number, y: number, w: number, h: number) {
  if (!mask) ctx.rect(x, y, w, h);
  else if (mask === "ellipse") {
    ctx.moveTo(x + w, y + h / 2);
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (isSpots(mask)) {
    const [kx, ky] = [w / mask.w, h / mask.h];
    for (const l of mask.loops) {
      ctx.moveTo(x + l[0] * kx, y + l[1] * ky);
      for (let i = 2; i < l.length; i += 2) ctx.lineTo(x + l[i] * kx, y + l[i + 1] * ky);
      ctx.closePath();
    }
  } else {
    for (let i = 0; i + 1 < mask.length; i += 2) {
      const px = x + mask[i] * w;
      const py = y + mask[i + 1] * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
}

/** Whether point x/y (in the same space as `r`) is inside the selection's shape. */
export function inMask(r: Rect, mask: Shape | undefined, x: number, y: number): boolean {
  if (x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) return false;
  if (!mask) return true;
  if (mask === "ellipse") return ((x - r.x) / r.w - 0.5) ** 2 + ((y - r.y) / r.h - 0.5) ** 2 <= 0.25;
  if (isSpots(mask)) return !!mask.on[Math.min(mask.h - 1, Math.floor(y - r.y)) * mask.w + Math.min(mask.w - 1, Math.floor(x - r.x))];
  const u = (x - r.x) / r.w;
  const v = (y - r.y) / r.h;
  let inside = false;
  for (let i = 0, j = mask.length - 2; i < mask.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [mask[i], mask[i + 1], mask[j], mask[j + 1]];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A freehand outline (image points x,y,…) as its bounding box and a 0–1 mask, kept inside a
 *  w×h image. Null when it's too small to be a selection. */
export function freeSelection(points: number[], w: number, h: number): (Rect & { mask: number[] }) | null {
  const pts = points.map((v, i) => Math.min(Math.max(0, v), i % 2 ? h : w));
  if (pts.length < 6) return null;
  const r = snapRect(bounds(pts), w, h);
  if (r.w < 2 || r.h < 2) return null;
  return { ...r, mask: pts.map((v, i) => (i % 2 ? (v - r.y) / r.h : (v - r.x) / r.w)) };
}

/** The fill for one hole as a box-sized canvas, see-through outside the mask. */
function holeCanvas(img: HTMLCanvasElement | ImageData, p: Patch, r: Rect): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, r.w);
  c.height = Math.max(1, r.h);
  const ctx = c.getContext("2d")!;
  if (p.fill === "auto") {
    const data = img instanceof ImageData ? img : img.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, img.width, img.height);
    ctx.putImageData(autoFill(data, r), 0, 0);
  } else if (p.fill !== "clear") {
    ctx.fillStyle = p.fill;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  if (p.mask) {
    ctx.globalCompositeOperation = "destination-in";
    ctx.beginPath();
    traceMask(ctx, p.mask, 0, 0, c.width, c.height);
    ctx.fillStyle = "#000";
    ctx.fill();
  }
  return c;
}

/** Puts a painted part on, with the picture's color changes if it was painted before them. */
function applyPainted(ctx: CanvasRenderingContext2D, p: Patch, steps: Step[]) {
  const part = painted(p.painted!);
  const [x, y] = [Math.round(p.x), Math.round(p.y)];
  if (!part) {
    // Its pixels are lost. If they hid something, it stays hidden.
    if (p.items?.some((a) => a.type === "blur")) {
      ctx.fillStyle = "#8E8E93";
      ctx.fillRect(x, y, Math.ceil(p.w), Math.ceil(p.h));
    }
    return;
  }
  const on = laid(p, p.plain ? recolored(part, steps) : part);
  const r = snapRect({ x, y, w: on.w, h: on.h }, ctx.canvas.width, ctx.canvas.height);
  if (!r.w || !r.h) return;
  const img = ctx.getImageData(r.x, r.y, r.w, r.h);
  put(new Uint32Array(img.data.buffer), r.w, r.h, x - r.x, y - r.y, on);
  ctx.putImageData(img, r.x, r.y);
}

/** The image with its cuts, and every patch put on before the cuts that came after it. */
export function buildUp(src: HTMLCanvasElement, cuts: Cut[], patches: Patch[], steps: Step[]): HTMLCanvasElement {
  let cur = src;
  for (let n = 0; n <= cuts.length; n++) {
    const now = patches.filter((p) => Math.min(p.at ?? cuts.length, cuts.length) === n);
    for (const make of [now.length && ((c: HTMLCanvasElement) => applyPatches(c, now, steps)), n < cuts.length && ((c: HTMLCanvasElement) => cutImage(c, [cuts[n]]))]) {
      if (!make) continue;
      const next = make(cur);
      if (cur !== src) free(cur);
      cur = next;
    }
  }
  return cur;
}

/** The image with every patch filled, in order (a later patch sees earlier fills). */
export function applyPatches(src: HTMLCanvasElement, patches: Patch[], steps: Step[] = []): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  for (const p of patches) {
    if (p.painted) {
      applyPainted(ctx, p, steps);
      continue;
    }
    const r = snapRect(p, c.width, c.height);
    if (r.w < 1 || r.h < 1) continue;
    if (p.fill === "clear") {
      ctx.save();
      ctx.beginPath();
      traceMask(ctx, p.mask, r.x, r.y, r.w, r.h);
      ctx.clip();
      ctx.clearRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    } else ctx.drawImage(holeCanvas(p.fill === "auto" ? ctx.getImageData(0, 0, c.width, c.height) : c, p, r), r.x, r.y);
  }
  return c;
}

/** Just the fill for one hole, as a small canvas (the drag preview). */
export function patchCanvas(src: HTMLCanvasElement, p: Patch): HTMLCanvasElement {
  return holeCanvas(src, p, snapRect(p, src.width, src.height));
}

const pieces = new CanvasStore(40);

/** The pixels of `r` cut to `mask` (see-through outside it), cached per source image. */
export function maskedPiece(src: HTMLCanvasElement, r: Rect, mask: Mask): HTMLCanvasElement {
  return pieces.get(src, JSON.stringify([r, mask]), () => {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(r.w));
    c.height = Math.max(1, Math.round(r.h));
    const ctx = c.getContext("2d")!;
    ctx.beginPath();
    traceMask(ctx, mask, 0, 0, c.width, c.height);
    ctx.clip();
    ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    return c;
  });
}
