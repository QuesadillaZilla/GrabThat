// Finding a color in the picture and changing it: what Fill (PRD ED-36) and the magic wand (ED-39)
// share. Pictures are pixels as painted.ts has them, and a part of one is a map with a 1 for every
// pixel that's in it. Plain data, no DOM.

import type { Rect } from "./doc";
import { boxAround, CLEAR, crop, rgba } from "./painted";

export type Found = { /** 1 for each pixel of the picture that's in it. */ on: Uint8Array; box: Rect };
export type Ink = { r: number; g: number; b: number; /** 0 to 1. */ a: number };

/** The smallest box around a part, or null if nothing's in it. */
export function boxOn(on: Uint8Array, w: number, h: number): Rect | null {
  const t = on.indexOf(1);
  if (t < 0) return null;
  const top = Math.floor(t / w);
  const bottom = Math.floor(on.lastIndexOf(1) / w);
  let [l, r] = [w, -1];
  for (let y = top; y <= bottom; y++) {
    const row = y * w;
    for (let x = 0; x < l; x++) if (on[row + x]) l = x;
    for (let x = w - 1; x > r; x--) if (on[row + x]) r = x;
  }
  return { x: l, y: top, w: r - l + 1, h: bottom - top + 1 };
}

/** Marks every pixel about as `seed`. `tol` goes from 0, the very same color, to 100. */
function alike(px: Uint32Array, seed: number, tol: number, inside?: Uint8Array | null): Uint8Array {
  const t = tol * 2.55;
  const [r, g, b, a] = [seed & 255, (seed >>> 8) & 255, (seed >>> 16) & 255, seed >>> 24];
  const out = new Uint8Array(px.length);
  let [last, was] = [seed, 1];
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    if (c !== last) {
      last = c;
      const o = c >>> 24;
      // What's see-through has no color to go by.
      if (a < 8 || o < 8) was = tol >= 100 || (a < 8 && o <= Math.max(t, 7)) ? 1 : 0;
      else was = Math.abs((c & 255) - r) <= t && Math.abs(((c >>> 8) & 255) - g) <= t && Math.abs(((c >>> 16) & 255) - b) <= t && Math.abs(o - a) <= t ? 1 : 0;
    }
    out[i] = was;
  }
  if (inside) for (let i = 0; i < out.length; i++) out[i] &= inside[i];
  return out;
}

/** The part with the color at x, y: what hangs together with it, or with `every` all of it.
 *  `small` is how big the middle of a letter can be, in pixels: those go along. */
export function find(px: Uint32Array, w: number, h: number, x: number, y: number, { tol, every = false, inside = null, small = 48 }: { tol: number; every?: boolean; inside?: Uint8Array | null; small?: number }): Found | null {
  if (x < 0 || y < 0 || x >= w || y >= h || (inside && !inside[y * w + x])) return null;
  const m = alike(px, px[y * w + x], tol, inside);
  if (!every) {
    spread(m, w, h, x, y);
    middles(m, w, h, small);
    for (let i = 0; i < m.length; i++) m[i] = (m[i] >> 1) & ~m[i] & 1; // only the 2s
  }
  return { on: m, box: boxOn(m, w, h)! };
}

/** Turns the 1s that hang together with x, y into 2s, a run of a row at a time. */
function spread(m: Uint8Array, w: number, h: number, x: number, y: number) {
  const todo = [y * w + x];
  while (todo.length) {
    const i = todo.pop()!;
    if (m[i] !== 1) continue;
    const row = i - (i % w);
    let [l, r] = [i, i];
    while (l > row && m[l - 1] === 1) l--;
    while (r < row + w - 1 && m[r + 1] === 1) r++;
    m.fill(2, l, r + 1);
    for (const by of [-w, w]) {
      if (l + by < 0 || l + by >= w * h) continue;
      let was = 0;
      for (let k = l + by; k <= r + by; k++) {
        const is = m[k];
        if (is === 1 && was !== 1) todo.push(k);
        was = is;
      }
    }
  }
}

/** Takes in the closed middles of letters (an o, an A): small spots that are only a pen stroke away
 *  from the 2s on most sides. White words on a blue button aren't: blue goes on around them. */
function middles(m: Uint8Array, w: number, h: number, small: number) {
  const box = boxAt(m, w, h);
  if (!box) return;
  for (let y = box.y; y < box.y + box.h; y++)
    for (let i = y * w + box.x, end = i + box.w; i < end; i++) {
      if (m[i] !== 1) continue;
      const spot = [i];
      m[i] = 3;
      let [l, r, t, b] = [i % w, i % w, y, y];
      let big = false;
      for (let k = 0; k < spot.length && !big; k++) {
        const [j, u] = [spot[k], spot[k] % w];
        const v = (j - u) / w;
        if (u < l) l = u;
        if (u > r) r = u;
        if (v > b) b = v;
        if (v < t) t = v;
        big = r - l >= small || b - t >= small;
        if (u && m[j - 1] === 1) spot.push((m[j - 1] = 3) && j - 1);
        if (u < w - 1 && m[j + 1] === 1) spot.push((m[j + 1] = 3) && j + 1);
        if (v && m[j - w] === 1) spot.push((m[j - w] = 3) && j - w);
        if (v < h - 1 && m[j + w] === 1) spot.push((m[j + w] = 3) && j + w);
      }
      if (big) continue;
      const [cx, cy] = [(l + r) >> 1, (t + b) >> 1];
      const [across, down] = [Math.ceil((r - l + 1) * 1.2) + 3, Math.ceil((b - t + 1) * 1.2) + 3];
      const reaches = (from: number, by: number, n: number, room: number) => {
        for (let k = 1; k <= Math.min(n, room); k++) if (m[from + by * k] === 2) return 1;
        return 0;
      };
      const near = reaches(cy * w + l, -1, across, l) + reaches(cy * w + r, 1, across, w - 1 - r) + reaches(t * w + cx, -w, down, t) + reaches(b * w + cx, w, down, h - 1 - b);
      if (near >= 3) for (const j of spot) m[j] = 2;
    }
}
/** The box around the 2s. */
function boxAt(m: Uint8Array, w: number, h: number): Rect | null {
  const [t, b] = [m.indexOf(2), m.lastIndexOf(2)];
  if (t < 0) return null;
  const y = Math.floor(t / w);
  let [l, r] = [w, -1];
  for (let v = y; v <= Math.floor(b / w); v++) {
    for (let x = 0; x < l; x++) if (m[v * w + x] === 2) l = x;
    for (let x = w - 1; x > r; x--) if (m[v * w + x] === 2) r = x;
  }
  return { x: l, y, w: r - l + 1, h: Math.min(h, Math.floor(b / w) + 1) - y };
}

const apart = (c: number, d: number) =>
  Math.abs((c & 255) - (d & 255)) + Math.abs(((c >>> 8) & 255) - ((d >>> 8) & 255)) + Math.abs(((c >>> 16) & 255) - ((d >>> 16) & 255)) + Math.abs((c >>> 24) - (d >>> 24));

/** `ink` over a pixel. */
function over(c: number, { r, g, b, a }: Ink): number {
  const under = ((c >>> 24) / 255) * (1 - a);
  const all = a + under;
  if (all <= 0) return CLEAR;
  const mix = (n: number, was: number) => Math.round((n * a + was * under) / all);
  return rgba(mix(r, c & 255), mix(g, (c >>> 8) & 255), mix(b, (c >>> 16) & 255), Math.round(all * 255)) || CLEAR;
}

/** What was painted in a box at x0, y0, in the smallest box there is for it. */
function trimmed(out: Uint32Array, W: number, H: number, x0: number, y0: number): { box: Rect; px: Uint32Array } | null {
  const b = boxAround(out, W, H);
  return b && { box: { ...b, x: b.x + x0, y: b.y + y0 }, px: b.w === W && b.h === H ? out : crop(out, W, b) };
}

/** A part in a new color, or see-through with none: the pixels to paint, and the box they're in.
 *  With `soft`, its edge follows: the pixels between it and what's beside it, half one color and
 *  half the other, get as much of the new one as they had of the old. */
export function recolor(px: Uint32Array, w: number, h: number, on: Uint8Array, ink: Ink | null, { soft = true, inside = null as Uint8Array | null } = {}): { box: Rect; px: Uint32Array } | null {
  const box = boxOn(on, w, h);
  if (!box) return null;
  const x0 = Math.max(0, box.x - 2);
  const y0 = Math.max(0, box.y - 2);
  const [W, H] = [Math.min(w, box.x + box.w + 2) - x0, Math.min(h, box.y + box.h + 2) - y0];
  const out = new Uint32Array(W * H);
  let last = -1;
  let now = 0;
  for (let y = 0; y < H; y++) {
    const row = (y + y0) * w + x0;
    for (let x = 0, k = y * W; x < W; x++) {
      if (!on[row + x]) continue;
      const c = px[row + x];
      if (c !== last) {
        last = c;
        now = ink ? over(c, ink) : CLEAR;
        // What's already like that isn't painted.
        if (now === c || (now === CLEAR && c >>> 24 === 0)) now = 0;
      }
      out[k + x] = now;
    }
  }
  if (soft) {
    /** The pixel at `k`, beside `at` of the part. Tells whether the next one along may be mixed too. */
    const mix = (x: number, y: number, at: number): boolean => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const i = y * w + x;
      if (on[i] || (inside && !inside[i])) return false;
      const k = (y - y0) * W + x - x0;
      if (out[k]) return false;
      const [c, near] = [px[i], px[at]];
      if (near >>> 24 < 8) {
        // Beside nothing: what's there goes over the new color.
        if (c >>> 24 >= 252 || !ink) return false;
        const a = (c >>> 24) / 255;
        out[k] = over(over(CLEAR, ink), { r: c & 255, g: (c >>> 8) & 255, b: (c >>> 16) & 255, a });
        return true;
      }
      // What the edge leads to: the color furthest from the part's, close by.
      let [far, best] = [c, apart(c, near)];
      const mine = best;
      for (let v = Math.max(0, y - 3); v <= Math.min(h - 1, y + 3); v++)
        for (let u = Math.max(0, x - 3), j = v * w + u; u <= Math.min(w - 1, x + 3); u++, j++) {
          if (on[j]) continue;
          const d = apart(px[j], near);
          if (d > best) [far, best] = [px[j], d];
        }
      const t = best ? mine / best : 1;
      if (t > 0.97) return false;
      // Not on the way from one to the other: something of its own.
      let off = 0;
      for (const s of [0, 8, 16]) {
        const [n, f] = [(near >>> s) & 255, (far >>> s) & 255];
        off += Math.abs(((c >>> s) & 255) - (n + (f - n) * t));
      }
      if (off > 60) return false;
      if (!ink) out[k] = rgba(far & 255, (far >>> 8) & 255, (far >>> 16) & 255, Math.round((far >>> 24) * t)) || CLEAR;
      else {
        const to = over(near, ink);
        const at = (s: number) => Math.max(0, Math.min(255, Math.round(((c >>> s) & 255) + (1 - t) * (((to >>> s) & 255) - ((near >>> s) & 255)))));
        out[k] = rgba(at(0), at(8), at(16), at(24)) || CLEAR;
      }
      return true;
    };
    const along = (x: number, y: number, dx: number, dy: number) => mix(x + dx, y + dy, y * w + x) && mix(x + 2 * dx, y + 2 * dy, y * w + x);
    for (let y = box.y; y < box.y + box.h; y++)
      for (let x = box.x, i = y * w + x; x < box.x + box.w; x++, i++) {
        if (!on[i] || (on[i - 1] & on[i + 1] & on[i - w] & on[i + w])) continue;
        if (x && !on[i - 1]) along(x, y, -1, 0);
        if (x < w - 1 && !on[i + 1]) along(x, y, 1, 0);
        if (y && !on[i - w]) along(x, y, 0, -1);
        if (y < h - 1 && !on[i + w]) along(x, y, 0, 1);
      }
  }
  return trimmed(out, W, H, x0, y0);
}

/** The outlines of a part (`w` by `h`), along its pixels' edges: x, y, x, y… Holes go the other
 *  way round. */
export function outlines(on: Uint8Array, w: number, h: number): number[][] {
  const W = w + 1;
  // For each corner of a pixel, the ways an edge leaves it: right, down, left, up.
  const ways = new Uint8Array(W * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0, i = y * w, c = y * W; x < w; x++, i++, c++) {
      if (!on[i]) continue;
      if (!y || !on[i - w]) ways[c] |= 1;
      if (x === w - 1 || !on[i + 1]) ways[c + 1] |= 2;
      if (y === h - 1 || !on[i + w]) ways[c + W + 1] |= 4;
      if (!x || !on[i - 1]) ways[c + W] |= 8;
    }
  const by = [1, W, -1, -W];
  const all: number[][] = [];
  for (let start = 0; start < ways.length; start++)
    while (ways[start]) {
      const loop: number[] = [];
      let at = start;
      let way = -1;
      do {
        // Where two pixels only touch at a corner, it turns right and stays with its own.
        const next = way < 0 ? [0, 1, 2, 3] : [(way + 1) & 3, way, (way + 3) & 3];
        const go = next.find((d) => ways[at] & (1 << d))!;
        if (go !== way) loop.push(at % W, Math.floor(at / W));
        ways[at] &= ~(1 << go);
        way = go;
        at += by[go];
      } while (at !== start);
      all.push(loop);
    }
  return all;
}

/** Covers a part with what's around it: one color if that's what most of the edge is, or else the
 *  colors around it run together across it. It goes a little past the edge (`past`), so no rim of
 *  what was there stays. */
export function heal(px: Uint32Array, w: number, h: number, part: Uint8Array, past = 3): { box: Rect; px: Uint32Array } | null {
  const inner = boxOn(part, w, h);
  if (!inner) return null;
  const x0 = Math.max(0, inner.x - past);
  const y0 = Math.max(0, inner.y - past);
  const [W, H] = [Math.min(w, inner.x + inner.w + past) - x0, Math.min(h, inner.y + inner.h + past) - y0];
  let on: Uint8Array = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) on.set(part.subarray((y + y0) * w + x0, (y + y0) * w + x0 + W), y * W);
  for (let n = 0; n < past; n++) {
    const more = on.slice();
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (!on[i] && ((x && on[i - 1]) || (x < W - 1 && on[i + 1]) || (y && on[i - W]) || (y < H - 1 && on[i + W]))) more[i] = 1;
    on = more;
  }
  const isIn = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + W && y < y0 + H && !!on[(y - y0) * W + x - x0];
  const out = new Uint32Array(W * H);
  const done = () => trimmed(out, W, H, x0, y0);

  // The colors right around it.
  const seen = new Map<number, number>();
  let around = 0;
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      if (!on[i]) continue;
      for (const [u, v] of [[x + x0 - 1, y + y0], [x + x0 + 1, y + y0], [x + x0, y + y0 - 1], [x + x0, y + y0 + 1]]) {
        if (u < 0 || v < 0 || u >= w || v >= h || isIn(u, v)) continue;
        const c = px[v * w + u];
        seen.set(c, (seen.get(c) ?? 0) + 1);
        around++;
      }
    }
  let [most, n] = [CLEAR, 0];
  for (const [c, k] of seen) if (k > n) [most, n] = [c, k];
  if (!around || n > around * 0.4) {
    for (let i = 0; i < out.length; i++) if (on[i]) out[i] = most >>> 24 ? most : CLEAR;
    return done();
  }

  // Worked out on squares of a few pixels: the known ones keep their color, the others settle to the
  // middle of their neighbors.
  const K = Math.max(4, Math.ceil(Math.sqrt((W * H) / 40000)));
  const [gw, gh] = [Math.ceil(W / K) + 4, Math.ceil(H / K) + 4];
  const [gx, gy] = [x0 - 2 * K, y0 - 2 * K];
  const grid = new Float32Array(gw * gh * 4);
  const open = new Uint8Array(gw * gh);
  const mean = [0, 0, 0, 0];
  let known = 0;
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const sum = [0, 0, 0, 0];
      let m = 0;
      for (let v = Math.max(0, gy + j * K); v < Math.min(h, gy + j * K + K); v++)
        for (let u = Math.max(0, gx + i * K); u < Math.min(w, gx + i * K + K); u++) {
          if (isIn(u, v)) continue;
          const c = px[v * w + u];
          for (let s = 0; s < 4; s++) sum[s] += (c >>> (s * 8)) & 255;
          m++;
        }
      const k = j * gw + i;
      if (m < 3) open[k] = 1;
      else {
        known++;
        for (let s = 0; s < 4; s++) mean[s] += grid[k * 4 + s] = sum[s] / m;
      }
    }
  for (let k = 0; k < open.length; k++) if (open[k]) for (let s = 0; s < 4; s++) grid[k * 4 + s] = mean[s] / Math.max(1, known);
  const rounds = Math.min(400, 40 + 2 * Math.max(gw, gh));
  for (let n = 0; n < rounds; n++)
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        if (!open[k]) continue;
        const [l, r, t, b] = [i ? k - 1 : k + 1, i < gw - 1 ? k + 1 : k - 1, j ? k - gw : k + gw, j < gh - 1 ? k + gw : k - gw];
        for (let s = 0; s < 4; s++) {
          const to = (grid[l * 4 + s] + grid[r * 4 + s] + grid[t * 4 + s] + grid[b * 4 + s]) / 4;
          grid[k * 4 + s] += 1.7 * (to - grid[k * 4 + s]);
        }
      }
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      if (!on[i]) continue;
      const [u, v] = [(x + x0 - gx + 0.5) / K - 0.5, (y + y0 - gy + 0.5) / K - 0.5];
      const [a, b] = [Math.min(gw - 2, Math.floor(u)), Math.min(gh - 2, Math.floor(v))];
      const [s, t] = [u - a, v - b];
      const k = (b * gw + a) * 4;
      const at = (c: number) => Math.max(0, Math.min(255, Math.round((grid[k + c] * (1 - s) + grid[k + 4 + c] * s) * (1 - t) + (grid[k + gw * 4 + c] * (1 - s) + grid[k + gw * 4 + 4 + c] * s) * t)));
      out[i] = rgba(at(0), at(1), at(2), at(3)) || CLEAR;
    }
  return done();
}
