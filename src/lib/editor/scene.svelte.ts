// Drawing the document with Konva: the picture (background, shadow, image, border), every
// annotation on it, and the editing marks over them (selection, handles, marquees, the crop).
// Annotations themselves are drawn by ./render.ts; this puts them on the stage and wires them
// up to be selected, moved and resized.

import Konva from "konva";
import { moveAnn, type Ann, type CalloutAnn, type Doc, type LineAnn, type MagnifyAnn, type Rect } from "./doc";
import { free, newTurn, tidy } from "./canvasStore";
import { cutImage, type Cut } from "./cutout";
import { MarksLayer } from "./marksLayer";
import { tornOutline, traceOutline } from "./effects";
import { beneath, magnified } from "./redact";
import { boxOf, buildNode, ctrlThrough, lineMid, stepLabel, type RenderCtx } from "./render";
import { applyPatches, traceMask } from "./selection";
import { redactBox } from "./redactScan.svelte";
import { adds } from "../platform";
import type { Sel } from "./state.svelte";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };

/** How a picture is drawn: for the screen, or for the finished image (no checkerboard), and
 *  whether it's the whole image for cropping and cutting. */
type Look = { exporting: boolean; cropping: boolean };

const NO_CLIP = { clipX: undefined, clipY: undefined, clipWidth: undefined, clipHeight: undefined };

export class Scene {
  ed: Ed;
  stage!: Konva.Stage;
  annLayer!: Konva.Layer;
  uiLayer!: MarksLayer;
  tr!: Konva.Transformer;
  /** The capture as loaded, and the same with the document's cuts applied (what's drawn). */
  origCanvas: HTMLCanvasElement | null = null;
  baseCanvas: HTMLCanvasElement | null = null;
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

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** Makes the stage in `host`. */
  mount(host: HTMLDivElement) {
    this.stage = new Konva.Stage({ container: host, width: host.clientWidth, height: host.clientHeight });
    this.annLayer = new Konva.Layer();
    this.uiLayer = new MarksLayer();
    this.tr = new Konva.Transformer({
      rotateAnchorOffset: 22,
      anchorSize: 9,
      anchorCornerRadius: 5,
      anchorStroke: "#1E8CFF",
      borderStroke: "#1E8CFF",
      ignoreStroke: true,
      flipEnabled: false,
    });
    this.uiLayer.add(this.tr);
    this.stage.add(this.annLayer, this.uiLayer);
  }

  /** Puts another capture's picture in. Draw it (`view.fit`) before anything else runs. */
  setPicture(c: HTMLCanvasElement) {
    if (this.origCanvas) this.#old.push(this.origCanvas);
    this.origCanvas = c;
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
    this.annLayer.getCanvas().setSize(on ? 0 : this.stage.width(), on ? 0 : this.stage.height());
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

  /** Background, shadow, image and border: the picture the annotations sit on. The image is
   *  cut to an outline (straight, rounded or torn) that the shadow and border follow too. */
  baseNodes({ exporting, cropping }: Look): Konva.Node[] {
    const { st } = this.ed;
    const baseCanvas = this.baseCanvas;
    if (!baseCanvas || !st.info) return [];
    const doc = st.doc;
    const c = doc.canvas;
    const { imgW, imgH, px } = st;
    const f = cropping ? { x: 0, y: 0, w: imgW, h: imgH } : st.frame;
    const o = cropping ? f : st.outer;
    const torn = cropping ? null : tornOutline(f, c.tornSides, c.tornSize * px, (st.info.id % 997) + 1);
    const r = cropping || torn ? 0 : c.radius;
    const outline = (ctx: Konva.Context) => traceOutline(ctx as unknown as CanvasRenderingContext2D, f, r, torn);
    const nodes: Konva.Node[] = [];
    const back = { x: o.x, y: o.y, width: o.w, height: o.h, listening: false };
    if (!cropping && st.backdrop) nodes.push(new Konva.Rect({ ...back, fill: st.backdrop }));
    // See-through room shows as a checkerboard, on screen only.
    else if (!cropping && st.grown && !exporting) nodes.push(new Konva.Rect({ ...back, ...this.#checkFill() }));
    if (!cropping && c.shadow)
      nodes.push(
        new Konva.Shape({
          sceneFunc: (ctx: Konva.Context, shape: Konva.Shape) => {
            outline(ctx);
            ctx.fillStrokeShape(shape);
          },
          // Filled with the image itself, so the shadow follows its real shape: cut-out gaps
          // and see-through corners stay clear, and each piece casts its own shadow.
          ...(doc.cuts.length ? { fillPatternImage: baseCanvas as unknown as HTMLImageElement, fillPatternRepeat: "no-repeat" } : { fill: "#000" }),
          shadowColor: "#000",
          shadowOpacity: c.shadowOpacity,
          shadowBlur: c.shadowBlur * px,
          shadowOffsetY: c.shadowOffset * px,
          listening: false,
        }),
      );
    const img = new Konva.Group({ listening: false, clipFunc: (ctx) => outline(ctx) });
    // Holes the Select tool left see-through show the checkerboard, on screen only.
    if (!exporting && doc.patches.some((p) => p.fill === "clear")) img.add(new Konva.Rect({ x: 0, y: 0, width: imgW, height: imgH, ...this.#checkFill() }));
    img.add(new Konva.Image({ image: baseCanvas, x: 0, y: 0, width: imgW, height: imgH }));
    // The border is stroked along the outline at twice its width; the clip keeps the inner half.
    if (!cropping && c.border > 0)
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
    return nodes;
  }

  /** Re-applies the cuts and patches to the image when they change. */
  syncBase() {
    const { st } = this.ed;
    const orig = this.origCanvas;
    if (!orig) return;
    const doc = st.doc;
    const cutKey = JSON.stringify(doc.cuts);
    const key = cutKey + JSON.stringify(doc.patches);
    if (key === this.baseKey && this.baseCanvas) return;
    if (!this.cutCanvas || !this.baseKey.startsWith(cutKey + "[")) {
      if (this.cutCanvas) this.#old.push(this.cutCanvas);
      this.cutCanvas = doc.cuts.length ? cutImage(orig, $state.snapshot(doc.cuts) as Cut[]) : orig;
    }
    this.baseKey = key;
    if (this.baseCanvas) this.#old.push(this.baseCanvas);
    this.baseCanvas = doc.patches.length ? applyPatches(this.cutCanvas, $state.snapshot(doc.patches)) : this.cutCanvas;
    st.imgW = this.baseCanvas.width;
    st.imgH = this.baseCanvas.height;
  }

  /** Every annotation's node, in order. `each` gets the document's own annotation with it. */
  #annNodes(r: RenderCtx, each: (node: Konva.Group | Konva.Shape, a: Ann) => void) {
    const { st } = this.ed;
    const all = this.anns();
    const editing = st.textEdit?.id;
    let n = 0;
    for (const [i, a] of st.doc.anns.entries()) {
      let label = "";
      if (a.type === "step") {
        n = a.restart ? 1 : n + 1;
        label = stepLabel(a.seq, n);
      }
      const node = buildNode(a, label, this.ctxFor(all, i, r));
      if (editing === a.id) {
        if (a.type === "callout") (node as Konva.Group).findOne("Text")?.visible(false);
        else node.visible(false);
      }
      each(node, a);
    }
  }

  render = () => {
    const { st } = this.ed;
    const annLayer = this.annLayer;
    if (!annLayer || !st.info) return;
    newTurn();
    this.syncBase();
    annLayer.destroyChildren();
    const cropping = st.bare();
    const o = st.outer;
    annLayer.setAttrs(cropping ? NO_CLIP : { clipX: o.x, clipY: o.y, clipWidth: o.w, clipHeight: o.h });
    annLayer.add(...(this.baseNodes({ exporting: false, cropping }) as (Konva.Group | Konva.Shape)[]));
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

  handle(x: number, y: number, color: string, onMove: (p: P) => void, onEnd: (p: P) => void) {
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
    });
    h.on("mouseenter", () => (this.stage.container().style.cursor = "grab"));
    h.on("mouseleave", () => (this.stage.container().style.cursor = ""));
    h.on("dragmove", () => onMove({ x: h.x(), y: h.y() }));
    h.on("dragstart", this.openEdges);
    h.on("dragend", () => onEnd({ x: h.x(), y: h.y() }));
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

  /** Crop dimming, selection transformer and the drag handles. */
  renderUi = () => {
    const { st, s } = this.ed;
    const { uiLayer, tr, annLayer } = this;
    if (!uiLayer || !st.info) return;
    const { zoom, px } = st;
    tr.nodes([]);
    this.clearUi();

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
      uiLayer.add(this.antsNode(c, "ui"));
    }

    if (st.tool === "area" && st.area) uiLayer.add(this.antsNode(st.area, "ui"));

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

    // Several: a box around each. Their handles would get in each other's way.
    if (st.many && !st.textEdit)
      for (const p of st.picked) {
        const b = boxOf(p, px);
        const gap = 4 / zoom;
        uiLayer.add(new Konva.Rect({ name: "ui", x: b.x - gap, y: b.y - gap, width: b.w + gap * 2, height: b.h + gap * 2, stroke: "#1E8CFF", strokeWidth: 1.5 / zoom, listening: false }));
      }

    const a = st.single;
    if (a && !st.textEdit) {
      const node = annLayer.findOne("#" + a.id) as Konva.Shape | Konva.Group | undefined;
      const redraw = (live: Ann) => {
        (node as Konva.Node).setAttr("ann", { ...live });
        annLayer.batchDraw();
      };
      if (a.type === "line" && node) {
        const live = { ...$state.snapshot(a) } as LineAnn;
        const mid = lineMid(live);
        const curve = this.handle(mid.x, mid.y, "#FFD60A", (p) => {
          const c = ctrlThrough(live, p);
          live.cx = c.x;
          live.cy = c.y;
          redraw(live);
        }, () => s.update(a.id, { cx: live.cx, cy: live.cy }));
        for (const end of [1, 2] as const) {
          this.handle(end === 1 ? a.x1 : a.x2, end === 1 ? a.y1 : a.y2, "#FFFFFF", (p) => {
            // Keep the curve's shape: move the control point by half the end's movement.
            const k = end === 1 ? { x: live.x1, y: live.y1 } : { x: live.x2, y: live.y2 };
            if (live.cx != null && live.cy != null) {
              live.cx += (p.x - k.x) / 2;
              live.cy += (p.y - k.y) / 2;
            }
            if (end === 1) Object.assign(live, { x1: p.x, y1: p.y });
            else Object.assign(live, { x2: p.x, y2: p.y });
            curve.position(lineMid(live));
            redraw(live);
          }, () => s.update(a.id, { x1: live.x1, y1: live.y1, x2: live.x2, y2: live.y2, cx: live.cx, cy: live.cy }));
        }
      } else if (a.type === "magnify" && node) {
        const live = { ...$state.snapshot(a) } as MagnifyAnn;
        const edge = this.handle(a.sx + a.sr, a.sy, "#FFD60A", (p) => {
          live.sr = Math.max(6 * px, Math.hypot(p.x - live.sx, p.y - live.sy));
          redraw(live);
        }, () => s.update(a.id, { sr: live.sr }));
        this.handle(a.sx, a.sy, "#FFFFFF", (p) => {
          live.sx = p.x;
          live.sy = p.y;
          edge.position({ x: p.x + live.sr, y: p.y });
          redraw(live);
        }, () => s.update(a.id, { sx: live.sx, sy: live.sy }));
      } else if (node && a.type !== "pen") {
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
        const rotate = a.type === "shape" || a.type === "text" || a.type === "stamp";
        tr.setAttrs({ rotateEnabled: rotate, enabledAnchors: ratio ? corners : all, keepRatio: ratio, rotateAnchorOffset: 22 });
        tr.nodes([node]);
      }
    }
    tr.moveToTop();
    uiLayer.batchDraw();
  };

  /** Lets something be seen past the page's edge while it's dragged; letting go redraws the
   *  page at its new size. Not when a crop is hiding things out there. */
  openEdges = () => {
    if (!this.ed.st.doc.cropped.length) this.annLayer.setAttrs(NO_CLIP);
  };

  bindNode(node: Konva.Node, a: Ann) {
    const { st, s, text } = this.ed;
    node.on("dragstart transformstart", this.openEdges);
    node.on("mousedown", (e) => {
      if (st.tool !== "select") return;
      e.cancelBubble = true;
      // ⇧ or ⌘ adds to the selection. One of several stays with the others, to drag them all.
      if (adds(e.evt)) st.togglePicked(a.id);
      else if (!st.selectedIds.includes(a.id)) st.selectedId = a.id;
      else return;
      this.renderUi();
    });
    // Clicked, not dragged: just this one.
    node.on("click", (e) => {
      if (st.tool !== "select" || !st.many || adds(e.evt)) return;
      st.selectedId = a.id;
      this.renderUi();
    });
    /** The rest of the selection, which follows along. */
    let others: { n: Konva.Node; x: number; y: number }[] = [];
    let from = { x: 0, y: 0 };
    node.on("dragstart", () => {
      if (!st.selectedIds.includes(a.id)) st.selectedId = a.id;
      from = node.position();
      others = st.picked.flatMap((p) => {
        const n = p.id === a.id ? undefined : (this.annLayer.findOne("#" + p.id) as Konva.Node | undefined);
        return n ? [{ n, x: n.x(), y: n.y() }] : [];
      });
      this.tr.nodes([]);
      this.clearUi();
    });
    node.on("dragmove", () => {
      for (const o of others) o.n.position({ x: o.x + node.x() - from.x, y: o.y + node.y() - from.y });
    });
    node.on("dragend", () => {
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
      s.move(st.many ? st.picked.map((p) => p.id) : [a.id], dx, dy);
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
        this.#rebuildCallout(node as Konva.Group, { ...$state.snapshot(a), x: node.x(), y: node.y(), ...callSize } as CalloutAnn);
      });
    }
    node.on("transformend", () => {
      const sx = Math.abs(node.scaleX());
      const sy = Math.abs(node.scaleY());
      switch (a.type) {
        case "shape":
          if (a.shape === "polygon") {
            const m = node.getTransform();
            const pts: number[] = [];
            for (let i = 0; i < a.points.length; i += 2) {
              const p = m.point({ x: a.points[i], y: a.points[i + 1] });
              pts.push(p.x, p.y);
            }
            s.update(a.id, { points: pts });
          } else if (a.shape === "ellipse") {
            const e = node as Konva.Ellipse;
            const w = e.radiusX() * 2 * sx;
            const h = e.radiusY() * 2 * sy;
            s.update(a.id, { x: e.x() - w / 2, y: e.y() - h / 2, w, h, rotation: e.rotation() });
          } else s.update(a.id, { x: node.x(), y: node.y(), w: a.w * sx, h: a.h * sy, rotation: node.rotation() });
          break;
        case "text":
        case "stamp":
          s.update(a.id, { x: node.x(), y: node.y(), size: a.size * sy, rotation: node.rotation() });
          break;
        case "step":
          s.update(a.id, { x: node.x(), y: node.y(), size: a.size * sy });
          break;
        case "callout": {
          const size = callSize ?? { w: a.w * sx, h: a.h * sy };
          callSize = null;
          s.update(a.id, { x: node.x(), y: node.y(), ...size });
          break;
        }
        case "blur":
        case "highlight":
        case "spotlight":
        case "piece":
        case "picture":
          s.update(a.id, { x: node.x(), y: node.y(), w: a.w * sx, h: a.h * sy });
          break;
      }
    });
    if (a.type === "text" || a.type === "callout") {
      node.on("dblclick", () => {
        if (st.tool === "select") text.start(a.type as "text" | "callout", a.x, a.y, a.id, a.text);
      });
    }
  }

  /** Marching ants: black under white dashes, so the marquee shows on light and dark images. */
  antsNode(r: Sel, name: string): Konva.Group {
    const zoom = this.ed.st.zoom;
    const g = new Konva.Group({ x: r.x, y: r.y, listening: false, name });
    const outline = (stroke: string, dash?: number[]) =>
      new Konva.Shape({
        sceneFunc: (ctx, shape) => {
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
    g.add(outline("#000000"), outline("#FFFFFF", [5 / zoom, 5 / zoom]));
    return g;
  }

  /** The cut band preview (and the guide line under the pointer before dragging). */
  bandNode(r: Rect, guide = false): Konva.Rect {
    const zoom = this.ed.st.zoom;
    return new Konva.Rect({
      x: r.x,
      y: r.y,
      width: r.w,
      height: r.h,
      fill: guide ? undefined : "rgba(255,69,58,0.28)",
      stroke: "#FF453A",
      strokeWidth: 1.5 / zoom,
      dash: [6 / zoom, 4 / zoom],
      listening: false,
      name: "ui cutband",
    });
  }

  // ---- The finished image ----------------------------------------------------------------------

  /** The finished image (annotations, crop and canvas effects) at `k` pixels per image pixel.
   *  Drawn on a stage of its own, so what's on screen isn't touched (and needn't be drawn
   *  again afterwards). `free` it after use. */
  renderOut(k: number): HTMLCanvasElement {
    const { st } = this.ed;
    this.syncBase();
    const o = st.outer;
    const stage = new Konva.Stage({ container: document.createElement("div"), width: 1, height: 1 });
    try {
      const layer = new Konva.Layer({ clipX: o.x, clipY: o.y, clipWidth: o.w, clipHeight: o.h, listening: false });
      stage.add(layer);
      layer.add(...(this.baseNodes({ exporting: true, cropping: false }) as (Konva.Group | Konva.Shape)[]));
      this.#annNodes(this.rctx(false), (node) => layer.add(node));
      return layer.toCanvas({ x: o.x, y: o.y, width: o.w, height: o.h, pixelRatio: k });
    } finally {
      stage.destroy();
    }
  }

  /** Renders everything at full resolution (times the output scale), cropped and padded. */
  flatten(): ImageData {
    const { st } = this.ed;
    const o = st.outer;
    const k = st.doc.canvas.scale;
    const canvas = this.renderOut(k);
    const w = Math.min(Math.round(o.w * k), canvas.width);
    const h = Math.min(Math.round(o.h * k), canvas.height);
    const img = canvas.getContext("2d")!.getImageData(0, 0, w, h);
    free(canvas);
    return img;
  }
}
