// The mouse on the canvas: picking things, drawing with each tool, the polygon tool's corners,
// marquees for the Select tool and the crop, and Cut Out's bands.

import Konva from "konva";
import { bounds, dragRect, newId, type Ann, type Rect, type Tool } from "./doc";
import { applyCut, removeCuts, seamSize, type Cut } from "./cutout";
import { draft } from "./draft";
import { buildNode } from "./render";
import { freeSelection, inMask, snapRect } from "./selection";
import { adds } from "../platform";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };
type KEvent = Konva.KonvaEventObject<MouseEvent>;

export class Pointer {
  ed: Ed;
  drawing: { kind: Tool; x0: number; y0: number; node: Konva.Node | null; points?: number[] } | null = null;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** Where the pointer is, in image pixels. */
  pointer = (): P => this.ed.scene.annLayer.getRelativePointerPosition() ?? { x: 0, y: 0 };

  /** Keeps a rect on the page (what effects can see). */
  clampRect = (r: Rect): Rect => {
    const { st } = this.ed;
    if (!st.info) return r;
    const p = st.paper;
    const x = Math.max(p.x, r.x);
    const y = Math.max(p.y, r.y);
    return { x, y, w: Math.min(p.x + p.w, r.x + r.w) - x, h: Math.min(p.y + p.h, r.y + r.h) - y };
  };

  #draft(kind: Tool, x0: number, y0: number, p: P, shift: boolean, points?: number[]): Ann | null {
    const { st } = this.ed;
    return draft(kind, x0, y0, p, shift, points, { styles: st.styles, px: st.px, frame: st.frame, clamp: this.clampRect });
  }

  /** The id of the annotation a click landed on, if any. With a drawing tool, a shape with no
   *  fill only counts on its outline, so you can still start drawing inside a box. */
  annAt(target: Konva.Node, p: P): string | null {
    const { st, scene } = this.ed;
    let t: Konva.Node | null = target;
    while (t && t !== scene.stage && !t.hasName("ann")) t = t.getParent();
    if (!t || t === scene.stage || t.getLayer() !== scene.annLayer) return null;
    const id = t.id();
    const a = st.doc.anns.find((x) => x.id === id);
    if (st.tool !== "select" && a?.type === "shape" && !a.fill && !this.#onOutline(t, a, p)) return null;
    return id;
  }

  /** Whether a point is on a shape's outline, within a few screen points of it. */
  #onOutline(node: Konva.Node, a: Extract<Ann, { type: "shape" }>, p: P) {
    const tol = a.width / 2 + 8 / this.ed.st.zoom;
    const q = node.getTransform().copy().invert().point(p);
    if (a.shape === "polygon") {
      const pts = a.points;
      for (let i = 0; i < pts.length; i += 2) {
        const [x1, y1, x2, y2] = [pts[i], pts[i + 1], pts[(i + 2) % pts.length], pts[(i + 3) % pts.length]];
        const len2 = (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1;
        const k = Math.max(0, Math.min(1, ((q.x - x1) * (x2 - x1) + (q.y - y1) * (y2 - y1)) / len2));
        if (Math.hypot(q.x - (x1 + k * (x2 - x1)), q.y - (y1 + k * (y2 - y1))) <= tol) return true;
      }
      return false;
    }
    if (a.shape === "ellipse") {
      const rx = Math.abs(a.w) / 2 || 1;
      const ry = Math.abs(a.h) / 2 || 1;
      return Math.abs(Math.hypot(q.x / rx, q.y / ry) - 1) * Math.min(rx, ry) <= tol;
    }
    const w = Math.abs(a.w);
    const h = Math.abs(a.h);
    const inner = q.x > tol && q.x < w - tol && q.y > tol && q.y < h - tol;
    return !inner;
  }

  /** The Select tool's marquee in progress: a box (an ellipse in one) or a lasso. */
  #marquee(r: Rect, mask?: "ellipse" | number[]) {
    const { scene } = this.ed;
    const n = scene.antsNode({ ...r, mask }, "marquee");
    scene.uiLayer.add(n);
    return n;
  }

  onDown = (e: KEvent) => {
    queueMicrotask(() => this.ghost(this.drawing ? null : this.pointer()));
    const { st, s, scene, areaTool, text } = this.ed;
    if (e.evt.button !== 0 || !st.info || st.textEdit || st.spaceHeld) return;
    // Handles and the transformer handle their own drags.
    if (e.target !== scene.stage && e.target.getLayer() === scene.uiLayer) return;
    const p = this.pointer();
    const tool = st.tool;
    const area = st.area;
    // Clicking an element with a drawing tool picks it up instead of drawing on top of it
    // (owner request, like Snagit): switch to Move, select it, and let the drag carry on.
    // Crop and Cut work on the whole image, and a polygon in progress takes every click.
    const hit = this.annAt(e.target, p);
    if (hit && tool !== "select" && tool !== "crop" && tool !== "cut" && !st.polyPts && !(tool === "area" && area && inMask(area, area.mask, p.x, p.y))) {
      const add = adds(e.evt);
      this.ed.pickTool("select");
      if (add) st.togglePicked(hit);
      else st.selectedId = hit;
      scene.renderUi();
      if (add) return;
      (scene.annLayer.findOne("#" + hit) as Konva.Node | undefined)?.startDrag();
      return;
    }
    if (tool === "select") {
      if (e.target === scene.stage || !e.target.hasName("ann")) {
        let t: Konva.Node | null = e.target;
        while (t && !t.hasName("ann")) t = t.getParent();
        if (!t) {
          // Off everything: a click lets go of the selection, a drag selects what it touches.
          if (!adds(e.evt)) st.selectedIds = [];
          scene.renderUi();
          this.drawing = { kind: "select", x0: p.x, y0: p.y, node: null };
        }
      }
      return;
    }
    st.selectedId = null;
    if (tool === "area") {
      if (area && inMask(area, area.mask, p.x, p.y)) areaTool.startLift(p);
      else {
        st.area = null;
        scene.renderUi();
        const n = this.#marquee({ x: p.x, y: p.y, w: 0, h: 0 }, st.styles.area.shape === "ellipse" ? "ellipse" : undefined);
        this.drawing = { kind: "area", x0: p.x, y0: p.y, node: n, points: [p.x, p.y] };
      }
      return;
    }
    if (tool === "text") {
      e.evt.preventDefault();
      text.start("text", p.x, p.y, null, "");
      return;
    }
    if (tool === "step") {
      const st0 = st.styles.step;
      s.addAnn({ id: newId(), type: "step", x: p.x, y: p.y, ...st0, size: st0.size * st.px, restart: false });
      return;
    }
    if (tool === "stamp") {
      const st0 = st.styles.stamp;
      s.addAnn({ id: newId(), type: "stamp", x: p.x, y: p.y, value: st0.value, size: st0.size * st.px, rotation: 0, opacity: st0.opacity, shadow: st0.shadow });
      return;
    }
    if (tool === "shape" && st.styles.shape.shape === "polygon") {
      this.addPolyPoint(p);
      return;
    }
    if (tool === "callout") e.evt.preventDefault();
    this.drawing = { kind: tool, x0: p.x, y0: p.y, node: null, points: [p.x, p.y] };
    if (tool === "cut") {
      scene.uiLayer.find(".cutband").forEach((n) => n.destroy());
      const at = st.cutOpts.axis === "y" ? p.y : p.x;
      const n = scene.bandNode(this.cutBand(at, at));
      scene.uiLayer.add(n);
      this.drawing.node = n;
      scene.uiLayer.batchDraw();
      return;
    }
    scene.renderUi();
  };

  /** The stroke width a brush tool (pen, highlighter pen or line) would draw with, in image
   *  pixels, or null for other tools. */
  #brushWidth(): number | null {
    const { st } = this.ed;
    const k = st.styles;
    switch (st.tool) {
      case "pen":
        return k.pen.width * st.px;
      case "highlighter":
        return k.highlighter.draw === "shape" ? null : k.highlighter.width * st.px;
      default:
        return null;
    }
  }

  /** A faint ring under the pointer, the size of the stroke the tool will draw, shown before
   *  you start drawing. `null` hides it. */
  ghost(p: P | null) {
    const { st, scene } = this.ed;
    const layer = scene.uiLayer;
    if (!layer) return;
    let g = layer.findOne<Konva.Group>(".brushghost");
    const w = p && st.info && !this.drawing && !st.polyPts ? this.#brushWidth() : null;
    if (w == null || !p) {
      if (g) {
        g.destroy();
        layer.batchDraw();
      }
      return;
    }
    const zoom = st.zoom;
    const r = Math.max(w / 2, 2 / zoom);
    if (!g) {
      g = new Konva.Group({ name: "brushghost", listening: false });
      g.add(new Konva.Circle({ name: "outer", stroke: "rgba(255,255,255,0.9)", listening: false }));
      g.add(new Konva.Circle({ name: "inner", stroke: "rgba(0,0,0,0.55)", listening: false }));
      layer.add(g);
    }
    g.position(p);
    g.findOne(".outer")?.setAttrs({ radius: r + 1 / zoom, strokeWidth: 1.5 / zoom });
    g.findOne(".inner")?.setAttrs({ radius: r, strokeWidth: 1 / zoom });
    g.moveToTop();
    layer.batchDraw();
  }

  onMove = (e: KEvent) => {
    const { st, scene, areaTool } = this.ed;
    const { uiLayer, annLayer } = scene;
    this.ghost(this.pointer());
    if (st.polyPts) return this.drawPolyPreview();
    if (areaTool.lift) return areaTool.moveLift(this.pointer());
    const drawing = this.drawing;
    if (st.tool === "cut" && !drawing && st.info) {
      // A guide line across the image where a cut would start.
      const q = this.pointer();
      uiLayer.find(".cutband").forEach((n) => n.destroy());
      const at = st.cutOpts.axis === "y" ? q.y : q.x;
      if (at >= 0 && at <= (st.cutOpts.axis === "y" ? st.imgH : st.imgW)) uiLayer.add(scene.bandNode(this.cutBand(at, at), true));
      uiLayer.batchDraw();
      return;
    }
    if (!drawing) return;
    const p = this.pointer();
    const { kind, x0, y0 } = drawing;
    if (kind === "cut") {
      const r = st.cutOpts.axis === "y" ? this.cutBand(y0, p.y) : this.cutBand(x0, p.x);
      drawing.node!.setAttrs({ x: r.x, y: r.y, width: r.w, height: r.h });
      uiLayer.batchDraw();
      return;
    }
    if (kind === "select") {
      drawing.node?.destroy();
      const zoom = st.zoom;
      const r = dragRect(x0, y0, p.x, p.y, false);
      drawing.node = new Konva.Rect({ x: r.x, y: r.y, width: r.w, height: r.h, fill: "rgba(30,140,255,0.12)", stroke: "#1E8CFF", strokeWidth: 1 / zoom, listening: false });
      uiLayer.add(drawing.node as Konva.Rect);
      uiLayer.batchDraw();
      return;
    }
    if (kind === "pen" || kind === "highlighter") drawing.points!.push(p.x, p.y);
    if (kind === "area") {
      drawing.node?.destroy();
      if (st.styles.area.shape === "free") {
        // The lasso so far, closed back to where it started.
        drawing.points!.push(p.x, p.y);
        const pts = drawing.points!;
        const box = bounds(pts);
        const b = { ...box, w: box.w || 1, h: box.h || 1 };
        drawing.node = this.#marquee(b, pts.map((v, i) => (i % 2 ? (v - b.y) / b.h : (v - b.x) / b.w)));
      } else drawing.node = this.#marquee(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey), st.styles.area.shape === "ellipse" ? "ellipse" : undefined);
      uiLayer.batchDraw();
      return;
    }
    if (kind === "crop") {
      st.cropDraft = snapRect(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey), st.imgW, st.imgH);
      scene.renderUi();
      uiLayer.batchDraw();
      return;
    }
    // Preview with the real annotation, so an ellipse looks like an ellipse while you drag.
    const a = this.#draft(kind, x0, y0, p, e.evt.shiftKey, drawing.points);
    drawing.node?.destroy();
    drawing.node = null;
    if (a?.type === "blur" && a.mode !== "solid") {
      // Not the real blur: that's a full-resolution filter run (and a cached canvas) on every
      // move, gigabytes on a big screen. The real one is made once, on release.
      const zoom = st.zoom;
      const n = new Konva.Rect({ x: a.x, y: a.y, width: a.w, height: a.h, fill: "rgba(142,142,147,0.45)", stroke: "#FFFFFF", strokeWidth: 1.5 / zoom, dash: [6 / zoom, 4 / zoom], listening: false });
      uiLayer.add(n);
      drawing.node = n;
    } else if (a) {
      const all = [...scene.anns(), a];
      const n = buildNode(a, "", scene.ctxFor(all, all.length - 1, scene.rctx(false)));
      n.listening(false);
      if (a.type === "highlight" || (a.type === "pen" && a.highlight)) {
        // Multiply needs the image beneath it on the same canvas.
        annLayer.add(n as Konva.Shape);
      } else uiLayer.add(n as Konva.Shape);
      drawing.node = n;
    }
    annLayer.batchDraw();
    uiLayer.batchDraw();
  };

  onUp = (e: KEvent) => {
    const { st, s, scene, areaTool, text } = this.ed;
    if (areaTool.lift) return areaTool.endLift();
    const drawing = this.drawing;
    if (!drawing) return;
    const p = this.pointer();
    const { kind, x0, y0, points } = drawing;
    drawing.node?.destroy();
    this.drawing = null;
    if (kind === "select") {
      const r = dragRect(x0, y0, p.x, p.y, false);
      // Not a click that slipped.
      if (Math.max(r.w, r.h) * st.zoom > 3) st.selectedIds = [...new Set([...st.selectedIds, ...st.touching(r)])];
      scene.renderUi();
      return;
    }
    if (kind === "cut") {
      this.makeCut(st.cutOpts.axis === "y" ? this.cutBand(y0, p.y) : this.cutBand(x0, p.x));
      scene.renderUi();
      return;
    }
    if (kind === "crop") {
      const r = snapRect(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey), st.imgW, st.imgH);
      st.cropDraft = null;
      if (r.w > 4 * st.px && r.h > 4 * st.px) s.commit((d) => st.setCrop(d, r));
      else scene.renderUi();
      return;
    }
    if (kind === "area") {
      if (st.styles.area.shape === "free") st.area = freeSelection(points ?? [], st.imgW, st.imgH);
      else {
        const r = snapRect(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey), st.imgW, st.imgH);
        st.area = r.w >= 2 && r.h >= 2 ? (st.styles.area.shape === "ellipse" ? { ...r, mask: "ellipse" } : r) : null;
      }
      scene.renderUi();
      return;
    }
    const a = this.#draft(kind, x0, y0, p, e.evt.shiftKey, points);
    if (kind === "callout" && a?.type === "callout") {
      text.start("callout", a.x, a.y, null, "", a);
      return;
    }
    if (a) s.addAnn({ ...a, id: newId() } as Ann);
    else {
      scene.annLayer.batchDraw();
      scene.uiLayer.batchDraw();
    }
  };

  // ---- Polygon: click corners, then double-click, press Return, or click the first corner ----

  addPolyPoint(p: P) {
    const { st } = this.ed;
    const pts = st.polyPts;
    if (pts && pts.length >= 6 && Math.hypot(p.x - pts[0], p.y - pts[1]) < 10 / st.zoom) return this.finishPoly();
    st.polyPts = [...(pts ?? []), p.x, p.y];
    this.drawPolyPreview();
  }

  drawPolyPreview() {
    const { st, scene } = this.ed;
    const { uiLayer } = scene;
    uiLayer.find(".poly").forEach((n) => n.destroy());
    const pts = st.polyPts;
    if (!pts) return;
    const p = this.pointer();
    const s = st.styles.shape;
    const zoom = st.zoom;
    uiLayer.add(
      new Konva.Line({ name: "poly", points: [...pts, p.x, p.y], closed: pts.length >= 4, stroke: s.color, strokeWidth: s.width * st.px, fill: s.fill ?? undefined, lineJoin: "round", listening: false }),
    );
    uiLayer.add(new Konva.Circle({ name: "poly", x: pts[0], y: pts[1], radius: 5 / zoom, fill: "#FFFFFF", stroke: "#1E8CFF", strokeWidth: 2 / zoom, listening: false }));
    uiLayer.batchDraw();
  }

  finishPoly = () => {
    const { st, s, scene } = this.ed;
    const pts = st.polyPts;
    st.polyPts = null;
    scene.uiLayer.find(".poly").forEach((n) => n.destroy());
    if (!pts || pts.length < 6) return scene.renderUi();
    const b = bounds(pts);
    const style = st.styles.shape;
    s.addAnn({ id: newId(), type: "shape", ...style, shape: "polygon", ...b, points: pts, rotation: 0, width: style.width * st.px });
  };

  /** Esc: the corners so far are dropped. */
  cancelPoly() {
    const { st, scene } = this.ed;
    st.polyPts = null;
    scene.uiLayer.find(".poly").forEach((n) => n.destroy());
    scene.uiLayer.batchDraw();
  }

  // ---- Cut out (PRD ED-16) ---------------------------------------------------------------------
  // Drag across a band of the image; it's removed and the two sides join, flush or with a wavy
  // or zigzag gap. Annotations past the band move with the image; ones inside it go.

  /** The band a drag covers, across the whole image, in image pixels. */
  cutBand(a: number, b: number): Rect {
    const { st } = this.ed;
    const { imgW, imgH } = st;
    const max = st.cutOpts.axis === "y" ? imgH : imgW;
    const lo = Math.round(Math.max(0, Math.min(a, b)));
    const hi = Math.round(Math.min(max, Math.max(a, b)));
    return st.cutOpts.axis === "y" ? { x: 0, y: lo, w: imgW, h: hi - lo } : { x: lo, y: 0, w: hi - lo, h: imgH };
  }

  makeCut(band: Rect) {
    const { st, s } = this.ed;
    const { cutOpts, px } = st;
    const horiz = cutOpts.axis === "y";
    const at = horiz ? band.y : band.x;
    const size = horiz ? band.h : band.w;
    const total = horiz ? st.imgH : st.imgW;
    // Keep at least a few pixels of image, and don't let the seam's gap outgrow the band.
    if (size < 4 * px || size >= total - 4 * px) return;
    const { gap, depth } = seamSize(cutOpts.seam, px);
    const c: Cut = { axis: cutOpts.axis, at, size, seam: cutOpts.seam, gap: Math.min(gap, size / 2), depth };
    let removed = 0;
    s.commit((d) => (removed = applyCut(d, c)), "fit");
    const what = `Cut out ${Math.round(size)} px`;
    st.flash(removed ? `${what}; removed ${removed} ${removed === 1 ? "annotation" : "annotations"} inside it` : what);
  }

  clearCuts = () => {
    this.ed.s.commit((d) => removeCuts(d), "fit");
    this.ed.st.flash("Cuts removed");
  };
}
