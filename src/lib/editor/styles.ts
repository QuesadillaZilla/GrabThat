// Tool defaults and Quick Styles (Snagit-style preset galleries, PRD ED-18).
// Sizes here are in points; the editor multiplies them by the capture's scale.

import type { CalloutShape, Dash, FontId, Head, Shadow, StepSeq, StepShape, TailKind, Tool } from "./doc";

export type LineStyle = { color: string; width: number; dash: Dash; start: Head; end: Head; headSize: number; taper: boolean; opacity: number; shadow: Shadow };
export type ShapeStyle = { shape: "rect" | "rounded" | "ellipse" | "polygon"; color: string; fill: string | null; width: number; dash: Dash; opacity: number; shadow: Shadow };
export type TextToolStyle = {
  color: string;
  outline: string | null;
  outlineWidth: number;
  bg: string | null;
  font: FontId;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "left" | "center" | "right";
  opacity: number;
  shadow: Shadow;
};
export type CalloutStyle = {
  fill: string;
  textColor: string;
  color: string;
  width: number;
  dash: Dash;
  shape: CalloutShape;
  tail: TailKind;
  head: Head;
  tailWidth: number;
  font: FontId;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "left" | "center" | "right";
  opacity: number;
  shadow: Shadow;
};
export type StepStyle = { color: string; textColor: string | null; size: number; shape: StepShape; seq: StepSeq; opacity: number; shadow: Shadow };
export type StampStyle = { value: string; size: number; opacity: number; shadow: Shadow };
export type PenStyle = { color: string; width: number; dash: Dash; opacity: number; shadow: Shadow };
/** How a highlight is drawn: freehand with a pen, a straight line, or a dragged-out `shape`. */
export type HighlightShape = "rect" | "rounded" | "ellipse";
export type HighlightDraw = "pen" | "line" | "shape";
export type HighlighterStyle = { color: string; width: number; draw: HighlightDraw; shape: HighlightShape };
export type BlurStyle = { mode: "pixelate" | "blur" | "solid" | "noise"; color: string; intensity: number };
export type SpotlightStyle = { shape: "rect" | "rounded" | "ellipse"; dim: string; dimOpacity: number; blur: number };
export type AreaStyle = { shape: "rect" | "ellipse" | "free"; fill: "auto" | "clear" | "color"; color: string; opacity: number; shadow: Shadow };
export type MagnifyStyle = { zoom: number; shape: "circle" | "square"; color: string; width: number; connect: boolean; shadow: Shadow };

export type Styles = {
  arrow: LineStyle;
  line: LineStyle;
  shape: ShapeStyle;
  text: TextToolStyle;
  callout: CalloutStyle;
  step: StepStyle;
  stamp: StampStyle;
  pen: PenStyle;
  highlighter: HighlighterStyle;
  blur: BlurStyle;
  spotlight: SpotlightStyle;
  magnify: MagnifyStyle;
  area: AreaStyle;
};

export type StyledTool = keyof Styles;
export const isStyled = (t: Tool): t is StyledTool => t !== "select" && t !== "crop" && t !== "cut";

export const defaultStyles = (): Styles => ({
  arrow: { color: "#FF3B30", width: 5, dash: "solid", start: "none", end: "arrow", headSize: 1, taper: false, opacity: 1, shadow: true },
  line: { color: "#FF3B30", width: 4, dash: "solid", start: "none", end: "none", headSize: 1, taper: false, opacity: 1, shadow: false },
  shape: { shape: "rounded", color: "#FF3B30", fill: null, width: 4, dash: "solid", opacity: 1, shadow: true },
  text: {
    color: "#FF3B30",
    outline: "#FFFFFF",
    outlineWidth: 0,
    bg: null,
    font: "system",
    size: 24,
    bold: true,
    italic: false,
    underline: false,
    align: "left",
    opacity: 1,
    shadow: true,
  },
  callout: {
    fill: "#FF3B30",
    textColor: "#FFFFFF",
    color: "#FFFFFF",
    width: 0,
    dash: "solid",
    shape: "rounded",
    tail: "wedge",
    head: "arrow",
    tailWidth: 0.4,
    font: "system",
    size: 20,
    bold: true,
    italic: false,
    underline: false,
    align: "center",
    opacity: 1,
    shadow: true,
  },
  step: { color: "#FF3B30", textColor: null, size: 18, shape: "circle", seq: "123", opacity: 1, shadow: true },
  stamp: { value: "icon:check", size: 44, opacity: 1, shadow: true },
  pen: { color: "#FF3B30", width: 4, dash: "solid", opacity: 1, shadow: false },
  highlighter: { color: "#FFD60A", width: 18, draw: "pen", shape: "rect" },
  // Scramble, not pixelate: pixelated short text (a card number) can be matched back.
  blur: { mode: "noise", color: "#1C1C1E", intensity: 5 },
  spotlight: { shape: "rounded", dim: "#000000", dimOpacity: 0.6, blur: 0 },
  magnify: { zoom: 2, shape: "circle", color: "#FFFFFF", width: 4, connect: true, shadow: true },
  area: { shape: "rect", fill: "clear", color: "#FFFFFF", opacity: 1, shadow: false },
});

const R = "#FF3B30";
const O = "#FF9F0A";
const Y = "#FFD60A";
const G = "#30D158";
const B = "#0A84FF";
const P = "#BF5AF2";
const K = "#1C1C1E";
const W = "#FFFFFF";

export type Quick<S> = { name: string; style: Partial<S> };

/** Preset galleries. Each applies on top of the tool's current style. */
export const QUICK: { [K in StyledTool]: Quick<Styles[K]>[] } = {
  arrow: [
    ...[R, Y, G, B, P, K].map((c) => ({ name: "Arrow", style: { color: c, end: "arrow" as Head, start: "none" as Head, taper: false, dash: "solid" as Dash, width: 5 } })),
    ...[R, B].map((c) => ({ name: "Tapered", style: { color: c, end: "arrow" as Head, start: "none" as Head, taper: true, dash: "solid" as Dash, width: 9 } })),
    { name: "Double", style: { color: K, start: "arrow", end: "arrow", taper: false, dash: "solid", width: 4 } },
    { name: "Dashed", style: { color: R, start: "none", end: "open", taper: false, dash: "dash", width: 4 } },
    { name: "Dotted", style: { color: B, start: "circle", end: "triangle", taper: false, dash: "dot", width: 4 } },
    { name: "Pointer", style: { color: W, start: "circle", end: "arrow", taper: false, dash: "solid", width: 5, shadow: true } },
  ],
  line: [
    ...[R, Y, G, B, K, W].map((c) => ({ name: "Line", style: { color: c, start: "none" as Head, end: "none" as Head, dash: "solid" as Dash } })),
    { name: "Dashed", style: { color: R, dash: "dash", start: "none", end: "none" } },
    { name: "Dotted", style: { color: K, dash: "dot", start: "none", end: "none" } },
    { name: "Measure", style: { color: B, dash: "solid", start: "bar", end: "bar", width: 3 } },
    { name: "Dots", style: { color: R, dash: "solid", start: "circle", end: "circle", width: 3 } },
  ],
  shape: [
    ...[R, Y, G, B, P, K].map((c) => ({ name: "Frame", style: { shape: "rounded" as const, color: c, fill: null, dash: "solid" as Dash, width: 4 } })),
    { name: "Ellipse", style: { shape: "ellipse", color: R, fill: null, dash: "solid", width: 4 } },
    { name: "Dashed", style: { shape: "rect", color: B, fill: null, dash: "dash", width: 3 } },
    { name: "Filled", style: { shape: "rounded", color: R, fill: R + "40", dash: "solid", width: 3 } },
    { name: "Block", style: { shape: "rect", color: K, fill: K, dash: "solid", width: 0 } },
    { name: "Box", style: { shape: "rect", color: W, fill: W, dash: "solid", width: 0 } },
    { name: "Polygon", style: { shape: "polygon", color: G, fill: G + "33", dash: "solid", width: 3 } },
  ],
  text: [
    { name: "Red", style: { color: R, outline: W, outlineWidth: 0, bg: null, font: "system", bold: true, shadow: true } },
    { name: "Outlined", style: { color: W, outline: K, outlineWidth: 3, bg: null, font: "system", bold: true, shadow: false } },
    { name: "Black", style: { color: K, outline: null, outlineWidth: 0, bg: null, font: "system", bold: true, shadow: false } },
    { name: "Label", style: { color: W, outline: null, outlineWidth: 0, bg: K, font: "system", bold: true, shadow: true } },
    { name: "Tag", style: { color: K, outline: null, outlineWidth: 0, bg: Y, font: "rounded", bold: true, shadow: true } },
    { name: "Note", style: { color: R, outline: null, outlineWidth: 0, bg: null, font: "marker", bold: false, shadow: false } },
    { name: "Hand", style: { color: B, outline: null, outlineWidth: 0, bg: null, font: "hand", bold: true, shadow: false } },
    { name: "Meme", style: { color: W, outline: K, outlineWidth: 4, bg: null, font: "impact", bold: false, shadow: false } },
  ],
  callout: [
    ...[R, P, G, O].map((c) => ({ name: "Bubble", style: { fill: c, textColor: W, color: W, width: 0, shape: "rounded" as const, tail: "wedge" as const } })),
    ...[R, P, G, O].map((c) => ({ name: "Outline", style: { fill: W, textColor: K, color: c, width: 3, shape: "rounded" as const, tail: "wedge" as const } })),
    { name: "Arrow tail", style: { fill: B, textColor: W, color: B, width: 0, shape: "rounded", tail: "line", head: "arrow" } },
    { name: "Pill", style: { fill: K, textColor: W, color: K, width: 0, shape: "pill", tail: "line", head: "circle" } },
    { name: "Thought", style: { fill: W, textColor: K, color: K, width: 2, shape: "oval", tail: "bubbles" } },
    { name: "Sticky", style: { fill: Y, textColor: K, color: K, width: 0, shape: "rect", tail: "wedge", font: "marker", bold: false } },
    { name: "Label, no tail", style: { fill: R, textColor: W, color: W, width: 0, shape: "rounded", tail: "none" } },
    { name: "Outlined label, no tail", style: { fill: W, textColor: K, color: B, width: 3, shape: "rounded", tail: "none" } },
    { name: "Pill, no tail", style: { fill: K, textColor: W, color: K, width: 0, shape: "pill", tail: "none" } },
    { name: "Sticky, no tail", style: { fill: Y, textColor: K, color: K, width: 0, shape: "rect", tail: "none", font: "marker", bold: false } },
  ],
  step: [
    ...[R, B, G, P, K].map((c) => ({ name: "Number", style: { color: c, shape: "circle" as const, seq: "123" as const } })),
    { name: "Letters", style: { color: O, shape: "circle", seq: "ABC" } },
    { name: "Square", style: { color: B, shape: "square", seq: "123" } },
    { name: "Pin", style: { color: R, shape: "pin", seq: "123" } },
  ],
  stamp: [],
  pen: [...[R, Y, G, B, K, W].map((c) => ({ name: "Pen", style: { color: c, dash: "solid" as Dash } })), { name: "Dashed", style: { color: R, dash: "dash" } }],
  highlighter: [
    ...[Y, G, "#64D2FF", "#FF6FD8", O].map((c) => ({ name: "Pen", style: { color: c, draw: "pen" as const } })),
    { name: "Line", style: { color: Y, draw: "line" as const } },
    { name: "Box", style: { color: Y, draw: "shape" as const, shape: "rect" as const } },
    { name: "Oval", style: { color: Y, draw: "shape" as const, shape: "ellipse" as const } },
  ],
  // Its few looks are just its settings, so it has no gallery.
  blur: [],
  spotlight: [
    { name: "Dim", style: { dim: "#000000", dimOpacity: 0.6, blur: 0, shape: "rounded" } },
    { name: "Dim + blur", style: { dim: "#000000", dimOpacity: 0.45, blur: 6, shape: "rounded" } },
    { name: "Fade white", style: { dim: "#FFFFFF", dimOpacity: 0.7, blur: 0, shape: "rect" } },
    { name: "Oval", style: { dim: "#000000", dimOpacity: 0.6, blur: 0, shape: "ellipse" } },
  ],
  magnify: [
    { name: "Circle", style: { shape: "circle", color: W, zoom: 2, connect: true } },
    { name: "Red ring", style: { shape: "circle", color: R, zoom: 2.5, connect: true } },
    { name: "Square", style: { shape: "square", color: K, zoom: 2, connect: false } },
  ],
  area: [],
};

// ---- Quick Styles saved by the user (kept by ./ownStyles.svelte.ts)

/** A tool's settings, in points, as saved. */
export type Look = Record<string, unknown>;
export type Saved = Partial<Record<StyledTool, Look[]>>;

/** A tool's look with only the settings that tool has. */
export function pickLook(t: StyledTool, from: Look, fallback: Look = {}): Look {
  return Object.fromEntries(Object.keys(defaultStyles()[t]).flatMap((k) => (from[k] !== undefined ? [[k, from[k]]] : fallback[k] !== undefined ? [[k, fallback[k]]] : [])));
}

/** What the file says, without anything that isn't a look for a tool there is. */
export function readSaved(data: unknown): Saved {
  const out: Saved = {};
  if (!data || typeof data !== "object") return out;
  for (const [t, looks] of Object.entries(data)) {
    if (!Object.hasOwn(defaultStyles(), t) || !Array.isArray(looks)) continue;
    const good = looks.filter((l) => l && typeof l === "object" && !Array.isArray(l)).map((l) => pickLook(t as StyledTool, l as Look, defaultStyles()[t as StyledTool]));
    if (good.length) out[t as StyledTool] = good;
  }
  return out;
}
