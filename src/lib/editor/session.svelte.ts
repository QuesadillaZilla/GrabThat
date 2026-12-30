// The document being edited and its undo history. Every change to the document goes through
// here, so each one is an undo step (or, for a slider drag, one step for the whole drag) and
// bumps `rev`, which says "the document changed" without comparing it.

import { neverClear, solid } from "./color";
import type { Adjust } from "./adjust";
import { reshade, type OwnShadow, type Shadow } from "./shadow";
import { DIM, emptyDoc, Histories, History, inkOn, insertAnn, moveAnn, reorderAnns, newId, raiseBlur, shareDim, upgradeDoc, type Ann, type CalloutAnn, type Doc, type LabelShape, type LineLabel } from "./doc";
import { KEPT, POINT_FIELDS, SIDES, type EffectPreset } from "./effects";
import { alignMoves, around, spaceMoves, type AlignTo } from "./lineup";
import { calloutTextHeight, lineBox, textSize } from "./render";
import { reshaped, spaceFor } from "./callout";
import { copies, kindOf, mates, sharedKey, tidyGroups, unitsOf } from "./several";
import { canFollow, fromRows, ROOM } from "./region";
import type { FollowTool } from "./state.svelte";
import { LABEL_KEYS, type StyledTool } from "./styles";
import { attached, closeUp, inStack, markStack, type Ends } from "./stack";
import { holdGap, isGap } from "./stackGap";
import { holdJoints, setPlace } from "./stackOrder";
import { LEN, toolOf } from "./tools";
import { hasAngle, sameTurn, setAngle, turnBy, turnDoc, turnRect, type TurnOp } from "./turn";
import type { Ed } from "./ed.svelte";

/** Fields that move or resize an annotation. */
const PLACE = ["x", "y", "w", "h", "x1", "y1", "x2", "y2", "points", "tails", "size", "sr", "rotation"];

export function patchAnn(d: Doc, id: string, patch: Record<string, unknown>) {
  const a = d.anns.find((x) => x.id === id);
  if (!a) return;
  const was = a.type === "callout" ? { ...a } : null;
  Object.assign(a, patch);
  // Moved or resized: no longer something the crop cut off.
  if (d.cropped.includes(id) && PLACE.some((k) => k in patch)) d.cropped = d.cropped.filter((c) => c !== id);
  if (a.type === "spotlight" && DIM.some((k) => k in patch)) shareDim(d.anns, a);
  if (a.type === "blur" && ("x" in patch || "w" in patch)) raiseBlur(d.anns, id);
  if (a.type === "callout") {
    // The space around the words goes with their size.
    if (was && was.size !== a.size && !("space" in patch)) a.space = spaceFor(a.space, was.size, a.size);
    // Boxed again for another shape or space, unless it's told how big to be.
    if (was && !("w" in patch || "h" in patch) && (["shape", "points", "space"] as const).some((k) => was[k] !== a[k])) Object.assign(a, reshaped(a, was as CalloutAnn));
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
  /** The undo step of the live edit that just ended: `histTick` as it was then. */
  #liveStep: number | null = null;
  #liveRelease = () => setTimeout(() => this.endLive(), 0); // after the slider's own `change`

  canUndo = $derived(this.histTick >= 0 && this.#history.canUndo);
  canRedo = $derived(this.histTick >= 0 && this.#history.canRedo);

  snap = () => JSON.stringify($state.snapshot(this.doc));

  /** A slider drag is under way. */
  get isLive() {
    return this.#liveSnap !== null;
  }

  /** The document as the live edit found it, or null without one. */
  get liveFrom(): Doc | null {
    return this.#liveSnap === null ? null : JSON.parse(this.#liveSnap);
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

  /** A tolerance stack's letters, the lines at its joints, then its gap, which reads the letters. */
  #keepStack(): boolean {
    const marked = markStack(this.doc.anns, this.ed.stack.set.colors);
    const joined = holdJoints(this.doc.anns);
    return holdGap(this.doc.anns) || joined || marked;
  }

  /** One undo step. Afterwards the page is redrawn, or fitted again if `then` says so (for
   *  changes to the page's size or the image itself). */
  commit(mutate: (d: Doc) => void, then: "follow" | "fit" = "follow") {
    const follow = then === "follow" ? this.ed.view.followPage() : null;
    this.#history.push(this.snap());
    this.ed.st.sinceToast++;
    mutate(this.doc);
    this.#keepStack();
    this.rev++;
    this.histTick++;
    if (follow) follow();
    else this.ed.view.fit();
  }

  undo() {
    const prev = this.#history.undo(this.snap());
    if (!prev) return;
    this.ed.st.sinceToast--;
    this.#restore(prev);
  }
  redo() {
    const next = this.#history.redo(this.snap());
    if (!next) return;
    this.ed.st.sinceToast++;
    this.#restore(next);
  }
  #restore(s: string) {
    const { st, view } = this.ed;
    const turned = $state.snapshot(this.doc.turn);
    const frame = (d: Doc) => JSON.stringify([d.turn, !st.bare() && [d.crop, d.canvas.padding], d.cuts.map((c) => [c.axis, c.at, c.size, c.gap])]);
    const before = frame(this.doc);
    const zoom = st.zoom;
    const follow = view.followPage();
    this.replace(upgradeDoc(JSON.parse(s)));
    // The list may be another one now.
    if (frame(this.doc) !== before) st.cutOpts.pick = -1;
    if (!sameTurn(turned, this.doc.turn)) {
      this.#dropMarks();
      st.cropStart = $state.snapshot(this.doc.crop);
    }
    if (st.selectedIds.some((id) => !this.doc.anns.some((a) => a.id === id))) st.selectedIds = st.selectedIds.filter((id) => this.doc.anns.some((a) => a.id === id));
    this.histTick++;
    // The crop, padding or cuts changed: frame the picture again (which redraws it too).
    if (frame(this.doc) !== before) view.fit();
    else follow();
    const op = (["left", "right", "side", "down"] as const).find((o) => sameTurn(turnBy(turned, o), this.doc.turn));
    if (op) view.swing(op, zoom);
  }

  // ---- Live edits ----------------------------------------------------------------------------
  // Slider drags change the selection live; one undo step covers the whole drag. A slider
  // doesn't always send `change` (a click that doesn't move it, Tab through it), so the live
  // edit also ends when the pointer or key is let go: it must never stay open, or autosave
  // stops and its snapshot leaks into another capture's history.

  /** `hold`: until `endLive`, as while words are typed in the panel, not until a key is let go. */
  beginLive = (hold: unknown = false) => {
    if (this.#liveSnap) return;
    this.#liveFollow = this.ed.view.followPage();
    this.#liveSnap = this.snap();
    this.#liveStep = null;
    if (hold === true) return;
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
    if (was && this.#keepStack()) {
      this.rev++;
      this.ed.scene.render();
    }
    // Only a real change is an undo step.
    if (was && was !== this.snap()) {
      this.#history.push(was);
      this.ed.st.sinceToast++;
      this.#liveStep = ++this.histTick;
      follow?.();
    }
  };
  /** Takes back the live edit that just ended, and forgets it: neither undo nor redo has it. */
  forgetLive = () => {
    if (this.#liveStep !== this.histTick) return;
    const prev = this.#history.forget();
    if (!prev) return;
    this.ed.st.sinceToast--;
    this.#restore(prev);
  };
  /** Takes back everything since the live edit began. */
  cancelLive = () => {
    const was = this.#liveSnap;
    const follow = this.#liveFollow;
    if (!was) return;
    if (was !== this.snap()) {
      this.replace(upgradeDoc(JSON.parse(was)));
      follow?.();
    }
    this.endLive();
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
    if (select) {
      this.ed.st.selectedId = a.id;
      // Its properties, even if the Image settings were showing.
      this.ed.st.panelTab = "tool";
    }
    this.commit((d) => insertAnn(d.anns, a));
  }

  removeAnn(id: string) {
    const { st } = this.ed;
    if (st.selectedId === id) st.selectedId = null;
    this.#remove([id]);
  }

  removeSelected() {
    const { st } = this.ed;
    const ids = st.picked.map((a) => a.id);
    if (!ids.length) return;
    st.selectedIds = [];
    this.#remove(ids);
  }

  #remove(ids: string[]) {
    this.commit((d) => {
      this.closeStack(d, ids);
      d.anns = d.anns.filter((a) => !ids.includes(a.id));
    });
  }

  /** Within a change that takes these out of a tolerance stack: the ones after them close up. */
  closeStack(d: Doc, ids: string[]) {
    const moves = closeUp($state.snapshot(d.anns) as Ann[], new Set(ids));
    for (const a of [...d.anns]) {
      const by = moves.get(a.id);
      if (by) patchAnn(d, a.id, moveAnn(a, by.dx, by.dy));
    }
  }

  duplicateSelected() {
    const { st } = this.ed;
    if (!st.selected) return;
    const off = 16 * st.px;
    const more = copies($state.snapshot(st.picked) as Ann[]);
    for (const a of more) Object.assign(a, moveAnn(a, off, off));
    st.selectedIds = more.map((a) => a.id);
    this.commit((d) => d.anns.push(...more));
  }

  /** Moves annotations together, as one undo step. A tolerance stack's arrows take the ones attached
   *  to them along, unless they go `alone`. */
  move(ids: string[], dx: number, dy: number, alone = false) {
    this.#moveEach(ids.map((id) => ({ id, dx, dy })), alone);
  }

  /** Changes an arrow's ends. In a tolerance stack, the ones attached to it follow. */
  pull(id: string, patch: Ends & Record<string, unknown>) {
    this.commit((d) => {
      const rest = attached($state.snapshot(d.anns) as Ann[], new Map([[id, patch]]));
      patchAnn(d, id, patch);
      for (const [other, ends] of rest) patchAnn(d, other, ends);
    });
  }

  /** Puts an arrow of a tolerance stack at another place in the order (from 0). */
  setPlace(id: string, to: number) {
    this.commit((d) => setPlace(d.anns, id, to, this.ed.stack.set.colors));
  }

  /** What's locked stays where it is. */
  #moveEach(all: { id: string; dx: number; dy: number }[], alone = false) {
    const moves = all.filter((m) => !this.doc.anns.find((a) => a.id === m.id)?.locked);
    if (!moves.length) return;
    this.commit((d) => {
      const ends = new Map<string, Ends>();
      for (const { id, dx, dy } of moves) {
        const a = d.anns.find((x) => x.id === id);
        if (a && inStack(a)) ends.set(id, moveAnn(a, dx, dy) as Ends);
      }
      const rest = alone || !ends.size ? [] : attached($state.snapshot(d.anns) as Ann[], ends);
      for (const { id, dx, dy } of moves) {
        const a = d.anns.find((x) => x.id === id);
        if (a) patchAnn(d, id, moveAnn(a, dx, dy));
      }
      for (const [id, e] of rest) patchAnn(d, id, e);
    });
  }

  /** Lines the selection up along an edge or its middle, or spaces it evenly across or down. A
   *  group goes as one, unless it's all that's selected: then it's what's in it. */
  lineUp(to: AlignTo | "across" | "down") {
    const { picked, px, grouped } = this.ed.st;
    const units = grouped ? picked.map((a) => [a]) : unitsOf(picked);
    const boxes = units.map((u) => around(u.map((a) => lineBox(a, px))));
    const by = to === "across" ? spaceMoves(boxes, "x") : to === "down" ? spaceMoves(boxes, "y") : alignMoves(boxes, to);
    const moves = units.flatMap((u, i) => u.map((a) => ({ id: a.id, ...by[i] }))).filter((m) => Math.hypot(m.dx, m.dy) > 0.001);
    if (moves.length) this.#moveEach(moves); // already lined up: nothing to undo
  }

  /** Changes several, each its own way, as one undo step. */
  updateEach(patches: (readonly [string, Record<string, unknown>])[]) {
    if (patches.length) this.commit((d) => patches.forEach(([id, p]) => patchAnn(d, id, p)));
  }

  // ---- Groups and locks --------------------------------------------------------------------------

  /** ⌘G: the selection becomes one group. Groups in it are taken up into it. */
  group = () => {
    const { st } = this.ed;
    if (!st.canGroup) return;
    const ids = st.selectedIds;
    const g = newId();
    this.commit((d) => {
      for (const a of d.anns) if (ids.includes(a.id)) a.group = g;
      tidyGroups(d.anns);
    });
    st.flash("Grouped. Double-click to reach one item inside", 2600);
  };

  /** ⇧⌘G: takes the selected groups apart. */
  ungroup = () => {
    const { st } = this.ed;
    const groups = new Set(st.picked.flatMap((a) => a.group ?? []));
    if (!groups.size) return;
    const ids = this.doc.anns.filter((a) => a.group && groups.has(a.group)).map((a) => a.id);
    st.selectedIds = [...new Set([...st.selectedIds, ...ids])];
    this.commit((d) => d.anns.forEach((a) => a.group && groups.has(a.group) && delete a.group));
    st.flash("Ungrouped");
  };

  /** ⌘L: locks the selection, or unlocks it if it all is. A group is locked as one. */
  toggleLock = () => {
    const { st } = this.ed;
    if (!st.selected) return;
    const lock = st.loose.length > 0;
    const ids = new Set(st.selectedIds.flatMap((id) => mates(this.doc.anns, id)));
    if (lock) st.selectedIds = [];
    this.commit((d) => {
      for (const a of d.anns)
        if (ids.has(a.id)) {
          if (lock) a.locked = true;
          else delete a.locked;
        }
    });
    st.flash(lock ? "Locked. Clicks go through it. Right-click to reach it" : "Unlocked", lock ? 3000 : 1800);
  };

  /** Selects everything of the same kind as `a`, wherever it is, except what's locked. */
  selectKind(a: Ann) {
    const { st, scene } = this.ed;
    const kind = kindOf(a);
    st.selectedIds = this.doc.anns.filter((x) => !x.locked && kindOf(x) === kind).map((x) => x.id);
    scene.renderUi();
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
      if (a.type === "callout") return { fill: solid(String(value)), textColor: inkOn(String(value)) };
    }
    if (mixed && !sharedKey(a, key)) return null;
    if (many && !(key in a) && !(key === "shape" && (a.type === "highlight" || a.type === "blur"))) return null;
    // A polygon is drawn: one of these without corners can't become one.
    if (key === "shape" && value === "polygon" && (a.type === "highlight" || a.type === "blur" || a.type === "spotlight") && !a.pts) return null;
    if (typeof value === "string" && value.length === 9 && value[0] === "#" && neverClear(a.type)) value = solid(value);
    const patch: Record<string, unknown> = { [key]: LEN.has(key) && typeof value === "number" ? value * px : value };
    if (key === "shape" && a.type === "shape" && value === "polygon" && a.points.length === 0) {
      const { x, y, w, h } = a;
      patch.points = [x, y, x + w, y, x + w, y + h, x, y + h];
    }
    // Strips are straight or rounded: any other shape covers the whole box.
    if (key === "shape" && "rows" in a && !canFollow(value)) patch.rows = undefined;
    return patch;
  }

  /** The shape of a highlight, blur or spotlight. A polygon is drawn, so picking that lets go of
   *  the selection and the panel shows the tool again. */
  pickShape = (id: string) => {
    const { st } = this.ed;
    if (id === "polygon" && st.selected && st.tool !== "select") {
      st.selectedId = null;
      this.ed.scene.renderUi();
    }
    this.setProp("shape", id);
  };

  /** Whether "Follow the text" is on: for the mark selected, or else the tool. */
  get followOn() {
    const { st } = this.ed;
    return st.selected ? "rows" in st.selected && !!st.selected.rows : !!st.follows;
  }

  /** Turns following the text on or off. A mark that's selected changes along: to strips over the
   *  words in its box, or back to all of it. */
  async flipFollow() {
    const { st, words } = this.ed;
    const t = st.panelTool as FollowTool;
    const on = !this.followOn;
    st.follow[t] = on;
    const a = st.single;
    if (a && (a.type === "highlight" || a.type === "blur" || a.type === "spotlight")) {
      if (!on) return this.update(a.id, { rows: undefined });
      await words.read();
      if (st.single?.id !== a.id) return;
      const found = words.follower(ROOM[t])?.within(a);
      if (!found) return st.flash("No words in there");
      this.update(a.id, { shape: canFollow(a.shape) ? a.shape : "rect", pts: undefined, ...fromRows(found) });
    } else if (on) {
      if (t === "highlighter" && st.styles.highlighter.draw !== "shape") this.pickMark("shape");
      if (!canFollow(st.styles[t].shape)) this.setProp("shape", "rect");
    }
  }

  /** A polygon that's half drawn goes when the tool no longer draws polygons. */
  #dropCorners() {
    const { st, ptr } = this.ed;
    if (st.polyPts && !st.corners) ptr.cancelPoly();
  }

  /** Changes a property: on the selection if there is one, and as the tool's default. */
  setProp = (key: string, v: unknown, live = false) => {
    const { st } = this.ed;
    const t = st.panelTool;
    // One in a tolerance stack changes alone, but the next ones keep its size. Its gap is only itself.
    const { stack } = this.ed;
    if (t && key in st.styles[t] && (!stack.picked || (stack.carries(key) && !st.picked.every(isGap)))) {
      // The space around a callout's words goes with their size.
      if (t === "callout" && key === "size") st.styles.callout.space = spaceFor(st.styles.callout.space, st.styles.callout.size, v as number);
      (st.styles[t] as Record<string, unknown>)[key] = v;
      this.#dropCorners();
    }
    const patches = st.picked.map((a) => [a.id, this.#patchFor(a, key, v, !t)] as const);
    if (!patches.some(([, p]) => p)) return;
    const apply = (d: Doc) => patches.forEach(([id, p]) => p && patchAnn(d, id, p));
    if (live) {
      this.live(apply);
      this.ed.scene.render();
    } else this.commit(apply);
  };

  /** Changes the label of a line, or only its words, on the selection and as the tool's default. Words
   *  put a label there, and a label has some words to start with. */
  setLabel(to: { label?: LabelShape; text?: string }, live = false) {
    const { st } = this.ed;
    const t = st.panelTool;
    const given = (a: Partial<LineLabel>) => ({
      ...to,
      ...(to.text && !to.label && (a.label ?? "none") === "none" ? { label: "rounded" as const } : {}),
      ...(to.label && to.label !== "none" && to.text === undefined && !a.text?.trim() ? { text: "Label" } : {}),
    });
    if (t === "arrow" || t === "line") Object.assign(st.styles[t], given(st.styles[t]));
    const patches = st.picked.flatMap((a) => (a.type === "line" ? [[a.id, given(a)] as const] : []));
    if (!patches.length) return;
    if (live) {
      this.live((d) => patches.forEach(([id, p]) => patchAnn(d, id, p)));
      this.ed.scene.render();
    } else this.updateEach(patches);
  }

  /** Changes some settings of the shadow, on everything selected that has one on, and as the
   *  tool's default. Each keeps its other settings. */
  setShadow(to: Partial<OwnShadow>, live = false) {
    const { st } = this.ed;
    const t = st.panelTool;
    if (t && "shadow" in st.styles[t] && !this.ed.stack.picked) st.styles[t].shadow = reshade(st.vals.shadow as Shadow, to);
    const change = st.picked.flatMap((a) => ("shadow" in a && a.shadow ? [[a.id, { shadow: reshade(a.shadow, to) }] as const] : []));
    if (!change.length) return;
    const apply = (d: Doc) => change.forEach(([id, p]) => patchAnn(d, id, p));
    if (live) {
      this.live(apply);
      this.ed.scene.render();
    } else this.commit(apply);
  }

  applyQuick(t: StyledTool, style: Record<string, unknown>) {
    const { st } = this.ed;
    // Folded's words start at the left: that goes with it when another look takes its place.
    const from = (was: object) => (t === "callout" && !("align" in style) && "shape" in was && was.shape === "folded" ? { ...style, align: "center" } : style);
    Object.assign(st.styles[t], from(st.styles[t]));
    this.#dropCorners();
    const patches = st.picked
      .filter((a) => toolOf(a) === t)
      .map((a) => {
        // An arrow's words stay its own: a style without a label only hides them, for when it has one again.
        const kept = (k: string) => a.type === "line" && ((style.label === "none" && k !== "label" && LABEL_KEYS.includes(k)) || (k === "text" && !!a.text?.trim()));
        const keys = Object.entries(from(a)).filter(([k]) => k !== "draw" && !(k === "shape" && a.type === "pen") && !kept(k));
        const patch: Record<string, unknown> = Object.assign({}, ...keys.map(([k, v]) => this.#patchFor(a, k, v)));
        return [a.id, patch] as const;
      });
    if (patches.length) this.commit((d) => patches.forEach(([id, p]) => patchAnn(d, id, p)));
    st.applied = { ...st.applied, [t]: st.lookOf(t) };
  }

  /** The angle of the one selected, in degrees, around its middle. */
  setAngle(deg: number, live = false) {
    const a = this.ed.st.single;
    if (!a || a.locked || !hasAngle(a)) return;
    const patch = setAngle(a, deg, textSize);
    if (live) {
      this.live((d) => patchAnn(d, a.id, patch));
      this.ed.scene.render();
    } else this.update(a.id, patch);
  }

  // ---- Turning the picture -----------------------------------------------------------------------

  /** What's marked but not yet done belongs to the picture as it was. */
  #dropMarks() {
    const { st, ptr } = this.ed;
    if (st.polyPts) ptr.cancelPoly();
    st.area = st.cropDraft = null;
    this.ed.paint.hide();
    st.redact.items = null;
  }

  /** Turns or flips the picture with everything on it, as one undo step. */
  turn(op: TurnOp) {
    const { st, text, scene } = this.ed;
    if (st.textEdit) text.finish(true);
    this.endLive();
    scene.syncBase();
    const orig = scene.origCanvas;
    if (!orig) return;
    this.#dropMarks();
    if (st.cropStart) st.cropStart = turnRect(op, { w: st.imgW, h: st.imgH }, st.cropStart);
    const zoom = st.zoom;
    this.commit((d) => turnDoc(d, op, { w: orig.width, h: orig.height }, textSize), "fit");
    this.ed.view.swing(op, zoom);
  }

  // ---- Canvas (the Image tab) ------------------------------------------------------------------

  setCanvas = (key: keyof Doc["canvas"], v: unknown, live = false) => {
    if (live) {
      this.live((d) => ((d.canvas as Record<string, unknown>)[key] = v));
      this.ed.view.fit();
    } else this.commit((d) => ((d.canvas as Record<string, unknown>)[key] = v), "fit");
  };

  /** Changes the picture's colors: some of the adjustments, or all of them. */
  setAdjust(to: Partial<Adjust>, live = false) {
    const change = (d: Doc) => void Object.assign(d.adjust, to);
    if (live) {
      this.live(change);
      this.ed.scene.render();
    } else this.commit(change);
  }

  /** Shows the picture as it was taken, or as it's been changed again. */
  peek(on: boolean) {
    if (this.ed.st.peek === on) return;
    this.ed.st.peek = on;
    this.ed.scene.render();
  }

  /** Applies an effect preset (sizes in points), keeping the output size. */
  applyEffect(p: EffectPreset) {
    const px = this.ed.st.px;
    this.commit((d) => {
      const next = { ...emptyDoc().canvas, ...p.canvas, ...Object.fromEntries(KEPT.map((k) => [k, d.canvas[k]])) };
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
      if (!has && d.canvas.edge !== "fade" && d.canvas.padding < 16 * px) d.canvas.padding = 16 * px;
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
}
