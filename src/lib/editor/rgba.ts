import { freeBuffer } from "./canvasStore";

/** Raw RGBA from the backend, with an 8-byte width/height header (little-endian), as a canvas.
 *  Uses up `buf`: its memory is given back. */
export function rgbaCanvas(buf: ArrayBuffer): HTMLCanvasElement {
  const head = new DataView(buf, 0, 8);
  const w = head.getUint32(0, true);
  const h = head.getUint32(4, true);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(buf, 8, w * h * 4), w, h), 0, 0);
  freeBuffer(buf);
  return c;
}
