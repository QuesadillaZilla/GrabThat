// What the menu bar panel (MenuPanel.svelte) works out, kept apart so it can be tested.

/** The kinds of capture it offers, by the app's names for them (shortcuts.rs). */
export type Kind = "region" | "window" | "full" | "scroll" | "text";

/** The delays its button goes through, in seconds. */
export const DELAYS = [0, 3, 5, 10];

export const nextDelay = (now: number): number => DELAYS[(DELAYS.indexOf(now) + 1) % DELAYS.length];

/** Whether this kind can show the pointer and wait for a delay. */
export const waits = (k: Kind): boolean => k !== "scroll" && k !== "text";

/** The orbit the kinds sit on, around the capture button's middle: its size, and where each is on
 *  it in degrees, small and opened. The last one repeats the last region. */
export const ORBIT = 66;
export const RESTING = [-65, -41, -17, 7, 31, 65];
export const OPENED = [-78, -48, -18, 12, 42, 78];
/** The circles that spread from the orbit under the captures, all from the same middle and all as
 *  far apart. The first just misses the panel's edges, and the last ends right of the pile. */
export const RIPPLES = [120, 174, 228, 282];

/** A place on the dial, as a distance and an angle from the capture button's middle. 0° points
 *  right, and up is negative. */
export type Polar = { r: number; a: number };
export const polar = (x: number, y: number): Polar => ({ r: Math.hypot(x, y), a: (Math.atan2(y, x) * 180) / Math.PI });

/** The sidebar has the dial a quarter turned and mirrored, with the kinds below the capture button from
 *  left to right: the same angle on it. */
export const turnedOver = (a: number): number => 90 - a;

/** The narrow band around the kinds: resting here opens them. */
export const inBand = ({ r, a }: Polar): boolean => Math.abs(r - ORBIT) <= 10 && Math.abs(a) <= 78;
/** The wider one that keeps them open. */
export const inBloom = ({ r, a }: Polar): boolean => r >= 45 && r <= 92 && Math.abs(a) <= 92;
/** Which of the small ones is there, or -1. */
export const dotAt = (p: Polar): number => (inBand(p) ? RESTING.findIndex((a) => Math.abs(p.a - a) < 11) : -1);

/** Whether the menu points out its newest capture: it's newer than the newest there was when the
 *  menu was last open (`seen`, null before the first look), and at most 10 minutes old. */
export const isNews = (c: { id: number; taken: number } | undefined, seen: number | null, now: number): boolean => !!c && seen !== null && c.id > seen && now - c.taken <= 600_000;

/** Which of `n` kinds a step lands on. Scrolling goes `around` from one end to the other; the arrow
 *  keys stop there, or Up on the top dot would jump down to the bottom one. */
export const kindAt = (i: number, n: number, around: boolean) => (around ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
