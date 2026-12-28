// The layer with the picture and every annotation on it. Drawing it all takes longer than a frame
// once there are many (shadows above all), so while something is dragged only that is drawn again:
// what's beneath and above it is drawn from still pictures, made when the drag begins.

import Konva from "konva";
import { SceneCanvas } from "konva/lib/Canvas";
import type { Rect } from "./doc";
import { split } from "./stills";

type Item = Konva.Group | Konva.Shape;
/** Something to draw: an item, or a still of several. */
type Step = Item | SceneCanvas;
/** Stills are as big as the window, about 20 MB each. What needs more than these is drawn itself. */
const MAX_STILLS = 4;

/** Highlights darken what's under them, so they can't be drawn before it's there. */
const blends = (n: Item) => n.globalCompositeOperation() !== "source-over";

export class ItemsLayer extends Konva.Layer {
  #moving: Set<Item> | null = null;
  #box: (n: Item) => Rect | null = () => null;
  #steps: Step[] | null = null;
  /** How the stills were drawn: the view, and the canvas. */
  #as = "";

  /** Only these change until `release`. */
  hold(moving: Item[], box: (n: Item) => Rect | null) {
    this.release();
    this.#moving = new Set(moving);
    this.#box = box;
  }

  /** Whether stills are being drawn (for tools/measure/drag.swift). */
  get holding() {
    return !!this.#steps;
  }

  /** Everything is drawn itself again. */
  release() {
    this.#moving = null;
    this.#drop();
  }

  #drop() {
    for (const s of this.#steps ?? []) if (s instanceof SceneCanvas) s.setSize(0, 0);
    this.#steps = null;
  }

  #make(canvas: SceneCanvas): Step[] {
    const parts = split(this.getChildren() as Item[], this.#moving!, blends, this.#box);
    const lists = parts.filter((p) => Array.isArray(p) && p.length > 1) as Item[][];
    const kept = new Set(lists.sort((a, b) => b.length - a.length).slice(0, MAX_STILLS));
    return parts.flatMap((p): Step[] => {
      if (!Array.isArray(p)) return [p];
      if (!kept.has(p)) return p;
      const still = new SceneCanvas({ width: canvas.width / canvas.pixelRatio, height: canvas.height / canvas.pixelRatio, pixelRatio: canvas.pixelRatio });
      for (const n of p) n.drawScene(still);
      return [still];
    });
  }

  _drawChildNodes(method: string, canvas: SceneCanvas, top?: Konva.Node) {
    if (!this.#moving || method !== "drawScene" || canvas !== this.getCanvas() || !canvas.width || !canvas.height)
      return super._drawChildNodes(method, canvas, top);
    const as = [...this.getAbsoluteTransform().getMatrix(), canvas.width, canvas.height].join();
    if (as !== this.#as) this.#drop(); // zoomed or moved along
    this.#as = as;
    this.#steps ??= this.#make(canvas);
    const c = canvas.getContext()._context;
    for (const s of this.#steps) {
      if (!(s instanceof SceneCanvas)) {
        s.drawScene(canvas, top);
        continue;
      }
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(s._canvas, 0, 0);
      c.restore();
    }
  }

  destroy() {
    this.release();
    return super.destroy();
  }
}
