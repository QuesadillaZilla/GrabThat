// An item's drop shadow (PRD ED-44): where it falls, how far, how soft, how strong, its color.

import { parseColor } from "./color";

/** A shadow with settings of its own. Sizes in points. */
export type OwnShadow = {
  /** 1 to 9, laid out like the tile's squares: 1 up and left, 5 all round, 9 down and right. */
  dir: number;
  distance: number;
  softness: number;
  /** 0 to 1. */
  strength: number;
  color: string;
};
/** Off, on (true: just below, as it was at first), a direction with the rest as it comes, or one
 *  with settings of its own. */
export type Shadow = boolean | number | OwnShadow;

const ALL_ROUND = 5;
const slantwise = (dir: number) => dir !== ALL_ROUND && dir % 2 === 1;

/** How a direction's shadow comes. */
export const usual = (dir: number): OwnShadow => ({
  dir,
  distance: dir === ALL_ROUND ? 0 : slantwise(dir) ? 2.2 * Math.SQRT2 : 3,
  softness: dir === ALL_ROUND ? 9 : 5,
  strength: 0.38,
  color: "#000000",
});
/** `true`. */
const FIRST: OwnShadow = { ...usual(8), distance: 1.5 };

const within = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);

/** Everything about a shadow, or null when it's off. */
export function shadowOf(s: Shadow | undefined | null): OwnShadow | null {
  if (!s) return null;
  if (s === true) return FIRST;
  if (typeof s === "number") return usual(within(Math.round(s), 1, 9, 8));
  const u = usual(within(Math.round(s.dir), 1, 9, 8));
  // It may come from a file.
  return {
    dir: u.dir,
    distance: within(s.distance, 0, 200, u.distance),
    softness: within(s.softness, 0, 200, u.softness),
    strength: within(s.strength, 0, 1, u.strength),
    color: typeof s.color === "string" && parseColor(s.color) ? s.color : u.color,
  };
}

const FIELDS = ["dir", "distance", "softness", "strength", "color"] as const;
const same = (a: OwnShadow, b: OwnShadow) => FIELDS.every((k) => (typeof a[k] === "number" ? Math.abs((a[k] as number) - (b[k] as number)) < 0.005 : a[k] === b[k]));

/** A shadow with some of its settings changed. What's still as it comes stays that way in a new
 *  direction, and one that's all as it comes is only its direction. */
export function reshade(s: Shadow, to: Partial<OwnShadow>): Shadow {
  const was = shadowOf(s) ?? FIRST;
  const next = { ...was, ...to };
  if (to.dir !== undefined && to.dir !== was.dir) {
    const [old, now] = [was === FIRST ? FIRST : usual(was.dir), usual(to.dir)];
    // All round has no distance of its own to keep.
    if (was.dir === ALL_ROUND || Math.abs(was.distance - old.distance) < 0.005 || was.distance === FIRST.distance) next.distance = now.distance;
    if (was.softness === old.softness) next.softness = now.softness;
  }
  if (same(next, FIRST)) return true;
  return same(next, usual(next.dir)) ? next.dir : next;
}

/** Whether it's as it comes, in any direction. */
export const isUsual = (s: Shadow | undefined | null) => typeof s !== "object" || s === null;

/** How a shadow is drawn, in image pixels. */
export function shadowVec(s: Shadow, px: number): { x: number; y: number; blur: number; color: string } | null {
  const o = shadowOf(s);
  if (!o) return null;
  const dx = ((o.dir - 1) % 3) - 1;
  const dy = Math.floor((o.dir - 1) / 3) - 1;
  const off = (o.distance / (Math.hypot(dx, dy) || 1)) * px;
  const { r, g, b } = parseColor(o.color)!;
  return { x: dx * off, y: dy * off, blur: o.softness * px, color: `rgba(${r},${g},${b},${o.strength})` };
}

/** The room a shadow needs around an item, in points. */
export function shadowRoom(s: Shadow): number {
  const o = shadowOf(s);
  return o ? Math.max(14, o.distance + o.softness * 1.3) : 0;
}
