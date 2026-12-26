// Buttons that gray out while they can't be used, on the capture bar (CaptureBar.svelte) and in the
// menu (MenuPanel.svelte), fade to gray and back in half a second. The styles fade the icon.
import { untrack } from "svelte";

/** Fades what the styles can't: the blue of one that's `set`, as its background changes quicker when
 *  it's clicked, and with `swaps` the seconds that take the clock's place. */
export function fades(on: () => boolean, set: () => unknown, swaps = false) {
  return (el: HTMLElement) => {
    let was: boolean | null = null;
    $effect(() => {
      const now = on();
      if (was !== null && now !== was && untrack(set)) {
        const timing = { duration: 500, easing: "ease-in-out" };
        const [from, to] = now ? ["var(--petal)", "var(--moon)"] : ["var(--moon)", "var(--petal)"];
        el.animate([{ backgroundColor: from }, { backgroundColor: to }], timing);
        if (swaps) el.querySelector(".pop")?.animate([{ opacity: 0 }, {}], timing);
      }
      was = now;
    });
  };
}

/** A small shake from side to side, for one that's clicked while it's gray: the same as the capture
 *  bar's "Drag to select", but less far. */
export function refuse(el: HTMLElement | undefined) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el?.animate({ translate: ["0", "-4px", "3px", "0"], offset: [0, 0.3, 0.65, 1], easing: "ease" }, 360);
}
