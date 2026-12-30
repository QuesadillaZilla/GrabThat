// Which pointer shows over the picture: the tool's own on an empty part, Move over an item that a
// drag would move, and their own on handles. The drawings are in ../cursors.ts.
import Konva from "konva";
import { cursorCss, savedCursors, watchCursors, type CursorName, type CursorStyle, type StepLook } from "../cursors";
import type { Ed } from "./ed.svelte";
import { inkOn, type LineAnn } from "./doc";
import { labelBox, stepLabel } from "./render";
import { inMask } from "./selection";
import { nextStep } from "./steps";

/** The way a transformer's handle pulls, in degrees, before the item is turned. */
const WAY: Record<string, number> = { "middle-left": 0, "middle-right": 0, "top-left": 45, "bottom-right": 45, "top-center": 90, "bottom-center": 90, "top-right": 135, "bottom-left": 135 };

export type Does = "item" | "resize" | "turn" | "press";

export class Cursor {
  ed: Ed;
  style: CursorStyle = savedCursors();
  #css = "";
  #waiting = false;
  /** It's over the picture. */
  #here = false;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** Follows the choice made in Settings. */
  watch = () =>
    watchCursors((style) => {
      this.style = style;
      this.update();
    });

  moved = () => {
    this.#here = true;
    this.update();
  };
  left = () => {
    this.#here = false;
    this.ed.paint.hide();
  };

  /** What's under the pointer may have changed: looked at once, before the next frame. */
  update = () => {
    if (this.#waiting) return;
    this.#waiting = true;
    requestAnimationFrame(() => {
      this.#waiting = false;
      this.#look();
    });
  };

  #look() {
    const { scene, st, ptr, areaTool } = this.ed;
    if (!scene.stage) return;
    // What's being dragged or drawn keeps the pointer it started with.
    if (ptr.drawing || areaTool.lift || Konva.isDragging() || Konva.isTransforming()) return;
    const at = this.#here ? scene.stage.getPointerPosition() : null;
    const css = !st.info ? "" : at ? this.#over(scene.stage.getIntersection(at)) : st.tool === "words" ? "" : this.#draw(st.tool);
    if (css === this.#css) return;
    this.#css = css;
    // Read by the style in Editor.svelte, over what Konva sets for its handles.
    scene.stage.container().style.setProperty("--cursor", css || "default");
  }

  #over(node: Konva.Shape | null): string {
    const { ed } = this;
    const { st, scene, ptr } = ed;
    if (st.spaceHeld) return this.#draw("hand");
    const tool = st.tool;
    if (tool === "words") return ed.words.cursor(ptr.pointer());
    const p = ptr.pointer();
    const gap: LineAnn | null = node?.getAttr("ann")?.gap ? node.getAttr("ann") : null;
    // A tolerance stack's gap goes away from its arrows and back, and its label anywhere.
    if (gap && (node!.getLayer() === scene.uiLayer || ptr.annAt(node!, p))) {
      const b = labelBox(gap);
      const label = b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
      return label ? this.#draw("item") : this.#draw("resize", gap.gap!.flat ? 90 : 0);
    }
    if (node?.getLayer() === scene.uiLayer) {
      const does: Does | undefined = node.getAttr("does");
      if (does === "press") return "pointer";
      if (does) return this.#draw(does, 0);
      const name = node.name().split(" ")[0];
      if (name === "rotater") return this.#draw("turn");
      if (name in WAY) return this.#draw("resize", WAY[name] + scene.tr.rotation());
    }
    // These work on the whole picture, and a shape's corners go anywhere.
    if (tool === "crop" || tool === "cut" || st.polyPts) return this.#draw(tool);
    if (tool === "area" && st.area && inMask(st.area, st.area.mask, p.x, p.y)) return this.#draw("item");
    return this.#draw(node && ptr.annAt(node, p) ? "item" : tool);
  }

  #draw(name: CursorName | "stack", angle?: number): string {
    if (name === "stack") name = "arrow";
    if (name === "area" && this.ed.st.styles.area.shape === "wand") name = "wand";
    return cursorCss(this.style, name, { angle, step: name === "step" ? this.#next() : undefined });
  }

  /** The next step, as a click puts it down. */
  #next(): StepLook {
    const { st } = this.ed;
    const { color, textColor, shape, seq, size, opacity } = st.styles.step;
    return { text: stepLabel(seq, nextStep(st.doc.anns, st.styles.step, st.doc.patches)), color, ink: textColor ?? inkOn(color), shape, size: size * st.px * st.zoom, opacity };
  }
}
