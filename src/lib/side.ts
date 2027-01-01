// The side tab, and the sidebar and capture menu it opens (src-tauri/src/side.rs, which has the same
// sizes, in points).
import { invoke } from "@tauri-apps/api/core";
import { still } from "./motion";

export type Edge = "right" | "left";
export type Opens = "sidebar" | "capture";
/** Settings › Side tab, as the app saves it. */
export type SideTab = { on: boolean; opens: Opens; side: Edge; at: number; everyDisplay: boolean; hideInFullScreen: boolean; keepOpen: boolean; /** The sidebar's, in percent of the default, which is the same share of every screen. */ size: number };
/** What the app says as it opens one of them. `from`: where the tab's middle is, from its top. */
export type Opened = { /** `clock` is the menu of the icon by the clock, and `side` where it has room beside it. */ what: Opens | "clock"; side: Edge; from: number; /** How much bigger or smaller than usual the sidebar is drawn. */ scale: number };

export const TAB = [40, 72];
export const SIDEBAR = [289, 478];
export const LIST = [232, 214];
/** The menu of the icon by the clock with an update in it, and the list beside it. */
export const CLOCK = [260, 422];
export const TIMED = [230, 191];
/** The smallest and the biggest the sidebar can be made, in percent, and between two sizes. */
export const SIZES = [80, 120];
export const SIZE_STEP = 10;
/** Room for the shadow: on the side away from the screen's edge, above and below. */
export const ROOM = { beside: 48, above: 24, below: 48 };

/** Drags its window by an element, and has the app snap it to a side. `moved` says when it's being
 *  dragged; a press that isn't becomes a click as usual. */
export function drags(moved: (on: boolean) => void) {
  /** Where it was pressed, on the screen and in its window. */
  let from: { x: number; y: number; grip: [number, number] } | null = null;
  let on = false;
  let asked = false;
  const say = (what: "start" | "move" | "end") => invoke("side_drag", { what, grip: from?.grip ?? null, glide: !still() }).catch((e) => console.error("not dragged", e));
  const end = () => {
    from = null;
    if (!on) return;
    on = false;
    say("end");
    moved(false);
  };
  return {
    onpointerdown(e: PointerEvent) {
      if (e.button) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      from = { x: e.screenX, y: e.screenY, grip: [e.clientX, e.clientY] };
    },
    onpointermove(e: PointerEvent) {
      if (!from || (!on && Math.hypot(e.screenX - from.x, e.screenY - from.y) < 5)) return;
      if (!on) {
        on = true;
        moved(true);
        say("start");
      }
      // The next one when the last has been done, so they never pile up.
      if (asked) return;
      asked = true;
      say("move").finally(() => (asked = false));
    },
    onpointerup: end,
    onpointercancel: end,
  };
}

/** The outline of a `w` × `h` panel against the screen's edge: round corners on its other side. */
export function sidePath(w: number, h: number, r: number, side: Edge): string {
  const right = `M${w} 0V${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
  return side === "right" ? right : `M0 0V${h}H${w - r}A${r} ${r} 0 0 0 ${w} ${h - r}V${r}A${r} ${r} 0 0 0 ${w - r} 0Z`;
}

/** The same with every corner round, while it's being dragged. */
export const loosePath = (w: number, h: number, r: number): string =>
  `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
