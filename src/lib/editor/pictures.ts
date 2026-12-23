// Images pasted onto a capture. The document only holds each one's id, since it is copied for
// every undo step; the pixels are files kept by the app (pasted.rs), loaded here for drawing.
// Stamps of the user's own are pictures too, with "own:" and the id as the stamp's value.
import type { Ann, Doc } from "./doc";

const loaded = new Map<string, HTMLCanvasElement>();

export const picture = (id: string) => loaded.get(id);

/** The picture's id in a stamp's value, or null for a built-in stamp. */
export const ownStampId = (value: string) => (value.startsWith("own:") ? value.slice(4) : null);

const idOf = (a: Ann) => (a.type === "picture" ? a.picture : a.type === "stamp" ? ownStampId(a.value) : null);
const used = (d: Pick<Doc, "anns">) => new Set(d.anns.flatMap((a) => idOf(a) ?? []));

/** The user's own stamps stay loaded whatever's open, ready to place. */
let stamps = new Set<string>();
export const keepStamps = (ids: string[]) => (stamps = new Set(ids));

/** Loads the pictures a document uses. Call before drawing it. Returns how many are missing. */
export async function loadPictures(d: Pick<Doc, "anns">, fetch: (id: string) => Promise<HTMLCanvasElement>): Promise<number> {
  const got = await Promise.allSettled([...used(d)].filter((id) => !loaded.has(id)).map(async (id) => loaded.set(id, await fetch(id))));
  return got.filter((r) => r.status === "rejected").length;
}

/** Loads pictures by id, for undo steps that bring one back. Missing ones are left out. */
export async function loadById(ids: string[], fetch: (id: string) => Promise<HTMLCanvasElement>) {
  await Promise.allSettled(ids.filter((id) => !loaded.has(id)).map(async (id) => loaded.set(id, await fetch(id))));
}

/** Lets go of pictures `d` doesn't use, when it's opened in place of another document. */
export function forgetOthers(d: Pick<Doc, "anns">) {
  const keep = used(d);
  for (const id of loaded.keys()) if (!keep.has(id) && !stamps.has(id)) loaded.delete(id);
}
