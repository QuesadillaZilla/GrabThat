// The Cut tool (PRD ED-16): drag across a strip to cut it out, or add space there and push the
// picture apart. Each cut and space stays in a list (CutPanel.svelte), to change or delete later.

import Konva from "konva";
import { applyCut, changeCut, cutSize, placeOf, removeCuts, seamSize, type Cut } from "./cutout";
import type { Rect } from "./doc";
import type { Ed } from "./ed.svelte";
import { still } from "../motion";

type P = { x: number; y: number };
const BLUE = "#1E8CFF";
const RED = "#FF453A";
const RED_STRIP = "rgba(255,69,58,0.28)";
/** How long a dash is, and the gap after it, and how far they move in a second, in pixels on the
 *  screen. */
const DASH = 10;
const EVERY = 2 * DASH;
const SPEED = 19;

export class CutTool {
  ed: Ed;
  /** A drag from `from`, and the strip it covers so far. */
  drag: { from: number; ends: [number, number]; at: number; size: number } | null = null;
  /** The one pointed at in the list, softly lit on the picture. */
  #hot = -1;
  /** How far the view has slid while space is added upward or leftward, in image pixels. */
  #slid = 0;

  /** The line on its way between rows (0) and columns (1), around the pointer. */
  #swing: { at: number; v: number; p: P; frame: number } | null = null;

  /** The line whose dashes move, how far they have, and the last frame's time and the next frame. */
  #moving: { n: Konva.Line; from: number } | null = null;
  #flow = 0;
  #then = 0;
  #beat = 0;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  get #o() {
    return this.ed.st.cutOpts;
  }
  get #rows() {
    return this.#o.axis === "y";
  }
  /** The part of the image that shows, along the way it's cut: where it starts and ends. */
  get #ends(): [number, number] {
    const { x, y, w, h } = this.ed.st.frame;
    return this.#rows ? [y, y + h] : [x, x + w];
  }
  #pos = (p: P) => Math.round(this.#rows ? p.y : p.x);

  // ---- What a drag makes -----------------------------------------------------------------------

  /** A band's look in the settings now. */
  look(): Partial<Cut> {
    const { color, edge, line, lineW } = this.#o;
    const { px } = this.ed.st;
    const { depth, long } = seamSize(edge, px);
    return { fill: color ?? "clear", edge, depth, long, line, lineW: lineW * px };
  }
  /** The seam in the settings, for a strip that's `size` long. */
  seam(size: number) {
    const { seam } = this.#o;
    const { gap, depth, long } = seamSize(seam, this.ed.st.px);
    return { seam, gap: Math.min(gap, size / 2), depth, long };
  }
  #make(at: number, size: number): Cut {
    const { axis, mode, fill } = this.#o;
    if (mode === "cut") return { axis, at, size, ...this.seam(size) };
    return { axis, at, size: 0, seam: "straight", gap: size, depth: 0, ...(fill === "stretch" ? { fill } : this.look()) };
  }

  // ---- The pointer -----------------------------------------------------------------------------

  down(p: P) {
    this.#still();
    this.ed.view.stopSlide();
    this.#hot = -1;
    const ends = this.#ends;
    this.drag = { from: Math.round(Math.max(ends[0], Math.min(ends[1], this.#pos(p)))), ends, at: 0, size: 0 };
    this.#wipe();
  }

  move(p: P) {
    const d = this.drag;
    if (!d) return this.#hover(p);
    const add = this.#o.mode === "add";
    // Space can be any size; a cut stays on the picture.
    const to = add ? this.#pos(p) + this.#slid : Math.round(Math.max(d.ends[0], Math.min(d.ends[1], this.#pos(p))));
    d.size = Math.abs(to - d.from);
    d.at = add ? d.from : Math.min(d.from, to);
    if (d.size) this.#o.pick = -1;
    if (add) {
      this.#show(d.size ? this.#make(d.at, d.size) : null);
      this.#slide(Math.min(0, to - d.from));
    }
    this.#wipe();
    const color = add ? BLUE : RED;
    this.#strip(d.at, d.size, add ? "rgba(30,140,255,0.08)" : RED_STRIP);
    this.#line(d.at, color);
    this.#line(d.at + d.size, color);
    if (d.size * this.ed.st.zoom > (add ? 8 : 30)) this.#pill(d.at + d.size / 2, `${add ? "+" : "−"}${d.size} px`, color);
    this.#draw();
  }

  up() {
    const d = this.drag;
    if (!d) return;
    const { s, st, view, scene } = this.ed;
    const add = this.#o.mode === "add";
    this.drag = null;
    // A slip isn't a cut, and some of the picture has to stay.
    if (d.size < 4 * st.px || (!add && d.size > d.ends[1] - d.ends[0] - 4 * st.px)) {
      this.#back();
      // A click picks the one that's there.
      if (d.size * st.zoom < 4) this.#o.pick = this.#at(d.from);
      return scene.renderUi();
    }
    if (add) {
      // Before the live edit ends, as that can fit the picture already.
      const slide = view.slide(this.#o.axis, d.at, d.at + d.size);
      s.endLive();
      this.#slid = 0;
      view.fit();
      slide(d.at, d.at + d.size);
      return st.flash(`Added ${d.size} px`);
    }
    let removed = 0;
    const c = this.#make(d.at, d.size);
    const slide = view.slide(c.axis, d.at, d.at + d.size);
    s.commit((doc) => (removed = applyCut(doc, c)), "fit");
    slide(d.at, d.at + c.gap);
    st.flash(`Cut out ${d.size} px${removed ? `; removed ${removed} ${removed === 1 ? "annotation" : "annotations"} inside it` : ""}`);
  }

  /** Switches between rows and columns: the line swings around the pointer to its new way. */
  turn(p: P) {
    if (this.drag) return;
    // Turned back halfway, it goes on from where it is, as fast as it was going.
    const { at: from, v } = this.#swing ?? { at: this.#rows ? 0 : 1, v: 0 };
    this.#still();
    this.#o.axis = this.#rows ? "x" : "y";
    this.#o.pick = -1;
    this.ed.scene.renderUi();
    const { frame: f } = this.ed.st;
    const over = p.x > f.x && p.x < f.x + f.w && p.y > f.y && p.y < f.y + f.h;
    if (!over || still()) return this.#hover(p);
    const to = this.#rows ? 0 : 1;
    const start = performance.now();
    const swing = (this.#swing = { at: from, v, p, frame: 0 });
    // A soft spring: there in 0.2 s, about 2° past, then settled.
    const [a, w] = [14.8, 12.2];
    const A = from - to;
    const B = (v + a * A) / w;
    const step = () => {
      const t = (performance.now() - start) / 1000;
      if (t > 0.45) this.#swing = null;
      else {
        const [c, s, e] = [Math.cos(w * t), Math.sin(w * t), Math.exp(-a * t)];
        swing.at = to + e * (A * c + B * s);
        swing.v = e * ((B * w - a * A) * c - (A * w + a * B) * s);
        swing.frame = requestAnimationFrame(step);
      }
      this.#hover(swing.p);
    };
    step();
  }
  #still() {
    if (this.#swing) cancelAnimationFrame(this.#swing.frame);
    this.#swing = null;
  }

  /** Stops a drag, leaving the picture as it was. */
  cancel() {
    this.drag = null;
    this.#back();
    this.ed.scene.renderUi();
  }

  /** The tool is put down, or another picture opens. */
  leave() {
    this.#still();
    if (this.drag) this.cancel();
    this.ed.view.stopSlide();
    this.#o.pick = this.#hot = -1;
  }

  /** The picture with a cut on it, for as long as the drag lasts. */
  #show(c: Cut | null) {
    const { s, scene } = this.ed;
    s.beginLive(true);
    const d = s.liveFrom!;
    if (c) applyCut(d, c);
    s.replace(d);
    scene.render();
  }
  /** Moves the view with space that grows upward (or leftward), so what's past it stays put. */
  #slide(by: number) {
    if (by === this.#slid) return;
    const { st, scene } = this.ed;
    const k = this.#rows ? "y" : "x";
    scene.stage[k](scene.stage[k]() + (by - this.#slid) * st.zoom);
    this.#slid = by;
    st.viewTick++;
  }
  #back() {
    this.#slide(0);
    // Only this tool's drag holds one open here.
    if (this.ed.s.isLive) this.ed.s.cancelLive();
  }

  // ---- The ones that are there -----------------------------------------------------------------

  #at(v: number) {
    const near = 8 / this.ed.st.zoom;
    const { cuts } = this.ed.st.doc;
    return cuts.findIndex((c, i) => {
      const { a, b } = placeOf(cuts, i)!;
      return c.axis === this.#o.axis && v > a - near && v < b + near;
    });
  }

  /** Picks one, for its settings to show. The one that's picked already is let go. */
  pick(i: number) {
    this.#o.pick = this.#o.pick === i ? -1 : i;
    this.ed.scene.renderUi();
  }

  /** Lights up the one whose row is pointed at; -1 for none. */
  point(i: number) {
    if (this.#hot === i || this.drag) return;
    this.#hot = i;
    this.#wipe();
    this.mark(true);
    this.#draw();
  }

  remove(i: number) {
    const c = this.ed.st.doc.cuts[i];
    if (!c) return;
    this.#o.pick = this.#hot = -1;
    const { a, b } = placeOf(this.ed.st.doc.cuts, i)!;
    const slide = this.ed.view.slide(c.axis, a, b);
    // What it took out comes back between the two parts.
    const { size } = c;
    this.ed.s.commit((d) => changeCut(d, i, null), "fit");
    slide(a, a + size);
    this.ed.st.flash(c.fill ? "Space deleted" : "Cut deleted");
  }

  removeAll() {
    this.#o.pick = this.#hot = -1;
    this.ed.s.commit(removeCuts, "fit");
    this.ed.st.flash("All cuts and spaces deleted");
  }

  /** Changes the picked one; `live` in the middle of a drag, which is one undo step. */
  change(to: Partial<Cut>, live = false) {
    const { s, scene } = this.ed;
    const i = this.#o.pick;
    if (!this.ed.st.doc.cuts[i]) return;
    if (!live) return s.commit((d) => changeCut(d, i, to), "fit");
    s.beginLive();
    const d = s.liveFrom!;
    changeCut(d, i, to);
    s.replace(d);
    scene.render();
  }

  /** The most a cut can take out where it is. */
  room(i: number): number {
    const { doc, px } = this.ed.st;
    const c = doc.cuts[i];
    const whole = this.ed.scene.origCanvas;
    if (!c || !whole) return 0;
    let size = { w: whole.width, h: whole.height };
    for (const k of doc.cuts.slice(0, i)) size = cutSize(k, size.w, size.h);
    const max = c.axis === "y" ? size.h : size.w;
    // A crop has to keep some of the picture too.
    const { a, b } = placeOf(doc.cuts, i)!;
    const { x, y, w, h } = this.ed.st.frame;
    const [from, to] = c.axis === "y" ? [y, y + h] : [x, x + w];
    const left = a - from < 4 * px ? c.size + to - b + Math.max(0, a - from) - 4 * px : Infinity;
    return Math.floor(Math.min(max - c.at, max - 4 * px, left));
  }

  // ---- Drawn over the picture ------------------------------------------------------------------

  #wipe() {
    this.ed.scene.uiLayer.find(".cutband").forEach((n) => n.destroy());
  }
  #draw() {
    this.ed.scene.uiLayer.batchDraw();
  }
  #add(n: Konva.Shape | Konva.Group) {
    n.name("ui cutband");
    n.listening(false);
    this.ed.scene.uiLayer.add(n);
  }
  /** Moves a place to the nearest whole screen pixel, or to the middle of one, so that thin things
   *  drawn there have crisp edges. */
  #sharp(v: number, k: "x" | "y", middle = false) {
    const { zoom } = this.ed.st;
    const off = this.ed.scene.stage[k]();
    const p = (off + v * zoom) * devicePixelRatio;
    return ((middle ? Math.floor(p) + 0.5 : Math.round(p)) / devicePixelRatio - off) / zoom;
  }
  #line(v: number, color: string) {
    const { zoom, frame: f } = this.ed.st;
    const at = this.#sharp(v, this.#rows ? "y" : "x", true); // it's an odd number of pixels thick
    this.#dashes(this.#rows ? [f.x, at, f.x + f.w, at] : [at, f.y, at, f.y + f.h], color);
  }
  /** A dashed line. The dashes move along it, except during a drag. */
  #dashes(points: number[], color: string, dashOffset = 0) {
    const { zoom } = this.ed.st;
    const n = new Konva.Line({ points, stroke: color, strokeWidth: 1.5 / zoom, dash: [DASH / zoom, DASH / zoom], dashOffset: dashOffset - this.#flow / zoom });
    this.#add(n);
    if (this.drag || still()) return;
    this.#moving = { n, from: dashOffset };
    this.#beat ||= requestAnimationFrame(this.#run);
  }
  /** Moves the dashes on, for as long as the line is there. */
  #run = (now: number) => {
    const m = this.#moving;
    this.#beat = m?.n.getLayer() && !this.drag ? requestAnimationFrame(this.#run) : 0;
    if (!m || !this.#beat) return void (this.#then = 0);
    // Right or down for a cut, left or up for space.
    const speed = this.#o.mode === "add" ? -SPEED : SPEED;
    if (this.#then) this.#flow = (this.#flow + Math.min(0.1, (now - this.#then) / 1000) * speed) % EVERY;
    this.#then = now;
    m.n.dashOffset(m.from - this.#flow / this.ed.st.zoom);
    this.#draw();
  };
  /** The pointer left the picture's area: the line stays, and its dashes stop. */
  rest() {
    this.#moving = null;
  }
  #strip(at: number, size: number, fill: string) {
    const f = this.ed.st.frame;
    this.#add(new Konva.Rect({ ...(this.#rows ? { x: f.x, y: at, width: f.w, height: size } : { x: at, y: f.y, width: size, height: f.h }), fill }));
  }
  #pill(at: number, text: string, color: string) {
    const { zoom, frame: f } = this.ed.st;
    const t = new Konva.Text({ text, y: -6.5, fontSize: 13, fontStyle: "600", fontFamily: "-apple-system, system-ui, sans-serif", fill: "#FFFFFF" });
    const w = Math.ceil(t.width() / 2) * 2; // even, so its edges are on whole pixels
    t.x(-w / 2);
    const g = new Konva.Group({ x: this.#sharp(this.#rows ? f.x + f.w / 2 : at, "x"), y: this.#sharp(this.#rows ? at : f.y + f.h / 2, "y"), scaleX: 1 / zoom, scaleY: 1 / zoom });
    g.add(new Konva.Rect({ x: -w / 2 - 11, y: -13, width: w + 22, height: 26, cornerRadius: 13, fill: color }), t);
    this.#add(g);
  }
  /** Where a drag would start. */
  #hover(p: P) {
    this.#hot = -1;
    this.#wipe();
    const at = this.#pos(p);
    const [from, to] = this.#ends;
    const color = this.#o.mode === "add" ? BLUE : RED;
    if (this.#swing) {
      this.#swing.p = p;
      this.#slant(p, this.#swing.at, color);
    } else if (at >= from && at <= to) this.#line(at, color);
    this.mark();
    this.#draw();
  }
  /** The line partway between rows (0) and columns (1), from edge to edge through the pointer. */
  #slant(p: P, way: number, color: string) {
    const { zoom, frame: f } = this.ed.st;
    const c = Math.cos((way * Math.PI) / 2);
    const s = Math.sin((way * Math.PI) / 2);
    // How far it is to the edges each way.
    const reach = (x: number, y: number) => Math.min(x > 0 ? (f.x + f.w - p.x) / x : x < 0 ? (f.x - p.x) / x : Infinity, y > 0 ? (f.y + f.h - p.y) / y : y < 0 ? (f.y - p.y) / y : Infinity);
    const a = Math.max(0, reach(-c, -s));
    const b = Math.max(0, reach(c, s));
    // The dashes hold still at the pointer while the ends move, and are where they'll stay at the end.
    const all = EVERY / zoom;
    const [m, n] = [(p.x - f.x) % all, (p.y - f.y) % all];
    const phase = m + (n - m - all * Math.round((n - m) / all)) * way;
    this.#dashes([p.x - c * a, p.y - s * a, p.x + c * b, p.y + s * b], color, phase - a);
  }
  /** Where one of them shows on the picture, if the crop leaves any of it. */
  #boxOf(i: number, least = 0): Rect | null {
    const { st } = this.ed;
    const q = placeOf(st.doc.cuts, i);
    if (!q) return null;
    const { frame: f } = st;
    const [from, to] = q.axis === "y" ? [f.y, f.y + f.h] : [f.x, f.x + f.w];
    if (q.b < from || q.a > to) return null;
    // A cut can close up to nothing: `least` gives its seam some width.
    const more = Math.max(0, least - (q.b - q.a)) / 2;
    const at = Math.max(q.a - more, from);
    const size = Math.min(q.b + more, to) - at;
    return q.axis === "y" ? { x: f.x, y: at, w: f.w, h: size } : { x: at, y: f.y, w: size, h: f.h };
  }
  /** A line around the picked one, and a soft light on the one pointed at, red for a cut and blue for space (`fresh`: just now). */
  mark(fresh = false) {
    if (this.drag) return;
    const { zoom } = this.ed.st;
    const hot = this.#boxOf(this.#hot, 10 / zoom);
    if (hot) {
      const n = new Konva.Rect({ x: hot.x, y: hot.y, width: hot.w, height: hot.h, fill: this.ed.st.doc.cuts[this.#hot].fill ? "rgba(30,140,255,0.22)" : RED_STRIP });
      this.#add(n);
      if (fresh && !still()) {
        n.opacity(0);
        n.to({ opacity: 1, duration: 0.14 });
      }
    }
    const box = this.#boxOf(this.#o.pick);
    if (box) this.#add(new Konva.Rect({ x: box.x, y: box.y, width: box.w, height: box.h, stroke: BLUE, strokeWidth: 2 / zoom }));
  }
}
