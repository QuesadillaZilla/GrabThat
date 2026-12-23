// The document being edited and its undo history. Every change to the document goes through
// here, so each one is an undo step (or, for a slider drag, one step for the whole drag) and
// bumps `rev`, which says "the document changed" without comparing it.

import { emptyDoc, Histories, History, inkOn, insertAnn, moveAnn, reorderAnns, newId, raiseBlur, upgradeDoc, type Ann, type Doc } from "./doc";
import { POINT_FIELDS, SIDES, type EffectPreset } from "./effects";
import { calloutTextHeight } from "./render";
import type { StyledTool } from "./styles";
import { LEN, toolOf } from "./tools";
import type { Ed } from "./ed.svelte";

/** Fields that move or resize an annotation. */
const PLACE = ["x", "y", "w", "h", "x1", "y1", "x2", "y2", "points", "tails", "size", "sr"];

export function patchAnn(d: Doc, id: string, patch: Record<string, unknown>) {
  const a = d.anns.find((x) => x.id === id);
  if (!a) return;
  Object.assign(a, patch);
  // Moved or resized: no longer something the crop cut off.
  if (d.cropped.includes(id) && PLACE.some((k) => k in patch)) d.cropped = d.cropped.filter((c) => c !== id);
  if (a.type === "blur" && ("x" in patch || "w" in patch)) raiseBlur(d.anns, id);
  if (a.type === "callout") {
    // Keep the body tall enough for its text.
    const need = calloutTextHeight(a);
    if (need > a.h) a.h = need;
  }
}

export class Session {
  doc = $state<Doc>(emptyDoc());
  /** Bumps with each undo step (and undo/redo), for the toolbar buttons and autosave. */
  histTick = $state(0);
  /** Bumps with every change to the document, live ones included. */
  rev = $state(0);
  /** The rest of the editor; set once it's all made. */
  ed!: Ed;

  #history = new History();
  #parked = new Histories();
  #liveSnap: string | null = null;
  #liveFollow: (() => void) | null = null;
  #liveRelease = () => setTimeout(() => this.endLive(), 0); // after the slider's own `change`

  canUndo = $derived(this.histTick >= 0 && this.#history.canUndo);
  canRedo = $derived(this.histTick >= 0 && this.#history.canRedo);

  snap = () => JSON.stringify($state.snapshot(this.doc));

  /** A slider drag is under way. */
  get isLive() {
    return this.#liveSnap !== null;
  }

  /** Puts another document in (opening a capture, or drawing another one for a moment). */
  replace(d: Doc) {
    this.doc = d;
    this.rev++;
  }

  /** Puts the open capture's undo steps aside; call before another document replaces it. */
  parkHistory(id: number) {
    this.#parked.park(id, this.#history, this.snap());
    this.#history = new History();
  }

  /** Carries on with the capture's undo steps, once its document is in. Returns the pasted
   *  images they use. */
  resumeHistory(id: number): string[] {
    this.#history = this.#parked.take(id, this.snap());
    this.histTick++;
    return this.#history.pictures;
  }

  /** One undo step. Afterwards the page is redrawn, or fitted again if `then` says so (for
   *  changes to the page's size or the image itself). */
  commit(mutate: (d: Doc) => void, then: "follow" | "fit" = "follow") {
    const follow = then === "follow" ? this.ed.view.followPage() : null;
    this.#history.push(this.snap());
    mutate(this.doc);
    this.rev++;
    this.histTick++;
    if (follow) follow();
    else this.ed.view.fit();
  }

  undo() {
    const prev = this.#history.undo(this.snap());
    if (prev) this.#restore(prev);
  }
  redo() {
    const next = this.#history.redo(this.snap());
    if (next) this.#restore(next);
  }
  #restore(s: string) {
    const { st, view } = this.ed;
    const frame = (d: Doc) => JSON.stringify([d.crop, d.canvas.padding, d.cuts.length]);
    const before = frame(this.doc);
    const follow = view.followPage();
    this.replace(upgradeDoc(JSON.parse(s)));
    if (st.selectedIds.some((id) => !this.doc.anns.some((a) => a.id === id))) st.selectedIds = st.selectedIds.filter((id) => this.doc.anns.some((a) => a.id === id));
    this.histTick++;
    // The crop, padding or cuts changed: frame the picture again (which redraws it too).
    if (frame(this.doc) !== before) view.fit();
    else follow();
  }

  // ---- Live edits ----------------------------------------------------------------------------
  // Slider drags change the selection live; one undo step covers the whole drag. A slider
  // doesn't always send `change` (a click that doesn't move it, Tab through it), so the live
  // edit also ends when the pointer or key is let go: it must never stay open, or autosave
  // stops and its snapshot leaks into another capture's history.

  beginLive = () => {
    if (this.#liveSnap) return;
    this.#liveFollow = this.ed.view.followPage();
    this.#liveSnap = this.snap();
    window.addEventListener("pointerup", this.#liveRelease, true);
    window.addEventListener("keyup", this.#liveRelease, true);
    window.addEventListener("blur", this.#liveRelease);
  };
  endLive = () => {
    window.removeEventListener("pointerup", this.#liveRelease, true);
    window.removeEventListener("keyup", this.#liveRelease, true);
    window.removeEventListener("blur", this.#liveRelease);
    const was = this.#liveSnap;
    const follow = this.#liveFollow;
    this.#liveSnap = this.#liveFollow = null;
    // Only a real change is an undo step.
    if (was && was !== this.snap()) {
      this.#history.push(was);
      this.histTick++;
      follow?.();
    }
  };
  /** A change in the middle of a live edit: no undo step of its own, and no redraw. */
  live(mutate: (d: Doc) => void) {
    this.beginLive();
    mutate(this.doc);
    this.rev++;
  }

  // ---- Edits -----------------------------------------------------------------------------------

  update(id: string, patch: Record<string, unknown>) {
    this.commit((d) => patchAnn(d, id, patch));
  }

  /** Adds an annotation, selected unless `select` is false. */
  addAnn(a: Ann, select = true) {
    // Selected first, so the one redraw after the change shows its handles.
    if (select) this.ed.st.selectedId = a.id;
    this.commit((d) => insertAnn(d.anns, a));
  }

  removeAnn(id: string) {
    const { st } = this.ed;
    if (st.selectedId === id) st.selectedId = null;
    this.commit((d) => (d.anns = d.anns.filter((a) => a.id !== id)));
  }

  removeSelected() {
    const { st } = this.ed;
    const ids = st.picked.map((a) => a.id);
    if (!ids.length) return;
    st.selectedIds = [];
    this.commit((d) => (d.anns = d.anns.filter((a) => !ids.includes(a.id))));
  }

  duplicateSelected() {
    const { st } = this.ed;
    if (!st.selected) return;
    const off = 16 * st.px;
    const copies = JSON.parse(JSON.stringify($state.snapshot(st.picked))) as Ann[];
    for (const copy of copies) Object.assign(copy, moveAnn(copy, off, off), { id: newId() });
    st.selectedIds = copies.map((c) => c.id);
    this.commit((d) => d.anns.push(...copies));
  }

  /** Moves annotations together, as one undo step. */
  move(ids: string[], dx: number, dy: number) {
    this.commit((d) => {
      for (const id of ids) {
        const a = d.anns.find((x) => x.id === id);
        if (a) patchAnn(d, id, moveAnn(a, dx, dy));
      }
    });
  }

  /** ⌘A: everything drawn on the picture. */
  selectAll() {
    const { st } = this.ed;
    const ids = st.touching(null);
    if (!ids.length) return;
    this.ed.pickTool("select");
    st.selectedIds = ids;
    this.ed.scene.renderUi();
  }

  nudge(dx: number, dy: number) {
    const ids = this.ed.st.picked.map((a) => a.id);
    if (ids.length) this.move(ids, dx, dy);
  }

  /** Moves the selection one step in front of (1) or behind (-1) its neighbor. */
  reorder(dir: 1 | -1) {
    const ids = this.ed.st.picked.map((a) => a.id);
    if (ids.length) this.commit((d) => reorderAnns(d.anns, ids, dir));
  }

  /** Highlight's "Draw with". It sets how the next one is drawn, so picking it lets go of the
   *  selection and the panel shows the tool again. */
  pickMark = (id: string) => {
    if (this.ed.st.selected) {
      this.ed.st.selectedId = null;
      this.ed.scene.renderUi();
    }
    this.setProp("draw", id);
  };

  /** What a panel's setting changes on one annotation, or null if it has no such setting.
   *  `value` is in points. */
  #patchFor(a: Ann, key: string, value: unknown, mixed = false): Record<string, unknown> | null {
    const { px, many } = this.ed.st;
    if (mixed && key === "color") {
      // In a mix, "color" is each one's main color. A callout's is its fill.
      if (a.type === "callout") return { fill: value, textColor: inkOn(String(value)) };
      if (a.type === "blur") return null;
    }
    if (many && !(key in a) && !(key === "shape" && a.type === "highlight")) return null;
    const patch: Record<string, unknown> = { [key]: LEN.has(key) && typeof value === "number" ? value * px : value };
    if (key === "shape" && a.type === "shape" && value === "polygon" && a.points.length === 0) {
      const { x, y, w, h } = a;
      patch.points = [x, y, x + w, y, x + w, y + h, x, y + h];
    }
    return patch;
  }

  /** Changes a property: on the selection if there is one, and as the tool's default. */
  setProp = (key: string, v: unknown, live = false) => {
    const { st } = this.ed;
    const t = st.panelTool;
    if (t && key in st.styles[t]) {
      (st.styles[t] as Record<string, unknown>)[key] = v;
    }
    const patches = st.picked.map((a) => [a.id, this.#patchFor(a, key, v, !t)] as const);
    if (!patches.some(([, p]) => p)) return;
    const apply = (d: Doc) => patches.forEach(([id, p]) => p && patchAnn(d, id, p));
    if (live) {
      this.live(apply);
      this.ed.scene.render();
    } else this.commit(apply);
  };

  applyQuick(t: StyledTool, style: Record<string, unknown>) {
    const { st } = this.ed;
    Object.assign(st.styles[t], style);
    const patches = st.picked
      .filter((a) => toolOf(a) === t)
      .map((a) => {
        const keys = Object.entries(style).filter(([k]) => k !== "draw" && !(k === "shape" && a.type === "pen"));
        return [a.id, Object.assign({}, ...keys.map(([k, v]) => this.#patchFor(a, k, v))) as Record<string, unknown>] as const;
      });
    if (patches.length) this.commit((d) => patches.forEach(([id, p]) => patchAnn(d, id, p)));
  }

  // ---- Canvas (the Image tab) ------------------------------------------------------------------

  setCanvas = (key: keyof Doc["canvas"], v: unknown, live = false) => {
    if (live) {
      this.live((d) => ((d.canvas as Record<string, unknown>)[key] = v));
      this.ed.view.fit();
    } else this.commit((d) => ((d.canvas as Record<string, unknown>)[key] = v), "fit");
  };

  /** The output scale, while its slider moves: it changes no pixels, only the size given. */
  setScaleLive(v: number) {
    this.live((d) => (d.canvas.scale = v));
  }

  /** Applies an effect preset (sizes in points), keeping the output scale. */
  applyEffect(p: EffectPreset) {
    const px = this.ed.st.px;
    this.commit((d) => {
      const next = { ...emptyDoc().canvas, scale: d.canvas.scale, beyond: d.canvas.beyond, ...p.canvas };
      for (const k of POINT_FIELDS) next[k] = (next[k] as number) * px;
      d.canvas = next;
    }, "fit");
  }

  toggleSide(side: string) {
    const px = this.ed.st.px;
    this.commit((d) => {
      const has = d.canvas.tornSides.includes(side);
      d.canvas.tornSides = SIDES.map((s) => s.id)
        .filter((id) => (id === side ? !has : d.canvas.tornSides.includes(id)))
        .join("");
      // Torn edges look best with a little room and a soft shadow around them.
      if (!has && d.canvas.padding < 16 * px) d.canvas.padding = 16 * px;
    }, "fit");
  }

  toggleShadow() {
    const px = this.ed.st.px;
    this.commit((d) => {
      d.canvas.shadow = !d.canvas.shadow;
      // A shadow needs room around the image.
      if (d.canvas.shadow && d.canvas.padding < 24 * px) d.canvas.padding = 24 * px;
    });
  }

  resetCanvas() {
    this.commit((d) => (d.canvas = { ...emptyDoc().canvas, scale: d.canvas.scale }));
  }
}
