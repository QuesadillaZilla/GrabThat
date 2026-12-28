// How big the editor's side menus are drawn: Settings › Appearance › Menu size. The menus are
// laid out the same at every size and drawn smaller as one piece (a transform, from --menu). The
// choice is kept in localStorage and sent to every open window.
import { emit, listen } from "@tauri-apps/api/event";

/** In percent of the size they're laid out at: the usual one, and up to a tenth smaller or bigger. */
export const MENU_USUAL = 90;
export const MENU_STEP = 4.5;
export const [MENU_MIN, MENU_MAX] = [MENU_USUAL - 2 * MENU_STEP, MENU_USUAL + 2 * MENU_STEP];
const KEY = "grabthat.menuSize";
const EVENT = "menu-size";

export function savedMenuSize(): number {
  const v = Number(localStorage.getItem(KEY)) || MENU_USUAL;
  const steps = Math.round((v - MENU_USUAL) / MENU_STEP);
  return MENU_USUAL + Math.max(-2, Math.min(2, steps)) * MENU_STEP;
}
export const menuScale = () => savedMenuSize() / 100;

const apply = () => document.documentElement.style.setProperty("--menu", String(menuScale()));

/** Call once per window, before its view shows. */
export function startMenuSize() {
  apply();
  listen(EVENT, apply).catch(() => {});
}

export function setMenuSize(size: number) {
  localStorage.setItem(KEY, String(size));
  apply();
  emit(EVENT).catch(() => {});
}

/** Calls back when the size changes, in any window. Returns what stops it. */
export function onMenuSize(changed: () => void): () => void {
  const off = listen(EVENT, changed);
  return () => void off.then((f) => f()).catch(() => {});
}

/** Turns places in the window into the side panel's own pixels, from its top left corner: that's
 *  what the fixed-position menus in it are placed by, as a transform makes it their frame. */
export function inPanel(el: Element): (r: DOMRect) => DOMRect {
  const p = el.closest(".panel")!.getBoundingClientRect();
  const k = menuScale();
  return (r) => new DOMRect((r.x - p.x) / k, (r.y - p.y) / k, r.width / k, r.height / k);
}
