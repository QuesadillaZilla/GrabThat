// The user's global shortcuts, kept current in every window that shows them.
import { invoke } from "@tauri-apps/api/core";
import { os } from "./platform";
import { listen } from "@tauri-apps/api/event";

export type Shortcut = {
  /** "region" is the one that opens the capture screen; the other kinds of capture have none. */
  id: "region" | "window" | "full" | "text" | "timed" | "scroll" | "repeat" | "library";
  label: string;
  /** One entry per key, e.g. ["⌃", "⇧", "1"]. Empty when it has none. */
  keys: string[];
  isDefault: boolean;
  /** It is set, but couldn't be registered. */
  failed: boolean;
};

export const shortcuts = $state({ rows: [] as Shortcut[] });

let started = false;
/** Loads the shortcuts and follows changes. Safe to call from every component that needs them. */
export function watchShortcuts() {
  if (started) return;
  started = true;
  listen<Shortcut[]>("shortcuts:changed", (e) => (shortcuts.rows = e.payload));
  invoke<Shortcut[]>("shortcuts_get").then((r) => (shortcuts.rows = r ?? []));
}

/** The shortcut as text, "⌃⇧1" or "Ctrl+Shift+1", or "" if it has none. */
export const shortcutText = (id: Shortcut["id"]) => shortcuts.rows.find((r) => r.id === id)?.keys.join(os === "mac" ? "" : "+") ?? "";

/** For tooltips: "Capture a region  ⌃⇧1". */
export const withShortcut = (label: string, id: Shortcut["id"]) => {
  const t = shortcutText(id);
  return t ? `${label}  ${t}` : label;
};
