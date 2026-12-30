import { freeBuffer } from "./canvasStore";

/** Raw RGBA from the backend, with an 8-byte width/height header (little-endian). */
export function rgbaPixels(buf: ArrayBuffer): { w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const head = new DataView(buf, 0, 8);
  const [w, h] = [head.getUint32(0, true), head.getUint32(4, true)];
  return { w, h, data: new Uint8ClampedArray(buf, 8, w * h * 4) };
}

/** The same as a canvas. Uses up `buf`: its memory is given back. */
export function rgbaCanvas(buf: ArrayBuffer): HTMLCanvasElement {
  const { w, h, data } = rgbaPixels(buf);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(data, w, h), 0, 0);
  freeBuffer(buf);
  return c;
}
