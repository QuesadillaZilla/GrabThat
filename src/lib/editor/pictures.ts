// Images pasted onto a capture, and the parts of it that were painted. The document only holds
// each one's id, since it is copied for every undo step; the pixels are files kept by the app
// (pasted.rs), loaded here for drawing. Stamps of the user's own are pictures too, with "own:" and
// the id as the stamp's value.
import type { Ann, Doc } from "./doc";
import { pack, unpack, type Painted } from "./painted";
import { freeBuffer } from "./canvasStore";
import { rgbaCanvas, rgbaPixels } from "./rgba";

/** Reads a picture by its id: raw pixels, as `rgba.ts` takes them. */
export type Fetch = (id: string) => Promise<ArrayBuffer>;
type Uses = Pick<Doc, "anns"> & Partial<Pick<Doc, "patches">>;

const loaded = new Map<string, HTMLCanvasElement>();
const parts = new Map<string, Painted>();

export const picture = (id: string) => loaded.get(id);
export const painted = (id: string) => parts.get(id);

/** The picture's id in a stamp's value, or null for a built-in stamp. */
export const ownStampId = (value: string) => (value.startsWith("own:") ? value.slice(4) : null);

const idOf = (a: Ann) => (a.type === "picture" ? a.picture : a.type === "stamp" ? ownStampId(a.value) : null);
const used = (d: Uses) =>
  new Set([...d.anns.flatMap((a) => idOf(a) ?? []), ...(d.patches ?? []).flatMap((p) => [p.painted ?? [], (p.items ?? []).flatMap((a) => idOf(a) ?? [])].flat())]);

/** The user's own stamps stay loaded whatever's open, ready to place. */
let stamps = new Set<string>();
export const keepStamps = (ids: string[]) => (stamps = new Set(ids));

let seq = 0;
/** A new id for pixels made here. Painted parts start with an "f", as nothing else does. */
export const pixelsId = (kind: "f" | "p") => `${kind}${Date.now().toString(36)}m${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const has = (id: string) => loaded.has(id) || parts.has(id);
async function load(id: string, fetch: Fetch) {
  const buf = await fetch(id);
  if (!id.startsWith("f")) return void loaded.set(id, rgbaCanvas(buf));
  const { w, h, data } = rgbaPixels(buf);
  parts.set(id, pack(new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)), w, h));
  freeBuffer(buf);
}

/** Loads the pictures a document uses. Call before drawing it. Returns how many are missing. */
export async function loadPictures(d: Uses, fetch: Fetch): Promise<number> {
  const got = await Promise.allSettled([...used(d)].filter((id) => !has(id)).map((id) => load(id, fetch)));
  return got.filter((r) => r.status === "rejected").length;
}

/** Loads pictures by id, for undo steps that bring one back. Missing ones are left out. */
export async function loadById(ids: string[], fetch: Fetch) {
  await Promise.allSettled(ids.filter((id) => !has(id)).map((id) => load(id, fetch)));
}

/** Lets go of pictures `d` doesn't use, when it's opened in place of another document. */
export function forgetOthers(d: Uses) {
  const keep = used(d);
  for (const id of loaded.keys()) if (!keep.has(id) && !stamps.has(id)) loaded.delete(id);
  for (const id of parts.keys()) if (!keep.has(id)) parts.delete(id);
}

/** Takes in pixels made here. */
export const addPainted = (id: string, part: Painted) => void parts.set(id, part);
export const addPicture = (id: string, c: HTMLCanvasElement) => void loaded.set(id, c);
/** A painted part's pixels to be kept, in full. */
export const paintedBytes = (part: Painted) => new Uint8Array(unpack(part).buffer);
