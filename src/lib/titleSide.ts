// Which end of the title strip Settings, Report a Bug, the version and the update button are at:
// Settings › Appearance. The usual one is across from the window buttons: the right on a Mac, the
// left on Windows and Linux. Only another choice is kept (in localStorage), so a library moved to
// another system gets that system's usual side. It's sent to every open window.
import { emit, listen } from "@tauri-apps/api/event";
import { os } from "./platform";

export type Side = "left" | "right";
export const USUAL_SIDE: Side = os === "mac" ? "right" : "left";
const KEY = "grabthat.titleSide";
const EVENT = "title-side";

export function savedSide(): Side {
  const v = localStorage.getItem(KEY);
  return v === "left" || v === "right" ? v : USUAL_SIDE;
}

export function setSide(side: Side) {
  if (side === USUAL_SIDE) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, side);
  emit(EVENT, side).catch(() => {});
}

/** Calls back when it changes, in any window. Returns what stops it. */
export function onSide(changed: (side: Side) => void): () => void {
  const off = listen<Side>(EVENT, (e) => changed(e.payload));
  return () => void off.then((f) => f()).catch(() => {});
}
