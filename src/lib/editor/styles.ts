// Tool defaults and Quick Styles (Snagit-style preset galleries, PRD ED-18).
// Sizes here are in points; the editor multiplies them by the capture's scale.

import type { AreaShape } from "./region";
import { freeName, NAME_MAX, styleName } from "./styleNames";
import { noLabel, type Align, type CalloutShape, type Points, type Dash, type FontId, type Head, type LineLabel, type Shadow, type StepSeq, type StepShape, type TailKind, type Tool } from "./doc";

export type LineStyle = LineLabel & { color: string; width: number; dash: Dash; start: Head; end: Head; /** Each end's head has its own size. */ startSize: number; headSize: number; taper: boolean; opacity: number; shadow: Shadow };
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
  strike: boolean;
  spacing: number;
  align: Align;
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
  space: number;
  points: Points;
  font: FontId;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  spacing: number;
  align: Align;
  opacity: number;
  shadow: Shadow;
};
export type StepStyle = { color: string; textColor: string | null; size: number; shape: StepShape; seq: StepSeq; opacity: number; shadow: Shadow };
export type StampStyle = { value: string; color: string; size: number; opacity: number; shadow: Shadow };
export type PenStyle = { color: string; width: number; dash: Dash; opacity: number; shadow: Shadow };
/** How a highlight is drawn: freehand with a pen, a straight line, or a dragged-out `shape`. */
export type HighlightShape = AreaShape;
export type HighlightDraw = "pen" | "line" | "shape";
export type HighlighterStyle = { color: string; width: number; draw: HighlightDraw; shape: HighlightShape };
export type BlurStyle = { shape: AreaShape; mode: "pixelate" | "blur" | "solid" | "noise"; color: string; intensity: number };
export type SpotlightStyle = { shape: AreaShape; dim: string; dimOpacity: number; blur: number };
export type AreaStyle = {
  shape: "rect" | "ellipse" | "free" | "polygon" | "wand";
  /** What the next selection does to the one there. */
  mode: "new" | "add" | "cut";
  /** The wand: how close a color has to be, from 0 to 100, and whether it's looked for everywhere. */
  tol: number;
  where: "one" | "all";
  /** The hole that's left. */
  fill: "auto" | "clear" | "color";
  color: string;
  opacity: number;
  shadow: Shadow;
};
/** With no color it makes things see-through. */
export type FillStyle = { color: string | null; where: "one" | "all"; tol: number; opacity: number };
export type MagnifyStyle = { zoom: number; shape: "circle" | "square"; color: string; width: number; connect: boolean; shadow: Shadow };

export type Styles = {
  arrow: LineStyle;
  stack: LineStyle;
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
  fill: FillStyle;
};

export type StyledTool = keyof Styles;
export const isStyled = (t: Tool): t is StyledTool => t !== "select" && t !== "crop" && t !== "cut" && t !== "words";

export const defaultStyles = (): Styles => ({
  arrow: { color: "#FF3B30", width: 5, dash: "solid", start: "none", end: "arrow", startSize: 1, headSize: 1, taper: false, opacity: 1, shadow: false, ...noLabel() },
  // The arrows of a tolerance stack (stack.ts), from its first color on.
  stack: { color: "#E8323C", width: 5, dash: "solid", start: "bar", end: "arrow", startSize: 1, headSize: 1, taper: false, opacity: 1, shadow: true, ...noLabel(), label: "rounded", text: "+A", bold: true, size: 15 },
  line: { color: "#FF3B30", width: 4, dash: "solid", start: "none", end: "none", startSize: 1, headSize: 1, taper: false, opacity: 1, shadow: false, ...noLabel() },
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
    strike: false,
    spacing: 1.2,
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
    space: 12,
    points: "r",
    font: "system",
    size: 20,
    bold: true,
    italic: false,
    underline: false,
    strike: false,
    spacing: 1.25,
    align: "center",
    opacity: 1,
    shadow: true,
  },
  step: { color: "#FF3B30", textColor: null, size: 18, shape: "circle", seq: "123", opacity: 1, shadow: true },
  stamp: { value: "icon:check", color: "#FF3B30", size: 44, opacity: 1, shadow: true },
  pen: { color: "#FF3B30", width: 4, dash: "solid", opacity: 1, shadow: false },
  highlighter: { color: "#FFD60A", width: 18, draw: "pen", shape: "rect" },
  // Scramble, not pixelate: pixelated short text (a card number) can be matched back.
  blur: { shape: "rect", mode: "noise", color: "#1C1C1E", intensity: 5 },
  spotlight: { shape: "rounded", dim: "#000000", dimOpacity: 0.6, blur: 0 },
  magnify: { zoom: 2, shape: "circle", color: "#FFFFFF", width: 4, connect: true, shadow: true },
  fill: { color: "#30D158", where: "one", tol: 4, opacity: 1 },
  area: { shape: "rect", mode: "new", tol: 8, where: "one", fill: "clear", color: "#FFFFFF", opacity: 1, shadow: false },
});

const R = "#FF3B30";
const O = "#FF9F0A";
const Y = "#FFD60A";
const G = "#30D158";
const B = "#0A84FF";
const P = "#BF5AF2";
const K = "#1C1C1E";
const W = "#FFFFFF";

const C = "#64D2FF";
const M = "#FF6FD8";

/** `short`: the name under its picture, if the full one doesn't fit. */
export type Quick<S> = { name: string; short?: string; style: Partial<S> };

/** Preset galleries. Each applies on top of the tool's current style. No two of a tool's have the
 *  same color, so they're easy to tell apart (Spotlight's only darken). */
export const QUICK: { [K in StyledTool]: Quick<Styles[K]>[] } = {
  arrow: [
    { name: "Plain", style: { color: R, start: "none", end: "arrow", taper: false, dash: "solid", width: 5, label: "none", shadow: false } },
    { name: "Tapered", style: { color: O, start: "none", end: "arrow", taper: true, dash: "solid", width: 9, label: "none", shadow: true } },
    { name: "Double", style: { color: K, start: "arrow", end: "arrow", taper: false, dash: "solid", width: 4, label: "none", shadow: true } },
    { name: "Dashed", style: { color: G, start: "none", end: "open", taper: false, dash: "dash", width: 4, label: "none", shadow: true } },
    { name: "Labeled", style: { color: B, start: "bar", end: "arrow", startSize: 1.1, headSize: 1.1, taper: false, dash: "solid", width: 9, label: "rounded", text: "+A", fill: null, textColor: null, font: "system", size: 35, bold: true, italic: false, underline: false, shadow: true } },
    { name: "Pointer", style: { color: W, start: "circle", end: "arrow", taper: false, dash: "solid", width: 5, label: "none", shadow: true } },
  ],
  stack: [],
  line: [
    { name: "Line", style: { color: R, start: "none", end: "none", dash: "solid", label: "none" } },
    { name: "Dashed", style: { color: G, dash: "dash", start: "none", end: "none", label: "none" } },
    { name: "Dotted", style: { color: O, dash: "dot", start: "none", end: "none", label: "none" } },
    { name: "Measure", style: { color: B, dash: "solid", start: "bar", end: "bar", width: 3, label: "none" } },
    { name: "Dots", style: { color: K, dash: "solid", start: "circle", end: "circle", width: 3, label: "none" } },
  ],
  shape: [
    { name: "Frame", style: { shape: "rounded", color: R, fill: null, dash: "solid", width: 4 } },
    { name: "Ellipse", style: { shape: "ellipse", color: P, fill: null, dash: "solid", width: 4 } },
    { name: "Dashed", style: { shape: "rect", color: B, fill: null, dash: "dash", width: 3 } },
    { name: "Filled", style: { shape: "rounded", color: O, fill: O + "40", dash: "solid", width: 3 } },
    { name: "Block", style: { shape: "rect", color: K, fill: K, dash: "solid", width: 0 } },
    { name: "Box", style: { shape: "rect", color: W, fill: W, dash: "solid", width: 0 } },
    { name: "Polygon", style: { shape: "polygon", color: G, fill: G + "33", dash: "solid", width: 3 } },
  ],
  text: [
    { name: "Red", style: { color: R, outline: W, outlineWidth: 0, bg: null, font: "system", bold: true, shadow: true } },
    { name: "Outlined", style: { color: G, outline: K, outlineWidth: 3, bg: null, font: "system", bold: true, shadow: false } },
    { name: "Black", style: { color: K, outline: null, outlineWidth: 0, bg: null, font: "system", bold: true, shadow: false } },
    { name: "Label", style: { color: K, outline: null, outlineWidth: 0, bg: O, font: "system", bold: true, shadow: true } },
    { name: "Tag", style: { color: K, outline: null, outlineWidth: 0, bg: Y, font: "rounded", bold: true, shadow: true } },
    { name: "Note", style: { color: P, outline: null, outlineWidth: 0, bg: null, font: "marker", bold: false, shadow: false } },
    { name: "Hand", style: { color: B, outline: null, outlineWidth: 0, bg: null, font: "hand", bold: true, shadow: false } },
    { name: "Meme", style: { color: W, outline: K, outlineWidth: 4, bg: null, font: "impact", bold: false, shadow: false } },
  ],
  callout: [
    { name: "Bubble", style: { fill: R, textColor: W, color: W, width: 0, shape: "rounded", tail: "wedge" } },
    { name: "Outline", style: { fill: W, textColor: K, color: P, width: 3, shape: "rounded", tail: "wedge" } },
    { name: "Arrow tail", short: "Arrow", style: { fill: B, textColor: W, color: B, width: 0, shape: "rounded", tail: "line", head: "arrow" } },
    { name: "Pill", style: { fill: K, textColor: W, color: K, width: 0, shape: "pill", tail: "line", head: "circle" } },
    { name: "Thought", style: { fill: W, textColor: K, color: K, width: 2, shape: "oval", tail: "bubbles" } },
    { name: "Sticky", style: { fill: Y, textColor: K, color: K, width: 0, shape: "rect", tail: "wedge", font: "marker", bold: false } },
    { name: "Label, no tail", short: "Label", style: { fill: G, textColor: K, color: W, width: 0, shape: "rounded", tail: "none" } },
    { name: "Outlined label, no tail", short: "Outlined", style: { fill: W, textColor: K, color: M, width: 3, shape: "rounded", tail: "none" } },
    { name: "Pill, no tail", short: "Capsule", style: { fill: C, textColor: K, color: C, width: 0, shape: "pill", tail: "none" } },
    { name: "Sticky, no tail", short: "Note", style: { fill: O, textColor: K, color: K, width: 0, shape: "rect", tail: "none", font: "marker", bold: false } },
    { name: "Cloud", style: { fill: "#E3F4F8", textColor: "#0B4A5C", color: "#30A0B8", width: 2.5, shape: "cloud", tail: "bubbles" } },
    { name: "Burst", style: { fill: "#D6249F", textColor: W, color: W, width: 0, shape: "burst", tail: "none" } },
    { name: "Signpost", style: { fill: "#5856D6", textColor: W, color: W, width: 0, shape: "sign", tail: "none" } },
    { name: "Folded note", short: "Folded", style: { fill: "#A6E3C8", textColor: "#123D2B", color: "#4C9E7C", width: 0, shape: "folded", tail: "none", align: "left" } },
  ],
  step: [
    { name: "Number", style: { color: R, shape: "circle", seq: "123" } },
    { name: "Letters", style: { color: O, shape: "circle", seq: "ABC" } },
    { name: "Square", style: { color: B, shape: "square", seq: "123" } },
    { name: "Pin", style: { color: P, shape: "pin", seq: "123" } },
  ],
  stamp: [],
  pen: [
    { name: "Pen", style: { color: R, dash: "solid" } },
    { name: "Dashed", style: { color: B, dash: "dash" } },
  ],
  highlighter: [
    { name: "Pen", style: { color: Y, draw: "pen" } },
    { name: "Line", style: { color: G, draw: "line" } },
    { name: "Box", style: { color: C, draw: "shape", shape: "rect" } },
    { name: "Oval", style: { color: M, draw: "shape", shape: "ellipse" } },
  ],
  // Its few looks are just its settings, so it has no gallery.
  blur: [],
  spotlight: [
    { name: "Dim", style: { dim: "#000000", dimOpacity: 0.6, blur: 0, shape: "rounded" } },
    { name: "Dim + blur", style: { dim: "#000000", dimOpacity: 0.45, blur: 6, shape: "rounded" } },
    { name: "Fade white", short: "White", style: { dim: "#FFFFFF", dimOpacity: 0.7, blur: 0, shape: "rect" } },
    { name: "Oval", style: { dim: "#000000", dimOpacity: 0.6, blur: 0, shape: "ellipse" } },
  ],
  magnify: [
    { name: "Circle", style: { shape: "circle", color: W, zoom: 2, connect: true } },
    { name: "Red ring", style: { shape: "circle", color: R, zoom: 2.5, connect: true } },
    { name: "Square", style: { shape: "square", color: K, zoom: 2, connect: false } },
  ],
  area: [],
  fill: [],
};

/** The label's settings on a line. */
export const LABEL_KEYS = Object.keys(noLabel());
/** A look without what doesn't show: the settings of a label that's off. */
export const seenLook = (t: StyledTool, look: Look): Look => ((t === "arrow" || t === "line") && look.label === "none" ? { ...look, ...noLabel() } : look);

/** What a style is known by: all it sets but a label's words, which are each arrow's own. */
export const styleKeys = (style: Look) => Object.keys(style).filter((k) => k !== "text");

/** Whether a look has everything a Quick Style sets. */
export function hasStyle(look: Look, style: Look): boolean {
  const keys = styleKeys(style);
  const upper = (l: Look) => Object.fromEntries(keys.map((k) => [k, typeof l[k] === "string" && l[k].startsWith("#") ? l[k].toUpperCase() : (l[k] ?? null)]));
  return sameLook(upper(look), upper(style));
}

/** The Quick Style a look has, if any. */
export const quickOf = (t: StyledTool, look: Look) => (QUICK[t] as Quick<Look>[]).find((q) => hasStyle(look, q.style)) ?? null;

/** What a look's settings usually are: its Quick Style's, over how the tool starts. */
export const usualLook = (t: StyledTool, look: Look): Look => ({ ...defaultStyles()[t], ...quickOf(t, look)?.style });

// ---- Quick Styles saved by the user (kept by ./ownStyles.svelte.ts)

/** A tool's settings, in points, as saved. */
export type Look = Record<string, unknown>;
/** A style of your own. In the file, the name sits among its settings. */
export type Own = { name: string; look: Look };
export type Saved = Partial<Record<StyledTool, Own[]>>;

/** A tool's look with only the settings that tool has. */
export function pickLook(t: StyledTool, from: Look, fallback: Look = {}): Look {
  return Object.fromEntries(Object.keys(defaultStyles()[t]).flatMap((k) => (from[k] !== undefined ? [[k, from[k]]] : fallback[k] !== undefined ? [[k, fallback[k]]] : [])));
}

/** The same look. Sizes of things on the picture may be a hair off, having gone to pixels and back. */
export function sameLook(a: Look, b: Look): boolean {
  const plain = (l: Look) => JSON.stringify(l, (_, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v));
  return plain(a) === plain(b);
}

/** Whether a look is worth saving: not how the tool starts, one of its Quick Styles or one of
 *  your own. A Quick Style leaves some settings as they were, so what it made (`applied`) counts too. */
export function isNewLook(t: StyledTool, look: Look, own: Own[], applied?: Look): boolean {
  const start = defaultStyles()[t] as Look;
  const known = [start, ...(QUICK[t] as Quick<Look>[]).map((q) => pickLook(t, { ...start, ...q.style })), ...own.map((o) => o.look), ...(applied ? [applied] : [])];
  return !known.some((k) => sameLook(k, look));
}

/** What the file says, without anything that isn't a look for a tool there is. */
export function readSaved(data: unknown): Saved {
  const out: Saved = {};
  if (!data || typeof data !== "object") return out;
  for (const [t, looks] of Object.entries(data)) {
    if (!Object.hasOwn(defaultStyles(), t) || !Array.isArray(looks)) continue;
    const good: Own[] = [];
    for (const l of looks) {
      if (!l || typeof l !== "object" || Array.isArray(l)) continue;
      // From before 0.4: both heads had the one size. From before 0.4.2: the space in a callout went by its words.
      const look = pickLook(t as StyledTool, l as Look, { ...defaultStyles()[t as StyledTool], startSize: (l as Look).headSize ?? 1, ...(t === "callout" && typeof (l as Look).size === "number" ? { space: ((l as Look).size as number) * 0.6 } : {}) });
      const name = typeof l.name === "string" ? l.name.trim().slice(0, NAME_MAX) : "";
      // From before 0.4, styles had no names.
      good.push({ name: name || freeName(styleName(t as StyledTool, look), good.map((o) => o.name)), look });
    }
    if (good.length) out[t as StyledTool] = good;
  }
  return out;
}

/** What goes in the file. */
export const toSave = (saved: Saved) => Object.fromEntries(Object.entries(saved).map(([t, own]) => [t, own.map((o) => ({ ...o.look, name: o.name }))]));
