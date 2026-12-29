// The Mac menu bar's items that belong to the editor window (src-tauri/src/menu.rs). Most stand
// for a shortcut the page already knows, so choosing one plays that shortcut.
import { invoke } from "@tauri-apps/api/core";
import { tick } from "svelte";
import { os } from "./platform";
import { ws } from "./viewState.svelte";
import { EDITS, PLAYS, keyInit } from "./menuKeys";

/** Plays a shortcut, and says whether the page did something with it. */
function play(at: EventTarget, keys: string): boolean {
  return !at.dispatchEvent(new KeyboardEvent("keydown", keyInit(keys, os === "mac")));
}

/** Does what a menu item says. */
export function choose(id: string) {
  const focused = document.activeElement as HTMLElement | null;
  if (EDITS[id]) {
    if (!play(focused ?? document.body, EDITS[id])) invoke("edit_native", { what: id }).catch((e) => console.error("edit_native failed", id, e));
    return;
  }
  if (ws.newPicture) return; // the sheet comes first
  focused?.blur(); // finishes any typing first
  if (PLAYS[id]) play(window, PLAYS[id]);
  else if (id === "new") ws.newPicture = true;
  else if (id === "open") ws.openFile?.();
  else if (id === "import") {
    ws.view = "library";
    tick().then(() => ws.importImages?.()); // once there is a library
  } else if (id === "reveal") (ws.view === "editor" ? ws.revealOpen : ws.revealPicked)?.();
  else if (id === "share") (ws.view === "editor" ? ws.shareOpen : ws.sharePicked)?.();
  else if (id === "print") (ws.view === "editor" ? ws.printOpen : ws.printPicked)?.();
  else if (id === "find") {
    ws.view = "library";
    setTimeout(() => play(window, "f")); // once the library is showing
  } else if (id === "editor") ws.view = "editor";
}
