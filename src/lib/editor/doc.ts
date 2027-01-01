// The editor's document: plain data, so it can be snapshotted for undo/redo and saved in a
// `.grabthat` project (PRD ED-13). Coordinates and sizes are image pixels.

import type { AreaShape, Form } from "./region";
import type { Cut } from "./cutout";
import { noAdjust, type Adjust } from "./adjust";
import type { Shadow } from "./shadow";
import { STAMP_COLOR } from "./stamps";
import { os } from "../platform";

export type Tool =
  | "select"
  | "arrow"
  /** The arrows of a tolerance stack (stack.ts). Only there once it's found. */
  | "stack"
  | "line"
  | "shape"
  | "text"
  | "callout"
  | "step"
  | "stamp"
  | "pen"
  | "highlighter"
  | "blur"
  | "spotlight"
  | "magnify"
  | "crop"
  | "cut"
  | "area"
  | "fill"
  /** Selecting the words in the picture. Not in the top bar: its button is in the bottom one. */
  | "words";

export type Dash = "solid" | "dash" | "dot";
export type Head = "none" | "arrow" | "triangle" | "open" | "circle" | "ring" | "square" | "diamond" | "bar";
/** One of GrabThat's own (`FONTS`), or the name of any font family on the Mac. */
export type FontId = string;
export type Align = "left" | "center" | "right" | "justify";

export type { Shadow };

/** Shared look: outline/line colour, opacity, drop shadow. */
type Look = { color: string; opacity: number; shadow: Shadow };

/** The box around a line's label, or only its words. */
export type LabelShape = "none" | "rounded" | "pill" | "square" | "words";
/** Words in the middle of a line. */
export type LineLabel = {
  label: LabelShape;
  text: string;
  /** Null: the line's own color. */
  fill: string | null;
  /** Null: whatever reads best on the fill. */
  textColor: string | null;
  font: FontId;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
};
/** A line without a label. The size is in points. */
export const noLabel = (): LineLabel => ({ label: "none", text: "", fill: null, textColor: null, font: "system", size: 24, bold: true, italic: false, underline: false });
export const hasLabel = (a: Partial<LineLabel>) => !!a.label && a.label !== "none" && !!a.text?.trim();

/** Arrow and line (the line tool is an arrow without heads). `cx/cy` curve it. */
export type LineAnn = Look & Partial<LineLabel> & {
  id: string;
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number | null;
  cy: number | null;
  width: number;
  dash: Dash;
  start: Head;
  end: Head;
  /** The size of the head at the end, relative to the line width, and of the one at the start. */
  headSize: number;
  startSize?: number;
  /** Line gets thicker towards the end, like a brush stroke. */
  taper: boolean;
  /** Where the label was dragged to, from the line's middle. Without these it finds its own place
   *  (labelSpot.ts). */
  lx?: number | null;
  ly?: number | null;
  /** Which of a tolerance stack's arrows it is, from 1 (stack.ts). */
  stack?: number;
  /** With a dashed line to its start from the tip before it, which is here. Null while it's the first. */
  joint?: { x: number; y: number } | null;
  /** The color of a thin edge all around it, as a stack's gap has. */
  edge?: string;
  /** What it measures, for the stack's table. It isn't on the picture. */
  note?: string;
  /** It's that stack's gap (stackGap.ts): what it goes from and to, whether it's level, where across
   *  it would be by itself, how far off that it was moved, and how it's worked out (`How`). */
  gap?: { from: { x: number; y: number }; to: { x: number; y: number }; flat: boolean; at: number; off: number; math?: boolean; says?: "result" | "formula" | "off"; way?: "worst" | "rss" | "rss2" };
};

export type ShapeKind = "rect" | "rounded" | "ellipse" | "polygon";
export type ShapeAnn = Look & {
  id: string;
  type: "shape";
  shape: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Polygon corners, absolute. */
  points: number[];
  rotation: number;
  fill: string | null;
  width: number;
  dash: Dash;
};

export type TextStyle = {
  font: FontId;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** Line height, as a multiple of the size. */
  spacing: number;
  align: Align;
};

export type TextAnn = Look &
  TextStyle & {
    id: string;
    type: "text";
    x: number;
    y: number;
    text: string;
    rotation: number;
    /** The width its words wrap at. Without one, lines are as long as they were typed. */
    wrap?: number;
    /** Letter outline. */
    outline: string | null;
    outlineWidth: number;
    /** Box behind the text. */
    bg: string | null;
  };

export type CalloutShape = "rounded" | "rect" | "oval" | "pill" | "cloud" | "burst" | "sign" | "folded";
/** The way a signpost points. */
export type Points = "r" | "l" | "u" | "d";
export type TailKind = "none" | "wedge" | "line" | "bubbles";
export type Point = { x: number; y: number };
export type CalloutAnn = Look &
  TextStyle & {
    id: string;
    type: "callout";
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    textColor: string;
    fill: string;
    /** Outline width; 0 for none. `color` is the outline and line-tail colour. */
    width: number;
    dash: Dash;
    shape: CalloutShape;
    tail: TailKind;
    /** Head on a line tail. */
    head: Head;
    /** Tail tips, absolute. Several tails can point at several things. Kept while `tail` is
     *  "none", so turning tails back on puts them where they were. */
    tails: Point[];
    /** Room around the words, in image pixels. */
    space: number;
    points: Points;
    /** Width of a wedge tail where it leaves the body, relative to the body. */
    tailWidth: number;
    /** Turned around its middle; the tails' tips stay where they are. */
    rotation?: number;
  };

export type StepShape = "circle" | "square" | "pin";
export type StepSeq = "123" | "ABC" | "abc";
export type StepAnn = Look & {
  id: string;
  type: "step";
  x: number;
  y: number;
  size: number;
  textColor: string | null;
  shape: StepShape;
  /** The number it keeps, since some before it were flattened. */
  is?: number;
  seq: StepSeq;
  /** Start counting again from 1 at this step. */
  restart: boolean;
  rotation?: number;
};

export type StampAnn = {
  id: string;
  type: "stamp";
  x: number;
  y: number;
  size: number;
  /** One that comes with the app (stamps.ts), an emoji, or `own:` and a picture's id. */
  value: string;
  /** Of the one-color drawings and badges; the others have their own. */
  color: string;
  rotation: number;
  opacity: number;
  shadow: Shadow;
};

export type PenAnn = Look & {
  id: string;
  type: "pen";
  points: number[];
  width: number;
  dash: Dash;
  highlight: boolean;
};

/** A highlight drawn as a shape (the pen kind is a PenAnn with `highlight`). No `shape` means a rectangle. */
export type HighlightAnn = Form & { id: string; type: "highlight"; x: number; y: number; w: number; h: number; color: string };

export type BlurAnn = Form & {
  id: string;
  type: "blur";
  x: number;
  y: number;
  w: number;
  h: number;
  /** "noise" looks pixelated but is random blocks in the area's colours (see noise.ts). */
  mode: "pixelate" | "blur" | "solid" | "noise";
  color: string;
  /** 1–10. */
  intensity: number;
};

/** Several share one dimmed background, so `dim`, `dimOpacity` and `blur` are the same on all. */
export type SpotlightAnn = Form & {
  id: string;
  type: "spotlight";
  x: number;
  y: number;
  w: number;
  h: number;
  shape: AreaShape;
  dim: string;
  dimOpacity: number;
  /** Blur of everything outside, in points; 0 for none. */
  blur: number;
};

export type MagnifyAnn = {
  id: string;
  type: "magnify";
  /** Source: the area being magnified, centre and radius. */
  sx: number;
  sy: number;
  sr: number;
  /** Where the magnified view sits (centre). */
  x: number;
  y: number;
  zoom: number;
  shape: "circle" | "square";
  color: string;
  width: number;
  connect: boolean;
  shadow: Shadow;
};

/** A piece of the image lifted with the Select tool: shows the pixels of `src` (before any
 *  patches) at x/y/w/h. It stays an object you can move, resize or delete. */
export type PieceAnn = { id: string; type: "piece"; x: number; y: number; w: number; h: number; src: Rect; mask?: Mask; opacity: number; shadow: Shadow; rotation?: number;
  /** Redactions that covered `src` when it was lifted. They go with the piece, so moving a
   *  blurred area, or deleting the blur it left behind, never shows what was under it. */
  redact?: BlurAnn[] };

/** An image pasted onto the capture. `picture` is its id (see pictures.ts); `iw`×`ih` its
 *  own size in pixels. `flip` mirrors it sideways. */
export type PictureAnn = { id: string; type: "picture"; x: number; y: number; w: number; h: number; picture: string; iw: number; ih: number; opacity: number; shadow: Shadow; rotation?: number; flip?: boolean };

/** The shape of a selection inside its bounding box: an ellipse filling it, or a freehand
 *  outline as x/y pairs from 0 to 1 across the box (so it still fits after the box is
 *  resized or squashed by a cut). No mask is the whole rectangle. */
export type Mask = "ellipse" | number[];

/** What fills a hole left by moving or deleting part of the image: "auto" matches the
 *  surroundings, "clear" leaves it see-through, anything else is a colour. */
export type Fill = "auto" | "clear" | string;
/** A filled hole in the image, or a painted part of it, under annotations. They go on in order. */
export type Patch = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** "clear" for a painted part, which is what versions before 0.5 show of one. */
  fill: Fill;
  mask?: Mask;
  /** How many of the cuts were there when it was made. It goes on before the later ones, so it's
   *  in the coordinates those first ones leave. Without it: all of them. */
  at?: number;
  /** A painted part (painted.ts): the id of its pixels. */
  painted?: string;
  /** How the picture was turned since, and squeezed or stretched by changing an earlier cut. */
  turn?: Turn;
  bend?: { x?: number[]; y?: number[] };
  /** Painted on the picture's own colors, so changing those changes it too. */
  plain?: boolean;
  /** What was flattened into it, to take out again, and what each was behind (or null). */
  items?: Ann[];
  before?: (string | null)[];
  /** The space added for what went past the picture's edge: left, top, right and bottom. */
  room?: number[];
};

/** Any item. Those with the same `group` are picked and moved as one, and clicks go through a
 *  `locked` one to what's behind. */
export type Ann = { group?: string; locked?: boolean } & (
  | PieceAnn
  | PictureAnn
  | LineAnn
  | ShapeAnn
  | TextAnn
  | CalloutAnn
  | StepAnn
  | StampAnn
  | PenAnn
  | HighlightAnn
  | BlurAnn
  | SpotlightAnn
  | MagnifyAnn
);

export type Rect = { x: number; y: number; w: number; h: number };

/** Whole-image settings (PRD ED-9, ED-19). Sizes in image pixels. */
export type CanvasStyle = {
  padding: number;
  background: string | null;
  border: number;
  borderColor: string;
  radius: number;
  shadow: boolean;
  /** Shadow softness and drop, in points; darkness 0–1. */
  shadowBlur: number;
  shadowOffset: number;
  shadowOpacity: number;
  /** Torn sides, any of "t", "r", "b", "l" ("" for none); tooth depth in points. */
  tornSides: string;
  tornSize: number;
  /** What those sides are: torn, waves, zigzags, or fading out over `fadeSize` points. */
  edge: "torn" | "wave" | "zigzag" | "fade";
  fadeSize: number;
  /** Output size relative to the (cropped, padded) image. */
  scale: number;
  /** The output's height beside what its width asks for: 1 keeps the proportions. */
  stretch: number;
  /** The size was typed or picked, so the file has exactly those pixels. */
  exact: boolean;
  /** Pixels per inch written into the file. Null: the size the capture had on screen. */
  ppi: number | null;
  /** Behind the room the page gains when something goes past its edge, if there's no padding
   *  (padding has `background`). See-through unless a colour is picked. */
  beyond: string | null;
};

/** How the picture is turned: flipped sideways or not, then this many quarters to the right. */
export type Turn = { q: number; flip: boolean };

/** The image is turned first (PRD ED-23), then `cuts` are applied (PRD ED-16); annotations and
 *  the crop are in the coordinates they leave. */
export type Doc = {
  turn: Turn;
  anns: Ann[];
  crop: Rect | null;
  cuts: Cut[];
  patches: Patch[];
  canvas: CanvasStyle;
  /** Changes to the picture's colors, not to what's drawn on it. */
  adjust: Adjust;
  /** What the crop cut off: these don't make the page bigger until they're moved. */
  cropped: string[];
};

/** The page: `sheet` (the crop, or the whole image, with its padding), made bigger on any side
 *  that something added goes past. It follows from what's there, so removing that puts it back.
 *  `core` is the thing itself; `full` adds its outline and shadow, for room to show them. */
export function growPage(sheet: Rect, extents: { core: Rect; full: Rect }[]): Rect {
  let [l, t, r, b] = [sheet.x, sheet.y, sheet.x + sheet.w, sheet.y + sheet.h];
  const slack = 0.5;
  for (const { core, full } of extents) {
    if (core.x < sheet.x - slack) l = Math.min(l, Math.floor(full.x));
    if (core.y < sheet.y - slack) t = Math.min(t, Math.floor(full.y));
    if (core.x + core.w > sheet.x + sheet.w + slack) r = Math.max(r, Math.ceil(full.x + full.w));
    if (core.y + core.h > sheet.y + sheet.h + slack) b = Math.max(b, Math.ceil(full.y + full.h));
  }
  return { x: l, y: t, w: r - l, h: b - t };
}

export const defaultCanvas = (): CanvasStyle => ({
  padding: 0,
  background: "#FFFFFF",
  border: 0,
  borderColor: "#1C1C1E",
  radius: 0,
  shadow: false,
  shadowBlur: 18,
  shadowOffset: 6,
  shadowOpacity: 0.45,
  tornSides: "",
  tornSize: 6,
  edge: "torn",
  fadeSize: 60,
  scale: 1,
  stretch: 1,
  exact: false,
  ppi: null,
  beyond: null,
});

export const emptyDoc = (): Doc => ({ turn: { q: 0, flip: false }, anns: [], crop: null, cuts: [], patches: [], canvas: defaultCanvas(), adjust: noAdjust(), cropped: [] });

/** Fills in fields added after a project was saved. */
export function upgradeDoc(d: Partial<Doc>): Doc {
  const anns = (d.anns ?? []).map((a, i, all) => {
    if (a.type === "piece" && !a.redact) return { ...a, redact: redactionsOn(all.slice(0, i), a.src) };
    // From before 0.4: every stamp had its own colors.
    if (a.type === "stamp") return { ...a, color: a.color ?? STAMP_COLOR };
    // From before 0.4: both heads had the one size.
    // From before 0.4.1: no label. Its size goes by the line's, as they do in a new arrow.
    if (a.type === "line") return { ...noLabel(), size: a.width * 4.8, ...a, startSize: a.startSize ?? a.headSize };
    // From before 0.4: no strikethrough, and the line spacing there was.
    if (a.type === "text" || a.type === "callout") return { ...a, strike: a.strike ?? false, spacing: a.spacing ?? (a.type === "text" ? 1.2 : 1.25), ...(a.type === "callout" ? { space: a.space ?? a.size * 0.6, points: a.points ?? "r" } : {}) } as Ann;
    return a;
  });
  return { turn: d.turn ?? emptyDoc().turn, anns, crop: d.crop ?? null, cuts: d.cuts ?? [], patches: (d.patches ?? []).map((p) => ({ ...p, at: p.at ?? (d.cuts ?? []).length })), canvas: { ...defaultCanvas(), ...(d.canvas ?? {}) }, adjust: { ...noAdjust(), ...(d.adjust ?? {}) }, cropped: d.cropped ?? (d.crop ? anns.map((a) => a.id) : []) };
}

let seq = 0;
export const newId = () => `a${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Pixels of their own: lifted pieces and pasted images. Blurs have to go over these. */
export const isPixels = (a: Ann): a is PieceAnn | PictureAnn => a.type === "piece" || a.type === "picture";

/** Effects that sit on the image itself go under the other annotations. */
export const isUnderlay = (a: Ann) => a.type === "blur" || a.type === "spotlight" || a.type === "highlight";

export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** An angle in degrees, from just over -180 to 180. */
export const angle = (deg: number) => 180 - ((((180 - Math.round(deg * 1e6) / 1e6) % 360) + 360) % 360);

/** The box around something turned by its `rotation` about its top left corner. */
export function turnedBox({ x, y, w, h, rotation }: Rect & { rotation?: number }): Rect {
  if (!rotation) return { x, y, w, h };
  const t = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(t), Math.sin(t)];
  return bounds([[0, 0], [w, 0], [w, h], [0, h]].flatMap(([u, v]) => [x + u * cos - v * sin, y + u * sin + v * cos]));
}

/** Copies of the redactions covering any of `r`, for a piece lifted from there. */
export function redactionsOn(anns: Ann[], r: Rect): BlurAnn[] {
  return anns.filter((a): a is BlurAnn => a.type === "blur" && overlaps(a, r)).map((a) => ({ ...a }));
}

export const DIM = ["dim", "dimOpacity", "blur"] as const;
/** Gives every spotlight the background of this one. */
export function shareDim(anns: Ann[], { dim, dimOpacity, blur }: Pick<SpotlightAnn, (typeof DIM)[number]>) {
  for (const a of anns) if (a.type === "spotlight") Object.assign(a, { dim, dimOpacity, blur });
}

/** Adds an annotation in its place in the stack: effects on the image go under the others,
 *  after any earlier effects, but a blur goes over any lifted piece or pasted image it covers. */
export function insertAnn(anns: Ann[], a: Ann) {
  if (!isUnderlay(a)) return void anns.push(a);
  const first = anns.findIndex((x) => !isUnderlay(x));
  let at = first < 0 ? anns.length : first;
  if (a.type === "spotlight") shareDim(anns, a);
  if (a.type === "blur") anns.forEach((x, i) => isPixels(x) && overlaps(turnedBox(x), a) && (at = Math.max(at, i + 1)));
  anns.splice(at, 0, a);
}

/** The patch that moves an annotation by dx, dy. */
export function moveAnn(a: Ann, dx: number, dy: number): Record<string, unknown> {
  switch (a.type) {
    case "line":
      return { x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy, cx: a.cx == null ? null : a.cx + dx, cy: a.cy == null ? null : a.cy + dy };
    case "pen":
      return { points: a.points.map((v, i) => v + (i % 2 ? dy : dx)) };
    case "shape":
      return { x: a.x + dx, y: a.y + dy, points: a.points.map((v, i) => v + (i % 2 ? dy : dx)) };
    case "callout":
      return { x: a.x + dx, y: a.y + dy, tails: a.tails.map((t) => ({ x: t.x + dx, y: t.y + dy })) };
    default:
      return { x: a.x + dx, y: a.y + dy };
  }
}

/** After a blur is moved or resized: lifts it over any piece or pasted image it now covers. */
export function raiseBlur(anns: Ann[], id: string) {
  const i = anns.findIndex((x) => x.id === id);
  const a = anns[i];
  if (a?.type !== "blur") return;
  let to = i;
  anns.forEach((x, j) => j > i && isPixels(x) && overlaps(turnedBox(x), a) && (to = j));
  if (to > i) anns.splice(to, 0, anns.splice(i, 1)[0]);
}

/** Moves annotations one step in front of (1) or behind (-1) their neighbors, together: ones
 *  already at the end stay there, and the rest close up to them. */
export function reorderAnns(anns: Ann[], ids: string[], dir: 1 | -1) {
  const order = anns.map((_, i) => i);
  if (dir === 1) order.reverse();
  for (const i of order) {
    const j = i + dir;
    if (j < 0 || j >= anns.length || !ids.includes(anns[i].id) || ids.includes(anns[j].id)) continue;
    [anns[i], anns[j]] = [anns[j], anns[i]];
  }
}

/** Undo and redo, as whole-document snapshots. Kept to a number of steps and to a memory
 *  budget, oldest dropped first: a document with big freehand strokes or many pieces can make
 *  each snapshot large, and 500 of those would be hundreds of megabytes. */
export class History {
  private past: string[] = [];
  private future: string[] = [];
  /** Bytes held by both lists (UTF-16: two per character). */
  private bytes = 0;

  private readonly maxSteps: number;
  private readonly maxBytes: number;

  constructor(maxSteps = 500, maxBytes = 64 * 1024 * 1024) {
    this.maxSteps = maxSteps;
    this.maxBytes = maxBytes;
  }

  push(snapshot: string) {
    this.past.push(snapshot);
    this.bytes += size(snapshot);
    for (const f of this.future) this.bytes -= size(f);
    this.future = [];
    this.trim();
  }
  undo(current: string): string | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(current);
    this.bytes += size(current) - size(prev);
    return prev;
  }
  /** Takes back the last step with nothing left to redo. */
  forget(): string | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.bytes -= size(prev);
    return prev;
  }
  redo(current: string): string | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(current);
    this.bytes += size(current) - size(next);
    this.trim();
    return next;
  }
  clear() {
    this.past = [];
    this.future = [];
    this.bytes = 0;
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  /** The pasted images any step uses, which must be loaded before it can be drawn again. */
  get pictures(): string[] {
    const ids = [...this.past, ...this.future].flatMap((s) => [...s.matchAll(/"(?:picture":"|painted":"|value":"own:)([^"]+)"/g)].map((m) => m[1]));
    return [...new Set(ids)];
  }
  /** Bytes the snapshots take. */
  get size() {
    return this.bytes;
  }

  /** Drops the oldest undo steps past either limit, always keeping the latest one. */
  private trim() {
    let drop = 0;
    while (this.past.length - drop > 1 && (this.past.length - drop > this.maxSteps || this.bytes > this.maxBytes)) this.bytes -= size(this.past[drop++]);
    if (drop) this.past.splice(0, drop);
  }
}

const size = (s: string) => s.length * 2;

/** The undo histories of captures that aren't open, so coming back to one can still undo. They
 *  share a memory budget; the ones left longest ago go first. */
export class Histories {
  private parked = new Map<number, { history: History; doc: string }>();
  private readonly maxBytes: number;

  constructor(maxBytes = 64 * 1024 * 1024) {
    this.maxBytes = maxBytes;
  }

  /** Keeps a capture's history, with its document as it was left. */
  park(id: number, history: History, doc: string) {
    this.parked.delete(id); // to the end: the most recent
    if (history.canUndo || history.canRedo) this.parked.set(id, { history, doc: same(doc) });
    let bytes = 0;
    for (const p of this.parked.values()) bytes += p.history.size;
    for (const [old, p] of this.parked) {
      if (bytes <= this.maxBytes) break;
      this.parked.delete(old);
      bytes -= p.history.size;
    }
  }
  /** The history to go on with for a capture being opened: a new one if its document isn't the
   *  one that was left, since the steps wouldn't lead back from it. */
  take(id: number, doc: string): History {
    const p = this.parked.get(id);
    this.parked.delete(id);
    return p && p.doc === same(doc) ? p.history : new History();
  }
}

/** A document's text in the form an opened one has, so two can be compared. */
const same = (doc: string) => JSON.stringify(upgradeDoc(JSON.parse(doc)));

/** Dark text on light fills, white on everything else. */
export function inkOn(color: string): string {
  const hex = color.replace("#", "");
  if (hex.length < 6) return "#FFFFFF";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? "#1C1C1E" : "#FFFFFF";
}

/** The bounding box of flat [x, y, x, y, …] points. */
export function bounds(pts: number[]): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Normalises a drag from (x1,y1) to (x2,y2) into a rectangle; ⇧ makes it square. */
export function dragRect(x1: number, y1: number, x2: number, y2: number, square = false): Rect {
  let w = x2 - x1;
  let h = y2 - y1;
  if (square) {
    const s = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * s;
    h = Math.sign(h || 1) * s;
  }
  return { x: Math.min(x1, x1 + w), y: Math.min(y1, y1 + h), w: Math.abs(w), h: Math.abs(h) };
}

/** ⇧ on the end of a line: it goes to the nearest angle from its other end, in steps of `step`
 *  degrees, as long as it was. */
export function snapAngle(x1: number, y1: number, x2: number, y2: number, step = 15): Point {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const by = (step * Math.PI) / 180;
  const a = Math.round(Math.atan2(dy, dx) / by) * by;
  return { x: x1 + Math.cos(a) * len, y: y1 + Math.sin(a) * len };
}

/** What each system shows our fonts in, so that's what they're called there. */
const named = (mac: string, windows: string, linux: string) => ({ mac, windows, linux })[os];

export const FONTS: { id: FontId; label: string; css: string }[] = [
  { id: "system", label: named("SF Pro", "Segoe UI", "System"), css: "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif" },
  { id: "rounded", label: named("SF Rounded", "Candara", "Rounded"), css: "ui-rounded, 'SF Pro Rounded', Candara, -apple-system, system-ui, sans-serif" },
  { id: "avenir", label: named("Avenir Next", "Trebuchet MS", "Sans"), css: "'Avenir Next', Avenir, 'Trebuchet MS', sans-serif" },
  { id: "serif", label: named("New York", "Georgia", "Serif"), css: "ui-serif, 'New York', Georgia, serif" },
  { id: "mono", label: named("SF Mono", "Cascadia Mono", "Mono"), css: "ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace" },
  { id: "marker", label: named("Marker Felt", "Segoe Print", "Marker"), css: "'Marker Felt', 'Chalkboard SE', 'Segoe Print', cursive" },
  { id: "hand", label: named("Bradley Hand", "Ink Free", "Handwriting"), css: "'Bradley Hand', Noteworthy, 'Ink Free', cursive" },
  { id: "impact", label: "Impact", css: "Impact, 'Arial Black', sans-serif" },
];
/** For CSS and canvases. A font this computer doesn't have shows as the first. */
export const fontCss = (id: FontId) => FONTS.find((f) => f.id === id)?.css ?? `'${id.replace(/['"\\<>&,;]/g, "")}', ${FONTS[0].css}`;
export const fontName = (id: FontId) => FONTS.find((f) => f.id === id)?.label ?? id;

export const HEADS: { id: Head; label: string }[] = [
  { id: "none", label: "None" },
  { id: "arrow", label: "Arrow" },
  { id: "triangle", label: "Triangle" },
  { id: "open", label: "Open" },
  { id: "circle", label: "Dot" },
  { id: "ring", label: "Ring" },
  { id: "square", label: "Square" },
  { id: "diamond", label: "Diamond" },
  { id: "bar", label: "Bar" },
];

export const COLORS = [
  "#FF3B30",
  "#FF9F0A",
  "#FFD60A",
  "#30D158",
  "#64D2FF",
  "#0A84FF",
  "#5E5CE6",
  "#BF5AF2",
  "#FF375F",
  "#FFFFFF",
  "#8E8E93",
  "#1C1C1E",
];
