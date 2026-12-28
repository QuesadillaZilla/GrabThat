// The view: zoom, panning, and where the picture sits in the window. The canvas runs on under
// the top bar and the side panels, so a zoomed-in picture shows through them; the view (where
// pictures are framed and centered) is the part they don't cover.

import { tick } from "svelte";
import type { Rect } from "./doc";
import type { Ed } from "./ed.svelte";
import { sameRect } from "./state.svelte";
import type { TurnOp } from "./turn";
import { menuScale, onMenuSize } from "../menuSize";
import { still } from "../motion";
import { editorTips } from "../tips";

/** Room left around a fitted picture, and under it while the tips show, so they don't cover it. */
const EDGE = 16;
const TIP = 48;
/** How far past its actual size fitting enlarges a picture. Small ones would only get blurry. */
const GROW = 2;

/** Below this the whole side panel would leave the picture hardly any room. */
const small = matchMedia("(max-width: 760px)");
const wanted = () => localStorage.getItem("grabthat.panel") !== "off";

export class Viewport {
  ed: Ed;
  /** The top bar, the canvas's element, the side panel and a tall picture's map. */
  bar = $state<HTMLElement>();
  host = $state<HTMLDivElement>();
  panelEl = $state<HTMLElement>();
  mapEl = $state<HTMLElement>();
  /** The line around the picture (CanvasEdge.svelte). */
  edgeEl = $state<HTMLElement>();
  /** A small window: the side panel starts closed up, and opens over the picture. */
  narrow = $state(small.matches);
  /** How big the side panel is drawn (Settings). */
  scale = $state(menuScale());
  /** The tips are showing, under the picture. */
  #tips = editorTips.saved();
  /** A tall picture is shown whole, not at its width. */
  whole = false;
  /** How far down the picture the middle of the window is, 0 to 1. */
  at = 0;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  get #stage() {
    return this.ed.scene.stage;
  }

  /** How much of the canvas the top bar covers. */
  viewTop = () => (this.bar && this.host ? Math.max(0, this.bar.getBoundingClientRect().bottom - this.host.getBoundingClientRect().top) : 0);
  /** The side panel's width, or the small menu's, with the margin. */
  sideW = (open: boolean) => (open ? 300 : 64) * this.scale + 20;
  /** How much the side panels cover. */
  viewRight = () => (this.narrow ? this.sideW(false) : this.panelEl ? this.sideW(this.ed.st.panelOpen) : 0) + (this.mapEl?.offsetWidth ?? 0);
  viewW = () => this.#stage.width() - this.viewRight();
  viewH = () => this.#stage.height() - this.viewTop() - this.ed.st.footH;

  /** Opens the side panel, or closes it up to a slim strip. A picture that was fitted is fitted again to the new room. */
  async showPanel(on: boolean) {
    if (!this.narrow) localStorage.setItem("grabthat.panel", on ? "on" : "off");
    await this.#panel(on, this.narrow);
  }

  /** Closes the panel up when the window gets small, and puts it back as you had it after. */
  watchWidth() {
    const change = () => this.#panel(!small.matches && wanted(), small.matches);
    small.addEventListener("change", change);
    const off = onMenuSize(() => this.#panel(this.ed.st.panelOpen, this.narrow));
    return () => {
      small.removeEventListener("change", change);
      off();
    };
  }

  /** The tips were shown or hidden. A fitted picture is fitted again to the new room. */
  showTips(on: boolean) {
    if (this.#tips === on) return;
    const { st, scene } = this.ed;
    const fitted = !!scene.stage && !!st.info && Math.abs(st.zoom - this.fitZoom()) < 1e-6;
    this.#tips = on;
    if (fitted) this.fit();
  }
  #under = () => (this.#tips ? TIP : EDGE);

  async #panel(on: boolean, narrow: boolean) {
    const { st, scene } = this.ed;
    if (st.panelOpen === on && this.narrow === narrow && this.scale === menuScale()) return;
    const fitted = !!scene.stage && !!st.info && Math.abs(st.zoom - this.fitZoom()) < 1e-6;
    st.panelOpen = on;
    this.narrow = narrow;
    this.scale = menuScale();
    await tick();
    if (fitted) this.fit();
    else st.viewTick++;
  }

  /** Call before a change; what it returns redraws after it. If the page grew or shrank while
   *  all of it was in view, it's fitted again. Zoomed in, the view stays where you put it. */
  followPage(): () => void {
    const { st } = this.ed;
    const was = $state.snapshot(st.outer);
    const fitted = !!this.ed.scene.stage && !!st.info && Math.abs(st.zoom - this.fitZoom()) < 1e-6;
    return () => (fitted && !st.bare() && !sameRect(was, st.outer) ? this.fit() : this.ed.scene.render());
  }

  /** Frames the picture, filling the view up to GROW times its actual size: all of it, or for a tall one its full width at the place you were
   *  (`at`), unless you asked for the whole. Cropping and cutting always start on the whole. */
  fitZoom(whole = this.whole) {
    const { st } = this.ed;
    const o = st.viewed();
    const wide = (this.viewW() - 2 * EDGE) / o.w;
    return st.tall && !whole && !st.bare() ? Math.min(wide, 1 / st.px) : Math.min(wide, (this.viewH() - EDGE - this.#under()) / o.h, GROW / st.px);
  }

  fit = () => {
    const { st, scene } = this.ed;
    if (!scene.stage || !st.info) return;
    scene.syncBase();
    if (st.tall && !this.whole && !st.bare()) return this.fitWidth();
    st.zoom = this.fitZoom();
    this.#stage.scale({ x: st.zoom, y: st.zoom });
    this.#stage.position(this.clampPos({ x: 0, y: 0 }, true));
    st.viewTick++;
    scene.render();
  };

  #swing: Animation[] = [];
  /** After a turn or flip, and once it's drawn: the picture swings into place from how it was,
   *  `was` being the zoom then. Only the finished canvases move, so nothing is drawn again. */
  swing(op: TurnOp, was: number) {
    const { st } = this.ed;
    for (const a of this.#swing) a.cancel();
    if (!this.#stage || still()) return;
    const o = st.viewed();
    const at = this.#stage.position();
    const from = op === "side" ? "scaleX(-1)" : op === "down" ? "scaleY(-1)" : `rotate(${op === "right" ? -90 : 90}deg) scale(${was / st.zoom})`;
    const origin = `${at.x + (o.x + o.w / 2) * st.zoom}px ${at.y + (o.y + o.h / 2) * st.zoom}px`;
    this.#swing = [this.#stage.content, this.edgeEl].flatMap((el) => {
      if (!el) return [];
      el.style.transformOrigin = origin;
      return el.animate([{ transform: from }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
    });
  }

  fitWidth() {
    const { st } = this.ed;
    const o = st.viewed();
    st.zoom = this.fitZoom();
    this.#stage.scale({ x: st.zoom, y: st.zoom });
    this.#stage.position(this.clampPos({ x: 0, y: this.viewTop() + this.viewH() / 2 - (o.y + this.at * o.h) * st.zoom }));
    st.viewTick++;
    this.ed.scene.render();
  }

  /** The zoom menu: fits all of the picture, or a tall one's width. */
  fitTo(whole: boolean) {
    if (this.ed.st.tall && !this.ed.st.bare()) this.whole = whole;
    this.fit();
  }

  /** ⌘0: fits. A tall picture switches between its width and the whole. */
  fitOrWidth = () => {
    if (this.ed.st.tall && !this.ed.st.bare()) this.whole = !this.whole;
    this.fit();
  };

  noteAt() {
    const { st } = this.ed;
    if (!st.bare()) this.at = ((this.viewTop() + this.viewH() / 2 - this.#stage.y()) / st.zoom - st.outer.y) / st.outer.h;
  }

  /** Keeps the picture in view: centered on any axis where it fits, and when it's bigger than
   *  the window (zoomed in), never dragged so far that empty space shows past its edge. */
  clampPos(pos: { x: number; y: number }, center = false): { x: number; y: number } {
    const o = this.ed.st.viewed();
    const zoom = this.ed.st.zoom;
    // `after` is kept clear past the picture, as far as there's room.
    const axis = (p: number, start: number, size: number, off: number, view: number, after = 0) => {
      const s = size * zoom;
      const mid = off + Math.min((view - s) / 2, Math.max(0, view - s - after)) - start * zoom;
      if (center || s <= view) return mid;
      return Math.min(off - start * zoom, Math.max(off + view - s - start * zoom, p));
    };
    return { x: axis(pos.x, o.x, o.w, 0, this.viewW()), y: axis(pos.y, o.y, o.h, this.viewTop(), this.viewH(), this.#under()) };
  }

  /** Zooms about the middle of the window. A picture that fits stays centered; one that's
   *  bigger keeps whatever part you'd panned to in the middle, within its edges. */
  zoomBy = (factor: number) => {
    const { st } = this.ed;
    const old = st.zoom;
    st.zoom = Math.min(8, Math.max(0.03, st.zoom * factor));
    const c = { x: this.viewW() / 2, y: this.viewTop() + this.viewH() / 2 };
    const pos = this.#stage.position();
    this.#stage.scale({ x: st.zoom, y: st.zoom });
    this.#stage.position(this.clampPos({ x: c.x - ((c.x - pos.x) / old) * st.zoom, y: c.y - ((c.y - pos.y) / old) * st.zoom }));
    this.noteAt();
    st.viewTick++;
    this.ed.scene.render();
  };

  actualSize = () => this.zoomBy(1 / this.ed.st.px / this.ed.st.zoom);

  /** Pans by screen pixels, within the picture's edges (does nothing while it fits). */
  panBy = (dx: number, dy: number) => {
    this.#stage.position(this.clampPos({ x: this.#stage.x() - dx, y: this.#stage.y() - dy }));
    this.noteAt();
    this.ed.st.viewTick++;
    this.#stage.batchDraw();
  };

  /** Puts a place in the picture (0 to 1 down it) in the middle of the window. */
  travelTo(to: number) {
    const { st } = this.ed;
    const o = st.viewed();
    if (o.h * st.zoom <= this.viewH()) {
      // All of it is showing: go in to its width there.
      this.whole = false;
      this.at = to;
      return this.fitWidth();
    }
    this.panBy(0, this.#stage.y() + (o.y + to * o.h) * st.zoom - (this.viewTop() + this.viewH() / 2));
  }

  /** Whether it's been zoomed in until the picture runs past the edges of the view. */
  isPast(): boolean {
    const { st } = this.ed;
    if (!this.#stage || !st.info || st.zoom <= this.fitZoom() + 1e-6) return false;
    const o = st.viewed();
    return o.w * st.zoom > this.viewW() + 1 || o.h * st.zoom > this.viewH() + 1;
  }

  /** The part of the page that's on screen. */
  inView(): Rect {
    const { st } = this.ed;
    const o = st.viewed();
    const s = this.#stage;
    const x = Math.max(o.x, -s.x() / st.zoom);
    const y = Math.max(o.y, (this.viewTop() - s.y()) / st.zoom);
    return { x, y, w: Math.min(o.x + o.w, (this.viewW() - s.x()) / st.zoom) - x, h: Math.min(o.y + o.h, (this.viewTop() + this.viewH() - s.y()) / st.zoom) - y };
  }
}
