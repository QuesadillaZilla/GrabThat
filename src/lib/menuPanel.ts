// What the menu bar panel (MenuPanel.svelte) works out, kept apart so it can be tested.

/** The kinds of capture it offers, by the app's names for them (shortcuts.rs). */
export type Kind = "region" | "window" | "full" | "scroll" | "text";

/** The delays its button goes through, in seconds. */
export const DELAYS = [0, 3, 5, 10];

export const nextDelay = (now: number): number => DELAYS[(DELAYS.indexOf(now) + 1) % DELAYS.length];

/** Whether this kind can show the pointer and wait for a delay. */
export const waits = (k: Kind): boolean => k !== "scroll" && k !== "text";

/** The pile from front to back, by id: newest first, with `front` ahead of them all. */
export function pileOrder(captures: { id: number }[], front: number | null): number[] {
  const ids = captures.map((c) => c.id);
  return front !== null && ids.includes(front) ? [front, ...ids.filter((id) => id !== front)] : ids;
}
