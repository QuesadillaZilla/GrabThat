// Recording a global shortcut in Settings: what a key press means while recording, and the
// accelerator string the app registers ("shift+super+Digit1"). Kept apart so it can be tested.

/** The parts of a KeyboardEvent this looks at. */
export type KeyPress = Pick<KeyboardEvent, "key" | "code" | "repeat" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey">;

/** Modifier keys on their own don't finish a shortcut; they only show as held. */
const MODIFIERS = ["Control", "Alt", "Shift", "Meta", "CapsLock", "Fn"];

/** The modifiers held, as the system names them, in the Mac's order: ⌃⌥⇧⌘. */
export function heldKeys(e: Pick<KeyPress, "shiftKey" | "ctrlKey" | "altKey" | "metaKey">, as = { control: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" }): string[] {
  return [e.ctrlKey && as.control, e.altKey && as.alt, e.shiftKey && as.shift, e.metaKey && as.meta].filter((k): k is string => k !== false);
}

export type Recorded =
  /** Nothing to do yet: a modifier alone, or a key held down repeating. */
  | { kind: "wait" }
  /** Esc with no modifiers: stop recording, keep the old shortcut. */
  | { kind: "cancel" }
  /** ⌫ or ⌦ with no modifiers: the action gets no shortcut. */
  | { kind: "clear" }
  | { kind: "set"; accel: string };

/** What a key press does while a shortcut is being recorded. Keys are named by `code`, the key's
 *  place on the keyboard, so ⌥ or ⇧ changing the character typed doesn't change the shortcut. */
export function recordKey(e: KeyPress): Recorded {
  if (e.repeat || MODIFIERS.includes(e.key)) return { kind: "wait" };
  const bare = !heldKeys(e).length;
  if (bare && e.code === "Escape") return { kind: "cancel" };
  if (bare && (e.code === "Backspace" || e.code === "Delete")) return { kind: "clear" };
  const mods = [e.shiftKey && "shift", e.ctrlKey && "control", e.altKey && "alt", e.metaKey && "super"].filter(Boolean);
  return { kind: "set", accel: [...mods, e.code].join("+") };
}
