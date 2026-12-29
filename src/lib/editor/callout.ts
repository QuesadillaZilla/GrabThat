// A callout's box: which part of each shape its words can have, and the box a shape needs around
// them. Drawing it is render.ts.

import type { CalloutAnn, Rect } from "./doc";
import { rotate } from "./turn";

/** The most space there can be around the words, in their sizes. */
export const SPACE_MOST = 2;
/** The space after the words' size changed: it goes along, but not past the most. */
export const spaceFor = (space: number, was: number, size: number) => Math.min((space * size) / was, Math.max(space, size * SPACE_MOST));

/** How far a signpost's head reaches. */
export const headOf = (across: number, along: number) => Math.min(across * 0.55, along * 0.5);
/** How far a folded note's corner is turned up: it goes by the note, but stays small next to the words of a big one. */
export const foldOf = (w: number, h: number, size: number) => Math.min(w * FOLD, h * FOLD, size * 1.45);
const FOLD = 0.32;
/** The part of the fold's height its words stay clear of. */
const UNDER = 0.6;

/** The part of a callout's body its words can have, before the space around them. */
export function clearOf(a: Pick<CalloutAnn, "shape" | "points" | "size" | "w" | "h">): Rect {
  const { w, h } = a;
  switch (a.shape) {
    case "cloud":
      return { x: w * 0.13, y: h * 0.19, w: w * 0.74, h: h * 0.62 };
    case "burst":
      return { x: w * 0.19, y: h * 0.25, w: w * 0.62, h: h * 0.5 };
    case "folded":
      return { x: 0, y: 0, w, h: h - foldOf(w, h, a.size) * UNDER };
    case "sign": {
      const flat = a.points === "l" || a.points === "r";
      const k = headOf(flat ? h : w, flat ? w : h) * 0.6;
      if (flat) return { x: a.points === "l" ? k : 0, y: h * 0.17, w: w - k, h: h * 0.66 };
      return { x: w * 0.17, y: a.points === "u" ? k : 0, w: w * 0.66, h: h - k };
    }
  }
  return { x: 0, y: 0, w, h };
}
/** Where a callout's words go. */
export function wordsOf(a: CalloutAnn): Rect {
  const r = clearOf(a);
  return { x: r.x + a.space, y: r.y + a.space, w: Math.max(1, r.w - a.space * 2), h: Math.max(1, r.h - a.space * 2) };
}
/** The body that has `w` by `h` for its words and the space around them: clearOf the other way. */
export function around(a: Pick<CalloutAnn, "shape" | "points" | "size">, w: number, h: number): { w: number; h: number } {
  switch (a.shape) {
    case "cloud":
      return { w: w / 0.74, h: h / 0.62 };
    case "burst":
      return { w: w / 0.62, h: h / 0.5 };
    case "folded":
      // One for each of the three the fold can go by.
      return { w, h: Math.min(h / (1 - FOLD * UNDER), h + foldOf(w, Infinity, a.size) * UNDER) };
    case "sign": {
      const flat = a.points === "l" || a.points === "r";
      const across = (flat ? h : w) / 0.66;
      const l = flat ? w : h;
      const along = l + across * 0.33 >= across * 1.1 ? l + across * 0.33 : l / 0.7;
      return flat ? { w: along, h: across } : { w: across, h: along };
    }
  }
  return { w, h };
}

/** A callout's body after its shape, the way it points or the space in it changed from `was`: its
 *  words keep the room they had, around the same middle. */
export function reshaped(a: CalloutAnn, was: Pick<CalloutAnn, "shape" | "points" | "size" | "space" | "w" | "h">): Rect {
  const had = clearOf(was);
  const more = (a.space - was.space) * 2;
  const { w, h } = around(a, Math.max(1, had.w + more), Math.max(1, had.h + more));
  // It's kept by its top left corner, which turns with it.
  const half = (s: { w: number; h: number }) => rotate({ x: s.w / 2, y: s.h / 2 }, a.rotation ?? 0);
  const [m, n] = [half(was), half({ w, h })];
  return { x: a.x + m.x - n.x, y: a.y + m.y - n.y, w, h };
}

// ---- Coming in ----------------------------------------------------------------------------------

/** Whether a callout is far enough from the first thing it points at to be drawn whole: its box,
 *  with a little of the tail showing. */
export function roomy(a: Pick<CalloutAnn, "x" | "y" | "w" | "h" | "tail" | "tails">, px: number): boolean {
  if (a.tail === "none" || !a.tails.length) return true;
  const [dx, dy] = [Math.abs(a.tails[0].x - a.x - a.w / 2), Math.abs(a.tails[0].y - a.y - a.h / 2)];
  const far = Math.hypot(dx, dy);
  // Where the way to the tip leaves the box.
  const edge = far * Math.min(dx ? a.w / 2 / dx : Infinity, dy ? a.h / 2 / dy : Infinity);
  return far > 0 && far >= edge + 10 * px;
}

/** A new callout on its way in, from 0 (a dot on the end of a thin tail) to 1 (all of it), with its
 *  middle at `at`. `dot` is how much of the dot there is. */
export function budding(a: CalloutAnn, by: number, at: { x: number; y: number }, dot = 1): CalloutAnn {
  const k = 1 - (1 - Math.max(0, Math.min(1, by))) ** 3;
  const mix = (from: number, to: number) => from + (to - from) * k;
  const across = Math.max(1, Math.min(a.w, a.h) * 0.3 * dot);
  const [w, h] = [mix(across, a.w), mix(across, a.h)];
  // Round while it's a dot, whatever it turns into.
  return { ...a, shape: k < 0.12 ? "oval" : a.shape, w, h, x: at.x - w / 2, y: at.y - h / 2, size: mix(a.size * 0.35, a.size) };
}
