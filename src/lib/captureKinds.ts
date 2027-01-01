// The kinds of capture as the capture menus list them: the top bar's Capture button (CaptureMenu)
// and the side tab (CaptureList).
import type { Shortcut } from "./shortcuts.svelte";

export const CAPTURE_KINDS: { id: Shortcut["id"]; label: string; d: string }[] = [
  { id: "region", label: "Region", d: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" },
  { id: "window", label: "Window", d: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18" },
  { id: "full", label: "Full screen", d: "M3 4h18v13H3zM8 21h8M12 17v4" },
  { id: "scroll", label: "Scrolling", d: "M7 3h10v18H7zM12 8v7M9.5 12.5 12 15l2.5-2.5" },
  { id: "text", label: "Grab text", d: "M5 7V5h14v2M12 5v14M9 19h6" },
  { id: "repeat", label: "Repeat last region", d: "M4 11a8 8 0 0 1 13.7-5.7L20 7.5M20 3.5v4h-4M20 13a8 8 0 0 1-13.7 5.7L4 16.5M4 20.5v-4h4" },
];
