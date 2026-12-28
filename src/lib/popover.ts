// The shape of a macOS popover, traced from a real one (macOS 26, 2026-12-26): corners of radius
// 20 that ease in and out, and a small arrow on top with 45° sides and a round tip.

/** How far the arrow stands out above the body. */
export const ARROW = 10.55;
const RADIUS = 20;
/** Half the arrow's foot, with the curve that eases into the top edge. */
const FOOT = 15.8;
/** The nearest the arrow's middle can be to a side: past the corner's curve. */
const NEAREST = RADIUS * 1.53 + FOOT;

/** Apple's corner as steps from the straight edge into the next, in radii. */
const CORNER = [
  [1.528665, 0],
  [1.088493, 0], [0.868407, 0], [0.669934, 0.065496],
  [0.631494, 0.074911],
  [0.372824, 0.169059], [0.16906, 0.372824], [0.074911, 0.631494],
  [0, 0.868407], [0, 1.088493], [0, 1.528665],
];

/** Where the arrow's middle goes for an icon at `x`: under it, unless that's on a corner. */
export const arrowAt = (x: number, w: number) => Math.min(w - NEAREST, Math.max(NEAREST, x));

/** The outline of a `w` × `h` body from 0, 0, with the arrow above it at `x`, or to the right of it
 *  at `x` from the top. An SVG path. */
export function popoverPath(w: number, h: number, x: number, side: "top" | "right" = "top"): string {
  const right = side === "right";
  if (right) [w, h] = [h, w]; // drawn with the arrow on top, then a quarter turn
  const n = (v: number) => +v.toFixed(2);
  const pt = (x: number, y: number) => (right ? `${n(h - y)} ${n(x)}` : `${n(x)} ${n(y)}`);
  /** One corner, from the edge it's reached by. `at` turns a step from the corner into a point. */
  const corner = (at: (along: number, off: number) => [number, number]) => {
    const p = CORNER.map(([a, b]) => pt(...at(a * RADIUS, b * RADIUS)));
    return `L${p[0]}C${p[1]} ${p[2]} ${p[3]}L${p[4]}C${p[5]} ${p[6]} ${p[7]}C${p[8]} ${p[9]} ${p[10]}`;
  };
  const mid = arrowAt(x, w);
  const arrow =
    `M${pt(mid - FOOT, 0)}A7.4 7.4 0 0 0 ${pt(mid - 10.57, -2.13)}L${pt(mid - 3.67, -9.03)}` +
    `A5.19 5.19 0 0 1 ${pt(mid + 3.67, -9.03)}L${pt(mid + 10.57, -2.13)}A7.4 7.4 0 0 0 ${pt(mid + FOOT, 0)}`;
  return (
    arrow +
    corner((a, b) => [w - a, b]) +
    corner((a, b) => [w - b, h - a]) +
    corner((a, b) => [a, h - b]) +
    corner((a, b) => [b, a]) +
    "Z"
  );
}
