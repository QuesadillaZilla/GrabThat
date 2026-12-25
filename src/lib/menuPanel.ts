// What the menu bar panel (MenuPanel.svelte) works out, kept apart so it can be tested.

/** The kinds of capture it offers, by the app's names for them (shortcuts.rs). */
export type Kind = "region" | "window" | "full" | "scroll" | "text";

/** The delays its button goes through, in seconds. */
export const DELAYS = [0, 3, 5, 10];

export const nextDelay = (now: number): number => DELAYS[(DELAYS.indexOf(now) + 1) % DELAYS.length];

/** Whether this kind can show the pointer and wait for a delay. */
export const waits = (k: Kind): boolean => k !== "scroll" && k !== "text";

/** What's on, for the right-hand label. */
export function settingsLine(k: Kind, pointer: boolean, delay: number): string {
  if (!waits(k)) return "No pointer or delay here";
  return [pointer && "Pointer on", delay && `${delay} s delay`].filter(Boolean).join(" · ");
}

/** The orbit the kinds sit on, around the capture button's middle: its size, and how far apart
 *  the dots are in degrees. */
export const ORBIT = 74;
export const DOT_STEP = 26;

/** A place on the dial, as a distance and an angle from the capture button's middle. 0° points
 *  right, and up is negative. */
export type Polar = { r: number; a: number };
export const polar = (x: number, y: number): Polar => ({ r: Math.hypot(x, y), a: (Math.atan2(y, x) * 180) / Math.PI });

/** The narrow band around the dots: resting here opens them. */
export const inBand = ({ r, a }: Polar): boolean => Math.abs(r - ORBIT) <= 11 && Math.abs(a) <= 60;
/** The wider one that keeps them open. */
export const inBloom = ({ r, a }: Polar): boolean => r >= 50 && r <= 102 && Math.abs(a) <= 84;
/** Which dot is there, or -1. */
export function dotAt(p: Polar): number {
  const i = Math.round(p.a / DOT_STEP) + 2;
  return inBand(p) && i >= 0 && i < 5 && Math.abs(p.a - (i - 2) * DOT_STEP) < 9 ? i : -1;
}
