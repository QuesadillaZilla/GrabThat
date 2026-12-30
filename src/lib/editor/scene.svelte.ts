// Drawing the document with Konva: the picture (background, shadow, image, border), every
// annotation on it, and the editing marks over them (selection, handles, marquees, the crop).
// Annotations themselves are drawn by ./render.ts; this puts them on the stage and wires them
// up to be selected, moved and resized.

import Konva from "konva";
import { angle, moveAnn, snapAngle, type Ann, type CalloutAnn, type Doc, type LineAnn, type MagnifyAnn, type Patch, type PenAnn, type Rect, type Turn } from "./doc";
import { free, newTurn, tidy } from "./canvasStore";
import { parseColor } from "./color";
import { cutImage, placeOf, type Cut } from "./cutout";
import { ItemsLayer } from "./itemsLayer";
import { around, linesOf, snapAlong, snapMove, snapResize, type Guide, type Line } from "./lineup";
import { MarksLayer, sizeCanvas } from "./marksLayer";
import { resized } from "./several";
import { faded, tornOutline, traceOutline } from "./effects";
import { outSize } from "./size";
import { beneath, magnified } from "./redact";
import { budding, roomy } from "./callout";
import { caught } from "./labelSpot";
import { attached, inStack, levels, signed, square, type Ends } from "./stack";
import { still } from "../motion";
import { stepCounts } from "./steps";
import { tight } from "./tight";
import { gapOf, holdGap, howOf, isGap } from "./stackGap";
import { beside, holdJoints, jointAt, placeAt, placeOf as placeIn } from "./stackOrder";
import { boxOf, buildNode, labelAside, labelBox, labelOffset, labelReach, lineBox, lineCenter, roomOf, ctrlThrough, lineMid, stepLabel, textPad, type RenderCtx } from "./render";
import { applyPatches, buildUp, isSpots, traceMask, type Spots } from "./selection";
import { redactBox } from "./redactScan.svelte";
import { eachStep, hasAngle, sameTurn, spin, stepsBack, stepsTo, turnImage, turnPoint, turnRect, turnSides } from "./turn";
import type { Does } from "./cursor";
import { CLEAR } from "./painted";
import { painted } from "./pictures";
import { typedLabel } from "./text.svelte";
import { adds, cmd } from "../platform";
import { stepsFor } from "./adjust";
import { adjusted } from "./adjustGpu";
import type { Sel } from "./state.svelte";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };

/** How a picture is drawn: for the screen, or for the finished image (no checkerboard), and
 *  whether it's the whole image for cropping. */
type Look = { exporting: boolean; cropping: boolean };

/** How near something has to be to snap, in points on screen. */
const SNAP = 6;
/** The guides for the picture's own edges and middle. Those for other items are azure. */
const PAGE_GUIDE = "#FF2D92";

const NO_CLIP = { clipX: undefined, clipY: undefined, clipWidth: undefined, clipHeight: undefined };

/** The dashes around a selection: how long each is, and how far they move in a second, on screen. */
const ANT = 5;
const ANTS_SPEED = 18;

export class Scene {
  ed: Ed;
  stage!: Konva.Stage;
  annLayer!: ItemsLayer;
  uiLayer!: MarksLayer;
  tr!: Konva.Transformer;
  /** The capture, turned like the document says, and the same with its cuts applied (what's drawn). */
  origCanvas: HTMLCanvasElement | null = null;
  /** How `origCanvas` is turned now. Turning loses nothing, so only one copy is kept. */
  origTurn: Turn = { q: 0, flip: false };
  baseCanvas: HTMLCanvasElement | null = null;
  /** How many nodes the picture itself is, under the items. */
  under = 1;
  /** The image after cuts, before Select-tool patches: what lifted pieces show. */
  cutCanvas: HTMLCanvasElement | null = null;
  baseKey = "";
  /** Pictures that were replaced, freed once nothing on screen is drawn from them. */
  #old: HTMLCanvasElement[] = [];
  /** Out of sight: the canvases on screen are given back until it shows again. */
  #resting = false;
  #checkTile: HTMLCanvasElement | undefined;
  /** The last snapshot of the annotations, reused until the document changes. */
  #snap: { rev: number; doc: Doc; anns: Ann[] } | null = null;

  /** What the item being dragged or resized can snap to. */
  #lines: Line[] = [];
  /** The mouse move a resize is at: ⌘ places it freely. */
  #pull: MouseEvent | null = null;
  #guided = false;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** Makes the stage in `host`. */
  mount(host: HTMLDivElement) {
    this.stage = new Konva.Stage({ container: host, width: host.clientWidth, height: host.clientHeight });
    this.annLayer = new ItemsLayer();
    this.uiLayer = new MarksLayer();
    this.tr = new Konva.Transformer({
      rotateAnchorOffset: 22,
      anchorSize: 9,
      anchorCornerRadius: 5,
      anchorStroke: "#1E8CFF",
      borderStroke: "#1E8CFF",
      ignoreStroke: true,
      flipEnabled: false,
      // On a short text the side handles would sit on the corner ones: these stand beside it.
      anchorStyleFunc: (h: Konva.Rect) => {
        const side = h.hasName("middle-left") ? 1 : h.hasName("middle-right") ? -1 : 0;
        if (!side || this.ed.st.single?.type !== "text" || this.tr.height() > 40) return;
        h.setAttrs({ width: 6, height: 14, cornerRadius: 3, offsetX: 3 + side * 13, offsetY: 7 });
      },
      anchorDragBoundFunc: (_old, to, e) => {
        this.#pull = e;
        return to;
      },
      boundBoxFunc: (_old, box) => this.#snapBox(box),
    });
    this.uiLayer.add(this.tr);
    this.stage.add(this.annLayer, this.uiLayer);
  }

  /** Puts another capture's picture in. Draw it (`view.fit`) before anything else runs. */
  setPicture(c: HTMLCanvasElement) {
    if (this.origCanvas) this.#old.push(this.origCanvas);
    this.#dropFade();
    this.origCanvas = c;
    this.origTurn = { q: 0, flip: false };
    this.baseKey = "";
  }

  #freeOld() {
    for (const c of this.#old) if (c !== this.origCanvas && c !== this.cutCanvas && c !== this.baseCanvas) free(c);
    this.#old = [];
  }

  /** The size of the window's canvas changed. */
  resize(width: number, height: number) {
    this.stage.size({ width, height });
    if (this.#resting) this.rest(true);
  }

  /** Behind the Library, or with nothing open, the canvases on screen are let go: they're the
   *  size of the window, at full resolution. Showing it again draws them at once, before anything
   *  is seen. */
  rest(on: boolean) {
    const woken = this.#resting && !on;
    this.#resting = on;
    if (!this.stage || (!on && !woken)) return;
    this.stage.listening(!on); // off, Konva lets go of the canvases it finds clicks with too
    this.annLayer.release();
    sizeCanvas(this.annLayer, on ? 0 : this.stage.width(), on ? 0 : this.stage.height());
    this.annLayer.draw();
    this.uiLayer.resting = on;
    this.uiLayer.draw();
  }

  /** A snapshot of the annotations: plain objects that don't change, so what's drawn from them
   *  (and cached by their contents, see redact.ts) can't go stale. */
  anns(): Ann[] {
    const { s } = this.ed;
    const c = this.#snap;
    // Every change bumps `rev`; the ids are checked too, as a cheap guard, since a stale list
    // would give an effect another annotation's view of the image.
    const live = s.doc.anns;
    if (c && c.rev === s.rev && c.doc === s.doc && c.anns.length === live.length && c.anns.every((a, i) => a.id === live[i].id)) return c.anns;
    const anns = $state.snapshot(s.doc.anns) as Ann[];
    this.#snap = { rev: s.rev, doc: s.doc, anns };
    return anns;
  }

  rctx(draggable = this.ed.st.tool === "select"): RenderCtx {
    return { base: this.baseCanvas, pixels: this.cutCanvas, px: this.ed.st.px, draggable, frame: this.ed.st.outer };
  }

  /** The context for annotation `i` of `anns`. Effects that draw the image again get it with
   *  the redactions already on it, so they can't show what those hide. `anns` must be a
   *  snapshot (see `anns()`). */
  ctxFor(anns: Ann[], i: number, r: RenderCtx): RenderCtx {
    const { baseCanvas, cutCanvas } = this;
    if (!baseCanvas || !cutCanvas) return r;
    const { px, paper } = this.ed.st;
    const a = anns[i];
    if (a.type === "magnify") return { ...r, base: magnified(baseCanvas, cutCanvas, anns, px, paper), at: paper };
    if ((a.type === "blur" && a.mode !== "solid") || (a.type === "spotlight" && a.blur > 0)) return { ...r, base: beneath(baseCanvas, cutCanvas, anns, i, px, paper), at: paper };
    return r;
  }

  /** Two by two squares, 8 points each on screen at any zoom. */
  checks() {
    if (this.#checkTile) return this.#checkTile;
    const t = (this.#checkTile = document.createElement("canvas"));
    t.width = t.height = 16;
    const c = t.getContext("2d")!;
    c.fillStyle = "#FFFFFF";
    c.fillRect(0, 0, 16, 16);
    c.fillStyle = "#D8D8DC";
    c.fillRect(0, 0, 8, 8);
    c.fillRect(8, 8, 8, 8);
    return t;
  }

  /** A checkerboard fill, for see-through parts on screen. */
  #checkFill() {
    const zoom = this.ed.st.zoom;
    return { fillPatternImage: this.checks() as unknown as HTMLImageElement, fillPatternScale: { x: 1 / zoom, y: 1 / zoom } };
  }

  /** The picture was made here (New picture) and has see-through parts. Captures are left out:
   *  a window's soft shadow is see-through too, and shows best on the plain canvas. */
  #seeThrough(): boolean {
    const { info, px } = this.ed.st;
    const pic = this.origCanvas;
    if (!pic || info?.app !== "GrabThat" || px !== 1) return false;
    let clear = this.#clear.get(pic);
    if (clear === undefined) {
      const small = document.createElement("canvas");
      small.width = small.height = 32;
      const c = small.getContext("2d", { willReadFrequently: true })!;
      c.drawImage(pic, 0, 0, 32, 32);
      clear = c.getImageData(0, 0, 32, 32).data.some((v, i) => i % 4 === 3 && v < 250);
      free(small);
      this.#clear.set(pic, clear);
    }
    return clear;
  }
  #clear = new WeakMap<HTMLCanvasElement, boolean>();

  /** Background, shadow, image and border: the picture the annotations sit on. The image is
   *  cut to an outline (straight, rounded or torn) that the shadow and border follow too. */
  baseNodes({ exporting, cropping }: Look): Konva.Node[] {
    const { st } = this.ed;
    const baseCanvas = this.baseCanvas;
    if (!baseCanvas || !st.info) return [];
    const doc = st.doc;
    const c = doc.canvas;
    const { imgW, imgH, px } = st;
    const fades = !cropping && c.edge === "fade" && !!c.tornSides;
    const f = cropping ? { x: 0, y: 0, w: imgW, h: imgH } : st.frame;
    const o = cropping ? f : st.outer;
    const torn = cropping ? null : this.#torn(f, (st.info.id % 997) + 1);
    const r = cropping || torn ? 0 : c.radius;
    const pic = fades ? this.#faded(baseCanvas, f, c.tornSides, c.fadeSize * px, { color: c.borderColor, width: c.border, radius: r }) : baseCanvas;
    const outline = (ctx: Konva.Context) => traceOutline(ctx as unknown as CanvasRenderingContext2D, f, r, torn);
    const nodes: Konva.Node[] = [];
    const back = { x: o.x, y: o.y, width: o.w, height: o.h, listening: false };
    if (!cropping && st.backdrop) nodes.push(new Konva.Rect({ ...back, fill: st.backdrop }));
    // See-through room shows as a checkerboard, on screen only.
    else if (!cropping && st.grown && !exporting) nodes.push(new Konva.Rect({ ...back, ...this.#checkFill() }));
    // Whether a cut's seam or added space can be seen through.
    const gaps = doc.cuts.some((k) => k.gap > 0 && k.fill !== "stretch" && !(k.fill && (k.edge ?? "straight") === "straight" && (parseColor(k.fill)?.a ?? 0) >= 1));
    if (!cropping && c.shadow)
      nodes.push(
        new Konva.Shape({
          sceneFunc: (ctx: Konva.Context, shape: Konva.Shape) => {
            outline(ctx);
            ctx.fillStrokeShape(shape);
          },
          // With any, filled with the image itself, so the shadow follows its real shape: cut-out gaps
          // and see-through corners stay clear, and each piece casts its own shadow.
          ...(gaps || fades ? { fillPatternImage: pic as unknown as HTMLImageElement, fillPatternRepeat: "no-repeat" } : { fill: "#000" }),
          shadowColor: "#000",
          shadowOpacity: c.shadowOpacity,
          shadowBlur: c.shadowBlur * px,
          shadowOffsetY: c.shadowOffset * px,
          listening: false,
        }),
      );
    const img = new Konva.Group({ listening: false, clipFunc: (ctx) => outline(ctx) });
    // Holes the Select tool left see-through show the checkerboard, on screen only. So does a
    // see-through page, unless a background shows through it.
    const clear = !exporting && (cropping || !st.backdrop) && (fades || this.#seeThrough());
    if (clear || (!exporting && doc.patches.some((p) => (p.painted ? painted(p.painted)?.color.includes(CLEAR) : p.fill === "clear")))) img.add(new Konva.Rect({ x: 0, y: 0, width: imgW, height: imgH, ...this.#checkFill() }));
    // And so does see-through space that was added.
    if (!exporting && (cropping || !st.backdrop))
      doc.cuts.forEach((k, i) => {
        if (!k.fill || k.fill === "stretch" || (parseColor(k.fill)?.a ?? 0) >= 1) return;
        const { axis, a, b } = placeOf(doc.cuts, i)!;
        img.add(new Konva.Rect({ ...(axis === "y" ? { x: 0, y: a, width: imgW, height: b - a } : { x: a, y: 0, width: b - a, height: imgH }), ...this.#checkFill() }));
      });
    img.add(new Konva.Image({ image: pic, x: 0, y: 0, width: imgW, height: imgH }));
    // The border is stroked along the outline at twice its width; the clip keeps the inner half.
    // One that fades is in the picture already.
    if (!cropping && !fades && c.border > 0)
      img.add(
        new Konva.Shape({
          sceneFunc: (ctx, shape) => {
            outline(ctx);
            ctx.strokeShape(shape);
          },
          stroke: c.borderColor,
          strokeWidth: c.border * 2,
          lineJoin: "round",
          listening: false,
        }),
      );
    nodes.push(img);
    // Its edge, so the page can be told from the canvas around it.
    if (clear) nodes.push(new Konva.Rect({ ...back, stroke: "#8E8E93", strokeWidth: 1, strokeScaleEnabled: false }));
    return nodes;
  }

  /** The picture with fading edges, kept until something about it changes. */
  #fade: { src: HTMLCanvasElement; key: string; pic: HTMLCanvasElement } | null = null;
  #faded(src: HTMLCanvasElement, f: Rect, sides: string, far: number, border: Parameters<typeof faded>[4]) {
    const key = JSON.stringify([f, sides, far, border]);
    if (this.#fade?.src === src && this.#fade.key === key) return this.#fade.pic;
    this.#dropFade();
    return (this.#fade = { src, key, pic: faded(src, f, sides, far, border) }).pic;
  }
  /** Lets go of it. The screen may still show it until the next redraw. */
  #dropFade() {
    if (this.#fade) this.#old.push(this.#fade.pic);
    this.#fade = null;
  }

  /** The torn outline as it was before the picture was turned, turned with it, so the same teeth
   *  stay on the same side of the picture. */
  #torn(f: Rect, seed: number) {
    const { st } = this.ed;
    const { turn, canvas } = st.doc;
    let sides = canvas.tornSides;
    const whole = eachStep(stepsBack(turn), { w: st.imgW, h: st.imgH }, (op, s) => {
      f = turnRect(op, s, f);
      sides = turnSides(op, sides);
    });
    let out = tornOutline(f, sides, canvas.tornSize * st.px, seed, canvas.edge);
    eachStep(stepsTo(turn), whole, (op, s) => (out = out && out.map((p) => turnPoint(op, s, p))));
    return out;
  }

  /** Re-applies the turn, color adjustments, cuts and patches to the image when they change. */
  syncBase(plain = this.ed.st.peek) {
    const { st } = this.ed;
    let orig = this.origCanvas;
    if (!orig) return;
    const doc = st.doc;
    const steps = plain ? [] : stepsFor(doc.adjust);
    const crisp = plain ? 0 : doc.adjust.sharpen;
    const cutKey = JSON.stringify([doc.turn, doc.cuts, steps, crisp]);
    const key = cutKey + JSON.stringify(doc.patches);
    if (key === this.baseKey && this.baseCanvas) return;
    if (!sameTurn(this.origTurn, doc.turn)) {
      this.#old.push(orig);
      this.origCanvas = orig = turnImage(orig, [...stepsBack(this.origTurn), ...stepsTo(doc.turn)]);
      this.origTurn = $state.snapshot(doc.turn);
    }
    if (!this.cutCanvas || !this.baseKey.startsWith(cutKey + "[")) {
      if (this.cutCanvas) this.#old.push(this.cutCanvas);
      const seen = steps.length || crisp ? adjusted(orig, steps, crisp, st.px) : orig;
      this.cutCanvas = doc.cuts.length ? cutImage(seen, $state.snapshot(doc.cuts) as Cut[]) : seen;
      if (seen !== orig && seen !== this.cutCanvas) free(seen);
    }
    // One more part on what's there already, as after each Fill: only that is put on.
    const patches = $state.snapshot(doc.patches) as Patch[];
    const last = patches.at(-1);
    const more = !!last && this.baseCanvas && this.baseKey === cutKey + JSON.stringify(patches.slice(0, -1)) && (last.at ?? doc.cuts.length) >= doc.cuts.length;
    const under = more ? this.baseCanvas! : null;
    this.baseKey = key;
    if (this.baseCanvas) this.#old.push(this.baseCanvas);
    if (!last) this.baseCanvas = this.cutCanvas;
    else if (under) this.baseCanvas = applyPatches(under, [last], steps);
    else if (patches.every((p) => (p.at ?? doc.cuts.length) >= doc.cuts.length)) this.baseCanvas = applyPatches(this.cutCanvas, patches, steps);
    else {
      const seen = steps.length || crisp ? adjusted(orig, steps, crisp, st.px) : orig;
      this.baseCanvas = buildUp(seen, $state.snapshot(doc.cuts) as Cut[], patches, steps);
      if (seen !== orig) free(seen);
    }
    st.imgW = this.baseCanvas.width;
    st.imgH = this.baseCanvas.height;
  }

  /** Every annotation's node, in order. `each` gets the document's own annotation with it. */
  /** Makes a node on the picture look like `a`, a new version of its item, without replacing it:
   *  for several being resized. */
  #become(node: Konva.Group | Konva.Shape, a: Ann, label: string, all: Ann[], i: number) {
    // Blurs are stretched while they're pulled; making one again takes too long to do on every move.
    if (a.type === "blur") return void node.setAttrs({ x: a.x, y: a.y, width: a.w, height: a.h });
    const copy = (to: Konva.Node, from: Konva.Node) => {
      const draggable = to.draggable();
      to.setAttrs(from.getAttrs());
      to.draggable(draggable);
      if (to instanceof Konva.Group && from instanceof Konva.Group) to.getChildren().forEach((c, k) => from.getChildren()[k] && copy(c, from.getChildren()[k]));
    };
    const fresh = buildNode(a, label, this.ctxFor(all, i, this.rctx(false)));
    copy(node, fresh);
    fresh.destroy();
  }

  /** The labels of the steps, by id. */
  #labels(): Map<string, string> {
    const out = new Map<string, string>();
    const counts = stepCounts(this.anns(), this.ed.st.doc.patches);
    for (const a of this.anns()) if (a.type === "step") out.set(a.id, stepLabel(a.seq, counts.get(a.id)!));
    return out;
  }

  #annNodes(r: RenderCtx, each: (node: Konva.Group | Konva.Shape, a: Ann) => void, only?: Set<string>) {
    const { st } = this.ed;
    const all = this.anns();
    const editing = st.textEdit?.id;
    const counts = stepCounts(st.doc.anns, st.doc.patches);
    for (const [i, a] of st.doc.anns.entries()) {
      if (only && !only.has(a.id)) continue;
      const label = a.type === "step" ? stepLabel(a.seq, counts.get(a.id)!) : "";
      const node = buildNode(a, label, this.ctxFor(all, i, r));
      if (editing === a.id) {
        if (a.type === "callout") (node as Konva.Group).findOne("Text")?.visible(false);
        else if (a.type === "line") (node as Konva.Shape).setAttr("ann", typedLabel(a, st.textEdit!.value));
        else node.visible(false);
      }
      each(node, a);
    }
  }

  render = () => {
    const { st } = this.ed;
    const annLayer = this.annLayer;
    if (!annLayer || !st.info) return;
    annLayer.release();
    newTurn();
    this.syncBase();
    annLayer.destroyChildren();
    const cropping = st.bare();
    const o = st.outer;
    annLayer.setAttrs(cropping ? NO_CLIP : { clipX: o.x, clipY: o.y, clipWidth: o.w, clipHeight: o.h });
    if (cropping || st.doc.canvas.edge !== "fade" || !st.doc.canvas.tornSides) this.#dropFade();
    annLayer.add(...(this.baseNodes({ exporting: false, cropping }) as (Konva.Group | Konva.Shape)[]));
    this.under = annLayer.children.length;
    this.#annNodes(this.rctx(), (node, a) => {
      this.bindNode(node, a);
      annLayer.add(node);
    });
    // Annotations take clicks with every tool, so a click on one selects it (onStageDown).
    annLayer.listening(true);
    annLayer.batchDraw();
    this.renderUi();
    // Everything on both layers is new now, so nothing is drawn from what these let go of.
    this.#freeOld();
    if (this.cutCanvas) tidy(this.cutCanvas);
    if (this.baseCanvas) tidy(this.baseCanvas);
  };

  /** Removes the editing marks (handles, marquees, previews named "ui"). */
  clearUi() {
    this.uiLayer.find(".ui").forEach((n) => n.destroy());
  }

  // ---- Lining up -------------------------------------------------------------------------------

  /** Draws the guides for what lines up now (none to take them away). */
  guides(guides: Guide[]) {
    if (!guides.length && !this.#guided) return;
    this.#guided = guides.length > 0;
    this.uiLayer.find(".guide").forEach((n) => n.destroy());
    const { zoom } = this.ed.st;
    const past = 8 / zoom;
    for (const { axis, at, from, to, page } of guides) {
      const [a, b] = [from - past, to + past];
      this.uiLayer.add(new Konva.Line({ name: "ui guide", points: axis === "x" ? [at, a, at, b] : [a, at, b, at], stroke: page ? PAGE_GUIDE : "#1E8CFF", strokeWidth: 1 / zoom, listening: false }));
    }
    this.uiLayer.batchDraw();
  }

  /** What there is to snap to: the picture, and every item but these. None with snapping off. */
  linesBut(ids: string[]): Line[] {
    const { px, snap, frame, doc } = this.ed.st;
    if (!snap) return [];
    const away = new Set([...ids, ...doc.cropped]);
    return [...linesOf([frame], true), ...linesOf(this.anns().flatMap((a) => (away.has(a.id) ? [] : [lineBox(a, px)])))];
  }

  /** How near something has to be to snap, in image pixels. */
  get near() {
    return SNAP / this.ed.st.zoom;
  }

  /** What to add to a box being dragged so it lines up. Shows the guides. */
  #snapped(box: Rect, e: MouseEvent | undefined): { dx: number; dy: number } {
    const to = snapMove(box, e && cmd(e) ? [] : this.#lines, this.near);
    this.guides(to.guides);
    return to;
  }

  /** The same for a box being resized, as the transformer has it: on screen, in radians. */
  #snapBox<B extends { x: number; y: number; width: number; height: number; rotation: number }>(b: B): B {
    const { zoom, single } = this.ed.st;
    const anchor = this.tr.getActiveAnchor() ?? "";
    const sx = anchor.includes("left") ? -1 : anchor.includes("right") ? 1 : 0;
    const sy = anchor.includes("top") ? -1 : anchor.includes("bottom") ? 1 : 0;
    const e = this.#pull;
    if ((!sx && !sy) || (e && cmd(e)) || !this.#lines.length || b.width <= 0 || b.height <= 0) {
      this.guides([]);
      return b;
    }
    const o = this.annLayer.getAbsolutePosition();
    const { box, guides } = snapResize(
      { x: (b.x - o.x) / zoom, y: (b.y - o.y) / zoom, w: b.width / zoom, h: b.height / zoom, rotation: b.rotation },
      { sx, sy, ratio: this.tr.keepRatio() || !!e?.shiftKey, centered: !!e?.altKey, round: single?.type === "shape" && single.shape === "ellipse" },
      this.#lines,
      this.near,
    );
    this.guides(guides);
    return { ...b, x: box.x * zoom + o.x, y: box.y * zoom + o.y, width: box.w * zoom, height: box.h * zoom };
  }

  /** What goes along as arrows of a tolerance stack (`ids`) are dragged: the ones attached to them,
   *  and the gap. `show` draws those as they'll be once let go, or as they were without `moved`. */
  trailing(ids: string[]) {
    const all = ($state.snapshot(this.ed.st.doc.anns) as Ann[]).filter((a): a is LineAnn => inStack(a) || isGap(a));
    const from = all.filter((a) => inStack(a) && ids.includes(a.id));
    if (!from.length) return { ids: [] as string[], from, show: (_: Map<string, Ends> | null) => {} };
    const far = new Map(from.map((a) => [a.id, moveAnn(a, 1e4, 1e4) as Ends]));
    const rest = [...attached(all, far).keys(), ...all.filter((a) => !!a.gap || a.joint !== undefined).map((a) => a.id)].filter((id) => !ids.includes(id));
    const show = (moved: Map<string, Ends> | null) => {
      const now = structuredClone(all);
      if (moved) {
        const ends = new Map([...moved, ...attached(all, moved)]);
        for (const a of now) {
          Object.assign(a, ends.get(a.id));
          if (inStack(a)) a.text = signed(a.text, a);
        }
        holdJoints(now);
        holdGap(now);
      }
      for (const a of now) {
        const node = this.annLayer.findOne("#" + a.id);
        if (rest.includes(a.id)) node?.setAttr("ann", a);
        // One that's dragged is moved as it's drawn, and the tip before it isn't.
        else if (node && a.joint) node.setAttr("ann", { ...node.getAttr("ann"), joint: { x: a.joint.x - node.x(), y: a.joint.y - node.y() } });
      }
      this.annLayer.batchDraw();
      // The one that's only offered so far goes along too.
      const offer = this.uiLayer.findOne(".offer");
      const gap = offer && gapOf(now, "", howOf(this.ed.stack.set));
      offer?.visible(!!gap);
      if (gap) offer!.setAttr("ann", { ...gap, dash: "dash", shadow: false });
      this.uiLayer.batchDraw();
    };
    return { ids: rest, from, show };
  }

  /** For dragging an arrow of a tolerance stack to another place in the order. Given the pointer, it
   *  marks the joint where the arrow will go and says the place; null well away from the chain, or
   *  without a pointer. */
  slotting(id: string) {
    const all = ($state.snapshot(this.ed.st.doc.anns) as Ann[]).filter(inStack);
    const own = placeIn(all, id)!.at;
    const flat = levels(all);
    let shown = -1;
    const to = (p: P | null): number | null => {
      const { zoom } = this.ed.st;
      const j = p && beside(all, p) * zoom <= 120 ? jointAt(all, p) : null;
      const at = j && placeAt(own, j);
      const mark = j && at !== own ? j.at : -1;
      if (mark !== shown) {
        shown = mark;
        this.uiLayer.find(".joint").forEach((n) => n.destroy());
        if (mark >= 0) {
          const { tip, start } = j!;
          const past = 20 / zoom;
          const [a, b] = flat ? [Math.min(tip.y, start.y), Math.max(tip.y, start.y)] : [Math.min(tip.x, start.x), Math.max(tip.x, start.x)];
          const points = flat ? [start.x, a - past, start.x, b + past] : [a - past, start.y, b + past, start.y];
          const look = { name: "ui joint", stroke: "#1E8CFF", strokeWidth: 3 / zoom, listening: false };
          this.uiLayer.add(new Konva.Line({ ...look, points, lineCap: "round" }), new Konva.Circle({ ...look, ...start, radius: 5 / zoom, fill: "#FFFFFF" }));
        }
        this.uiLayer.batchDraw();
      }
      return at;
    };
    return { own, to };
  }

  /** Lines on their way to where they are now: how far off each was, and since when. */
  #gliding = new Map<string, P & { since: number }>();
  #glideFrame = 0;
  static #GLIDE = 180;
  static #left = (since: number) => (1 - Math.min(1, (performance.now() - since) / Scene.#GLIDE)) ** 3;

  /** Slides lines to where they are from that far off, on top of what's left of a slide before. */
  glide(from: (P & { id: string })[]) {
    if (still()) {
      for (const { id } of from) this.annLayer.findOne("#" + id)?.position({ x: 0, y: 0 });
      return void this.annLayer.batchDraw();
    }
    for (const { id, x, y } of from) {
      const g = this.#gliding.get(id);
      const left = g ? Scene.#left(g.since) : 0;
      const off = { x: x + (g?.x ?? 0) * left, y: y + (g?.y ?? 0) * left };
      if (off.x || off.y) this.#gliding.set(id, { ...off, since: performance.now() });
    }
    cancelAnimationFrame(this.#glideFrame);
    this.#glideStep();
  }
  #glideStep = () => {
    for (const [id, g] of this.#gliding) {
      const left = Scene.#left(g.since);
      // It may be a new node since the last time.
      this.annLayer.findOne("#" + id)?.position({ x: g.x * left, y: g.y * left });
      if (!left) this.#gliding.delete(id);
    }
    this.annLayer.batchDraw();
    this.#glideFrame = this.#gliding.size ? requestAnimationFrame(this.#glideStep) : 0;
  };
  /** Puts them there at once: one is about to be dragged. */
  landAll() {
    cancelAnimationFrame(this.#glideFrame);
    for (const id of this.#gliding.keys()) this.annLayer.findOne("#" + id)?.position({ x: 0, y: 0 });
    this.#gliding.clear();
  }

  /** A round handle to drag. One that `snaps` lines up with other items, and with
   *  ⇧ keeps to steps of 15° around `about`. `does` is for the pointer. */
  handle(x: number, y: number, color: string, onMove: (p: P, shift: boolean) => void, onEnd: (p: P) => void, { snaps = false, about, only, does = "item" as Does, along = [] }: { snaps?: boolean; /** What else it changes. */ along?: string[]; about?: () => P; /** Always straight up, down or across from there, or just one of those (`levels`). */ only?: { flat: boolean | null }; does?: Does } = {}) {
    const zoom = this.ed.st.zoom;
    const h = new Konva.Circle({
      name: "ui",
      x,
      y,
      radius: 6 / zoom,
      fill: color,
      stroke: "#1E8CFF",
      strokeWidth: 2 / zoom,
      draggable: true,
      hitStrokeWidth: 10 / zoom,
      does,
    });
    h.on("dragmove", (e) => {
      if (about && (only || e.evt?.shiftKey)) {
        const o = about();
        const at = { x: h.x(), y: h.y() };
        const free = cmd(e.evt) || (only && !this.ed.st.snap);
        const to = snapAlong(o, only ? square(o, at, only.flat) : snapAngle(o.x, o.y, at.x, at.y), free ? [] : this.#lines, this.near);
        this.guides(to.guides);
        h.position(to.p);
      } else if (snaps) {
        const by = this.#snapped({ x: h.x(), y: h.y(), w: 0, h: 0 }, e.evt);
        h.position({ x: h.x() + by.dx, y: h.y() + by.dy });
      }
      onMove({ x: h.x(), y: h.y() }, !!e.evt?.shiftKey);
    });
    h.on("dragstart", () => {
      this.openEdges();
      this.hold([...this.ed.st.selectedIds, ...along]);
    });
    h.on("dragend", () => {
      this.letGo();
      onEnd({ x: h.x(), y: h.y() });
    });
    this.uiLayer.add(h);
    return h;
  }

  /** Draws a callout group again in place, as `a`: for a tail or size being dragged, so the
   *  tips stay where they point and the text reflows instead of stretching. */
  #rebuildCallout(g: Konva.Group, a: CalloutAnn) {
    const fresh = buildNode(a, "", this.rctx(false)) as Konva.Group;
    g.destroyChildren();
    fresh.getChildren().slice().forEach((ch) => ch.moveTo(g));
    fresh.destroy();
  }

  /** A thin box around something selected. */
  #ring(b: Rect, opacity: number): Konva.Rect {
    return new Konva.Rect({ name: "ui", x: b.x, y: b.y, width: b.w, height: b.h, stroke: "#1E8CFF", strokeWidth: 1 / this.ed.st.zoom, opacity, listening: false });
  }

  /** The little lock on a locked item's top right corner. */
  #badge(b: Rect): Konva.Group {
    const k = 1 / this.ed.st.zoom;
    const g = new Konva.Group({ name: "ui", x: b.x + b.w, y: b.y, scaleX: k, scaleY: k, listening: false });
    g.add(new Konva.Circle({ radius: 9, fill: "#29292C", stroke: "rgba(255,255,255,0.85)", strokeWidth: 1 }));
    g.add(new Konva.Path({ data: "M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11", x: -5.5, y: -6, scaleX: 0.46, scaleY: 0.46, stroke: "#FFFFFF", strokeWidth: 2.4, lineCap: "round", lineJoin: "round" }));
    return g;
  }

  /** One box around several, which resizes them all: from a corner in proportion, from a side
   *  only the boxes among them (several.ts). */
  #boxAround(ids: string[]) {
    const { st, s } = this.ed;
    const { tr, uiLayer, annLayer } = this;
    const all = this.anns();
    const items = all.flatMap((a, i) => (ids.includes(a.id) ? [{ a, i, box: lineBox(a, st.px) }] : []));
    const from = around(items.map((it) => it.box));
    // Level lines have no height: something to pull all the same.
    from.w ||= 1;
    from.h ||= 1;
    const box = new Konva.Rect({ name: "ui", x: from.x, y: from.y, width: from.w, height: from.h, listening: false });
    uiLayer.add(box);
    const labels = this.#labels();
    let patches: [string, Record<string, unknown>][] = [];
    box.on("transformstart", () => {
      patches = [];
      this.openEdges();
      this.hold(ids);
      uiLayer.find(".ui").forEach((n) => n !== box && n.destroy()); // the boxes around each
    });
    box.on("transform", () => {
      const anchor = tr.getActiveAnchor() ?? "";
      const corner = !/center|middle/.test(anchor);
      const to = { x: box.x(), y: box.y(), w: Math.max(from.w * 0.05, from.w * box.scaleX()), h: Math.max(from.h * 0.05, from.h * box.scaleY()) };
      patches = items.map(({ a, box: b }) => [a.id, resized(a, b, from, to, corner)]);
      for (const [k, { a, i }] of items.entries()) {
        const node = annLayer.findOne("#" + a.id) as Konva.Group | Konva.Shape | undefined;
        if (node) this.#become(node, { ...a, ...patches[k][1] } as Ann, labels.get(a.id) ?? "", all, i);
      }
      annLayer.batchDraw();
    });
    box.on("transformend", () => {
      this.letGo();
      if (patches.length) s.updateEach(patches);
      else this.renderUi();
    });
    tr.setAttrs({
      rotateEnabled: false,
      keepRatio: true,
      enabledAnchors: ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"],
      borderDash: st.grouped ? [] : [5, 4],
      borderStrokeWidth: st.grouped ? 2 : 1.5,
    });
    tr.nodes([box]);
  }

  /** Crop dimming, selection transformer and the drag handles. */
  renderUi = () => {
    const { st, s, text } = this.ed;
    const { uiLayer, tr, annLayer } = this;
    if (!uiLayer || !st.info) return;
    const { zoom, px } = st;
    tr.nodes([]);
    this.clearUi();

    if (st.tool === "words") this.ed.words.draw(uiLayer);

    // Crop preview: what will go is dimmed, inside the same marquee the Select tool uses.
    const c = st.tool === "crop" ? (st.cropDraft ?? st.doc.crop) : null;
    if (c) {
      const dim = { fill: "rgba(0,0,0,0.6)", listening: false, name: "ui" };
      const W = st.imgW;
      const H = st.imgH;
      uiLayer.add(new Konva.Rect({ ...dim, x: 0, y: 0, width: W, height: c.y }));
      uiLayer.add(new Konva.Rect({ ...dim, x: 0, y: c.y + c.h, width: W, height: H - c.y - c.h }));
      uiLayer.add(new Konva.Rect({ ...dim, x: 0, y: c.y, width: c.x, height: c.h }));
      uiLayer.add(new Konva.Rect({ ...dim, x: c.x + c.w, y: c.y, width: W - c.x - c.w, height: c.h }));
      uiLayer.add(this.antsNode(c, "ui", true));
    }

    if ((st.tool === "area" || st.tool === "fill") && st.area) uiLayer.add(this.antsNode(st.area, "ui"));

    // Smart redact matches waiting for review: red when ticked, dashed gray when not.
    if (st.redact.items && st.tool === "blur") {
      for (const f of st.redact.items) {
        const b = redactBox(f);
        uiLayer.add(
          new Konva.Rect({
            x: b.x,
            y: b.y,
            width: b.w,
            height: b.h,
            cornerRadius: 3 / zoom,
            fill: f.on ? "rgba(255,69,58,0.18)" : undefined,
            stroke: f.on ? "#FF453A" : "rgba(255,255,255,0.7)",
            strokeWidth: 1.5 / zoom,
            dash: f.on ? undefined : [4 / zoom, 3 / zoom],
            listening: false,
            name: "ui",
          }),
        );
      }
    }

    if (this.ed.stack.gap && !this.ed.ptr.drawing) uiLayer.add(this.#offer(this.ed.stack.gap));

    // Locked items have a badge, so it's clear why clicks go through them.
    if (st.tool === "select" && !st.textEdit)
      for (const p of st.doc.anns) if (p.locked) uiLayer.add(this.#badge(lineBox(p, px)));

    // Several: a thin box around each (not for a group, which is one thing), and one around them
    // all to pull.
    tr.setAttrs({ borderDash: [], borderStrokeWidth: 1 });
    if (st.many && !st.textEdit) {
      if (!st.grouped) for (const p of st.picked) uiLayer.add(this.#ring(lineBox(p, px), 0.7));
      if (st.loose.length) this.#boxAround(st.loose.map((p) => p.id));
      else if (st.grouped) uiLayer.add(this.#ring(around(st.picked.map((p) => lineBox(p, px))), 1));
    }

    const a = st.single;
    if (a?.locked && !st.textEdit) uiLayer.add(this.#ring(lineBox(a, px), 1));
    else if (a && !st.textEdit) {
      const node = annLayer.findOne("#" + a.id) as Konva.Shape | Konva.Group | undefined;
      const redraw = (live: Ann) => {
        if (inStack(live)) live.text = signed(live.text, live);
        (node as Konva.Node).setAttr("ann", { ...live });
        if (live.type === "line") this.slide(node as Konva.Shape, false);
        annLayer.batchDraw();
      };
      // A gap is where its arrows are: it has no ends to pull.
      if (a.type === "line" && a.gap) uiLayer.add(this.#ring(lineBox(a, px), 1));
      else if (a.type === "line" && node) {
        const live = { ...$state.snapshot(a) } as LineAnn;
        const heart = () => (tight(live) ? lineMid(live) : lineCenter(live));
        const mid = heart();
        const half = lineMid(live);
        const zoomed = 34 / zoom;
        /** Where the turning handle goes: off the line's middle, on its upper side. */
        const besideIt = () => {
          const [dx, dy] = [live.x2 - live.x1, live.y2 - live.y1];
          const m = heart();
          const off = labelReach(live);
          const l = Math.hypot(dx, dy);
          let [u, v] = l ? [((dx < 0 ? -1 : 1) * dy) / l, ((dx < 0 ? 1 : -1) * dx) / l] : [0, -1];
          // Across from a label that's off the line there.
          const o = off ? null : labelOffset(live);
          if (o && o.x * u + o.y * v > 0) [u, v] = [-u, -v];
          // The yellow one is on the middle, or on the edge of a label there, at the other side.
          return { from: { x: m.x + u * off, y: m.y + v * off }, x: m.x + u * (off + zoomed), y: m.y + v * (off + zoomed), curve: { x: m.x - u * off, y: m.y - v * off } };
        };
        const at = besideIt();
        const stalk = new Konva.Line({ name: "ui", points: [at.from.x, at.from.y, at.x, at.y], stroke: "#1E8CFF", strokeWidth: 1 / zoom, listening: false });
        uiLayer.add(stalk);
        const ends: Konva.Circle[] = [];
        const trail = this.trailing([a.id]);
        const turnBy = this.handle(at.x, at.y, "#FFFFFF", (p, shift) => {
          const dir = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;
          let by = dir(p.x - mid.x, p.y - mid.y) - dir(at.x - mid.x, at.y - mid.y);
          // The others in its stack go the same way: it only turns around.
          const step = !a.stack ? 15 : levels(st.doc.anns, a.id) === null ? 90 : 180;
          if (shift || a.stack) {
            // To the line's own angle, in steps of 15°.
            const was = dir(a.x2 - a.x1, a.y2 - a.y1);
            by = Math.round((was + by) / step) * step - was;
          }
          const c = a.cx != null && a.cy != null ? [a.cx, a.cy] : [];
          const [x1, y1, x2, y2, hx, hy, cx = null, cy = null] = spin([a.x1, a.y1, a.x2, a.y2, at.x, at.y, ...c], mid, by);
          Object.assign(live, { x1, y1, x2, y2, cx, cy });
          // A label that was put somewhere goes around with it.
          if (a.lx != null && a.ly != null) [live.lx, live.ly] = spin([a.lx, a.ly], { x: 0, y: 0 }, by);
          turnBy.position({ x: hx, y: hy });
          const k = labelReach(live) / (Math.hypot(hx - mid.x, hy - mid.y) || 1);
          stalk.points([mid.x + (hx - mid.x) * k, mid.y + (hy - mid.y) * k, hx, hy]);
          ends[0].position({ x: x1, y: y1 });
          ends[1].position({ x: x2, y: y2 });
          curve.position(besideIt().curve);
          redraw(live);
          trail.show(new Map([[a.id, live]]));
        }, () => s.update(a.id, { x1: live.x1, y1: live.y1, x2: live.x2, y2: live.y2, cx: live.cx, cy: live.cy, ...(a.lx != null ? { lx: live.lx, ly: live.ly } : {}) }), { does: "turn", along: trail.ids });
        const follow = () => {
          const q = besideIt();
          turnBy.position(q);
          stalk.points([q.from.x, q.from.y, q.x, q.y]);
        };
        const curve = this.handle(at.curve.x, at.curve.y, "#FFD60A", (p) => {
          const c = ctrlThrough(live, { x: p.x + half.x - at.curve.x, y: p.y + half.y - at.curve.y });
          live.cx = c.x;
          live.cy = c.y;
          follow();
          redraw(live);
        }, () => s.update(a.id, { cx: live.cx, cy: live.cy }));
        // A tolerance stack's arrows are straight.
        if (a.stack) curve.setAttrs({ visible: false, listening: false });
        // A double-click on it straightens the line. One on the line's middle picks the line first, so
        // only the second click lands here: that's for the label, as it is while there's no bend.
        let both = false;
        curve.on("click", (e) => {
          if (e.evt.detail === 2) {
            if (both && a.cx != null) s.update(a.id, { cx: null, cy: null });
            else text.start("label", 0, 0, a.id, a.text ?? "");
          }
          both = true;
        });
        // The tip of a stack's arrow just drawn starts the next.
        const taken = a.id === this.ed.stack.fresh && this.ed.stack.drawing;
        for (const end of [1, 2] as const) {
          ends.push(this.handle(end === 1 ? a.x1 : a.x2, end === 1 ? a.y1 : a.y2, "#FFFFFF", (p) => {
            // Keep the curve's shape: move the control point by half the end's movement.
            const k = end === 1 ? { x: live.x1, y: live.y1 } : { x: live.x2, y: live.y2 };
            if (live.cx != null && live.cy != null) {
              live.cx += (p.x - k.x) / 2;
              live.cy += (p.y - k.y) / 2;
            }
            if (end === 1) Object.assign(live, { x1: p.x, y1: p.y });
            else Object.assign(live, { x2: p.x, y2: p.y });
            curve.position(besideIt().curve);
            follow();
            redraw(live);
            trail.show(new Map([[a.id, live]]));
          }, () => s.pull(a.id, { x1: live.x1, y1: live.y1, x2: live.x2, y2: live.y2, cx: live.cx, cy: live.cy }), { snaps: true, along: trail.ids, only: a.stack ? { flat: levels(st.doc.anns, a.id) } : undefined, about: () => (end === 1 ? { x: live.x2, y: live.y2 } : { x: live.x1, y: live.y1 }) }));
        }
        if (taken) ends[1].setAttrs({ visible: false, listening: false });
      } else if (a.type === "magnify" && node) {
        const live = { ...$state.snapshot(a) } as MagnifyAnn;
        const edge = this.handle(a.sx + a.sr, a.sy, "#FFD60A", (p) => {
          live.sr = Math.max(6 * px, Math.hypot(p.x - live.sx, p.y - live.sy));
          redraw(live);
        }, () => s.update(a.id, { sr: live.sr }), { does: "resize" });
        this.handle(a.sx, a.sy, "#FFFFFF", (p) => {
          live.sx = p.x;
          live.sy = p.y;
          edge.position({ x: p.x + live.sr, y: p.y });
          redraw(live);
        }, () => s.update(a.id, { sx: live.sx, sy: live.sy }));
      } else if (node && a.type === "pen") {
        // A stroke only turns. A highlighter's stays level, on the words it marks.
        if (!a.highlight) {
          tr.setAttrs({ rotateEnabled: true, enabledAnchors: [], keepRatio: true, rotateAnchorOffset: 22 });
          tr.nodes([node]);
        }
      } else if (node) {
        if (a.type === "callout") {
          if (a.tail !== "none") a.tails.forEach((t, i) =>
            this.handle(t.x, t.y, "#FFD60A", (p) => {
              // Redraw this callout with the tail where the handle is.
              const tails = a.tails.map((x, j) => (j === i ? p : x));
              this.#rebuildCallout(node as Konva.Group, { ...$state.snapshot(a), tails } as CalloutAnn);
              annLayer.batchDraw();
            }, (p) => s.update(a.id, { tails: a.tails.map((x, j) => (j === i ? p : x)) })),
          );
        }
        const corners = ["top-left", "top-right", "bottom-left", "bottom-right"];
        const all = [...corners, "top-center", "bottom-center", "middle-left", "middle-right"];
        const ratio = a.type === "picture" || a.type === "text" || a.type === "stamp" || a.type === "step";
        tr.setAttrs({ rotateEnabled: a.type === "shape" || hasAngle(a), enabledAnchors: a.type === "text" ? [...corners, "middle-left", "middle-right"] : ratio ? corners : all, keepRatio: ratio, rotateAnchorOffset: 22 });
        tr.nodes([node]);
      }
    }
    tr.moveToTop();
    if (st.tool === "cut") this.ed.cutTool.mark();
    uiLayer.batchDraw();
    this.ed.cursor.update();
  };

  /** A tolerance stack's gap as it's dragged from `at`: only away from its arrows and back, still as
   *  long as what it measures. Dashes go from it to the first arrow's start and the last one's tip. */
  #slid(a: LineAnn, at: P, e: MouseEvent | undefined): LineAnn {
    const p = this.ed.ptr.pointer();
    const { flat } = a.gap!;
    const [x, y] = flat ? [0, p.y - at.y] : [p.x - at.x, 0];
    const lines = this.ed.st.snap && !(e && cmd(e)) ? this.#lines.filter((l) => l.axis === (flat ? "y" : "x")) : [];
    const { dx, dy, guides } = snapMove({ x: a.x1 + x, y: a.y1 + y, w: 0, h: 0 }, lines, this.near);
    this.guides(guides);
    return { ...a, ...moveAnn(a, x + dx, y + dy) } as LineAnn;
  }

  /** Where a line's label is from its middle, if that's what was pressed at `at`. */
  #onLabel(a: LineAnn, at: P): P | null {
    const b = labelBox(a);
    return b && at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h ? labelOffset(a) : null;
  }

  /** Where the label is as it's dragged from `at`, where it was `was` from the middle. It catches on
   *  the line and beside it. */
  #pulled(a: LineAnn, was: P, at: P, e: MouseEvent | undefined): P {
    // By the pointer: Konva may tell of a move without having moved the node again.
    const p = this.ed.ptr.pointer();
    const o = { x: was.x + p.x - at.x, y: was.y + p.y - at.y };
    const l = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
    const free = !this.ed.st.snap || (e && cmd(e));
    return caught(o, { x: (a.x2 - a.x1) / l, y: (a.y2 - a.y1) / l }, free ? 0 : this.near, labelBox(a)!.h / 2);
  }

  /** The gap, faint until it's kept: a click or a drag does that. Near the last arrow's tip it lets
   *  clicks through, for the next arrow. */
  #offer(gap: LineAnn): Konva.Shape {
    const n = buildNode({ ...gap, dash: "dash", shadow: false }, "", this.ctxFor([...this.anns(), gap], this.anns().length, this.rctx(false))) as Konva.Shape;
    const faint = 0.7;
    n.setAttrs({ id: "", name: "ui offer", opacity: faint, draggable: true });
    n.hitFunc((ctx, shape) => {
      const a = shape.getAttr("ann") as LineAnn;
      const [end, half] = [14 / this.ed.st.zoom, 8 / this.ed.st.zoom];
      const [x, y, w, h] = [Math.min(a.x1, a.x2), Math.min(a.y1, a.y2), Math.abs(a.x2 - a.x1), Math.abs(a.y2 - a.y1)];
      const b = labelBox(a);
      ctx.beginPath();
      if (b) ctx.rect(b.x, b.y, b.w, b.h);
      if (Math.max(w, h) > end * 2) ctx.rect(x + (w ? end : -half), y + (h ? end : -half), w ? w - end * 2 : half * 2, h ? h - end * 2 : half * 2);
      ctx.fillShape(shape);
    });
    n.fill("#000"); // for the clicks: what's drawn has its own colors
    const to = (opacity: number) => (n.opacity(opacity), this.uiLayer.batchDraw());
    n.on("mouseenter", () => to(0.9));
    n.on("mouseleave", () => to(faint));
    n.on("click", () => this.ed.stack.keep());
    let at: P = { x: 0, y: 0 };
    let now = gap;
    /** The label, when that's what is dragged. */
    let label: P | null = null;
    n.on("mousedown", () => {
      at = this.ed.ptr.pointer();
      label = this.#onLabel(gap, at);
    });
    n.on("dragstart", () => {
      this.openEdges();
      this.#lines = this.linesBut([]);
    });
    n.on("dragmove", (e) => {
      if (label) {
        const { x, y } = this.#pulled(gap, label, at, e.evt);
        now = { ...gap, ...(x || y ? { lx: x, ly: y } : { lx: null, ly: null }) };
      } else now = this.#slid(gap, at, e.evt);
      n.position({ x: 0, y: 0 });
      n.setAttr("ann", { ...now, dash: "dash", shadow: false });
    });
    n.on("dragend", () => {
      this.guides([]);
      this.ed.stack.keep(now);
    });
    return n;
  }

  /** Lets something be seen past the page's edge while it's dragged; letting go redraws the
   *  page at its new size. Not when a crop is hiding things out there. */
  openEdges = () => {
    if (!this.ed.st.doc.cropped.length) this.annLayer.setAttrs(NO_CLIP);
  };

  /** Only these annotations change until `letGo`, so the others are drawn from stills, and are
   *  there to snap to. */
  hold(ids: string[]) {
    const { px, doc } = this.ed.st;
    this.#lines = this.linesBut(ids);
    // Spotlights share a background, so moving one changes what they all draw.
    if (doc.anns.some((a) => a.type === "spotlight" && ids.includes(a.id))) ids = [...new Set([...ids, ...doc.anns.filter((a) => a.type === "spotlight").map((a) => a.id)])];
    this.#pull = null;
    const anns = new Map(this.anns().map((a) => [a.id, a]));
    const boxes = new Map<string, Rect | null>();
    this.annLayer.hold(
      ids.flatMap((id) => (this.annLayer.findOne("#" + id) as Konva.Group | Konva.Shape | undefined) ?? []),
      (n) => {
        const id = n.id();
        let b = boxes.get(id);
        if (b === undefined) boxes.set(id, (b = roomOf(anns.get(id), px)));
        return b;
      },
    );
  }

  letGo() {
    this.annLayer.release();
    this.annLayer.batchDraw();
    this.#lines = [];
    this.#label = null;
    this.guides([]);
  }

  /** The label of the line being drawn or pulled: which of two ways it is (`on`), and since when. */
  #label: { node: Konva.Shape; drawn: boolean; on: boolean; at: number; frame: number } | null = null;
  static #still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** How long a label takes to come in on its line, and to slide off it or back. */
  static #POP = 260;
  static #SLIDE = 160;

  /** How far along it is, from 0 to 1. Coming in goes evenly: how it looks is up to `labelLook`. */
  #along() {
    const s = this.#label;
    if (!s) return 0;
    const k = Scene.#still() ? 1 : Math.min(1, (performance.now() - s.at) / (s.drawn ? Scene.#POP : Scene.#SLIDE));
    const v = s.drawn ? k : 1 - (1 - k) ** 2;
    return s.on ? v : 1 - v;
  }

  /** Moves the label of a line as it's pulled, or drawn (`drawn`), and gets too short for it or
   *  long enough. Pulled, the label slides off the line and back. Drawn, there's no label until it
   *  fits, then it comes in on the line; `settle` does the rest. `node` may be a new one each time. */
  slide(node: Konva.Shape, drawn: boolean) {
    const TIME = drawn ? Scene.#POP : Scene.#SLIDE;
    // Its arrows went outside: the label is with them at once.
    if (!drawn && tight(node.getAttr("ann"))) {
      if (this.#label) cancelAnimationFrame(this.#label.frame);
      this.#label = null;
      return;
    }
    const aside = labelAside(node.getAttr("ann"));
    const on = drawn ? !aside : aside;
    const now = performance.now();
    // A new line starts without one.
    const s = (this.#label ??= { node, drawn, on: drawn ? false : on, at: -1e9, frame: 0 });
    s.node = node;
    if (s.on !== on) {
      // Turning back halfway carries on from there.
      s.at = now - Math.max(0, TIME - (now - s.at));
      s.on = on;
    }
    const step = () => {
      s.frame = 0;
      if (this.#label !== s) return;
      const v = this.#along();
      const { side: _, pop: __, ...ann } = s.node.getAttr("ann");
      s.node.setAttr("ann", drawn ? { ...ann, side: 0, pop: v } : v > 0 && v < 1 ? { ...ann, side: v } : ann);
      s.node.getLayer()?.batchDraw();
      if (performance.now() - s.at < TIME) s.frame = requestAnimationFrame(step);
    };
    cancelAnimationFrame(s.frame);
    step();
  }

  /** The line that was being drawn is done. Says how much of its label showed. */
  slid(): number {
    const v = this.#along();
    this.#label = null;
    return v;
  }

  /** A line was just drawn: one too short for its label gets it now, coming out from the line on its
   *  leader. One that was long enough finishes bringing it in, from `shown`. */
  settle(id: string, shown: number) {
    const a = this.ed.st.doc.anns.find((x) => x.id === id);
    if (a?.type !== "line" || Scene.#still()) return;
    const aside = labelAside(a);
    if (!aside && shown >= 1) return;
    const TIME = aside ? 240 : Scene.#POP * (1 - shown);
    const from = shown;
    const start = performance.now();
    const step = () => {
      const node = this.annLayer.findOne("#" + id) as Konva.Shape | undefined;
      if (!node) return;
      const k = Math.min(1, (performance.now() - start) / TIME);
      const v = aside ? 1 - (1 - k) ** 3 : from + (1 - from) * k;
      const { side: _, pop: __, ...ann } = node.getAttr("ann");
      node.setAttr("ann", k < 1 ? { ...ann, ...(aside ? { side: v } : {}), pop: v } : ann);
      this.annLayer.batchDraw();
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }

  /** A step or stamp was just placed: a dot swells into it, in the middle of where it goes. */
  pop(id: string) {
    if (Scene.#still()) return;
    const TIME = 180;
    const start = performance.now();
    let node: Konva.Group | undefined;
    let dot: Konva.Circle | null = null;
    let parts: { n: Konva.Node; x: number; y: number; k: number; o: number }[] = [];
    const out = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
    const step = () => {
      const now = this.annLayer.findOne("#" + id) as Konva.Group | undefined;
      if (!now) return void this.tr.visible(true);
      if (now !== node) {
        // The first time, or everything was drawn again since.
        node = now;
        parts = now.getChildren().map((n) => ({ n, x: n.x(), y: n.y(), k: n.scaleX(), o: n.opacity() }));
        dot = this.#dotOf(now);
        if (dot) now.add(dot);
      }
      const t = Math.min(1, (performance.now() - start) / TIME);
      const swell = out((t - 0.3) / 0.7);
      const size = t < 1 ? 0.2 + 0.8 * swell : 1;
      for (const { n, x, y, k, o } of parts) {
        n.setAttrs({ x: x * size, y: y * size, scaleX: k * size, scaleY: k * size });
        // A step's number comes last, and a stamp once there's a dot for it to come out of.
        n.opacity(t >= 1 ? o : n instanceof Konva.Text && parts.length === 2 && parts[0].n !== n ? o * Math.max(0, (t - 0.55) / 0.45) : t < 0.3 && dot ? 0 : o);
      }
      if (t < 1) dot?.scale({ x: out(t / 0.4), y: out(t / 0.4) }).opacity(1 - swell);
      else dot?.destroy();
      // Its handles wait for it: around the dot, they'd be under the pointer.
      if (t === 1 || this.ed.st.selectedId === id) this.tr.visible(t === 1);
      if (t === 1) this.tr.forceUpdate();
      this.annLayer.batchDraw();
      this.uiLayer.batchDraw();
      if (t < 1) requestAnimationFrame(step);
    };
    step();
  }

  /** The dot a step or stamp starts as, in its color. None for one that's a picture or an emoji. */
  #dotOf(g: Konva.Group): Konva.Circle | null {
    const box = g.getClientRect({ skipTransform: true, skipShadow: true });
    const fills = (g.find("Shape") as Konva.Shape[]).filter((n) => !(n instanceof Konva.Text) && !(n instanceof Konva.Image)).map((n) => n.fill());
    const fill = fills.find((f) => typeof f === "string" && (parseColor(f)?.a ?? 0) > 0.5);
    return fill ? new Konva.Circle({ radius: Math.min(box.width, box.height) * 0.17, fill, listening: false }) : null;
  }

  /** The magnifier or spotlight being drawn, and how much of it is there. */
  #new: { node: Konva.Shape; on: boolean; by: number; then: number; frame: number } | null = null;
  static #COME = 280;
  static #there = (by: number) => 1 - (1 - by) ** 3;

  /** Brings in what's being drawn while `on`, and takes it back while not: a magnifier's view slides
   *  out of its source, and a spotlight dims the picture. `node` may be a new one each time. */
  come(node: Konva.Shape, on: boolean) {
    const now = performance.now();
    const b = (this.#new ??= { node, on, by: 0, then: now, frame: 0 });
    // Nothing was moving while it was all there, or not there at all.
    if (b.by === 0 || b.by === 1) b.then = now;
    Object.assign(b, { node, on });
    const step = () => {
      b.frame = 0;
      if (this.#new !== b) return;
      const t = performance.now();
      const by = Scene.#still() ? 1 : (t - b.then) / Scene.#COME;
      b.then = t;
      b.by = Math.max(0, Math.min(1, b.by + (b.on ? by : -by)));
      b.node.setAttr("there", Scene.#there(b.by));
      b.node.getLayer()?.batchDraw();
      if (b.on ? b.by < 1 : b.by > 0) b.frame = requestAnimationFrame(step);
    };
    cancelAnimationFrame(b.frame);
    step();
  }

  /** What was being drawn is done. Says how much of it was there. */
  came(): number {
    const by = this.#new?.by ?? 1;
    if (this.#new) cancelAnimationFrame(this.#new.frame);
    this.#new = null;
    return by;
  }

  /** Brings in the rest of a magnifier or spotlight that was just drawn, `by` of which is there. */
  arrive(id: string, by: number) {
    if (by >= 1 || Scene.#still()) return;
    const start = performance.now();
    const step = () => {
      const node = this.annLayer.findOne("#" + id) as Konva.Shape | undefined;
      if (!node) return;
      const t = Math.min(1, by + (performance.now() - start) / Scene.#COME);
      node.setAttr("there", t < 1 ? Scene.#there(t) : undefined);
      this.annLayer.batchDraw();
      if (t < 1) requestAnimationFrame(step);
    };
    step();
  }

  /** The callout being pulled out of what it points at, and how much of it is there. */
  #bud: { g: Konva.Group; a: CalloutAnn; at: P; dot: number; on: boolean; by: number; then: number; frame: number } | null = null;
  static #BUD = 240;

  /** Draws the callout being drawn, `a`, with its middle at `at`: a tail with a dot on its end, that
   *  swells into the callout once there's room for it, and back. `g` may be a new one each time. */
  bud(g: Konva.Group, a: CalloutAnn, at: P) {
    const px = this.ed.st.px;
    const now = performance.now();
    const b = (this.#bud ??= { g, a, at, dot: 0, on: false, by: 0, then: now, frame: 0 });
    const tip = a.tail === "none" ? null : a.tails[0];
    Object.assign(b, { g, a, at, on: roomy({ ...a, x: at.x - a.w / 2, y: at.y - a.h / 2 }, px), dot: tip ? Math.min(1, Math.hypot(at.x - tip.x, at.y - tip.y) / (20 * px)) : 1 });
    const step = () => {
      b.frame = 0;
      if (this.#bud !== b) return;
      const t = performance.now();
      const by = Scene.#still() ? 1 : (t - b.then) / Scene.#BUD;
      b.then = t;
      b.by = Math.max(0, Math.min(1, b.by + (b.on ? by : -by)));
      this.#drawBud(b.g, budding(b.a, b.by, b.at, b.dot));
      if (b.on ? b.by < 1 : b.by > 0) b.frame = requestAnimationFrame(step);
    };
    cancelAnimationFrame(b.frame);
    // Nothing was moving while it was all there, or not there at all.
    if (b.by === 0 || b.by === 1) b.then = now;
    step();
  }

  /** The callout that was being drawn is done. Says how much of it was there. */
  budded(): number {
    const by = this.#bud?.by ?? 0;
    if (this.#bud) cancelAnimationFrame(this.#bud.frame);
    this.#bud = null;
    return by;
  }

  /** Brings in the rest of a new callout, `by` of which is there. One that was only clicked comes out
   *  of the spot it points at (`from`). Then calls `done`. */
  bloom(g: Konva.Group, a: CalloutAnn, by: number, from: P | null, done: () => void) {
    if (Scene.#still() || by >= 1) return done();
    const at = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const start = performance.now();
    const time = Scene.#BUD * (1 - by) + (from ? 60 : 0);
    const step = () => {
      if (!g.getLayer()) return done();
      const t = Math.min(1, (performance.now() - start) / time);
      const k = from ? 1 - (1 - Math.min(1, t / 0.7)) ** 3 : 1;
      const o = from ?? at;
      this.#drawBud(g, t < 1 ? budding(a, by + (1 - by) * (from ? Math.max(0, (t - 0.2) / 0.8) : t), { x: o.x + (at.x - o.x) * k, y: o.y + (at.y - o.y) * k }, from ? Math.min(1, t * 5) : 1) : a);
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    step();
  }

  #drawBud(g: Konva.Group, a: CalloutAnn) {
    this.#rebuildCallout(g, a);
    g.position({ x: a.x, y: a.y });
    g.getLayer()?.batchDraw();
  }

  bindNode(node: Konva.Node, a: Ann) {
    const { st, s, text } = this.ed;
    if (a.locked) return void node.listening(false); // clicks go through it
    node.on("transformstart", () => this.hold([a.id]));
    node.on("dragend transformend", () => this.letGo());
    node.on("dragstart transformstart", this.openEdges);
    /** Pressed with ⇧ or ⌘ while selected: a click takes it out, a drag doesn't. */
    let again = false;
    /** Where it was pressed. */
    let at: P = { x: 0, y: 0 };
    /** Pressed with ⌘ to go with the ones selected before. */
    let added = false;
    node.on("mousedown", (e) => {
      this.landAll();
      added = false;
      at = this.ed.ptr.pointer();
      if (st.tool !== "select") return;
      e.cancelBubble = true;
      again = adds(e.evt) && st.selectedIds.includes(a.id);
      if (again) return;
      // ⇧ or ⌘ adds to the selection. One of several stays with the others, to drag them all.
      if (adds(e.evt)) {
        added = !e.evt.shiftKey && !a.group;
        st.togglePicked(a.id);
      } else if (!st.selectedIds.includes(a.id)) st.selectedIds = st.reach(a.id);
      else return;
      this.renderUi();
    });
    /** Whether a click is for the item: with Move, or picked up with another tool (pointer.ts). */
    const mine = () => st.tool === "select" || this.ed.ptr.held === a.id;
    // Clicked, not dragged: just this one.
    node.on("click", (e) => {
      if (!mine()) return;
      if (again) st.togglePicked(a.id);
      else if (!st.many || adds(e.evt)) return;
      else st.selectedIds = st.reach(a.id);
      this.renderUi();
    });
    // The second click reaches inside a group; on the item itself, it edits its words.
    node.on("dblclick", () => {
      if (!mine()) return;
      if (a.group && st.single?.id !== a.id) {
        st.selectedId = a.id;
        this.renderUi();
      } else if (a.type === "text" || a.type === "callout") text.start(a.type, a.x, a.y, a.id, a.text);
      else if (a.type === "line") text.start("label", 0, 0, a.id, a.text ?? "");
    });
    /** The rest of the selection, which follows along. */
    let others: { n: Konva.Node; x: number; y: number }[] = [];
    let from = { x: 0, y: 0 };
    /** The box around everything being dragged, where it started. */
    let box: Rect = { x: 0, y: 0, w: 0, h: 0 };
    /** A line's label, when that's what is dragged: where it was from the line's middle, and is now. */
    let label: { from: P; now: P } | null = null;
    /** A stack's gap on its own, which is dragged in its own way: where it is now. */
    let gap: LineAnn | null = null;
    /** A stack's arrows take the attached ones along, unless ⌘ is down. */
    let trail: ReturnType<Scene["trailing"]> | null = null;
    let alone = false;
    /** With ⌘ it goes to another place in the stack: the one it would get now. */
    let slot: ReturnType<Scene["slotting"]> | null = null;
    let place: number | null = null;
    node.on("dragstart", () => {
      // ⌘ on a stack's arrow is for moving that one, once it's dragged.
      if (added && inStack(a)) st.selectedIds = [a.id];
      if (!st.selectedIds.includes(a.id)) st.selectedIds = st.reach(a.id);
      from = node.position();
      others = st.loose.flatMap((p) => {
        const n = p.id === a.id ? undefined : (this.annLayer.findOne("#" + p.id) as Konva.Node | undefined);
        return n ? [{ n, x: n.x(), y: n.y() }] : [];
      });
      box = around(st.loose.map((p) => lineBox(p, st.px)));
      const o = a.type === "line" && !st.many ? this.#onLabel(a, at) : null;
      label = o && { from: o, now: o };
      gap = a.type === "line" && a.gap && !st.many && !label ? ($state.snapshot(a) as LineAnn) : null;
      trail = label || gap ? null : this.trailing(st.loose.map((p) => p.id));
      alone = false;
      place = null;
      slot = trail && inStack(a) && !st.many ? this.slotting(a.id) : null;
      this.tr.nodes([]);
      this.clearUi();
      this.hold([a.id, ...others.map((o) => o.n.id()), ...(trail?.ids ?? [])]);
    });
    node.on("dragmove", (e) => {
      if (gap) {
        gap = this.#slid($state.snapshot(a) as LineAnn, at, e.evt);
        node.position(from);
        node.setAttr("ann", gap);
        return;
      }
      if (label && a.type === "line") {
        label.now = this.#pulled(a, label.from, at, e.evt);
        // The line stays where it is.
        node.position(from);
        node.setAttr("ann", { ...$state.snapshot(a), lx: label.now.x, ly: label.now.y });
        return;
      }
      const by = this.#snapped({ ...box, x: box.x + node.x() - from.x, y: box.y + node.y() - from.y }, e.evt);
      if (by.dx || by.dy) node.position({ x: node.x() + by.dx, y: node.y() + by.dy });
      for (const o of others) o.n.position({ x: o.x + node.x() - from.x, y: o.y + node.y() - from.y });
      alone = !!e.evt && cmd(e.evt);
      place = slot?.to(alone ? this.ed.ptr.pointer() : null) ?? null;
      trail?.show(alone ? null : new Map(trail.from.map((t) => [t.id, moveAnn(t, node.x() - from.x, node.y() - from.y) as Ends])));
    });
    node.on("dragend", () => {
      if (gap && a.type === "line") {
        const { x1, y1 } = gap;
        gap = null;
        return s.move([a.id], x1 - a.x1, y1 - a.y1);
      }
      if (label) {
        const { x, y } = label.now;
        label = null;
        // Dropped on the line: it finds its own place again.
        return s.update(a.id, x || y ? { lx: x, ly: y } : { lx: null, ly: null });
      }
      let dx: number;
      let dy: number;
      if (a.type === "line" || a.type === "pen" || (a.type === "shape" && a.shape === "polygon")) {
        dx = node.x();
        dy = node.y();
      } else if (a.type === "shape" && a.shape === "ellipse") {
        dx = node.x() - (a.x + a.w / 2);
        dy = node.y() - (a.y + a.h / 2);
      } else {
        dx = node.x() - a.x;
        dy = node.y() - a.y;
      }
      if (place !== null && place !== slot!.own) return this.ed.stack.put(a.id, place, { x: dx, y: dy });
      if (place !== null) {
        // Not at another joint: back to where it was.
        node.position(from);
        this.glide([{ id: a.id, x: dx, y: dy }]);
        trail?.show(null);
        return this.renderUi();
      }
      s.move(st.many ? st.picked.map((p) => p.id) : [a.id], dx, dy, alone);
    });
    // A callout is redrawn at its new size on every step of a resize instead of being
    // scaled, so its tail tips stay where they point and the text reflows, not stretches.
    let callSize: { w: number; h: number } | null = null;
    if (a.type === "callout") {
      node.on("transformstart", () => (callSize = { w: a.w, h: a.h }));
      node.on("transform", () => {
        if (!callSize) return;
        const min = 12 * st.px;
        callSize = { w: Math.max(min, callSize.w * Math.abs(node.scaleX())), h: Math.max(min, callSize.h * Math.abs(node.scaleY())) };
        node.scale({ x: 1, y: 1 });
        this.#rebuildCallout(node as Konva.Group, { ...$state.snapshot(a), x: node.x(), y: node.y(), rotation: node.rotation(), ...callSize } as CalloutAnn);
      });
    }
    // A side of a text sets the width its words wrap at, and they wrap as it's pulled.
    let wrap: number | null = null;
    if (a.type === "text") {
      node.on("transformstart", () => (wrap = null));
      node.on("transform", () => {
        if (!this.tr.getActiveAnchor()?.startsWith("middle")) return;
        const words = (node as Konva.Label).getText();
        const room = textPad(a) * 2;
        wrap = Math.max(a.size, words.width() * Math.abs(node.scaleX()) - room);
        node.scale({ x: 1, y: 1 });
        words.setAttrs({ width: wrap + room, wrap: "word" });
      });
    }
    node.on("transformend", () => {
      const sx = Math.abs(node.scaleX());
      const sy = Math.abs(node.scaleY());
      const rotation = angle(node.rotation());
      /** Points where the node's turn and size put them. */
      const drawn = (a: PenAnn | Extract<Ann, { type: "shape" }>) => {
        const m = node.getTransform();
        const pts: number[] = [];
        for (let i = 0; i < a.points.length; i += 2) {
          const p = m.point({ x: a.points[i], y: a.points[i + 1] });
          pts.push(p.x, p.y);
        }
        return pts;
      };
      switch (a.type) {
        case "pen":
          s.update(a.id, { points: drawn(a) });
          break;
        case "shape":
          if (a.shape === "polygon") s.update(a.id, { points: drawn(a) });
          else if (a.shape === "ellipse") {
            const e = node as Konva.Ellipse;
            const w = e.radiusX() * 2 * sx;
            const h = e.radiusY() * 2 * sy;
            s.update(a.id, { x: e.x() - w / 2, y: e.y() - h / 2, w, h, rotation });
          } else s.update(a.id, { x: node.x(), y: node.y(), w: a.w * sx, h: a.h * sy, rotation });
          break;
        case "text":
          if (wrap != null) s.update(a.id, { x: node.x(), y: node.y(), wrap });
          else s.update(a.id, { x: node.x(), y: node.y(), size: a.size * sy, rotation, ...(a.wrap ? { wrap: a.wrap * sy } : {}) });
          break;
        case "stamp":
        case "step":
          s.update(a.id, { x: node.x(), y: node.y(), size: a.size * sy, rotation });
          break;
        case "callout": {
          const size = callSize ?? { w: a.w * sx, h: a.h * sy };
          callSize = null;
          s.update(a.id, { x: node.x(), y: node.y(), ...size, rotation });
          break;
        }
        case "blur":
        case "highlight":
        case "spotlight":
          s.update(a.id, { x: node.x(), y: node.y(), w: a.w * sx, h: a.h * sy });
          break;
        case "piece":
        case "picture":
          s.update(a.id, { x: node.x(), y: node.y(), w: a.w * sx, h: a.h * sy, rotation });
          break;
      }
    });
  }

  // ---- Marching ants ---------------------------------------------------------------------------

  /** How far the dashes of a selection have moved, in screen pixels: kept here so they carry on
   *  when the outline is drawn anew, as it is all through a drag. */
  #marched = 0;
  #marching: Konva.Shape[] = [];
  #march = 0;
  #marchedAt = 0;

  /** Moves this outline's dashes along it for as long as it's on the picture and the window is in
   *  front. */
  march(n: Konva.Shape) {
    n.dashOffset(-this.#marched / this.ed.st.zoom);
    if (still()) return;
    this.#marching = [...this.#marching.filter((o) => o.getLayer()), n];
    this.#march ||= requestAnimationFrame(this.#step);
  }
  #step = (now: number) => {
    this.#marching = this.#marching.filter((o) => o.getLayer());
    const go = this.#marching.length && !still() && document.hasFocus();
    this.#march = go ? requestAnimationFrame(this.#step) : 0;
    if (!go) {
      this.#marchedAt = 0;
      if (this.#marching.length) window.addEventListener("focus", this.#goOn, { once: true });
      return;
    }
    // 30 times a second is smooth at this pace. One with a great many corners goes in fewer steps.
    const many = this.#marching.some((o) => o.getAttr("corners") > 20000);
    const since = now - this.#marchedAt;
    if (this.#marchedAt && since < (many ? 95 : 30)) return;
    if (this.#marchedAt) this.#marched = (this.#marched + (Math.min(100, since) / 1000) * ANTS_SPEED) % (2 * ANT);
    this.#marchedAt = now;
    for (const o of this.#marching) o.dashOffset(-this.#marched / this.ed.st.zoom);
    this.uiLayer.batchDraw();
  };
  #goOn = () => {
    this.#march ||= requestAnimationFrame(this.#step);
  };

  /** A selection's outline: black under white dashes, so it shows on light and dark images. The
   *  dashes move along it, but not around what a crop keeps (`rest`). */
  antsNode(r: Sel, name: string, rest = false): Konva.Group {
    const zoom = this.ed.st.zoom;
    const g = new Konva.Group({ x: r.x, y: r.y, listening: false, name });
    const spots = isSpots(r.mask) ? this.#edges(r.mask) : null;
    const outline = (stroke: string, dash?: number[]) =>
      new Konva.Shape({
        sceneFunc: (ctx, shape) => {
          if (spots) {
            // At once: there can be a great many corners.
            const c = ctx._context;
            Object.assign(c, { strokeStyle: stroke, lineWidth: 1.25 / zoom, lineJoin: "round" });
            c.setLineDash(dash ?? []);
            c.lineDashOffset = shape.dashOffset();
            return c.stroke(spots);
          }
          ctx.beginPath();
          traceMask(ctx as unknown as CanvasRenderingContext2D, r.mask, 0, 0, r.w, r.h);
          ctx.strokeShape(shape);
        },
        stroke,
        dash,
        strokeWidth: 1.25 / zoom,
        lineJoin: "round",
        listening: false,
      });
    const ants = outline("#FFFFFF", [ANT / zoom, ANT / zoom]);
    g.add(outline("#000000"), ants);
    if (isSpots(r.mask)) ants.setAttr("corners", r.mask.loops.reduce((n, l) => n + l.length / 2, 0));
    if (!rest) this.march(ants);
    return g;
  }

  /** The outlines of a selection made of pixels, without specks too small to see here when there
   *  are many. */
  #edges({ loops }: Spots): Path2D {
    const path = new Path2D();
    const least = loops.length > 200 ? 5 / this.ed.st.zoom : 0;
    for (const l of loops) {
      let [x0, x1, y0, y1] = [l[0], l[0], l[1], l[1]];
      for (let i = 2; i < l.length; i += 2) [x0, x1, y0, y1] = [Math.min(x0, l[i]), Math.max(x1, l[i]), Math.min(y0, l[i + 1]), Math.max(y1, l[i + 1])];
      if (Math.max(x1 - x0, y1 - y0) < least) continue;
      path.moveTo(l[0], l[1]);
      for (let i = 2; i < l.length; i += 2) path.lineTo(l[i], l[i + 1]);
      path.closePath();
    }
    return path;
  }

  // ---- The finished image ----------------------------------------------------------------------

  /** The finished image (annotations, crop and canvas effects) at `k` pixels per image pixel.
   *  Drawn on a stage of its own, so what's on screen isn't touched (and needn't be drawn
   *  again afterwards). `free` it after use. */
  renderOut(k: number): HTMLCanvasElement {
    const { st } = this.ed;
    this.syncBase(false);
    const o = st.outer;
    // Whole pixels each way, so the picture fills its edge ones.
    const { w, h } = outSize(o, { scale: k, stretch: st.doc.canvas.stretch });
    const kx = w / o.w;
    const flat = h / o.h / kx;
    const stage = new Konva.Stage({ container: document.createElement("div"), width: 1, height: 1 });
    try {
      const layer = new Konva.Layer({ clipX: o.x, clipY: o.y, clipWidth: o.w, clipHeight: o.h, scaleY: flat, listening: false });
      stage.add(layer);
      layer.add(...(this.baseNodes({ exporting: true, cropping: false }) as (Konva.Group | Konva.Shape)[]));
      this.#annNodes(this.rctx(false), (node) => layer.add(node));
      return layer.toCanvas({ x: o.x, y: o.y * flat, width: (w + 0.5) / kx, height: (h + 0.5) / kx, pixelRatio: kx }); // the half: a canvas drops fractions
    } finally {
      stage.destroy();
    }
  }

  /** The image alone, pixel for pixel, with these items on it: what flattening them makes. */
  onImage(ids: Set<string>): ImageData {
    this.syncBase(false);
    const base = this.baseCanvas!;
    const { width, height } = base;
    const stage = new Konva.Stage({ container: document.createElement("div"), width: 1, height: 1 });
    try {
      const layer = new Konva.Layer({ listening: false });
      stage.add(layer);
      layer.add(new Konva.Image({ image: base, x: 0, y: 0, width, height }));
      if (ids.size) this.#annNodes(this.rctx(false), (node) => layer.add(node), ids);
      const c = layer.toCanvas({ x: 0, y: 0, width, height, pixelRatio: 1 });
      const img = c.getContext("2d")!.getImageData(0, 0, width, height);
      free(c);
      return img;
    } finally {
      stage.destroy();
    }
  }

  /** Renders everything at full resolution (times the output scale), cropped and padded. */
  flatten(): ImageData {
    const { st } = this.ed;
    const canvas = this.renderOut(st.doc.canvas.scale);
    const img = canvas.getContext("2d")!.getImageData(0, 0, st.outW, st.outH);
    free(canvas);
    return img;
  }
}
