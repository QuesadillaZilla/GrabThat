// Pixels painted into the picture: what Flatten and Fill leave. A painted part covers a box, and
// says for each of its pixels whether it's untouched (0) or what it is now. Kept as runs of one
// color, as most of it is flat: a full 5K picture takes 59 MB written out. Plain data, no DOM.

import { applySteps, type Step } from "./adjust";
import { mapAnn, mapRect, unmapPos, type Cut } from "./cutout";
import type { Ann, Doc, Patch, Rect, Turn } from "./doc";

/** A pixel as the browser has it in memory: red in the lowest byte. */
export const rgba = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
/** Made see-through: no alpha, but not 0, which is a pixel that wasn't touched. */
export const CLEAR = 1;

export type Painted = { w: number; h: number; /** How many pixels in a row each run is, and their color. */ len: Uint32Array; color: Uint32Array };

export function pack(px: Uint32Array, w: number, h: number): Painted {
  let n = 0;
  for (let i = 0; i < px.length; i++) if (!i || px[i] !== px[i - 1]) n++;
  const [len, color] = [new Uint32Array(n), new Uint32Array(n)];
  let k = -1;
  for (let i = 0; i < px.length; i++) {
    if (!i || px[i] !== px[i - 1]) color[++k] = px[i];
    len[k]++;
  }
  return { w, h, len, color };
}

export function unpack({ w, h, len, color }: Painted): Uint32Array {
  const px = new Uint32Array(w * h);
  let at = 0;
  for (let k = 0; k < len.length; k++) px.fill(color[k], at, (at += len[k]));
  return px;
}

/** The smallest box around what isn't 0, or null. */
export function boxAround(px: Uint32Array, w: number, h: number): Rect | null {
  let [l, t, r, b] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let x = 0;
    while (x < w && !px[row + x]) x++;
    if (x === w) continue;
    if (t === h) t = y;
    b = y;
    if (x < l) l = x;
    let e = w - 1;
    while (e > r && !px[row + e]) e--;
    if (e > r) r = e;
  }
  return r < 0 ? null : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}

/** One box out of a picture `w` wide. */
export function crop(px: Uint32Array, w: number, r: Rect): Uint32Array {
  const out = new Uint32Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) out.set(px.subarray((r.y + y) * w + r.x, (r.y + y) * w + r.x + r.w), y * r.w);
  return out;
}

/** What `after` has that `before` doesn't, to put over it. Null if they're the same. */
export function difference(before: Uint32Array, after: Uint32Array, w: number, h: number): { box: Rect; px: Uint32Array } | null {
  const out = new Uint32Array(before.length);
  for (let i = 0; i < out.length; i++) if (after[i] !== before[i]) out[i] = after[i] >>> 24 ? after[i] : CLEAR;
  const box = boxAround(out, w, h);
  return box && { box, px: crop(out, w, box) };
}

// ---- Where its pixels go ----------------------------------------------------------------------

/** For each place across `n`, which of `from` places it shows. `bend` is how the part was squeezed
 *  or stretched since: pairs of where in it, and where that is now. */
function lookup(bend: number[] | undefined, from: number, n: number): Int32Array {
  const k = bend ?? [0, 0, from, n];
  const out = new Int32Array(n);
  let i = 0;
  for (let x = 0; x < n; x++) {
    const at = x + 0.5;
    while (i + 4 < k.length && k[i + 3] <= at) i += 2;
    const [a, b, c, d] = [k[i], k[i + 1], k[i + 2], k[i + 3]];
    out[x] = Math.max(0, Math.min(from - 1, Math.floor(d > b ? a + ((at - b) / (d - b)) * (c - a) : a)));
  }
  return out;
}

/** The part's bend after everything `at` along it (from its start) goes to `to(at)`. */
export function bent(bend: number[] | undefined, len: number, to: (at: number) => number): number[] | undefined {
  const was = bend ?? [0, 0, len, len];
  const pts: [number, number][] = [];
  for (let i = 0; i + 3 < was.length; i += 2) {
    const [a, b, c, d] = [was[i], was[i + 1], was[i + 2], was[i + 3]];
    pts.push([a, to(b)]);
    for (let v = Math.floor(b) + 1; v < d; v++) pts.push([a + ((v - b) / (d - b)) * (c - a), to(v)]);
    pts.push([c, to(d)]);
  }
  // Only the corners.
  const out: [number, number][] = [];
  for (const p of pts) {
    const [u, v] = [out.at(-2), out.at(-1)];
    if (v && v[0] === p[0] && v[1] === p[1]) continue;
    if (u && v && Math.abs((v[0] - u[0]) * (p[1] - v[1]) - (v[1] - u[1]) * (p[0] - v[0])) < 1e-6) out[out.length - 1] = p;
    else out.push(p);
  }
  return out.length === 2 && out[0][0] === out[0][1] && out[1][0] === out[1][1] ? undefined : out.flat();
}

/** The part as it lies on the picture now: turned, bent, and in its box's whole pixels. */
export function laid(p: Pick<Patch, "w" | "h" | "turn" | "bend">, part: Painted): { w: number; h: number; px: Uint32Array } {
  const px = unpack(part);
  const { q, flip }: Turn = p.turn ?? { q: 0, flip: false };
  const [w, h] = [Math.max(1, Math.round(p.w)), Math.max(1, Math.round(p.h))];
  if (!q && !flip && !p.bend?.x && !p.bend?.y && w === part.w && h === part.h) return { w, h, px };
  // Its own size, turned.
  const [tw, th] = q % 2 ? [part.h, part.w] : [part.w, part.h];
  const [xs, ys] = [lookup(p.bend?.x, tw, w), lookup(p.bend?.y, th, h)];
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = [xs[x], ys[y]];
      // Back through the quarters, then the flip.
      let [a, b] = q === 0 ? [u, v] : q === 1 ? [v, part.h - 1 - u] : q === 2 ? [part.w - 1 - u, part.h - 1 - v] : [part.w - 1 - v, u];
      if (flip) a = part.w - 1 - a;
      out[y * w + x] = px[b * part.w + a];
    }
  return { w, h, px: out };
}

/** Puts painted pixels at x, y of a picture. */
export function put(on: Uint32Array, W: number, H: number, x: number, y: number, part: { w: number; h: number; px: Uint32Array }) {
  const [l, r] = [Math.max(0, x), Math.min(W, x + part.w)];
  for (let v = Math.max(0, y); v < Math.min(H, y + part.h); v++) {
    const from = (v - y) * part.w - x;
    for (let u = l; u < r; u++) {
      const c = part.px[from + u];
      if (c) on[v * W + u] = c === CLEAR ? 0 : c;
    }
  }
}

/** Its colors with the picture's color changes on them. */
export function recolored(part: Painted, steps: Step[]): Painted {
  if (!steps.length) return part;
  const color = new Uint32Array(part.color);
  applySteps(new Uint8ClampedArray(color.buffer), steps);
  for (let k = 0; k < color.length; k++) if (part.color[k] >>> 24 === 0) color[k] = part.color[k];
  return { ...part, color };
}

/** Whether two parts, laid at their places, have a pixel in common. */
export function meets(a: Patch, pa: Painted, b: Patch, pb: Painted): boolean {
  const [ax, ay, bx, by] = [a.x, a.y, b.x, b.y].map(Math.round);
  const [la, lb] = [laid(a, pa), laid(b, pb)];
  for (let y = Math.max(ay, by); y < Math.min(ay + la.h, by + lb.h); y++)
    for (let x = Math.max(ax, bx); x < Math.min(ax + la.w, bx + lb.w); x++)
      if (la.px[(y - ay) * la.w + x - ax] && lb.px[(y - by) * lb.w + x - bx]) return true;
  return false;
}

// ---- In the document --------------------------------------------------------------------------

/** How many of the cuts were there when it was made: it's in the coordinates those left. */
export const stageOf = (d: Pick<Doc, "cuts">, p: Patch) => Math.min(p.at ?? d.cuts.length, d.cuts.length);

/** Where a hole or painted part is on the picture with all its cuts, or null if they took it out. */
export function placeNow(d: Pick<Doc, "cuts">, p: Patch): Rect | null {
  let r: Rect | null = { x: p.x, y: p.y, w: p.w, h: p.h };
  for (const c of d.cuts.slice(stageOf(d, p)) as Cut[]) r = r && mapRect(c, r);
  return r;
}


/** What was flattened into a part, as it would be on the picture with all its cuts. */
export function itemsNow(d: Pick<Doc, "cuts">, p: Patch): Ann[] {
  const items = JSON.parse(JSON.stringify(p.items ?? [])) as Ann[];
  return items.filter((a) => d.cuts.slice(stageOf(d, p)).every((c) => mapAnn(c, a)));
}

/** Tells how much of a box on the finished picture a painted part covers, from 0 to 1. */
export function coverage(d: Pick<Doc, "cuts">, p: Patch, part: Painted): (r: Rect) => number {
  const { w, h, px } = laid(p, part);
  const later = d.cuts.slice(stageOf(d, p)).reverse();
  const [ACROSS, DOWN] = [24, 8];
  return (r) => {
    let n = 0;
    for (let j = 0; j < DOWN; j++)
      for (let i = 0; i < ACROSS; i++) {
        let [x, y] = [r.x + (r.w * (i + 0.5)) / ACROSS, r.y + (r.h * (j + 0.5)) / DOWN];
        for (const c of later) c.axis === "y" ? (y = unmapPos(c, y)) : (x = unmapPos(c, x));
        const [u, v] = [Math.floor(x - p.x), Math.floor(y - p.y)];
        if (u >= 0 && v >= 0 && u < w && v < h && px[v * w + u]) n++;
      }
    return n / (ACROSS * DOWN);
  };
}
