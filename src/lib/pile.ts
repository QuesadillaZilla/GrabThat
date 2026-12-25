// What the menu's pile of recent captures and the corner card's pile share: where each card
// lies, how a capture of any shape fits on one, and the delay's moon phases. Kept apart from the
// drawing so it can be tested. The numbers are from docs/MENU-AND-CARD-SPEC.md.

/** x, y, turn in degrees, scale, opacity. */
export type Pose = readonly [number, number, number, number, number];

/** In order: scrolled past, front, the three behind it, hidden. */
export const MENU_POSES: readonly Pose[] = [[-22, 78, -20, 1.04, 0], [0, 0, -9, 1, 1], [5, -10, -4, 0.95, 1], [9, -19, 1, 0.9, 1], [12, -27, 5, 0.84, 1], [12, -27, 5, 0.7, 0]];
export const CARD_POSES: readonly Pose[] = [[-20, 74, -22, 1, 0], [0, 0, -9, 1, 1], [6, -10, -4, 0.95, 1], [11, -19, 1, 0.9, 1], [14, -27, 5, 0.84, 1], [14, -27, 5, 0.7, 0]];

/** A card's place when it's `rel` cards behind the front one: 0 is the front, -1 has gone, and
 *  anything between two places is a blend of them. */
export function poseAt(rel: number, poses: readonly Pose[]): Pose {
  const c = Math.max(-1, Math.min(4, rel));
  const i = Math.min(4, Math.floor(c + 1));
  const t = c + 1 - i;
  const mix = poses[i].map((v, k) => v + (poses[i + 1][k] - v) * t) as unknown as [number, number, number, number, number];
  // One that's leaving stays solid for most of the way.
  if (rel < 0) mix[4] = Math.max(0, Math.min(1, (1 + rel) * 1.7));
  return mix;
}

export function poseStyle(rel: number, poses: readonly Pose[]): string {
  const [x, y, turn, scale, opacity] = poseAt(rel, poses);
  const z = rel < 0 ? 6 : Math.max(0, 4 - Math.floor(rel + 0.0001));
  return `transform:translate(${x}px,${y}px) rotate(${turn}deg) scale(${scale});opacity:${opacity};z-index:${z}`;
}

export type Fit = { x: number; y: number; w: number; h: number; blur: boolean; tear: "bottom" | "right" | null };

/** How a capture of w × h pixels sits on a card. Only its shape counts, except that a tiny one
 *  is never drawn at more than twice its own size. `perPoint` is its pixels per point. */
export function fitShape(w: number, h: number, cardW: number, cardH: number, perPoint = 1): Fit {
  const ratio = w / h;
  const most = (2 * w) / perPoint; // the widest it may be drawn
  if (ratio >= 1.3 && ratio <= 2 && most >= Math.max(cardW, cardH * ratio)) {
    const width = Math.max(cardW, cardH * ratio);
    return { x: (cardW - width) / 2, y: 0, w: width, h: width / ratio, blur: false, tear: null };
  }
  if (ratio < 0.25) {
    const width = Math.min(0.55 * cardW, most);
    if (width / ratio > cardH) return { x: (cardW - width) / 2, y: 0, w: width, h: width / ratio, blur: true, tear: "bottom" };
  }
  if (ratio > 6) {
    const height = Math.min(0.28 * cardH, most / ratio);
    if (height * ratio > cardW) return { x: 0, y: (cardH - height) / 2, w: height * ratio, h: height, blur: true, tear: "right" };
  }
  const width = Math.min(cardW, cardH * ratio, most);
  return { x: (cardW - width) / 2, y: (cardH - width / ratio) / 2, w: width, h: width / ratio, blur: true, tear: null };
}

/** A small repeatable random number generator, so a capture always tears the same way. */
function dice(seed: number) {
  let a = (seed + 1) * 0x9e3779b1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The card's outline with one side torn, as a CSS clip path: about 9 points in from the edge,
 *  wobbling by up to 6. */
export function tornEdge(side: "bottom" | "right", cardW: number, cardH: number, seed: number): string {
  const roll = dice(seed);
  const [along, deep] = side === "bottom" ? [cardW, cardH] : [cardH, cardW];
  const at = (a: number, d: number) => (side === "bottom" ? `${a.toFixed(1)}px ${d.toFixed(1)}px` : `${d.toFixed(1)}px ${a.toFixed(1)}px`);
  const points = [at(0, 0)];
  for (let a = 0, high = false; a < along; a += 4.5 + roll() * 4.5, high = !high) points.push(at(a, deep - 9 + (high ? 3 : -3) * (0.35 + 0.65 * roll())));
  points.push(at(along, deep - 9), at(along, 0));
  return `polygon(${points.join(",")})`;
}

/** Where the shadow lies over the capture button with this many seconds to go, in percent of its
 *  width: right off it at 0, a third over it at 3, two thirds at 5, all of it from 10. */
export function moonPhase(secs: number): number {
  const at = [[0, -106], [3, -55.3], [5, -26.5], [10, 0]];
  for (let i = 1; i < at.length; i++) {
    const [[a, x], [b, y]] = [at[i - 1], at[i]];
    if (secs <= b) return x + ((y - x) * (secs - a)) / (b - a);
  }
  return 0;
}
