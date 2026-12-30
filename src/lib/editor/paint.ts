// Fill (PRD ED-36), and the selections that are made of pixels (ED-39): the magic wand,
// adding and subtracting, and turning one inside out. What it leaves on the picture is a painted
// part (painted.ts).

import Konva from "konva";
import { noAdjust } from "./adjust";
import { free } from "./canvasStore";
import { parseColor, toHex } from "./color";
import type { Doc, Patch, PictureAnn, Rect } from "./doc";
import { newId, overlaps, redactionsOn } from "./doc";
import { pack, placeNow } from "./painted";
import { addPainted, addPicture, paintedBytes, pixelsId } from "./pictures";
import { magnified } from "./redact";
import { boxOn, find, heal, outlines, recolor, type Found, type Ink } from "./shade";
import { isSpots, traceMask } from "./selection";
import type { Sel } from "./state.svelte";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };
/** What a new selection does to the one that's there. */
export type Mode = "new" | "add" | "cut";
type Painting = { box: Rect; px: Uint32Array };

const blank = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const bytes = (px: Uint32Array) => new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.byteLength) as Uint8ClampedArray<ArrayBuffer>;

/** Pixels as a painted part of the picture, on top of all that's there. */
export function painting(ed: Ed, d: Doc, { box, px }: Painting): Patch {
  const id = pixelsId("f");
  const part = pack(px, box.w, box.h);
  addPainted(id, part);
  ed.io.keep(id, part.w, part.h, () => paintedBytes(part));
  const patch: Patch = { ...box, fill: "clear", at: d.cuts.length, painted: id };
  // Color changes made later are for all of the picture, this too. Its colors already have the ones there are.
  if (JSON.stringify(d.adjust) === JSON.stringify(noAdjust())) patch.plain = true;
  return patch;
}

/** Painted pixels, to show. */
export function partCanvas({ box, px }: Painting): HTMLCanvasElement {
  const c = blank(box.w, box.h);
  c.getContext("2d")!.putImageData(new ImageData(bytes(px), box.w, box.h), 0, 0);
  return c;
}

export class Paint {
  ed: Ed;
  #seen: { from: HTMLCanvasElement; px: Uint32Array } | null = null;
  /** What a click would fill, and how it looks. */
  #found: { key: string; area: Sel | null; found: Found; made: Painting | null } | null = null;
  #node: Konva.Group | null = null;
  #next: { p: P; every: boolean } | null = null;
  #timer = 0;
  /** How long the last one took to find, for when to look again. */
  #took = 0;
  /** The wand's last click, for when its tolerance changes. */
  #wand: { p: P; mode: Mode; was: Sel | null; made: Sel | null } | null = null;
  mode: Mode = "new";

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** The picture as it is, without what's on it. */
  pixels(): { px: Uint32Array; w: number; h: number } | null {
    const { scene } = this.ed;
    scene.syncBase(false);
    const from = scene.baseCanvas;
    if (!from) return null;
    if (this.#seen?.from !== from) this.#seen = { from, px: new Uint32Array(from.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, from.width, from.height).data.buffer) };
    return { px: this.#seen.px, w: from.width, h: from.height };
  }

  /** Lets go of what it holds: another tool is in hand, or another picture open. */
  done() {
    this.hide();
    this.#seen = null;
    this.#wand = null;
  }

  // ---- Selections -----------------------------------------------------------------------------

  /** Which pixels of the picture a selection has. */
  #on(sel: Sel, w: number, h: number): Uint8Array {
    const out = new Uint8Array(w * h);
    const { mask } = sel;
    const [l, r] = [Math.max(0, sel.x), Math.min(w, sel.x + sel.w)];
    const [t, b] = [Math.max(0, sel.y), Math.min(h, sel.y + sel.h)];
    if (!mask) for (let y = t; y < b; y++) out.fill(1, y * w + l, y * w + r);
    else if (isSpots(mask)) for (let y = t; y < b; y++) out.set(mask.on.subarray((y - sel.y) * mask.w + l - sel.x, (y - sel.y) * mask.w + r - sel.x), y * w + l);
    else this.#drawn(sel, out, w, (c) => (traceMask(c, mask, 0, 0, sel.w, sel.h), c.fill()));
    return out;
  }
  /** Marks what `draw` covers of a box. */
  #drawn(box: Rect, out: Uint8Array, w: number, draw: (c: CanvasRenderingContext2D) => void) {
    const canvas = blank(box.w, box.h);
    const c = canvas.getContext("2d", { willReadFrequently: true })!;
    c.beginPath();
    draw(c);
    const { data } = c.getImageData(0, 0, box.w, box.h);
    for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) if (data[(y * box.w + x) * 4 + 3] > 127) out[(y + box.y) * w + x + box.x] = 1;
    free(canvas);
  }

  /** The selection that has these pixels: a plain box if that's what they make. */
  #sel(on: Uint8Array, w: number, h: number, soft: boolean): Sel | null {
    const box = boxOn(on, w, h);
    if (!box) return null;
    const own = new Uint8Array(box.w * box.h);
    for (let y = 0; y < box.h; y++) own.set(on.subarray((y + box.y) * w + box.x, (y + box.y) * w + box.x + box.w), y * box.w);
    if (!own.includes(0)) return box;
    return { ...box, mask: { on: own, w: box.w, h: box.h, soft, loops: outlines(own, box.w, box.h) } };
  }

  /** What the next selection does: ⇧ adds to the one there, ⌥ subtracts, or as the panel says. */
  how(e: MouseEvent): Mode {
    const { mode } = this.ed.st.styles.area;
    const m = e.altKey ? "cut" : e.shiftKey ? "add" : mode;
    return (this.mode = this.ed.st.area ? m : m === "cut" ? "cut" : "new");
  }

  /** Puts a selection together with the one that's there. */
  join(sel: Sel | null, mode = this.mode) {
    const { st, scene } = this.ed;
    const was = st.area;
    if (mode === "new") st.area = sel;
    else if (sel && was) {
      const { imgW: w, imgH: h } = st;
      const [a, b] = [this.#on(was, w, h), this.#on(sel, w, h)];
      for (let i = 0; i < a.length; i++) if (b[i]) a[i] = mode === "add" ? 1 : 0;
      st.area = this.#sel(a, w, h, softly(was) || softly(sel));
    } else if (sel && mode === "cut") st.flash("Select something first, to subtract from it");
    scene.renderUi();
  }

  /** The magic wand: the color at `p`, as far as it goes. */
  wand(p: P, mode: Mode) {
    const was = mode === "new" ? null : this.ed.st.area;
    this.#wand = { p, mode, was, made: null };
    this.#pick();
  }
  #pick() {
    const k = this.#wand!;
    const { st } = this.ed;
    const pic = this.pixels();
    if (!pic) return;
    const { tol, where } = st.styles.area;
    const found = find(pic.px, pic.w, pic.h, Math.floor(k.p.x), Math.floor(k.p.y), { tol, every: where === "all", small: 24 * st.px });
    if (!found) return;
    st.area = k.was;
    this.join(this.#sel(found.on, pic.w, pic.h, true), k.mode);
    k.made = st.area;
  }
  /** Its tolerance was changed: what it selected last is selected again with that. */
  again = () => {
    cancelAnimationFrame(this.#timer);
    this.#timer = requestAnimationFrame(() => {
      if (this.#wand && this.ed.st.tool === "area" && this.ed.st.area && this.#wand.made === this.ed.st.area) this.#pick();
    });
  };

  /** Everything that isn't selected, and nothing that is. */
  invert = () => {
    const { st, scene } = this.ed;
    if (!st.area) return;
    const { imgW: w, imgH: h } = st;
    const on = this.#on(st.area, w, h);
    for (let i = 0; i < on.length; i++) on[i] ^= 1;
    const soft = softly(st.area);
    st.area = this.#sel(on, w, h, soft);
    scene.renderUi();
  };

  /** What's left where these pixels were moved or deleted. */
  hole(sel: Sel, fill: string): Painting | null {
    const pic = this.pixels();
    if (!pic) return null;
    const { px, w, h } = pic;
    const on = this.#on(sel, w, h);
    if (fill === "auto") return heal(px, w, h, on, Math.max(2, Math.round(1.5 * this.ed.st.px)));
    return recolor(px, w, h, on, fill === "clear" ? null : ink(fill, 1), { soft: softly(sel) });
  }

  /** Whether a selection has to be lifted as a picture of its own: it isn't a plain shape, or there's
   *  something painted in it, which the capture itself doesn't have. */
  apart(r: Sel): boolean {
    const d = this.ed.st.doc;
    if (r.mask && isSpots(r.mask)) return true;
    return d.patches.some((p) => {
      const at = p.painted ? placeNow(d, p) : null;
      return !!at && overlaps(at, r);
    });
  }

  /** What a selection has in it, redactions on it included, as a picture of its own. */
  lifted(r: Sel): HTMLCanvasElement {
    const { st, scene } = this.ed;
    scene.syncBase(false);
    const { baseCanvas, cutCanvas } = scene;
    const hide = redactionsOn(scene.anns(), r);
    const whole = { x: 0, y: 0, w: baseCanvas!.width, h: baseCanvas!.height, fill: null };
    const from = magnified(baseCanvas!, cutCanvas!, hide, st.px, whole);
    const c = blank(r.w, r.h);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    if (r.mask && !isSpots(r.mask)) {
      ctx.beginPath();
      traceMask(ctx, r.mask, 0, 0, r.w, r.h);
      ctx.clip();
    }
    ctx.drawImage(from, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    if (r.mask && isSpots(r.mask)) {
      const img = ctx.getImageData(0, 0, r.w, r.h);
      const px = new Uint32Array(img.data.buffer);
      for (let i = 0; i < px.length; i++) if (!r.mask.on[i]) px[i] = 0;
      ctx.putImageData(img, 0, 0);
    }
    return c;
  }
  /** That picture on the capture, at x, y. */
  picture(r: Sel, x: number, y: number): PictureAnn {
    const { opacity, shadow } = this.ed.st.styles.area;
    const c = this.lifted(r);
    const id = pixelsId("p");
    addPicture(id, c);
    this.ed.io.keep(id, c.width, c.height, () => new Uint8Array(c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.buffer));
    return { id: newId(), type: "picture", x, y, w: r.w, h: r.h, picture: id, iw: r.w, ih: r.h, opacity, shadow };
  }

  // ---- Fill -----------------------------------------------------------------------------------

  /** Shows what a click here would fill. On a big picture it waits for the pointer to rest. */
  look(p: P, every: boolean) {
    const key = this.#key(every);
    const at = this.#found;
    if (at && at === this.#found && at.key === key && at.found.on[Math.floor(p.y) * this.ed.st.imgW + Math.floor(p.x)]) return void (this.#next = null);
    const waiting = !!this.#next;
    this.#next = { p, every };
    if (this.#took > 60) clearTimeout(this.#timer);
    else if (waiting) return;
    const go = () => {
      const n = this.#next;
      this.#next = null;
      if (n && this.ed.st.tool === "fill") this.#preview(n.p, n.every);
    };
    this.#timer = window.setTimeout(go, this.#took > 60 ? 90 : 0);
  }
  #key(every: boolean) {
    const { st, scene } = this.ed;
    const { color, opacity, tol, where } = st.styles.fill;
    scene.syncBase(false);
    if ((this.#seen && this.#seen.from !== scene.baseCanvas) || this.#found?.area !== st.area) this.#found = null;
    return JSON.stringify([color, opacity, tol, every || where === "all"]);
  }

  /** Finds what a click at `p` fills. */
  #find(p: P, every: boolean): Painting | null {
    const { st } = this.ed;
    const [x, y] = [Math.floor(p.x), Math.floor(p.y)];
    const key = this.#key(every);
    if (this.#found?.key === key && this.#found.found.on[y * st.imgW + x] && x >= 0 && x < st.imgW) return this.#found.made;
    this.#found = null;
    const pic = this.pixels();
    if (!pic) return null;
    const start = performance.now();
    const { color, opacity, tol, where } = st.styles.fill;
    const inside = st.area ? this.#on(st.area, pic.w, pic.h) : null;
    const found = find(pic.px, pic.w, pic.h, x, y, { tol, every: every || where === "all", inside, small: 24 * st.px });
    if (!found) return null;
    const made = recolor(pic.px, pic.w, pic.h, found.on, ink(color, opacity), { inside });
    this.#took = performance.now() - start;
    this.#found = { key, area: st.area, found, made };
    return made;
  }

  #preview(p: P, every: boolean) {
    const { annLayer } = this.ed.scene;
    const made = this.#find(p, every);
    this.#wipe();
    if (!made) return;
    const { box, px } = made;
    const seen = new Uint32Array(px.length);
    // What's see-through shows the checkerboard.
    const cell = Math.max(1, Math.round(8 / this.ed.st.zoom));
    for (let y = 0, i = 0; y < box.h; y++)
      for (let x = 0; x < box.w; x++, i++) {
        const v = px[i];
        if (!v) continue;
        const a = (v >>> 24) / 255;
        if (a === 1) {
          seen[i] = v;
          continue;
        }
        const under = (Math.floor((x + box.x) / cell) + Math.floor((y + box.y) / cell)) % 2 ? 255 : 217;
        const at = (s: number) => Math.round(((v >>> s) & 255) * a + under * (1 - a));
        seen[i] = ((255 << 24) | (at(16) << 16) | (at(8) << 8) | at(0)) >>> 0;
      }
    const c = partCanvas({ box, px: seen });
    const node = new Konva.Group({ listening: false });
    node.add(new Konva.Image({ image: c, x: box.x, y: box.y, width: box.w, height: box.h, listening: false }));
    annLayer.add(node);
    node.zIndex(Math.min(this.ed.scene.under, annLayer.children.length - 1));
    this.#node = node;
    annLayer.batchDraw();
  }
  #wipe() {
    const image = this.#node?.findOne<Konva.Image>("Image")?.image();
    this.#node?.destroy();
    if (image) free(image as HTMLCanvasElement);
    if (this.#node) this.ed.scene.annLayer.batchDraw();
    this.#node = null;
  }
  /** Takes away what shows before a click. */
  hide = () => {
    if (this.ed.st.tool === "fill") clearTimeout(this.#timer);
    this.#next = null;
    this.#found = null;
    this.#wipe();
  };

  /** A click with Fill. */
  fill(p: P, e: MouseEvent) {
    const { st, s, colors } = this.ed;
    if (p.x < 0 || p.y < 0 || p.x >= st.imgW || p.y >= st.imgH) return;
    if (e.altKey) {
      const pic = this.pixels();
      const c = pic?.px[Math.floor(p.y) * pic.w + Math.floor(p.x)] ?? 0;
      if (c >>> 24 < 8) return st.flash("There's no color there");
      const hex = toHex({ r: c & 255, g: (c >>> 8) & 255, b: (c >>> 16) & 255, a: 1 });
      this.hide();
      s.setProp("color", hex);
      return colors.used(hex);
    }
    const made = this.#find(p, e.shiftKey);
    const missed = !this.#found;
    this.hide();
    if (made) this.#put(made);
    else st.flash(missed && st.area ? "Click inside the selection to fill in it" : st.styles.fill.color ? "It has that color already" : "It's see-through already");
  }

  /** Fills all of the selection, whatever colors are in it. */
  fillArea = () => {
    const { st } = this.ed;
    const pic = this.pixels();
    if (!st.area || !pic) return;
    const { color, opacity } = st.styles.fill;
    const made = recolor(pic.px, pic.w, pic.h, this.#on(st.area, pic.w, pic.h), ink(color, opacity), { soft: softly(st.area) });
    this.hide();
    if (made) this.#put(made);
    else st.flash(color ? "It has that color already" : "It's see-through already");
  };

  #put(made: Painting) {
    const { st, s, colors } = this.ed;
    s.endLive();
    const patch = painting(this.ed, st.doc, made);
    s.commit((d) => void d.patches.push(patch));
    if (st.styles.fill.color) colors.used(st.styles.fill.color);
  }
}

const softly = (s: Sel) => !!s.mask && isSpots(s.mask) && s.mask.soft;
function ink(color: string | null, opacity: number): Ink | null {
  const c = color ? parseColor(color) : null;
  return c && { ...c, a: c.a * opacity };
}
