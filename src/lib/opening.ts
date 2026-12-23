// The opening's timeline: what the GrabThat icon is doing at a given second, from the brand's
// Splash Video. A selection drags open, the card pops out of it and lifts, the azure ring draws,
// the tile blooms behind, and the icon travels to its place as the name and tagline arrive.
// Kept apart from Opening.svelte, which draws it, so the timing can be tested.

const ease = {
  outCubic: (k: number) => 1 - (1 - k) ** 3,
  outQuad: (k: number) => 1 - (1 - k) ** 2,
  inOut: (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2),
  /** Arrives with a soft overshoot. */
  outBack: (k: number) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
};

/** 0 before `from`, 1 after `to`, eased in between (outBack passes 1 on the way). */
const move = (t: number, from: number, to: number, how: keyof typeof ease) =>
  t <= from ? 0 : t >= to ? 1 : ease[how]((t - from) / (to - from));

/** Seconds until everything is in place. */
export const OPENING_SECONDS = 2.9;

export function openingAt(t: number) {
  return {
    disc: move(t, 0.1, 0.6, "outBack") * (1 - move(t, 1.85, 2.3, "outCubic")),
    drag: move(t, 0.5, 1, "inOut"),
    press: move(t, 0.98, 1.06, "outQuad") - move(t, 1.06, 1.2, "inOut"),
    card: move(t, 1.06, 1.26, "outBack"),
    lines: move(t, 1.16, 1.36, "outCubic"),
    lift: move(t, 1.26, 1.63, "outBack"),
    ring: move(t, 1.34, 1.63, "inOut"),
    glow: move(t, 1.48, 1.68, "outCubic"),
    tile: move(t, 1.63, 1.93, "outBack"),
    white: move(t, 1.68, 1.93, "outCubic"),
    /** From the middle of the window to the icon's own place. */
    travel: move(t, 1.63, 2.18, "inOut"),
    /** Once the icon has passed in front of where it goes. */
    name: move(t, 2.04, 2.36, "outCubic"),
    tag: move(t, 2.24, 2.56, "outCubic"),
    /** The real icon fades in over the drawn one, which then goes. */
    icon: move(t, 2.18, 2.38, "outCubic"),
    drawn: 1 - move(t, 2.38, 2.55, "outCubic"),
    rest: move(t, 2.5, OPENING_SECONDS, "outCubic"),
  };
}
