import Konva from "konva";

/** How long the canvas stays once nothing is on it: marks come and go while you work. */
const KEPT_FOR = 2000;

/** The layer for the editing marks: handles, marquees and previews. Most of the time there are
 *  none, and a canvas the size of the window takes about 50 MB on screen, so it has one only
 *  while there's something to draw. */
export class MarksLayer extends Konva.Layer {
  /** Out of sight: no canvas, whatever is on it. Draw the layer after changing it. */
  resting = false;
  #gone: ReturnType<typeof setTimeout> | undefined;

  /** Whether anything is on it. The transformer always is, but shows only around something. */
  get used() {
    return this.getChildren().some((c) => !(c instanceof Konva.Transformer) || c.nodes().length > 0);
  }

  #size(width: number, height: number) {
    const c = this.getCanvas();
    if (c.width === Math.floor(width * c.pixelRatio) && c.height === Math.floor(height * c.pixelRatio)) return;
    c.setSize(width, height);
  }

  #letGo() {
    clearTimeout(this.#gone);
    this.#gone = undefined;
    this.#size(0, 0);
    this.getHitCanvas().setSize(0, 0);
  }

  // Every way of drawing the layer comes through here first, so the canvas is there in time.
  drawScene(...args: Parameters<Konva.Layer["drawScene"]>) {
    const stage = this.getStage();
    if (this.resting || !stage) this.#letGo();
    else if (this.used) {
      clearTimeout(this.#gone);
      this.#gone = undefined;
      this.#size(stage.width(), stage.height());
    } else if (this.getCanvas().width) this.#gone ??= setTimeout(() => this.#letGo(), KEPT_FOR);
    return super.drawScene(...args);
  }

  drawHit(...args: Parameters<Konva.Layer["drawHit"]>) {
    return this.getCanvas().width ? super.drawHit(...args) : this;
  }

  destroy() {
    clearTimeout(this.#gone);
    return super.destroy();
  }
}
