// The view: zoom, panning, and where the picture sits in the window. The canvas runs on under
// the top bar and the side panels, so a zoomed-in picture shows through them; the view (where
// pictures are framed and centered) is the part they don't cover.

import { tick } from "svelte";
import { free } from "./canvasStore";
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
    const fitted = this.#fitted();
    this.#tips = on;
    this.#roomChanged(fitted);
  }
  #under = () => (this.#tips ? TIP : EDGE);

  async #panel(on: boolean, narrow: boolean) {
    const { st } = this.ed;
    if (st.panelOpen === on && this.narrow === narrow && this.scale === menuScale()) return;
    const fitted = this.#fitted();
    st.panelOpen = on;
    this.narrow = narrow;
    this.scale = menuScale();
    await tick();
    this.#roomChanged(fitted);
  }

  /** It's as big as `fit` makes it. */
  #fitted = () => !!this.ed.scene.stage && !!this.ed.st.info && Math.abs(this.ed.st.zoom - this.fitZoom()) < 1e-6;
  /** After the room for it changed: a fitted picture is fitted again, any other is centered or kept to its edges. */
  #roomChanged(fitted: boolean) {
    if (fitted) return this.fit();
    if (this.ed.scene.stage && this.ed.st.info) this.#moveTo(this.bound(this.#stage.position()));
  }

  /** Call before a change; what it returns redraws after it. If the page grew or shrank while
   *  all of it was in view, it's fitted again. Zoomed in, the view stays where you put it. */
  followPage(): () => void {
    const { st } = this.ed;
    const was = $state.snapshot(st.outer);
    const fitted = this.#fitted();
    return () => (fitted && !st.bare() && !sameRect(was, st.outer) ? this.fit() : this.ed.scene.render());
  }

  /** Frames the picture, filling the view up to GROW times its actual size: all of it, or for a tall one its full width at the place you were
   *  (`at`), unless you asked for the whole. While cropping, it's the whole image. */
  fitZoom(whole = this.whole) {
    const { st } = this.ed;
    const o = st.viewed();
    const wide = (this.viewW() - 2 * EDGE) / o.w;
    return st.tall && !whole && !st.bare() ? Math.min(wide, 1 / st.px) : Math.min(wide, (this.viewH() - EDGE - this.#under()) / o.h, GROW / st.px);
  }

  fit = () => {
    const { st, scene } = this.ed;
    this.stopSlide();
    if (!scene.stage || !st.info) return;
    scene.syncBase();
    if (st.tall && !this.whole && !st.bare()) return this.fitWidth();
    st.zoom = this.fitZoom();
    this.#stage.scale({ x: st.zoom, y: st.zoom });
    this.#stage.position(this.clampPos({ x: 0, y: 0 }, true));
    st.viewTick++;
    scene.render();
  };

  /** Ends the slide below, if one is going. */
  stopSlide: () => void = () => {};
  /** Call before a cut or space changes, with the strip it's on. Calling what it returns, with
   *  where that strip is after, slides the picture together or apart: pictures of the screen as it
   *  was move, then the finished one fades in over them, so nothing is drawn again. */
  slide(axis: "x" | "y", a: number, b: number): (a: number, b: number) => void {
    const { st, scene } = this.ed;
    if (!this.#stage || still()) return () => {};
    scene.annLayer.draw();
    const shot = scene.annLayer.getCanvas()._canvas;
    const was = { ...this.#stage.position(), zoom: st.zoom };
    const rows = axis === "y";
    const [w, h] = [this.#stage.width(), this.#stage.height()];
    const on = (v: number) => Math.max(0, Math.min(rows ? h : w, was[axis] + v * was.zoom));
    // Before the strip, the strip, and after it.
    const parts = [[0, on(a)], [on(a), on(b)], [on(b), rows ? h : w]].map(([from, to]) => {
      const r = rows ? { x: 0, y: from, w, h: to - from } : { x: from, y: 0, w: to - from, h };
      if (to - from < 0.5) return null;
      const k = shot.width / w;
      const el = document.createElement("canvas");
      el.width = Math.ceil(r.w * k);
      el.height = Math.ceil(r.h * k);
      el.getContext("2d")!.drawImage(shot, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, r.w * k, r.h * k);
      el.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px;width:${el.width / k}px;height:${el.height / k}px;transform-origin:0 0;pointer-events:none`;
      return { el, r };
    });
    return (a2, b2) => {
      this.stopSlide();
      const now = this.#stage.position();
      const k = st.zoom / was.zoom;
      const moved = Math.abs(k - 1) > 1e-6 || Math.abs(now.x - was.x) > 0.5 || Math.abs(now.y - was.y) > 0.5 || a !== a2 || b !== b2;
      const { content } = this.#stage;
      const [move, swap] = [240, 60];
      const all = !moved
        ? []
        : parts.flatMap((p, i) => {
            if (!p) return [];
            content.before(p.el);
            // Where its corner was on the picture, and is now.
            const at = { x: (p.r.x - was.x) / was.zoom, y: (p.r.y - was.y) / was.zoom };
            at[axis] += i === 2 ? b2 - b : i === 1 ? a2 - a : 0;
            const squash = i === 1 ? (k * (b2 - a2)) / (b - a) : k;
            const to = `translate(${now.x + at.x * st.zoom - p.r.x}px, ${now.y + at.y * st.zoom - p.r.y}px) scale(${rows ? k : squash}, ${rows ? squash : k})`;
            return p.el.animate([{ transform: "none" }, { transform: to }], { duration: move, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" });
          });
      if (moved) for (const el of [content, this.edgeEl]) if (el) all.push(el.animate([{ opacity: 0 }, { opacity: 0, offset: move / (move + swap) }, { opacity: 1 }], move + swap));
      const stop = () => {
        clearTimeout(timer);
        for (const m of all) m.cancel();
        for (const p of parts) if (p) (p.el.remove(), free(p.el));
        if (this.stopSlide === stop) this.stopSlide = () => {};
      };
      const timer = setTimeout(stop, moved ? move + swap : 0);
      this.stopSlide = stop;
    };
  }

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

  /** Keeps the picture in view: centered between the left edge and the side panel on any axis where it
   *  fits, and when it's bigger than that (zoomed in), never moved so far that empty space shows past
   *  its edge. */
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

  /** Where a drag or scroll may take the picture. Cropping starts with it where it was, which can
   *  be off center or past those edges: it moves from there, without a jump. */
  bound(to: { x: number; y: number }): { x: number; y: number } {
    const p = this.clampPos(to);
    if (!this.ed.st.bare()) return p;
    const now = this.#stage.position();
    const axis = (k: "x" | "y") => (p[k] === to[k] ? p[k] : Math.max(Math.min(now[k], p[k]), Math.min(Math.max(now[k], p[k]), to[k])));
    return { x: axis("x"), y: axis("y") };
  }

  /** Where the picture was when Crop was picked. */
  #before = { x: 0, y: 0, zoom: 0 };
  startCrop() {
    this.#before = { ...this.#stage?.position(), zoom: this.ed.st.zoom };
  }
  /** Call as Crop is put down; what it returns shows the finished picture. A new crop is fitted,
   *  and so is a picture that was fitted while cropping. Any other stays where it is. */
  afterCrop(): () => void {
    const { st, scene } = this.ed;
    const { x, y, zoom } = this.#before;
    const fit = !sameRect(st.doc.crop, st.cropStart) || (st.zoom !== zoom && this.#fitted());
    const still = !!this.#stage && !fit && st.zoom === zoom && this.#stage.x() === x && this.#stage.y() === y;
    const place = () => {
      if (!fit) this.#stage.position(this.clampPos(this.#stage.position()));
      this.noteAt();
      if (fit) this.fit();
    };
    return () => {
      if (!this.#stage) return;
      st.viewTick++;
      if (still) return scene.render();
      const covered = this.viewRight();
      place();
      if (!fit) scene.render();
      // A tall picture's map can come or go with the tool, which changes the room there is.
      tick().then(() => {
        if (this.viewRight() === covered || st.bare() || !st.info) return;
        place();
        st.viewTick++;
        this.#stage.batchDraw();
      });
    };
  }

  /** Zooms about a place on the canvas: the middle of the window, or for the trackpad the pointer. That
   *  place stays where it is as far as `clampPos` lets it, so a picture that fits stays centered. */
  zoomTo(zoom: number, about = { x: this.viewW() / 2, y: this.viewTop() + this.viewH() / 2 }) {
    const { st } = this.ed;
    const old = st.zoom;
    st.zoom = Math.min(8, Math.max(0.03, zoom));
    const k = st.zoom / old;
    const pos = this.#stage.position();
    this.#stage.scale({ x: st.zoom, y: st.zoom });
    this.#stage.position(this.clampPos({ x: about.x - (about.x - pos.x) * k, y: about.y - (about.y - pos.y) * k }));
    this.noteAt();
    st.viewTick++;
  }
  zoomBy = (factor: number) => {
    this.zoomTo(this.ed.st.zoom * factor);
    this.ed.scene.render();
  };
  actualSize = () => this.zoomBy(1 / this.ed.st.px / this.ed.st.zoom);

  #settling: ReturnType<typeof setTimeout> | undefined;
  /** A step of a pinch, about the pointer. What's drawn only gets bigger or smaller until it ends:
   *  drawing it all again at each step would lag behind the fingers. */
  #pinch(zoom: number, e: { clientX: number; clientY: number }) {
    if (!this.ed.st.info) return;
    const r = this.#stage.container().getBoundingClientRect();
    this.zoomTo(zoom, { x: e.clientX - r.left, y: e.clientY - r.top });
    this.ed.scene.renderUi();
    this.#stage.batchDraw();
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => this.#stage && this.ed.scene.render(), 120);
  }

  /** The trackpad and the mouse wheel, as on a design canvas: two fingers move a zoomed-in picture
   *  any way, exactly as far as they go, and a pinch or ⌘ zooms about the pointer. ⇧ makes a wheel go sideways. */
  wheel = (e: WheelEvent) => {
    e.preventDefault();
    const { st } = this.ed;
    if (!st.info || (e.ctrlKey && this.#pinching)) return;
    const lines = e.deltaMode === 1 ? 16 : 1;
    const [dx, dy] = [e.deltaX * lines, e.deltaY * lines];
    // A pinch comes as a wheel with ctrlKey where there are no gesture events. A notch of a mouse
    // wheel is a big step, so it's held back.
    if (e.ctrlKey || e.metaKey) this.#pinch(st.zoom * Math.exp(-Math.max(-40, Math.min(40, dy)) * 0.01), e);
    else if (e.shiftKey && !dx) this.panBy(dy, 0);
    else this.panBy(dx, dy);
  };

  /** A pinch as the Mac's web view tells it: how far apart the fingers are, against where they began. */
  #pinching: number | null = null;
  watchPinch(el: HTMLElement) {
    type Gesture = MouseEvent & { scale: number };
    const start = (e: Event) => {
      e.preventDefault();
      this.#pinching = this.ed.st.zoom;
    };
    const change = (e: Event) => {
      e.preventDefault();
      if (this.#pinching) this.#pinch(this.#pinching * (e as Gesture).scale, e as Gesture);
    };
    const end = (e: Event) => {
      e.preventDefault();
      this.#pinching = null;
    };
    const all = { gesturestart: start, gesturechange: change, gestureend: end };
    for (const [k, f] of Object.entries(all)) el.addEventListener(k, f, { passive: false });
    return () => {
      clearTimeout(this.#settling);
      for (const [k, f] of Object.entries(all)) el.removeEventListener(k, f);
    };
  }

  /** Pans by screen pixels, within the picture's edges (does nothing while it fits). */
  panBy = (dx: number, dy: number) => this.#moveTo(this.bound({ x: this.#stage.x() - dx, y: this.#stage.y() - dy }));
  #moveTo(p: { x: number; y: number }) {
    this.#stage.position(p);
    this.noteAt();
    this.ed.st.viewTick++;
    this.#stage.batchDraw();
  }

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
