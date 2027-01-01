// Which system this is, for the few places that look or behave differently.
export const os: "mac" | "windows" | "linux" = /Mac/.test(navigator.userAgent) ? "mac" : /Windows/.test(navigator.userAgent) ? "windows" : "linux";

/** The main shortcut key is held: ⌘ on a Mac, Ctrl elsewhere. */
export const cmd = (e: KeyboardEvent | MouseEvent) => (os === "mac" ? e.metaKey : e.ctrlKey);

/** A press that means a right-click: ⌃-click, on a Mac only. */
export const rightish = (e: MouseEvent) => os === "mac" && e.ctrlKey;

/** A click that adds to a selection, or takes out of it. */
export const adds = (e: MouseEvent) => e.shiftKey || cmd(e);

const MODIFIERS: [string, string][] = [
  ["⌘", "Ctrl"],
  ["⌃", "Ctrl"],
  ["⌥", "Alt"],
  ["⇧", "Shift"],
];

/** Text with Mac key symbols, as this system writes them: "Save  ⇧⌘S" → "Save  Ctrl+Shift+S". */
export function keys(text: string, on = os): string {
  if (on === "mac") return text;
  return text
    .replaceAll("⌘⌫", "Delete")
    .replace(/([⌃⌥⇧⌘]+)(-(?=\p{L})|[^\s)]?)/gu, (_, mods: string, key: string) =>
      // "⇧-click" is "Shift+click".
      [...MODIFIERS.filter(([s]) => mods.includes(s)).map(([, n]) => n), ...(key ? [key === "-" ? "" : key] : [])].join("+"),
    )
    .replaceAll("⌫", "Backspace")
    .replace(/↩|\bReturn\b/g, "Enter");
}
