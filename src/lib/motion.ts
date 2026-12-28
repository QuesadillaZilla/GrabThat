// Animations, or none: off with the Mac's Reduce Motion, or with Settings › Appearance. While
// they're off, html[data-still] stops every transition and animation in the styles (app.html),
// and whatever moves something in code asks `still()` first. The choice is kept in localStorage,
// sent to every open window, and told to the app for the corner card, which isn't a page.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";

const KEY = "grabthat.motion";
const EVENT = "motion";
const mac = () => matchMedia("(prefers-reduced-motion: reduce)");

export const savedMotion = () => localStorage.getItem(KEY) !== "off";
/** The Mac's own Reduce Motion is on. */
export const macStill = () => mac().matches;
export const still = () => "still" in document.documentElement.dataset;

function apply(on: boolean) {
  if (on && !mac().matches) delete document.documentElement.dataset.still;
  else document.documentElement.dataset.still = "";
  invoke("motion_off", { off: !on }).catch(() => {});
}

/** Call once per window, before its view shows. */
export function startMotion() {
  apply(savedMotion());
  mac().addEventListener("change", () => apply(savedMotion()));
  listen<boolean>(EVENT, (e) => apply(e.payload)).catch(() => {});
}

export function setMotion(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  apply(on);
  emit(EVENT, on).catch(() => {});
}
