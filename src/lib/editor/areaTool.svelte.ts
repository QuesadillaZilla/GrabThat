// Select tool, copying and pasting. A marquee over the image: dragging inside it lifts those
// pixels into a piece (an object you can keep moving and resizing) and fills the hole behind
// it; ⌫ just fills the hole. ⌘C and ⌘V copy and paste areas, annotations and images.

import { invoke } from "@tauri-apps/api/core";
import Konva from "konva";
import { insertAnn, moveAnn, newId, redactionsOn, type Ann, type Fill, type Mask, type Patch, type PieceAnn, type PictureAnn, type Rect, type Turn } from "./doc";
import { free } from "./canvasStore";
import { around, placeMove } from "./lineup";
import { loadPictures } from "./pictures";
import { pieceSource } from "./redact";
import { boxOf, buildNode, extent, stepLabel, textSize } from "./render";
import { stepCounts } from "./steps";
import { painting, partCanvas } from "./paint";
import { isSpots, maskedPiece, patchCanvas, traceMask } from "./selection";
import { copies } from "./several";
import { eachStep, stepsBack, stepsTo, turnAnn, turnArea, turnRect, turnSize } from "./turn";
import type { Sel } from "./state.svelte";
import { keys } from "../platform";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };
/** What ⌘C copied with the Select tool, for ⌘V to paste as a new piece. */
type Clip = {
  area?: Sel;
  anns?: Ann[];
  from: number;
  /** How the picture was turned then. */
  turn: Turn;
  /** The part of that picture that showed, and where on it the picture on the clipboard was, for
   *  pasting in place on another one. */
  frame: Rect;
  spot: Rect | null;
  count: number;
  pasted: number;
};

export class AreaTool {
  ed: Ed;
  /** A lift in progress: where it started, the area, and the piece following the pointer. */
  lift: { x0: number; y0: number; r: Sel; piece: Konva.Image; moved: boolean } | null = null;
  clip = $state.raw<Clip | null>(null);
  /** A copy still on its way to the clipboard, so a quick ⌘V waits for it. */
  copying: Promise<void> | null = null;
  #pasting = false;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  fill = (): Fill => {
    const a = this.ed.st.styles.area;
    return a.fill === "color" ? a.color : a.fill;
  };

  startLift(p: P) {
    const { st, scene } = this.ed;
    const { baseCanvas, cutCanvas, uiLayer } = scene;
    const r = st.area;
    if (!r || !baseCanvas || !cutCanvas) return;
    const zoom = st.zoom;
    // Preview: the hole's fill over the image, and the piece on top following the pointer.
    scene.clearUi();
    const fill = this.fill();
    // A see-through hole shows the checkerboard, as it will once the piece is lifted.
    const { paint } = this.ed;
    const spots = !!r.mask && isSpots(r.mask);
    const made = spots && fill !== "clear" ? paint.hole(r, fill) : null;
    const hole =
      made
        ? new Konva.Image({ image: partCanvas(made), x: made.box.x, y: made.box.y, listening: false, name: "ui" })
        : fill === "clear" || spots
        ? new Konva.Shape({
            x: r.x,
            y: r.y,
            sceneFunc: (ctx, shape) => {
              ctx.beginPath();
              traceMask(ctx as unknown as CanvasRenderingContext2D, r.mask, 0, 0, r.w, r.h);
              ctx.fillShape(shape);
            },
            fillPatternImage: scene.checks() as unknown as HTMLImageElement,
            fillPatternScale: { x: 1 / zoom, y: 1 / zoom },
            fillPatternOffset: { x: r.x * zoom, y: r.y * zoom },
            listening: false,
            name: "ui",
          })
        : new Konva.Image({ image: patchCanvas(baseCanvas, { ...(r as Rect & { mask?: Mask }), fill }), x: r.x, y: r.y, width: r.w, height: r.h, listening: false, name: "ui" });
    // As it will be once lifted: redactions on the area stay on it.
    const plain = paint.apart(r) ? null : { from: pieceSource(cutCanvas, this.#pieceOf(r, r.x, r.y), st.px), mask: r.mask as Mask | undefined };
    const piece = new Konva.Image({
      ...(!plain ? { image: paint.lifted(r) } : plain.mask ? { image: maskedPiece(plain.from, r, plain.mask) } : { image: plain.from, crop: { x: r.x, y: r.y, width: r.w, height: r.h } }),
      x: r.x,
      y: r.y,
      width: r.w,
      height: r.h,
      shadowColor: "#000",
      shadowBlur: 10 / zoom,
      shadowOpacity: 0.35,
      listening: false,
      name: "ui",
    });
    uiLayer.add(hole, piece);
    uiLayer.batchDraw();
    this.lift = { x0: p.x, y0: p.y, r, piece, moved: false };
  }

  moveLift(q: P) {
    const l = this.lift!;
    l.moved ||= Math.hypot(q.x - l.x0, q.y - l.y0) > 2 / this.ed.st.zoom;
    l.piece.position({ x: l.r.x + q.x - l.x0, y: l.r.y + q.y - l.y0 });
    this.ed.scene.uiLayer.batchDraw();
  }

  endLift() {
    const l = this.lift!;
    this.lift = null;
    // Only a click: with the wand that's another color.
    if (!l.moved) return this.ed.st.styles.area.shape === "wand" ? this.ed.paint.wand({ x: l.x0, y: l.y0 }, "new") : this.ed.scene.renderUi();
    const at = l.piece.position();
    // On whole pixels, so it stays sharp.
    this.liftArea(l.r, Math.round(at.x), Math.round(at.y));
  }

  /** The piece made from the area `r`, placed at x/y, with any redactions that are on it. */
  #pieceOf(r: Sel, x: number, y: number): PieceAnn {
    const { st, scene } = this.ed;
    const s = st.styles.area;
    const src = { x: r.x, y: r.y, w: r.w, h: r.h };
    const redact = redactionsOn(scene.anns(), src);
    const piece: PieceAnn = { id: newId(), type: "piece", x, y, w: r.w, h: r.h, src, opacity: s.opacity, shadow: s.shadow, redact };
    if (r.mask) piece.mask = r.mask as Mask;
    return piece;
  }

  /** The same, or a picture where a piece of the capture itself won't do. */
  liftedPiece(r: Sel, x: number, y: number): PieceAnn | PictureAnn {
    return this.ed.paint.apart(r) ? this.ed.paint.picture(r, x, y) : this.#pieceOf(r, x, y);
  }

  /** What's left where `r` was. */
  #hole(r: Sel): Patch | null {
    const { st, paint } = this.ed;
    if (!r.mask || !isSpots(r.mask)) return { ...r, mask: r.mask, fill: this.fill(), at: st.doc.cuts.length };
    const made = paint.hole(r, this.fill());
    return made && painting(this.ed, st.doc, made);
  }

  /** Puts a new piece in, selected, with the Move tool. */
  #placePiece(piece: PieceAnn | PictureAnn, from?: Sel) {
    const { st, s } = this.ed;
    const hole = from && this.#hole(from);
    st.area = null;
    this.ed.pickTool("select");
    st.selectedId = piece.id;
    s.commit((d) => {
      if (hole) d.patches.push(hole);
      d.anns.push(piece);
    });
  }

  /** Lifts `r` into a piece placed at x/y, fills the hole, and selects the piece. */
  liftArea(r: Sel, x: number, y: number) {
    this.#placePiece(this.liftedPiece(r, x, y), r);
  }

  /** Pastes the last copied area as a new piece: a little down and to the right, or in place. */
  pasteClip(from: Sel, inPlace = false) {
    const off = inPlace ? 0 : 16 * this.ed.st.px;
    this.#placePiece(this.liftedPiece(from, from.x + off, from.y + off));
  }

  deleteArea = () => {
    const { st, s } = this.ed;
    const r = st.area;
    if (!r) return;
    st.area = null;
    const hole = this.#hole(r);
    if (hole) s.commit((d) => void d.patches.push(hole));
    else this.ed.scene.renderUi();
  };

  cropToArea = () => {
    const { st, s } = this.ed;
    const r = st.area;
    if (!r) return;
    st.area = null;
    s.commit((d) => st.setCrop(d, { x: r.x, y: r.y, w: r.w, h: r.h }), "fit");
  };

  selectAll() {
    const { st } = this.ed;
    st.area = { x: 0, y: 0, w: st.imgW, h: st.imgH };
    this.ed.scene.renderUi();
  }

  deselect = () => {
    this.ed.st.area = null;
    this.ed.scene.renderUi();
  };

  // ---- Copy and paste --------------------------------------------------------------------------

  /** Copies what's inside the marquee (annotations included) to the clipboard. */
  copyArea = async (): Promise<void> => {
    const { st, scene } = this.ed;
    if (!st.area || !st.info) return;
    const r = st.area;
    const from = st.info.id;
    const turn = $state.snapshot(st.doc.turn);
    const frame = $state.snapshot(st.frame);
    const o = st.outer;
    const canvas = scene.renderOut(st.doc.canvas.scale);
    const k = canvas.width / o.w;
    const ky = canvas.height / o.h;
    const x = Math.max(0, Math.round((r.x - o.x) * k));
    const y = Math.max(0, Math.round((r.y - o.y) * ky));
    const w = Math.min(canvas.width - x, Math.round(r.w * k));
    const h = Math.min(canvas.height - y, Math.round(r.h * ky));
    if (w < 1 || h < 1) return;
    const cut = document.createElement("canvas");
    cut.width = w;
    cut.height = h;
    const cx = cut.getContext("2d")!;
    // Only what's inside the selection's shape; the rest of the box is see-through.
    cx.beginPath();
    traceMask(cx, r.mask, 0, 0, w, h);
    cx.clip();
    cx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
    const img = cx.getImageData(0, 0, w, h);
    free(canvas);
    free(cut);
    try {
      await this.#toClipboard(img);
    } catch (e) {
      st.flash(`Couldn't copy: ${e}`, 5000);
      throw e;
    }
    const spot = { x: o.x + x / k, y: o.y + y / ky, w: w / k, h: h / ky };
    this.clip = { area: { ...r }, from, turn, frame, spot, count: await invoke<number>("clipboard_count"), pasted: 0 };
    st.flash("Selection copied");
  };

  #toClipboard(img: ImageData) {
    return invoke("editor_export", new Uint8Array(img.data.buffer), {
      headers: { "x-width": String(img.width), "x-height": String(img.height), "x-action": "copy" },
    });
  }

  /** ⌘C on selected elements: ⌘V here gives another, still editable. Other apps get a picture
   *  of them, except for marks that only make sense on the image (blurs, highlights, spotlights). */
  async copyElement(): Promise<void> {
    const { st, scene } = this.ed;
    if (!st.selected || !st.info) return;
    const from = st.info.id;
    const turn = $state.snapshot(st.doc.turn);
    const frame = $state.snapshot(st.frame);
    const all = scene.anns();
    const anns = all.filter((a) => st.selectedIds.includes(a.id));
    try {
      const parts = all.flatMap((a, i) => {
        const room = anns.includes(a) && extent(a, st.px)?.full;
        if (!room) return [];
        const [x, y] = [Math.floor(room.x), Math.floor(room.y)];
        return [{ a, i, x, y, w: Math.ceil(room.x + room.w) - x, h: Math.ceil(room.y + room.h) - y }];
      });
      const [x0, y0] = [Math.min(...parts.map((p) => p.x)), Math.min(...parts.map((p) => p.y))];
      const sheet = document.createElement("canvas");
      if (parts.length) {
        sheet.width = Math.max(...parts.map((p) => p.x + p.w)) - x0;
        sheet.height = Math.max(...parts.map((p) => p.y + p.h)) - y0;
      }
      const ctx = sheet.getContext("2d")!;
      const counts = stepCounts(all, st.doc.patches);
      for (const { a, i, x, y, w, h } of parts) {
        const label = a.type === "step" ? stepLabel(a.seq, counts.get(a.id)!) : "";
        const node = buildNode(a, label, scene.ctxFor(all, i, scene.rctx(false)));
        ctx.drawImage(node.toCanvas({ x, y, width: w, height: h, pixelRatio: 1 }), x - x0, y - y0);
        node.destroy();
      }
      if (parts.length) await this.#toClipboard(ctx.getImageData(0, 0, sheet.width, sheet.height));
      const spot = parts.length ? { x: x0, y: y0, w: sheet.width, h: sheet.height } : null;
      this.clip = { anns, from, turn, frame, spot, count: await invoke<number>("clipboard_count"), pasted: 0 };
      st.flash(keys(anns.length > 1 ? `Copied ${anns.length} elements. ⌘V pastes them again` : "Copied. ⌘V pastes another"));
    } catch (e) {
      st.flash(`Couldn't copy: ${e}`, 5000);
      throw e;
    }
  }

  /** Turns what was copied like the picture, if that was turned since. */
  #turnClip(c: Clip) {
    const { st } = this.ed;
    const to = $state.snapshot(st.doc.turn);
    const ops = [...stepsBack(c.turn), ...stepsTo(to)];
    c.turn = to;
    if (!ops.length) return;
    // One made of pixels pastes as the picture on the clipboard.
    if (c.area?.mask && isSpots(c.area.mask)) c.area = undefined;
    let size = { w: st.imgW, h: st.imgH };
    for (const op of ops) size = turnSize(op, size); // as it was then: turning is its own way back in size
    c.anns = c.anns && (JSON.parse(JSON.stringify(c.anns)) as Ann[]);
    eachStep(ops, size, (op, s) => {
      if (c.area) c.area = turnArea(op, s, c.area as Rect & { mask?: Mask });
      if (c.spot) c.spot = turnRect(op, s, c.spot);
      c.frame = turnRect(op, s, c.frame);
      for (const a of c.anns ?? []) turnAnn(op, s, a, textSize);
    });
  }

  /** ⌘C: the marquee, the selected element, or else the finished image. */
  copy() {
    const { st, io } = this.ed;
    if (st.tool === "area" && st.area) this.copying = this.copyArea().catch(() => {});
    else if (st.selected) this.copying = this.copyElement().catch(() => {});
    else io.exportAs("copy");
  }

  /** ⌘X: copies, then takes away what was copied, unless the copy failed. */
  cut() {
    const { st, s } = this.ed;
    if (st.selected) {
      const ids = st.selectedIds.join();
      this.copying = this.copyElement().then(() => {
        if (st.selectedIds.join() === ids) s.removeSelected();
      }, () => {});
    } else if (st.tool === "area" && st.area) this.copyArea().then(this.deleteArea, () => {});
  }

  /** Pastes the copied elements beside the last ones, or in the middle of the view on another
   *  capture. In place, they go exactly where they were copied from. */
  async #pasteElements(c: Clip, copied: Ann[], inPlace: boolean) {
    const { st, s, io, view } = this.ed;
    const id = st.info!.id;
    const anns = copies(copied);
    await loadPictures({ anns }, io.fetchPicture);
    if (st.info?.id !== id) return;
    const px = st.px;
    let [dx, dy] = [16 * px * (c.pasted + 1), 16 * px * (c.pasted + 1)];
    const b = around(anns.map((a) => boxOf(a, px)));
    if (inPlace) {
      const to = c.from === id ? { dx: 0, dy: 0 } : placeMove(b, c.frame, st.frame);
      [dx, dy] = [to.dx, to.dy];
    } else if (c.from !== id) {
      const v = view.inView();
      [dx, dy] = [v.x + v.w / 2 - b.x - b.w / 2 + dx, v.y + v.h / 2 - b.y - b.h / 2 + dy];
    }
    for (const a of anns) Object.assign(a, moveAnn(a, dx, dy));
    if (!inPlace) c.pasted++;
    st.area = null;
    this.ed.pickTool("select");
    st.selectedIds = anns.map((a) => a.id);
    s.commit((d) => anns.forEach((a) => insertAnn(d.anns, a)));
    st.panelTab = "tool";
  }

  /** A pasted image at its own size, in the middle of what's in view. The page grows to fit. */
  #placed(p: { id: string; width: number; height: number }, nth: number): PictureAnn {
    const v = this.ed.view.inView();
    const { width: w, height: h } = p;
    const off = nth * 16 * this.ed.st.px;
    return { id: newId(), type: "picture", x: Math.round(v.x + (v.w - w) / 2 + off), y: Math.round(v.y + (v.h - h) / 2 + off), w, h, picture: p.id, iw: p.width, ih: p.height, opacity: 1, shadow: false };
  }

  /** ⌘V: the element or area copied here, or else the clipboard's image. With
   *  nothing open, the image becomes a new capture. */
  paste = () => this.#paste(false);

  /** ⇧⌘V: the same, but exactly where it was copied from, on this capture or another. */
  pasteInPlace = () => this.#paste(true);

  async #paste(inPlace: boolean) {
    const { st, s, io, text } = this.ed;
    if (this.#pasting) return;
    this.#pasting = true;
    try {
      if (st.textEdit) text.finish(true);
      if (!st.info) {
        const r = await invoke<{ ids: number[]; same: number[] }>("library_paste");
        const id = r.ids[0] ?? r.same[0];
        if (id !== undefined) await invoke("library_edit", { id });
        else st.flash("That isn't an image GrabThat can read", 4000);
        return;
      }
      const id = st.info.id;
      await this.copying;
      const last = this.clip;
      const clip = last && last.count === (await invoke<number>("clipboard_count")) ? last : null;
      if (st.info?.id !== id) return;
      if (clip) {
        if (clip.from === id) this.#turnClip(clip);
        // Areas and lifted pieces are parts of their own capture; elsewhere they paste as images.
        const anns = clip.anns?.filter((a) => clip.from === id || a.type !== "piece");
        if (anns?.length) return await this.#pasteElements(clip, anns, inPlace);
        if (clip.area && clip.from === id) return this.pasteClip(clip.area, inPlace);
      }
      const got = await invoke<{ id: string; width: number; height: number }[]>("picture_paste");
      const anns = got.map((p, i) => this.#placed(p, i));
      // A picture of something copied here, part of its own capture: its spot is known.
      if (inPlace && clip?.spot && anns.length === 1) {
        const { dx, dy } = placeMove(clip.spot, clip.frame, st.frame);
        Object.assign(anns[0], { x: clip.spot.x + dx, y: clip.spot.y + dy, w: clip.spot.w, h: clip.spot.h });
      }
      const missing = await loadPictures({ anns }, io.fetchPicture);
      if (st.info?.id !== id) return; // switched away meanwhile
      if (missing) throw "the image couldn't be read";
      st.area = null;
      this.ed.pickTool("select");
      st.selectedId = anns[anns.length - 1].id;
      st.panelTab = "tool";
      s.commit((d) => d.anns.push(...anns));
      st.flash(anns.length > 1 ? `Pasted ${anns.length} images` : "Image pasted");
    } catch (e) {
      st.flash(String(e), 4000);
    } finally {
      this.#pasting = false;
    }
  }
}
