// The Mac menu bar's items that belong to the editor window (src-tauri/src/menu.rs), as the
// shortcuts they stand for. Choosing one plays that shortcut (menu.ts); kept apart from it so
// the table and the key events can be tested without the app.

/** Shortcuts, "⇧" first for shift. "!" leaves the ⌘ out. */
export const PLAYS: Record<string, string> = {
  save: "s",
  "save-as": "⇧s",
  export: "e",
  trash: "Backspace",
  "paste-in-place": "⇧v",
  duplicate: "d",
  group: "g",
  ungroup: "⇧g",
  lock: "l",
  forward: "]",
  backward: "[",
  redact: "⇧r",
  "zoom-in": "=",
  "zoom-out": "-",
  fit: "0",
  actual: "1",
};
/** These work in text fields too: what the page leaves alone goes to the field. */
export const EDITS: Record<string, string> = { undo: "z", redo: "⇧z", cut: "x", copy: "c", paste: "v", "select-all": "a", delete: "!Backspace" };

/** The keydown a shortcut is played as: ⌘ on a Mac and Ctrl elsewhere, unless it says "!". */
export function keyInit(keys: string, mac: boolean): KeyboardEventInit {
  const main = !keys.startsWith("!");
  return {
    key: keys.replace(/^[!⇧]/, ""),
    shiftKey: keys.startsWith("⇧"),
    metaKey: main && mac,
    ctrlKey: main && !mac,
    bubbles: true,
    cancelable: true,
  };
}
