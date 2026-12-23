// Which system this is, for the few places that look or behave differently.
export const os: "mac" | "windows" | "linux" = /Mac/.test(navigator.userAgent) ? "mac" : /Windows/.test(navigator.userAgent) ? "windows" : "linux";

/** The main shortcut key is held: ⌘ on a Mac, Ctrl elsewhere. */
export const cmd = (e: KeyboardEvent | MouseEvent) => (os === "mac" ? e.metaKey : e.ctrlKey);

/** A click that adds to a selection, or takes out of it. */
export const adds = (e: MouseEvent) => e.shiftKey || cmd(e);

const NAMES: [string, string][] = [
  ["⌘", "Ctrl"],
  ["⌃", "Ctrl"],
  ["⌥", "Alt"],
  ["⇧", "Shift"],
];

/** Text with Mac key symbols, as this system writes them: "Save  ⇧⌘S" → "Save  Ctrl+Shift+S". */
export function keys(text: string, on = os): string {
  if (on === "mac") return text;
  return text
    .replace(/([⌃⌥⇧⌘]+)(\S?)/g, (_, mods: string, key: string) =>
      [...NAMES.filter(([s]) => mods.includes(s)).map(([, n]) => n), ...(key ? [key === "⌫" ? "Backspace" : key] : [])].join("+"),
    )
    .replaceAll("⌫", "Backspace");
}
