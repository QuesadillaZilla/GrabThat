// What the editor is showing and doing, shared by its parts: the open capture, the tool, the
// selection, the view, and the page's geometry worked out from the document. The document
// itself and its history live in the session (session.svelte.ts).

import { canFollow } from "./region";
import { growPage, overlaps, type Ann, type CalloutAnn, type Doc, type Rect, type Tool } from "./doc";
import { outSize } from "./size";
import { boxOf, extent } from "./render";
import type { Paper } from "./redact";
import type { Seam } from "./cutout";
import type { Found } from "./redactScan.svelte";
import { mates, sharedKey } from "./several";
import { defaultStyles, isStyled, pickLook, seenLook, type Look, type StyledTool, type Styles } from "./styles";
import { LEN, toolOf } from "./tools";
import { Session } from "./session.svelte";

export type Info = {
  id: number;
  width: number;
  height: number;
  scale: number;
  app: string;
  taken: string;
  project: string | null;
  /** Annotations from an opened project. */
  doc: Partial<Doc> | null;
  /** Annotations autosaved for this library capture. */
  saved: Partial<Doc> | null;
};

/** Select tool: the marquee (image pixels). */
import type { Shape } from "./selection";
export type Sel = Rect & { mask?: Shape };

export type TextEdit = {
  id: string | null;
  /** "label": the words on a line. */
  kind: "text" | "callout" | "label";
  x: number;
  y: number;
  value: string;
};

export type RedactItem = Found & { on: boolean; covered: boolean };
export type RedactState = { busy: boolean; items: RedactItem[] | null; error: string | null };

export const sameRect = (a: Rect | null, b: Rect | null) => JSON.stringify(a) === JSON.stringify(b);

/** Tool settings used to be kept between launches; every tool now starts from its defaults
 *  (owner request), so the old saved copy is dropped. */
try {
  localStorage.removeItem("grabthat.styles");
} catch {
  /* no storage */
}

/** What can follow the text. */
export type FollowTool = "highlighter" | "blur" | "spotlight";

export type CutOpts = { axis: "x" | "y"; mode: "cut" | "add"; seam: Seam; fill: "stretch" | "band"; color: string | null; edge: Seam; line: string | null; lineW: number; pick: number };

export class EditorState {
  /** Items snap to each other while they're dragged and resized. Kept between launches. */
  #snap = $state(localStorage.getItem("grabthat.snap") !== "off");
  get snap() {
    return this.#snap;
  }
  set snap(on: boolean) {
    this.#snap = on;
    localStorage.setItem("grabthat.snap", on ? "on" : "off");
  }

  /** The document and its history. */
  readonly session = new Session();

  info = $state<Info | null>(null);
  tool = $state<Tool>("arrow");
  /** What's selected; the last one picked leads (the panel shows its settings). */
  selectedIds = $state<string[]>([]);
  zoom = $state(1); // CSS px per image px
  toast = $state<string | null>(null);
  /** The picture shows as it was taken, while a button is held. */
  peek = $state(false);
  /** What the message's Undo button does, if it has one. */
  toastUndo = $state<(() => void) | null>(null);
  /** Undo steps made since the message came up, less those undone. */
  sinceToast = 0;
  panelTab = $state<"tool" | "image">("tool");
  /** The whole side panel is showing, not just the slim strip (viewport.svelte.ts showPanel). */
  panelOpen = $state(localStorage.getItem("grabthat.panel") !== "off" && !matchMedia("(max-width: 760px)").matches);
  /** Each tool's settings: its defaults, reset whenever you switch to the tool (`pickTool`). */
  styles = $state<Styles>(defaultStyles());
  /** Each tool's look right after a Quick Style was used, so it isn't offered for saving. */
  applied = $state.raw<Partial<Record<StyledTool, Look>>>({});
  /** The look the panel shows for a tool, with all its settings. */
  lookOf = (t: StyledTool): Look => seenLook(t, pickLook(t, $state.snapshot(this.vals) as Look, $state.snapshot(this.styles[t]) as Look));
  polyPts = $state<number[] | null>(null);
  area = $state.raw<Sel | null>(null);
  /** Image size after cuts: the space annotations and the crop live in. */
  imgW = $state(1);
  imgH = $state(1);
  viewTick = $state(0); // bumps when the view moves, for the text overlay position
  textEdit = $state<TextEdit | null>(null);
  redact = $state<RedactState>({ busy: false, items: null, error: null });
  /** Cut Out's settings for the next cut (its `seam`), or the next space it adds: the picture
   *  stretched, or a band with a color (null for see-through), an edge, and a line `lineW` points
   *  wide. `pick` is the cut or space whose own settings show, -1 for none. */
  cutOpts = $state<CutOpts>({ axis: "y", mode: "cut", seam: "straight", fill: "stretch", color: "#FFFFFF", edge: "straight", line: null, lineW: 2, pick: -1 });
  /** The canvas's height below the top bar, and the recent bar's height (the canvas runs on
   *  under it). */
  stageH = $state(0);
  footH = $state(0);

  /** A new callout waiting for its text; it's added once there is some. */
  draftCallout: CalloutAnn | null = null;
  /** The crop as it was when the Crop tool was picked, for Escape. While the tool is in use
   *  `doc.crop` is a preview over the whole image; leaving the tool shows the result. */
  cropStart: Rect | null = null;
  croppedStart: string[] = [];
  /** The crop being dragged out. */
  cropDraft: Rect | null = null;
  /** A mouse button is down (drawing, dragging, resizing): don't re-render under it. */
  pointerHeld = false;
  spaceHeld = false;

  get doc(): Doc {
    return this.session.doc;
  }

  /** The one selected, or the last picked of several. Setting it selects just that one. */
  get selectedId(): string | null {
    return this.selectedIds.at(-1) ?? null;
  }
  set selectedId(id: string | null) {
    this.selectedIds = id ? [id] : [];
  }

  px = $derived(this.info?.scale ?? 2);
  selected = $derived(this.session.doc.anns.find((a) => a.id === this.selectedId) ?? null);
  /** Everything selected, in drawing order. */
  picked = $derived(this.session.doc.anns.filter((a) => this.selectedIds.includes(a.id)));
  many = $derived(this.picked.length > 1);
  /** Whether the selection is one whole group. */
  grouped = $derived.by(() => {
    const g = this.picked[0]?.group;
    return !!g && this.many && this.picked.length === this.session.doc.anns.filter((a) => a.group === g).length && this.picked.every((a) => a.group === g);
  });
  /** The group whose items are being picked one at a time, after a double-click. */
  #inside = $derived.by(() => {
    const g = this.picked[0]?.group;
    return g && !this.grouped && this.picked.every((a) => a.group === g) ? g : null;
  });
  canGroup = $derived(this.many && !this.grouped);
  /** What can be moved and resized. */
  loose = $derived(this.picked.filter((a) => !a.locked));
  /** The selected one, when it's the only one: for what can't be done to several. */
  single = $derived(this.many ? null : this.selected);
  zoomPct = $derived(Math.round(this.zoom * this.px * 100));
  frame = $derived<Rect>(this.session.doc.crop ?? { x: 0, y: 0, w: this.imgW, h: this.imgH });
  /** The image (or its crop) with its padding. */
  sheet = $derived<Rect>({
    x: this.frame.x - this.session.doc.canvas.padding,
    y: this.frame.y - this.session.doc.canvas.padding,
    w: this.frame.w + this.session.doc.canvas.padding * 2,
    h: this.frame.h + this.session.doc.canvas.padding * 2,
  });
  /** The finished picture's edges: the sheet, grown to fit anything added that goes past it. */
  outer = $derived<Rect>(
    growPage(
      this.sheet,
      this.session.doc.anns.flatMap((a) => (this.session.doc.cropped.includes(a.id) ? [] : (extent(a, this.px) ?? []))),
    ),
  );
  grown = $derived(!sameRect(this.sheet, this.outer));
  /** What's behind the image: the padding's color, or for a page that only grew, its own. */
  backdrop = $derived(this.session.doc.canvas.padding > 0 ? this.session.doc.canvas.background : this.grown ? this.session.doc.canvas.beyond : null);
  /** What blurs and other effects can see: the image, and the rest of the page once it's grown. */
  paper = $derived.by<Paper>(() => {
    const fill = this.backdrop;
    const { imgW, imgH, outer } = this;
    if (!this.grown) return { x: 0, y: 0, w: imgW, h: imgH, fill };
    const x = Math.floor(Math.min(0, outer.x));
    const y = Math.floor(Math.min(0, outer.y));
    return { x, y, w: Math.ceil(Math.max(imgW, outer.x + outer.w)) - x, h: Math.ceil(Math.max(imgH, outer.y + outer.h)) - y, fill };
  });
  #out = $derived(outSize(this.outer, this.session.doc.canvas));
  outW = $derived(this.#out.w);
  outH = $derived(this.#out.h);

  /** The tool whose panel shows: the selection's, else the current tool's. */
  panelTool = $derived.by<StyledTool | null>(() => {
    if (!this.selected) return isStyled(this.tool) ? this.tool : null;
    const t = toolOf(this.selected);
    // Several of one kind share its panel; a mix gets the few settings they have in common.
    return this.many && (t === "area" || this.picked.some((a) => toolOf(a) !== t)) ? null : t;
  });

  /** Whether each of these marks only the words under a drag. Kept while you switch tools. */
  follow = $state<Record<FollowTool, boolean>>({ highlighter: true, blur: false, spotlight: false });

  /** The tool in hand, if a drag with it follows the text now. */
  follows = $derived.by<FollowTool | null>(() => {
    const t = this.tool;
    if ((t !== "highlighter" && t !== "blur" && t !== "spotlight") || !this.follow[t]) return null;
    if (t === "highlighter" && this.styles.highlighter.draw !== "shape") return null;
    return canFollow(this.styles[t].shape) ? t : null;
  });

  /** Whether the tool in hand draws polygons, a corner at a time. */
  corners = $derived.by(() => {
    const t = this.tool;
    if (t === "highlighter" && this.styles.highlighter.draw !== "shape") return false;
    return (t === "shape" || t === "highlighter" || t === "blur" || t === "spotlight" || t === "area") && this.styles[t].shape === "polygon";
  });

  /** Values shown in the panel, in points: the selection's, else the tool's defaults. */
  vals = $derived.by<Record<string, unknown>>(() => {
    const selected = this.selected;
    if (selected) {
      // Of several, the last picked says; the others fill in what it doesn't have.
      const o: Record<string, unknown> = Object.assign({}, ...(this.many ? this.picked : []), selected);
      for (const k of LEN) if (typeof o[k] === "number") o[k] = (o[k] as number) / this.px;
      if (!this.panelTool)
        for (const k of ["color", "width"]) {
          const v = this.shared(k).at(-1);
          if (v !== undefined) o[k] = LEN.has(k) ? (v as number) / this.px : v;
        }
      if (selected.type === "pen") o.draw = selected.highlight && selected.points.length === 4 ? "line" : "pen";
      if (selected.type === "highlight") {
        o.draw = "shape";
        o.shape = selected.shape ?? "rect";
      }
      if (selected.type === "blur") o.shape = selected.shape ?? "rect";
      return o;
    }
    return this.panelTool ? (this.styles[this.panelTool] as Record<string, unknown>) : {};
  });

  /** Tall pictures (scrolling captures) that would be under half size if shown whole open at
   *  their width instead, and get a map beside the canvas to travel by. This goes by height
   *  only: the map takes some of the width, so going by that could make it flicker. */
  tall = $derived.by(() => {
    const o = this.tool === "crop" ? { w: this.imgW, h: this.imgH } : this.outer;
    return !!this.info && this.stageH > 80 && o.h / o.w > 1.3 && ((this.stageH - 80) / o.h) * this.px < 0.5;
  });

  /** Crop shows the whole image, without the canvas effects. */
  bare() {
    return this.tool === "crop";
  }

  /** What the view frames: the whole image while cropping, else the output. */
  viewed(): Rect {
    return this.bare() ? { x: 0, y: 0, w: this.imgW, h: this.imgH } : this.outer;
  }

  /** Sets the crop, noting what it cuts off so that doesn't push the page back out. */
  setCrop(d: Doc, r: Rect | null, cropped?: string[]) {
    d.crop = r;
    d.cropped =
      cropped ??
      (r
        ? d.anns
            .filter((a: Ann) => {
              const e = extent(a, this.px);
              return !!e && !sameRect(growPage(r, [e]), r);
            })
            .map((a) => a.id)
        : []);
  }

  /** Adds an annotation to the selection, or takes it out. */
  togglePicked(id: string) {
    const ids = this.reach(id);
    this.selectedIds = this.selectedIds.includes(id) ? this.selectedIds.filter((x) => !ids.includes(x)) : [...new Set([...this.selectedIds, ...ids])];
  }

  /** What a click on an item picks: its whole group, unless you're already inside that. */
  reach(id: string): string[] {
    const { anns } = this.session.doc;
    return this.#inside && anns.find((a) => a.id === id)?.group === this.#inside ? [id] : mates(anns, id);
  }

  /** What the selected items have for a setting, those that have it. */
  shared(key: string): unknown[] {
    return this.picked.flatMap((a) => {
      const k = this.panelTool ? (key in a ? key : null) : sharedKey(a, key);
      const v = k && (a as unknown as Record<string, unknown>)[k];
      return k ? [key === "shadow" && v === true ? 8 : v] : [];
    });
  }
  /** Whether they differ in it. */
  mixed(key: string): boolean {
    return this.many && new Set(this.shared(key).map((v) => (v && typeof v === "object" ? JSON.stringify(v) : v))).size > 1;
  }

  /** The annotations in sight that a box touches, with the rest of their groups; all in sight
   *  without one. Not what's locked. */
  touching(r: Rect | null): string[] {
    const { anns } = this.session.doc;
    const hit = anns
      .filter((a) => {
        if (a.locked) return false;
        const b = boxOf(a, this.px);
        return overlaps(b, this.outer) && (!r || overlaps(b, r));
      })
      .flatMap((a) => mates(anns, a.id));
    return [...new Set(hit)];
  }

  /** Puts a tool's settings back to its defaults. */
  resetStyle(t: Tool) {
    if (isStyled(t)) (this.styles as Record<StyledTool, unknown>)[t] = defaultStyles()[t];
  }

  #toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** A short message over the canvas. */
  flash = (msg: string, ms = 1800, undo: (() => void) | null = null) => {
    this.toast = msg;
    this.toastUndo = undo;
    this.sinceToast = 0;
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => (this.toast = null), ms);
  };
  /** A message offers Undo, and nothing has been changed on the picture since. */
  get offersUndo() {
    return !!this.toast && !!this.toastUndo && this.sinceToast <= 0;
  }
  /** What the message's Undo does, once. */
  takeBack = () => {
    const undo = this.toastUndo;
    this.toast = this.toastUndo = null;
    undo?.();
  };
}
