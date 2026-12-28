// What redactions hide has to stay hidden wherever those pixels are drawn again: in a magnified
// view, a lifted piece, a spotlight's blurred surroundings, or a second blur. Those all draw
// from the images made here, never straight from the capture.

import Konva from "konva";
import { isPixels, overlaps, type Ann, type BlurAnn, type PieceAnn, type PictureAnn, type Rect, type ShapeAnn, turnedBox } from "./doc";
import { scramble } from "./noise";
import { picture } from "./pictures";
import { CanvasStore } from "./canvasStore";
import { maskedPiece } from "./selection";
import { isShaped, trace } from "./region";

function blank(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

/** Covers, and whole-image layers: those are tens of megabytes each, so only a few are kept. */
const patches = new CanvasStore(80);
const layers = new CanvasStore(6);

/** Runs one of Konva's filters on plain pixels; filters read their settings from `this`. */
const filter = (f: unknown, settings: object, img: ImageData) => (f as (this: object, img: ImageData) => void).call(settings, img);

function makePatch(src: HTMLCanvasElement, a: BlurAnn, px: number): HTMLCanvasElement {
  const [c, ctx] = blank(a.w, a.h);
  if (a.mode === "solid") {
    ctx.fillStyle = a.color;
    ctx.fillRect(0, 0, c.width, c.height);
    return cutTo(ctx, a, px);
  }
  ctx.drawImage(src, a.x, a.y, a.w, a.h, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const block = Math.max(4, Math.round(a.intensity * 1.6 * px));
  if (a.mode === "noise") img.data.set(scramble(img, block, a.id));
  else if (a.mode === "pixelate") filter(Konva.Filters.Pixelate, { pixelSize: () => block }, img);
  else filter(Konva.Filters.Blur, { blurRadius: () => Math.max(4, Math.round(a.intensity * 2.2 * px)) }, img);
  ctx.putImageData(img, 0, 0);
  return cutTo(ctx, a, px);
}

/** Only the part of a cover that's in its shape. */
function cutTo(ctx: CanvasRenderingContext2D, a: BlurAnn, px: number) {
  const { canvas } = ctx;
  if (isShaped(a)) {
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = "#000000";
    ctx.beginPath();
    trace(ctx, a, canvas.width, canvas.height, px);
    ctx.fill();
  }
  return canvas;
}

/** The redaction itself: what covers the box `a` over `src`, at full resolution. */
export const redactPatch = (src: HTMLCanvasElement, a: BlurAnn, px: number) =>
  patches.get(src, px + JSON.stringify(a), () => makePatch(src, a, px));

/** Replaces the box on `ctx` with its cover, out to whole pixels so no edge shows through. */
function drawRedaction(ctx: CanvasRenderingContext2D, cover: HTMLCanvasElement, a: BlurAnn, px: number) {
  const [x, y] = [Math.floor(a.x), Math.floor(a.y)];
  const [w, h] = [Math.ceil(a.x + a.w) - x, Math.ceil(a.y + a.h) - y];
  ctx.save();
  if (isShaped(a)) {
    ctx.translate(x, y);
    ctx.beginPath();
    trace(ctx, a, w, h, px);
    ctx.clip();
    ctx.translate(-x, -y);
  }
  ctx.clearRect(x, y, w, h);
  ctx.restore();
  ctx.drawImage(cover, x, y, w, h);
}

/** The image a lifted piece is cut from, with the redactions that were on it still applied. */
export function pieceSource(pixels: HTMLCanvasElement, a: PieceAnn, px: number): HTMLCanvasElement {
  const hide = a.redact ?? [];
  if (!hide.length) return pixels;
  return layers.get(pixels, `piece${px}${JSON.stringify(hide)}`, () => {
    const [c, ctx] = blank(pixels.width, pixels.height);
    ctx.drawImage(pixels, 0, 0);
    for (const b of hide) drawRedaction(ctx, makePatch(c, b, px), b, px);
    return c;
  });
}

/** Draws in the box of a turned item, as if it were level at 0, 0. */
function inBox(ctx: CanvasRenderingContext2D, a: PieceAnn | PictureAnn) {
  ctx.globalAlpha = a.opacity;
  ctx.translate(a.x, a.y);
  if (a.rotation) ctx.rotate((a.rotation * Math.PI) / 180);
}

function drawPiece(ctx: CanvasRenderingContext2D, pixels: HTMLCanvasElement, a: PieceAnn, px: number) {
  const src = pieceSource(pixels, a, px);
  ctx.save();
  inBox(ctx, a);
  if (a.mask) ctx.drawImage(maskedPiece(src, a.src, a.mask), 0, 0, a.w, a.h);
  else ctx.drawImage(src, a.src.x, a.src.y, a.src.w, a.src.h, 0, 0, a.w, a.h);
  ctx.restore();
}

function drawPicture(ctx: CanvasRenderingContext2D, a: PictureAnn) {
  const img = picture(a.picture);
  if (!img) return;
  ctx.save();
  inBox(ctx, a);
  if (a.flip) ctx.transform(-1, 0, 0, 1, a.w, 0);
  ctx.drawImage(img, 0, 0, a.w, a.h);
  ctx.restore();
}

/** A filled shape, which people also use as a black bar. */
function drawFill(ctx: CanvasRenderingContext2D, a: ShapeAnn) {
  ctx.save();
  ctx.globalAlpha = a.opacity;
  ctx.fillStyle = a.fill!;
  ctx.beginPath();
  if (a.shape === "polygon") {
    for (let i = 0; i + 1 < a.points.length; i += 2) ctx.lineTo(a.points[i], a.points[i + 1]);
    ctx.closePath();
  } else if (a.shape === "ellipse") ctx.ellipse(a.x + a.w / 2, a.y + a.h / 2, a.w / 2, a.h / 2, (a.rotation * Math.PI) / 180, 0, Math.PI * 2);
  else {
    ctx.translate(a.x, a.y);
    ctx.rotate((a.rotation * Math.PI) / 180);
    ctx.rect(0, 0, a.w, a.h);
  }
  ctx.fill();
  ctx.restore();
}

/** The area effects can see: the image, or more once the page has grown past it, and the colour
 *  behind it there. The images made here start at its corner. */
export type Paper = Rect & { fill: string | null };

/** The image as it looks with `anns` on it: lifted pieces, pasted images, redactions and, if asked, filled
 *  shapes, in order. */
function compose(base: HTMLCanvasElement, pixels: HTMLCanvasElement, anns: Ann[], px: number, paper: Paper): HTMLCanvasElement {
  const same = paper.x === 0 && paper.y === 0 && paper.w === base.width && paper.h === base.height;
  if (!anns.length && same) return base;
  return layers.get(pixels, `layer${px}/${idOf(base)}${JSON.stringify(paper)}${anns.map(contentKey).join(",")}`, () => {
    const [c, ctx] = blank(paper.w, paper.h);
    if (!same) {
      // Solid even when the page is see-through, so a blur there leaves nothing showing.
      ctx.fillStyle = paper.fill ?? "#FFFFFF";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.translate(-paper.x, -paper.y);
    ctx.drawImage(base, 0, 0);
    for (const a of anns) {
      if (a.type === "piece") drawPiece(ctx, pixels, a, px);
      else if (a.type === "picture") drawPicture(ctx, a);
      else if (a.type === "shape") drawFill(ctx, a);
      else if (a.type === "blur") drawRedaction(ctx, makePatch(c, { ...a, x: a.x - paper.x, y: a.y - paper.y }, px), a, px);
    }
    return c;
  });
}

/** A short key for everything about an annotation, the same for equal contents. Each blur's
 *  layer is keyed by everything beneath it, so writing that out in full for every blur was
 *  quadratic. The key is the annotation's JSON, numbered: each distinct JSON gets its own number,
 *  never reused, so two different annotations can't share a key (which could show a layer made
 *  without one of the redactions). Remembered per object, so a render that hands the same
 *  snapshot objects to every blur writes each one out once. */
let contentKeys = new WeakMap<object, string>();
const numbered = new Map<string, number>();
let lastKey = 0;
let forgetting = false;
export function contentKey(a: Ann): string {
  // Keys are only trusted within the current task (one render is synchronous). Should an
  // annotation object ever be changed in place later, its old key must not serve a layer made
  // before the change, so the per-object memory is dropped once this task is over.
  if (!forgetting) {
    forgetting = true;
    queueMicrotask(() => {
      contentKeys = new WeakMap();
      forgetting = false;
    });
  }
  let k = contentKeys.get(a);
  if (k === undefined) {
    const json = JSON.stringify(a);
    let n = numbered.get(json);
    if (n === undefined) {
      // Forgetting old JSON only costs a cache miss later: numbers keep counting up.
      if (numbered.size >= 20000) numbered.clear();
      numbered.set(json, (n = ++lastKey));
    }
    contentKeys.set(a, (k = "#" + n));
  }
  return k;
}

const ids = new WeakMap<HTMLCanvasElement, number>();
let lastId = 0;
function idOf(c: HTMLCanvasElement): number {
  let id = ids.get(c);
  if (!id) ids.set(c, (id = ++lastId));
  return id;
}

/** What annotation `i` sees beneath it: for blurs and a spotlight's blurred surroundings. */
export function beneath(base: HTMLCanvasElement, pixels: HTMLCanvasElement, anns: Ann[], i: number, px: number, paper: Paper): HTMLCanvasElement {
  const a = anns[i];
  const near = a?.type === "blur" ? a : null;
  return compose(base, pixels, anns.slice(0, i).filter((b) => (b.type === "blur" || isPixels(b)) && (!near || overlaps(isPixels(b) ? turnedBox(b) : b, near))), px, paper);
}

/** What a magnified view shows: every piece, redaction and filled shape, whatever the order, so
 *  it can't look under something that covers its source. */
export function magnified(base: HTMLCanvasElement, pixels: HTMLCanvasElement, anns: Ann[], px: number, paper: Paper): HTMLCanvasElement {
  return compose(base, pixels, anns.filter((b) => b.type === "blur" || isPixels(b) || (b.type === "shape" && !!b.fill)), px, paper);
}
