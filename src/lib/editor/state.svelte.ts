// What the editor is showing and doing, shared by its parts: the open capture, the tool, the
// selection, the view, and the page's geometry worked out from the document. The document
// itself and its history live in the session (session.svelte.ts).

import { growPage, overlaps, type Ann, type CalloutAnn, type Doc, type Mask, type Rect, type Tool } from "./doc";
import { boxOf, extent } from "./render";
import type { Paper } from "./redact";
import type { Seam } from "./cutout";
import type { Found } from "./redactScan.svelte";
import { defaultStyles, isStyled, type StyledTool, type Styles } from "./styles";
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
export type Sel = Rect & { mask?: Mask };

export type TextEdit = {
  id: string | null;
  kind: "text" | "callout";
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

export class EditorState {
  /** The document and its history. */
  readonly session = new Session();

  info = $state<Info | null>(null);
  tool = $state<Tool>("arrow");
  /** What's selected; the last one picked leads (the panel shows its settings). */
  selectedIds = $state<string[]>([]);
  zoom = $state(1); // CSS px per image px
  toast = $state<string | null>(null);
  /** What the message's Undo button does, if it has one. */
  toastUndo = $state<(() => void) | null>(null);
  panelTab = $state<"tool" | "image">("tool");
  /** The whole side panel is showing, not just the slim strip (viewport.svelte.ts showPanel). */
  panelOpen = $state(localStorage.getItem("grabthat.panel") !== "off" && !matchMedia("(max-width: 760px)").matches);
  /** Each tool's settings: its defaults, reset whenever you switch to the tool (`pickTool`). */
  styles = $state<Styles>(defaultStyles());
  polyPts = $state<number[] | null>(null);
  area = $state<Sel | null>(null);
  /** Image size after cuts: the space annotations and the crop live in. */
  imgW = $state(1);
  imgH = $state(1);
  viewTick = $state(0); // bumps when the view moves, for the text overlay position
  textEdit = $state<TextEdit | null>(null);
  redact = $state<RedactState>({ busy: false, items: null, error: null });
  cutOpts = $state<{ axis: "x" | "y"; seam: Seam }>({ axis: "y", seam: "straight" });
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
  outW = $derived(Math.round(this.outer.w * this.session.doc.canvas.scale));
  outH = $derived(Math.round(this.outer.h * this.session.doc.canvas.scale));

  /** The tool whose panel shows: the selection's, else the current tool's. */
  panelTool = $derived.by<StyledTool | null>(() => {
    if (!this.selected) return isStyled(this.tool) ? this.tool : null;
    const t = toolOf(this.selected);
    // Several of one kind share its panel; a mix gets the few settings they have in common.
    return this.many && (t === "area" || this.picked.some((a) => toolOf(a) !== t)) ? null : t;
  });

  /** Values shown in the panel, in points: the selection's, else the tool's defaults. */
  vals = $derived.by<Record<string, unknown>>(() => {
    const selected = this.selected;
    if (selected) {
      // Of several, the last picked says; the others fill in what it doesn't have.
      const o: Record<string, unknown> = Object.assign({}, ...(this.many ? this.picked : []), selected);
      for (const k of LEN) if (typeof o[k] === "number") o[k] = (o[k] as number) / this.px;
      if (selected.type === "pen") o.draw = selected.highlight && selected.points.length === 4 ? "line" : "pen";
      if (selected.type === "highlight") {
        o.draw = "shape";
        o.shape = selected.shape ?? "rect";
      }
      return o;
    }
    return this.panelTool ? (this.styles[this.panelTool] as Record<string, unknown>) : {};
  });

  /** Tall pictures (scrolling captures) that would be under half size if shown whole open at
   *  their width instead, and get a map beside the canvas to travel by. This goes by height
   *  only: the map takes some of the width, so going by that could make it flicker. */
  tall = $derived.by(() => {
    const o = this.tool === "crop" || this.tool === "cut" ? { w: this.imgW, h: this.imgH } : this.outer;
    return !!this.info && this.stageH > 80 && o.h / o.w > 1.3 && ((this.stageH - 80) / o.h) * this.px < 0.5;
  });

  /** Crop and cut out show the whole image, without the canvas effects. */
  bare() {
    return this.tool === "crop" || this.tool === "cut";
  }

  /** What the view frames: the whole image while cropping or cutting, else the output. */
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
    this.selectedIds = this.selectedIds.includes(id) ? this.selectedIds.filter((x) => x !== id) : [...this.selectedIds, id];
  }

  /** The annotations in sight that a box touches; all in sight without one. */
  touching(r: Rect | null): string[] {
    return this.session.doc.anns
      .filter((a) => {
        const b = boxOf(a, this.px);
        return overlaps(b, this.outer) && (!r || overlaps(b, r));
      })
      .map((a) => a.id);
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
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => (this.toast = null), ms);
  };
}
