// The mouse on the canvas: picking things, drawing with each tool, the polygon tool's corners,
// marquees for the Select tool and the crop. Cut Out has its own (cutTool.ts).

import Konva from "konva";
import { bounds, dragRect, newId, snapAngle, type Ann, type Rect, type Tool } from "./doc";
import { draft } from "./draft";
import { snapAlong, snapCorner, snapMove, snapPoint, type Guide, type Line } from "./lineup";
import { fromCorners, ROOM, trace } from "./region";
import { roomy } from "./callout";
import { boxOf, buildNode, lineBox } from "./render";
import { inStack, joined, levels, square, stacked } from "./stack";
import { isGap } from "./stackGap";
import { freeSelection, inMask, snapRect } from "./selection";
import { itemMenu, pictureMenu } from "./itemMenu";
import { adds, cmd, os } from "../platform";
import type { Sel } from "./state.svelte";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };
type KEvent = Konva.KonvaEventObject<MouseEvent>;

export class Pointer {
  ed: Ed;
  drawing: { kind: Tool; x0: number; y0: number; node: Konva.Node | null; points?: number[]; strips?: (p: P, q: P) => Rect[] | null; /** ⇧ was down to add to the selection, not for a square. */ adds?: boolean; /** What it can snap to. */ lines?: Line[]; /** Where a stack's next arrow was pressed, and the tip it lines up with. */ join?: { at: P; tip: P } } | null = null;
  /** The item last clicked with another tool than Move in hand. */
  held: string | null = null;
  /** Where that was, on screen, until it's let go or dragged. */
  #grip: P | null = null;
  /** What a click could snap to, until something changes. */
  #still: { key: string; lines: Line[] } | null = null;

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

  /** Following the text: what finds the strips under a drag, once the words have been read. */
  #strips() {
    const { st, words } = this.ed;
    const f = st.follows && words.follower(ROOM[st.follows]);
    if (!f) return undefined;
    return (p: P, q: P) => {
      const found = f.drag(p, q)?.map(this.clampRect).filter((r) => r.w > 0 && r.h > 0);
      return found?.length ? found : null;
    };
  }

  #draft(kind: Tool, x0: number, y0: number, p: P, shift: boolean, points?: number[], strips?: (p: P, q: P) => Rect[] | null): Ann | null {
    const { st, stack } = this.ed;
    const next = kind === "stack";
    if (next) p = square({ x: x0, y: y0 }, p, levels(st.doc.anns));
    const a = draft(kind, x0, y0, p, shift && !next, points, { styles: st.styles, px: st.px, frame: st.frame, clamp: this.clampRect, strips });
    if (!next || a?.type !== "line") return a;
    const arrow = stacked(a, st.doc.anns, stack.set.colors);
    return stack.set.dashes ? { ...arrow, joint: stack.last } : arrow;
  }

  // ---- Lining up while drawing (./lineup.ts) ---------------------------------------------------

  /** Where a click puts something, lined up: a step or stamp by its box, and the first point of
   *  what's drawn. Shows the guides. Holding ⌘ leaves it where it is. */
  #placed(p: P, e: MouseEvent): P {
    const { st, scene } = this.ed;
    const none = { p, guides: [] as Guide[] };
    const to = !st.snap || cmd(e) ? none : this.#place(p) ?? none;
    scene.guides(to.guides);
    return to.p;
  }

  #place(p: P): { p: P; guides: Guide[] } | null {
    const { st, scene } = this.ed;
    const { tool, styles } = st;
    const lines = this.#stillLines();
    if (tool === "step" || tool === "stamp") {
      const { dx, dy, guides } = snapMove(lineBox(this.#mark(tool, p), st.px), lines, scene.near);
      return { p: { x: p.x + dx, y: p.y + dy }, guides };
    }
    if (st.corners || tool === "arrow" || tool === "stack" || tool === "line" || (tool === "highlighter" && styles.highlighter.draw === "line")) return snapPoint(p, lines, scene.near);
    // What follows the text goes by the words, and a pen by the hand.
    if (st.follows || tool === "pen" || (tool === "highlighter" && styles.highlighter.draw === "pen")) return null;
    return tool === "text" || tool === "shape" || tool === "highlighter" || tool === "blur" || tool === "spotlight" || tool === "magnify" ? snapPoint(p, lines, scene.near, true) : null;
  }

  #stillLines(): Line[] {
    const { st, s, scene } = this.ed;
    const key = [st.info?.id, s.rev, st.px].join();
    if (this.#still?.key !== key) this.#still = { key, lines: scene.linesBut([]) };
    return this.#still.lines;
  }

  /** The step or stamp a click makes. */
  #mark(tool: "step" | "stamp", p: P): Ann {
    const { px, styles } = this.ed.st;
    if (tool === "step") return { id: newId(), type: "step", x: p.x, y: p.y, ...styles.step, size: styles.step.size * px, restart: false };
    const { value, color, size, opacity, shadow } = styles.stamp;
    return { id: newId(), type: "stamp", x: p.x, y: p.y, value, color, size: size * px, rotation: 0, opacity, shadow };
  }

  /** Where the end of what's being drawn goes, lined up. Shows the guides. */
  #drawnTo(p: P, e: MouseEvent): P {
    const { st, scene } = this.ed;
    const d = this.drawing;
    const joint: Guide[] = [];
    // The next arrow of a stack, once it's more than a click.
    if (d?.join) {
      const { at, tip } = d.join;
      const from = Math.hypot(p.x - at.x, p.y - at.y) * st.zoom < 4 ? at : joined(at, tip, levels(st.doc.anns));
      Object.assign(d, { x0: from.x, y0: from.y });
      if (from.x === tip.x && from.y !== tip.y) joint.push({ axis: "x", at: tip.x, from: Math.min(from.y, tip.y), to: Math.max(from.y, tip.y), page: false });
      else if (from.y === tip.y && from.x !== tip.x) joint.push({ axis: "y", at: tip.y, from: Math.min(from.x, tip.x), to: Math.max(from.x, tip.x), page: false });
    }
    const to = !d?.lines?.length || cmd(e) ? null : this.#end(d.kind, { x: d.x0, y: d.y0 }, p, e.shiftKey, d.lines);
    if (d?.lines) scene.guides([...(to?.guides ?? []), ...joint]);
    return to?.p ?? p;
  }

  #end(kind: Tool, from: P, p: P, shift: boolean, lines: Line[]): { p: P; guides: Guide[] } | null {
    const { st, scene } = this.ed;
    const line = kind === "arrow" || kind === "line" || (kind === "highlighter" && st.styles.highlighter.draw === "line");
    if (kind === "stack") return snapAlong(from, square(from, p, levels(st.doc.anns)), lines, scene.near);
    if (line) return shift ? snapAlong(from, snapAngle(from.x, from.y, p.x, p.y, kind === "highlighter" ? 45 : 15), lines, scene.near) : snapPoint(p, lines, scene.near);
    if (kind === "callout") {
      // By its bubble, once it's away from what it points at.
      const a = this.#draft(kind, from.x, from.y, p, shift);
      if (a?.type !== "callout" || (a.tail !== "none" && (Math.hypot(p.x - from.x, p.y - from.y) <= 12 * st.px || !roomy(a, st.px)))) return null;
      const { dx, dy, guides } = snapMove(lineBox(a, st.px), lines, scene.near);
      return { p: { x: p.x + dx, y: p.y + dy }, guides };
    }
    return snapCorner(from, p, kind === "magnify" || (shift && (kind === "shape" || kind === "spotlight")), lines, scene.near);
  }

  /** The id of the annotation a click landed on, if any. With a drawing tool, a shape with no
   *  fill only counts on its outline, so you can still start drawing inside a box. */
  annAt(target: Konva.Node, p: P, menu = false): string | null {
    const { st, scene } = this.ed;
    if (!menu && this.ed.stack.tip(p)) return null;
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

  /** The locked item at a point, if there's one on top of `above` (an item that was hit).
   *  Clicks go through these, so their boxes are what's looked at; one that's only an outline
   *  counts when nothing else is there. */
  #lockedAt(p: P, above: string | null): string | null {
    const { st } = this.ed;
    const { anns } = st.doc;
    const from = anns.findIndex((a) => a.id === above);
    const tol = 6 / st.zoom;
    const on = (a: Ann) => {
      const r = a.type === "line" || a.type === "pen" ? boxOf(a, st.px) : lineBox(a, st.px);
      return p.x > r.x - tol && p.x < r.x + r.w + tol && p.y > r.y - tol && p.y < r.y + r.h + tol;
    };
    const solid = (a: Ann) => a.type !== "line" && a.type !== "pen" && !(a.type === "shape" && !a.fill);
    return anns.findLast((a, i) => a.locked && i > from && (!above || solid(a)) && on(a))?.id ?? null;
  }

  /** Right-click on an item: picks it (locked ones too) and shows its menu. The Cut tool turns
   *  its line instead. */
  onContext = (e: KEvent) => {
    const { st, scene } = this.ed;
    e.evt.preventDefault();
    if (st.tool === "cut" && st.info) return this.ed.cutTool.turn(this.pointer());
    if (!st.info || st.textEdit || st.polyPts || st.bare() || st.tool === "words") return;
    const p = this.pointer();
    // A handle, or the box around what's selected, stands for the item it's on.
    const onHandle = e.target !== scene.stage && e.target.getLayer() === scene.uiLayer;
    const under = onHandle ? scene.annLayer.getIntersection(scene.stage.getPointerPosition()!) : e.target;
    const hit = (under && this.annAt(under, p, true)) ?? (onHandle ? (st.selectedIds[0] ?? null) : null);
    const id = this.#lockedAt(p, hit) ?? hit;
    const a = st.doc.anns.find((x) => x.id === id);
    const next = !a || inStack(a) || isGap(a) ? this.ed.stack.jointAt(p) : null;
    if (!id || !a) {
      const flat = this.ed.flat.under(p);
      if (next || flat || st.doc.anns.length || this.ed.areaTool.clip) pictureMenu(this.ed, next, flat).catch((err) => console.error("the picture menu failed", err));
      return;
    }
    this.#pickUp();
    if (!st.selectedIds.includes(id)) st.selectedIds = st.reach(id);
    scene.renderUi();
    itemMenu(this.ed, a, next).catch((err) => console.error("the item menu failed", err));
  };

  /** The Select tool's marquee in progress: a box (an ellipse in one) or a lasso. */
  #marquee(r: Rect, mask?: "ellipse" | number[]) {
    const { scene } = this.ed;
    const n = scene.antsNode({ ...r, mask }, "marquee");
    scene.uiLayer.add(n);
    return n;
  }

  /** Makes way for a selection while another tool than Move is in hand. */
  #pickUp() {
    const { st } = this.ed;
    st.area = null;
    st.panelTab = "tool";
  }

  /** Puts what was just drawn around together with what's selected. */
  #join(sel: Sel | null) {
    if (sel) this.ed.paint.join(sel);
    else this.ed.scene.renderUi();
  }

  onDown = (e: KEvent) => {
    queueMicrotask(() => this.ghost(this.drawing ? null : this.pointer()));
    const { st, s, scene, areaTool, text } = this.ed;
    this.held = this.#grip = null;
    if (e.evt.button !== 0 || (os === "mac" && e.evt.ctrlKey) || !st.info || st.textEdit || st.spaceHeld) return;
    // Handles and the transformer handle their own drags.
    if (e.target !== scene.stage && e.target.getLayer() === scene.uiLayer) return;
    const p = this.pointer();
    const tool = st.tool;
    if (tool === "words") return this.ed.words.down(p, e.evt);
    const area = st.area;
    // Clicking an element with a drawing tool picks it up instead of drawing on top of it
    // (owner request): it's selected and a drag moves it. The tool stays in hand, for
    // when the pointer is off it again. Crop and Cut work on the image itself, and a polygon in progress takes every click.
    const hit = this.annAt(e.target, p);
    if (hit && tool !== "select" && tool !== "crop" && tool !== "cut" && !st.polyPts && !(tool === "area" && area && inMask(area, area.mask, p.x, p.y))) {
      this.#pickUp();
      this.ed.stack.fresh = null;
      this.held = hit;
      if (adds(e.evt)) st.togglePicked(hit);
      else {
        // One of several stays with the others, to drag them all.
        if (!st.selectedIds.includes(hit)) st.selectedIds = st.reach(hit);
        this.#grip = { x: e.evt.clientX, y: e.evt.clientY };
      }
      if (tool === "fill") {
        this.ed.paint.hide();
        st.flash("That's an item. Right-click it and pick Flatten to fill it", 3500);
      }
      scene.renderUi();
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
    if (tool === "fill") return this.ed.paint.fill(p, e.evt);
    if (tool === "area") {
      if (st.polyPts) return this.addPolyPoint(p, e.evt);
      const { shape } = st.styles.area;
      const mode = this.ed.paint.how(e.evt);
      if (mode === "new" && area && inMask(area, area.mask, p.x, p.y)) areaTool.startLift(p);
      else if (shape === "wand") this.ed.paint.wand(p, mode);
      else if (shape === "polygon") {
        if (mode === "new") st.area = null;
        scene.renderUi();
        this.addPolyPoint(p, e.evt);
      } else {
        if (mode === "new") st.area = null;
        scene.renderUi();
        const n = this.#marquee({ x: p.x, y: p.y, w: 0, h: 0 }, st.styles.area.shape === "ellipse" ? "ellipse" : undefined);
        this.drawing = { kind: "area", x0: p.x, y0: p.y, node: n, points: [p.x, p.y], adds: e.evt.shiftKey && mode === "add" };
      }
      return;
    }
    if (tool === "text") {
      e.evt.preventDefault();
      const at = this.#placed(p, e.evt);
      text.start("text", at.x, at.y, null, "");
      return;
    }
    if (tool === "step") {
      const a = this.#mark(tool, this.#placed(p, e.evt));
      s.addAnn(a);
      scene.pop(a.id);
      return;
    }
    if (tool === "stamp") {
      const a = this.#mark(tool, this.#placed(p, e.evt));
      s.addAnn(a);
      scene.pop(a.id);
      this.ed.ownStamps.used(st.styles.stamp.value);
      return;
    }
    if (st.corners) {
      this.addPolyPoint(p, e.evt);
      return;
    }
    if (tool === "cut") return this.ed.cutTool.down(p);
    if (tool === "callout") e.evt.preventDefault();
    if (st.follows) this.ed.words.read();
    scene.budded();
    scene.came();
    this.drawing = { kind: tool, x0: p.x, y0: p.y, node: null, points: [p.x, p.y], strips: this.#strips() };
    scene.renderUi();
    // After that, which clears the guides.
    const at = this.ed.stack.tip(p) ?? this.#placed(p, e.evt);
    const { highlighter } = st.styles;
    const free = tool === "pen" || (tool === "highlighter" && highlighter.draw === "pen") || !!st.follows;
    if (tool !== "crop" && !free) Object.assign(this.drawing, { x0: at.x, y0: at.y, lines: this.#stillLines() });
    const tip = this.ed.stack.last;
    if (tip) this.drawing.join = { at, tip };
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
    if (st.tool === "words") return st.info && !st.spaceHeld ? this.ed.words.move(this.pointer(), e.evt) : undefined;
    if (this.#grip) {
      const far = Math.hypot(e.evt.clientX - this.#grip.x, e.evt.clientY - this.#grip.y);
      // Let go where the picture didn't hear of it.
      if (!(e.evt.buttons & 1)) this.#grip = null;
      else if (far >= 3) {
        // From where it was pressed, so it doesn't trail behind the pointer.
        const { x: clientX, y: clientY } = this.#grip;
        this.#grip = null;
        scene.stage.setPointersPositions({ clientX, clientY });
        (scene.annLayer.findOne("#" + this.held) as Konva.Node | undefined)?.startDrag();
        scene.stage.setPointersPositions(e.evt);
      }
    }
    // Over an item there's nothing to draw.
    const busy = this.#grip || Konva.isDragging() || (!this.drawing && (e.target.getLayer() === uiLayer || this.annAt(e.target, this.pointer())));
    this.ghost(busy ? null : this.pointer());
    if (st.polyPts) return this.drawPolyPreview(e.evt);
    if (areaTool.lift) return areaTool.moveLift(this.pointer());
    const drawing = this.drawing;
    if (st.tool === "cut" && !drawing && st.info) return st.spaceHeld ? undefined : this.ed.cutTool.move(this.pointer());
    if (!drawing) {
      if (st.info && st.tool === "fill" && !st.spaceHeld) {
        const q = this.pointer();
        const over = e.target.getLayer() === uiLayer || this.annAt(e.target, q) || q.x < 0 || q.y < 0 || q.x >= st.imgW || q.y >= st.imgH;
        if (over || Konva.isDragging() || e.evt.altKey) this.ed.paint.hide();
        else this.ed.paint.look(q, e.evt.shiftKey);
        return;
      }
      // Where a click would line something up. What's drawn with a drag shows that as it goes.
      if (st.info && !st.spaceHeld && !st.textEdit && (st.tool === "step" || st.tool === "stamp") && !Konva.isDragging() && !Konva.isTransforming()) {
        const q = this.pointer();
        if (this.annAt(e.target, q) || e.target.getLayer() === uiLayer) scene.guides([]);
        else this.#placed(q, e.evt);
      }
      return;
    }
    const p = this.#drawnTo(this.pointer(), e.evt);
    const { kind, x0, y0 } = drawing;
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
      } else drawing.node = this.#marquee(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey && !drawing.adds), st.styles.area.shape === "ellipse" ? "ellipse" : undefined);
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
    const a = this.#draft(kind, x0, y0, p, e.evt.shiftKey, drawing.points, (drawing.strips ??= this.#strips()));
    drawing.node?.destroy();
    drawing.node = null;
    if (a?.type === "blur" && a.mode !== "solid") {
      // Not the real blur: that's a full-resolution filter run (and a cached canvas) on every
      // move, gigabytes on a big screen. The real one is made once, on release.
      const zoom = st.zoom;
      const n = new Konva.Shape({
        sceneFunc: (ctx, shape) => {
          ctx.beginPath();
          trace(ctx, a, a.w, a.h, st.px);
          ctx.fillStrokeShape(shape);
        },
        x: a.x, y: a.y, width: a.w, height: a.h, fill: "rgba(142,142,147,0.45)", stroke: "#FFFFFF", strokeWidth: 1.5 / zoom, dash: [6 / zoom, 4 / zoom], listening: false });
      uiLayer.add(n);
      drawing.node = n;
    } else if (a) {
      const all = [...scene.anns(), a];
      const n = buildNode(a.type === "line" && a.stack ? ({ ...a, side: 0 } as Ann) : a, "", scene.ctxFor(all, all.length - 1, scene.rctx(false)));
      n.listening(false);
      if (a.type === "highlight" || a.type === "spotlight" || (a.type === "pen" && a.highlight)) {
        // Multiply needs the image beneath it on the same canvas, and a spotlight the others.
        annLayer.add(n as Konva.Shape);
      } else uiLayer.add(n as Konva.Shape);
      if (a.type === "line") scene.slide(n as Konva.Shape, true);
      if (a.type === "callout") scene.bud(n as Konva.Group, a, p);
      if (a.type === "magnify") scene.come(n as Konva.Shape, a.sr > 16 * st.px);
      // With another there, the picture is dim already.
      if (a.type === "spotlight" && !scene.anns().some((o) => o.type === "spotlight")) scene.come(n as Konva.Shape, true);
      drawing.node = n;
    }
    annLayer.batchDraw();
    uiLayer.batchDraw();
  };

  onUp = (e: KEvent) => {
    const { st, s, scene, areaTool, text } = this.ed;
    this.#grip = null;
    if (st.tool === "words") return this.ed.words.up();
    if (areaTool.lift) return areaTool.endLift();
    if (this.ed.cutTool.drag) return this.ed.cutTool.up();
    const drawing = this.drawing;
    if (!drawing) return;
    const p = this.#drawnTo(this.pointer(), e.evt);
    scene.guides([]);
    const shown = scene.slid();
    const there = scene.budded();
    const came = scene.came();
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
    if (kind === "crop") {
      const r = snapRect(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey), st.imgW, st.imgH);
      st.cropDraft = null;
      if (r.w > 4 * st.px && r.h > 4 * st.px) s.commit((d) => st.setCrop(d, r));
      else scene.renderUi();
      return;
    }
    if (kind === "area") {
      if (st.styles.area.shape === "free") return this.#join(freeSelection(points ?? [], st.imgW, st.imgH));
      const r = snapRect(dragRect(x0, y0, p.x, p.y, e.evt.shiftKey && !drawing.adds), st.imgW, st.imgH);
      return this.#join(r.w >= 2 && r.h >= 2 ? (st.styles.area.shape === "ellipse" ? { ...r, mask: "ellipse" } : r) : null);
    }
    if (st.follows && !drawing.strips && !this.ed.words.done && !this.ed.words.error) {
      // Let go before the words were read: it waits for them.
      const id = st.info?.id;
      const shift = e.evt.shiftKey;
      this.ed.words.read().then(() => {
        if (st.info?.id !== id || st.tool !== kind) return;
        const late = this.#draft(kind, x0, y0, p, shift, points, this.#strips());
        if (late) s.addAnn({ ...late, id: newId() } as Ann);
      });
      scene.annLayer.batchDraw();
      return;
    }
    const a = this.#draft(kind, x0, y0, p, e.evt.shiftKey, points, drawing.strips ?? this.#strips());
    if (kind === "callout" && a?.type === "callout") {
      // Only a click: it opens beside the spot, out of it.
      const clicked = a.tail !== "none" && Math.hypot(p.x - x0, p.y - y0) <= 12 * st.px;
      text.start("callout", a.x, a.y, null, "", a, clicked ? 0 : there, clicked ? { x: x0, y: y0 } : null);
      return;
    }
    if (a) {
      const id = newId();
      this.ed.stack.fresh = a.type === "line" && a.stack ? id : null;
      s.addAnn({ ...a, id } as Ann);
      scene.settle(id, shown);
      if (a.type === "magnify" || a.type === "spotlight") scene.arrive(id, came);
    } else {
      scene.annLayer.batchDraw();
      // Only a click: on a stack's gap it keeps it.
      if (kind === "stack" && this.ed.stack.onGap(p)) this.ed.stack.keep();
      else scene.renderUi();
    }
  };

  /** Keeps a drag going, and ends it, over the top bar and the panels and past the window: the
   *  picture only hears of the mouse when it's on top. */
  outside = (e: KEvent) => {
    if (e.evt.button !== 0) return;
    const { stage } = this.ed.scene;
    const told = (evt: MouseEvent, then: (e: KEvent) => void) => {
      if (stage.content.contains(evt.target as Node | null)) return;
      stage.setPointersPositions(evt);
      then({ evt, target: stage } as unknown as KEvent);
    };
    const move = (evt: MouseEvent) => told(evt, this.onMove);
    const up = (evt: MouseEvent) => {
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", up, true);
      told(evt, this.onUp);
    };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
  };

  // ---- Polygon: click corners, then double-click, press Return, or click the first corner ----

  addPolyPoint(p: P, e: MouseEvent) {
    const { st } = this.ed;
    const pts = st.polyPts;
    if (pts && pts.length >= 6 && Math.hypot(p.x - pts[0], p.y - pts[1]) < 10 / st.zoom) return this.finishPoly();
    const at = this.#placed(p, e);
    st.polyPts = [...(pts ?? []), at.x, at.y];
    this.drawPolyPreview(e);
  }

  drawPolyPreview(e: MouseEvent) {
    const { st, scene } = this.ed;
    const { uiLayer } = scene;
    uiLayer.find(".poly").forEach((n) => n.destroy());
    const pts = st.polyPts;
    if (!pts) return;
    const p = this.#placed(this.pointer(), e);
    const s = st.styles.shape;
    const zoom = st.zoom;
    uiLayer.add(
      new Konva.Line({
        name: "poly",
        points: [...pts, p.x, p.y],
        closed: pts.length >= 4,
        ...(st.tool === "shape" ? { stroke: s.color, strokeWidth: s.width * st.px, fill: s.fill ?? undefined } : { stroke: "#1E8CFF", strokeWidth: 1.5 / zoom, dash: [5 / zoom, 5 / zoom], fill: "rgba(30,140,255,0.14)" }),
        lineJoin: "round",
        listening: false,
      }),
    );
    if (st.tool === "area") scene.march(uiLayer.findOne<Konva.Line>(".poly")!);
    uiLayer.add(new Konva.Circle({ name: "poly", x: pts[0], y: pts[1], radius: 5 / zoom, fill: "#FFFFFF", stroke: "#1E8CFF", strokeWidth: 2 / zoom, listening: false }));
    uiLayer.batchDraw();
  }

  finishPoly = () => {
    const { st, s, scene } = this.ed;
    const pts = st.polyPts;
    st.polyPts = null;
    scene.guides([]);
    scene.uiLayer.find(".poly").forEach((n) => n.destroy());
    if (!pts || pts.length < 6) return scene.renderUi();
    if (st.tool === "area") return this.#join(freeSelection(pts, st.imgW, st.imgH));
    if (st.tool !== "shape") {
      const paper = st.paper;
      const area = fromCorners(pts.map((v, i) => (i % 2 ? Math.min(Math.max(v, paper.y), paper.y + paper.h) : Math.min(Math.max(v, paper.x), paper.x + paper.w))));
      if (area.w < 3 * st.px || area.h < 3 * st.px) return scene.renderUi();
      const { highlighter, blur, spotlight } = st.styles;
      const id = newId();
      if (st.tool === "highlighter") s.addAnn({ id, type: "highlight", ...area, color: highlighter.color, shape: "polygon" });
      else if (st.tool === "blur") s.addAnn({ id, type: "blur", ...area, ...blur });
      else if (st.tool === "spotlight") s.addAnn({ id, type: "spotlight", ...area, ...spotlight });
      return;
    }
    const b = bounds(pts);
    const style = st.styles.shape;
    s.addAnn({ id: newId(), type: "shape", ...style, shape: "polygon", ...b, points: pts, rotation: 0, width: style.width * st.px });
  };

  /** Esc: the corners so far are dropped. */
  cancelPoly() {
    const { st, scene } = this.ed;
    st.polyPts = null;
    scene.guides([]);
    scene.uiLayer.find(".poly").forEach((n) => n.destroy());
    scene.uiLayer.batchDraw();
  }
}
