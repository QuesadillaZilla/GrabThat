// The kinds of capture on the capture screen (Overlay.svelte), in the order the bar and the menu
// panel show them. Each has the key that chooses it and the icon it has everywhere.

export type Mode = "image" | "window" | "screen" | "scroll" | "text";

export const MODES: { id: Mode; label: string; key: string; d: string }[] = [
  { id: "image", label: "Region", key: "R", d: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" },
  { id: "window", label: "Window", key: "W", d: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18" },
  { id: "screen", label: "Screen", key: "S", d: "M3 4h18v13H3zM8 21h8M12 17v4" },
  { id: "scroll", label: "Scrolling", key: "L", d: "M7 3h10v18H7zM12 8v7M9.5 12.5 12 15l2.5-2.5" },
  { id: "text", label: "Text", key: "T", d: "M5 7V5h14v2M12 5v14M9 19h6" },
];

/** The mode a key chooses, if it's one of theirs. */
export const modeFor = (key: string): Mode | null => MODES.find((m) => m.key === key.toUpperCase())?.id ?? null;

/** What to do on the screen, for the bar's label. `size` and `delay` are as text, or null. */
export function howTo(mode: Mode, size: string | null, delay: number | null): string {
  const what = {
    image: size ? `Click to capture ${size}` : "Drag to select",
    window: "Click a window, or drag a region",
    screen: "Click anywhere",
    scroll: "Click a window, or drag over the part that scrolls",
    text: "Drag over the text",
  }[mode];
  return delay && mode !== "scroll" && mode !== "text" ? `${what} · ${delay} s delay` : what;
}
