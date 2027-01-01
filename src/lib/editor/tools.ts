// The editor's tools and the tables that describe them: names, shortcuts, icons and tips for
// the top bar, and which tool's styles go with an annotation. Plain data, no DOM.

import { names } from "../names.ts";
import type { Ann, Tool } from "./doc";
import type { StyledTool } from "./styles";

export type ToolInfo = { id: Tool; label: string; key: string; icon: string };

/** The magic wand, in Select. */
export const WAND = "M4 20L14.5 9.5M17 7l.01 0M17 2.5v2M17 9.5v2M12.5 7h2M19.5 7h2M8 3.5v3M6.5 5h3M20 14v3M18.5 15.5h3";

export const TOOLS: ToolInfo[] = [
  { id: "select", label: "Move", key: "V", icon: "M6 3.5l12 7.5-5.5 1.5L10 18z" },
  { id: "area", label: "Select", key: "S", icon: "M4 7V4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4" },
  { id: "arrow", label: "Arrow", key: "A", icon: "M5 19L19 5M10 5h9v9" },
  { id: "stack", label: "Stack", key: "G", icon: "M4 5v6M4 8h15M16 5l3 3-3 3M20 13v6M20 16H9M12 13l-3 3 3 3" },
  { id: "line", label: "Line", key: "L", icon: "M5 19L19 5" },
  { id: "shape", label: "Shape", key: "R", icon: "M3 5h12v10H3zM17.5 11a3.5 3.5 0 1 1-.01 0" },
  { id: "text", label: "Text", key: "T", icon: "M5 7V5h14v2M12 5v14M9 19h6" },
  { id: "callout", label: "Callout", key: "K", icon: "M5 4h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" },
  { id: "step", label: "Step", key: "N", icon: "M12 3.5a8.5 8.5 0 1 0 .01 0zM10.5 9l2-1.2V16" },
  { id: "stamp", label: "Stamp", key: "E", icon: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4l-5.3 3 1.2-6-4.5-4.1 6-.7z" },
  { id: "pen", label: "Pen", key: "P", icon: "M3 17c2.5-5 5-5 6.5-2s3.5 3 5.5-1 4-5 6-3" },
  { id: "highlighter", label: "Highlight", key: "H", icon: "M4 20h8M14 4l6 6-9 9H5v-6z" },
  { id: "blur", label: "Blur", key: "B", icon: "M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z" },
  { id: "spotlight", label: "Spotlight", key: "F", icon: "M12 7.5a4.5 4.5 0 1 0 .01 0zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" },
  { id: "magnify", label: "Magnify", key: "M", icon: "M10.5 4a6.5 6.5 0 1 0 .01 0zM15.5 15.5L20 20M8 10.5h5M10.5 8v5" },
  { id: "fill", label: "Fill", key: "U", icon: "M10.5 3.5l8 8-7.2 7.2a1.6 1.6 0 0 1-2.3 0L3.3 13a1.6 1.6 0 0 1 0-2.3zM4 11.8h14M8 1.5l2.5 2.5M20.6 15c1 1.5 1.5 2.4 1.5 3.2a1.5 1.5 0 0 1-3 0c0-.8.5-1.7 1.5-3.2z" },
  { id: "crop", label: "Crop", key: "C", icon: "M6 2v16h16M2 6h16v16" },
  { id: "cut", label: "Cut", key: "X", icon: "M6 3a3 3 0 1 0 .01 0zM6 15a3 3 0 1 0 .01 0zM8.6 7.6L20 17M8.6 16.4L20 7" },
];

/** Style keys that are lengths: points in the panel, image pixels in the document. */
export const LEN = new Set(["width", "size", "outlineWidth", "space"]);

export const HINTS: Partial<Record<Tool, string>> = {
  select: "Click to select · ⇧-click or drag a box for several · drag to move, ⌘ to skip snapping · double-click text to edit",
  fill: "Click to fill · ⇧-click fills all matching colors · ⌥-click takes a color from the picture",
  arrow: "Drag to draw · ⇧ snaps to 15° steps · drag the yellow handle to curve · double-click for a label, drag it off the line",
  line: "Drag to draw · ⇧ snaps to 15° steps · drag the yellow handle to curve · double-click for a label, drag it off the line",
  shape: "Drag to draw · ⇧ for a square or circle",
  text: "Click to type",
  callout: "Drag from what you're pointing at to where the bubble goes, or just click",
  step: "Click to place numbered steps",
  stamp: "Pick a stamp, then click to place it",
  pen: "Drag to draw",
  highlighter: "Drag over text to highlight it",
  blur: "Drag over anything private · ⇧⌘R finds emails, numbers and keys",
  spotlight: "Drag around what matters; everything else dims",
  magnify: "Drag over a detail to magnify it, then move the magnified view",
  crop: "Drag over the part to keep · Return or another tool crops · esc cancels",
  cut: "Drag across the part to remove · right-click turns the line · Add Space pushes the picture apart",
  words: "Drag over words to select them · double-click takes one · ⌘C copies · esc when you're done",
};

const MORE = " · ⇧ adds · ⌥ subtracts · drag inside to move it";
/** For Select, by what it selects with. */
export const AREA_HINTS = {
  rect: "Drag to select" + MORE,
  ellipse: "Drag to select" + MORE,
  free: "Draw around the part you want" + MORE,
  polygon: "Click each corner of the part you want" + MORE,
  wand: "Click a color to select it" + MORE,
};

/** Shown instead of a tool's tip once you zoom in past the edges, until you move around. */
export const CORNERS_HINT = "Click each corner · click the first one or press Return to close it · esc to cancel";
/** Shown for Stack. `flat`: the way its first arrow set, if there's one. */
export const stackHint = (flat: boolean | null) =>
  (flat === null ? "Drag up, down, left or right · up and right are +, down and left are −" : flat ? "Drag left or right, like the first arrow · right is +, left is −" : "Drag up or down, like the first arrow · up is +, down is −") + " · each arrow is the next letter";
/** Shown while its gap is offered. */
export const GAP_HINT = "Draw the next arrow, or click or drag the gap to keep it";
/** Shown while the dropper is in hand. */
export const DROP_HINT = "Click to pick a color · ⌥-click copies its code · esc cancels";
export const PAN_HINT = `${names.pan}, or hold Space and drag`;

export const toolLabel = (t: Tool) => TOOLS.find((x) => x.id === t)?.label ?? (t === "words" ? "Grab Text" : "");

/** Which tool's styles describe this annotation. */
export function toolOf(a: Ann): StyledTool {
  switch (a.type) {
    case "line":
      if (a.stack || a.gap) return "stack";
      return a.start === "none" && a.end === "none" ? "line" : "arrow";
    case "pen":
      return a.highlight ? "highlighter" : "pen";
    case "highlight":
      return "highlighter";
    case "piece":
    case "picture":
      return "area";
    default:
      return a.type;
  }
}
