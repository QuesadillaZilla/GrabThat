// Canvases made from a picture, kept while they're in use, and giving their memory back. One of
// a full screen takes over 20 MB, and WebKit can take minutes to clear away canvases nothing uses
// any more, so they're emptied by hand. Emptied, not cut to nothing: drawing a canvas with no
// pixels throws, and a blank one can't show anything that was hidden.

/** Counts the picture's redraws. */
let turn = 0;
export const newTurn = () => ++turn;

type Kept = { c: HTMLCanvasElement; used: number };
const stores: CanvasStore[] = [];
const size = (c: HTMLCanvasElement) => c.width * c.height * 4;
/** The most one source's canvases in a store may hold. */
const MAX_BYTES = 512 * 1024 * 1024;

/** What's drawn now, or was before the last change: undoing that is common. */
const recent = (k: Kept) => k.used >= turn - 1;

/** Canvases made from a source canvas, by what they show. */
export class CanvasStore {
  /** The most kept for one source. */
  max: number;
  kept = new WeakMap<HTMLCanvasElement, Map<string, Kept>>();

  constructor(max: number) {
    this.max = max;
    stores.push(this);
  }

  get(src: HTMLCanvasElement, key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
    let byKey = this.kept.get(src);
    if (!byKey) this.kept.set(src, (byKey = new Map()));
    const had = byKey.get(key);
    if (had) {
      had.used = turn;
      return had.c;
    }
    const c = make();
    // Oldest first, until both the count and the memory fit.
    let bytes = [...byKey.values()].reduce((n, k) => n + size(k.c), size(c));
    for (const [k, old] of byKey) {
      if (byKey.size < this.max && bytes <= MAX_BYTES) break;
      byKey.delete(k);
      bytes -= size(old.c);
      if (!recent(old)) free(old.c); // else it may be on screen
    }
    byKey.set(key, { c, used: turn });
    return c;
  }
}

/** Lets go of what was made from `src` for earlier versions of the drawing. Call after a redraw. */
export function tidy(src: HTMLCanvasElement) {
  for (const s of stores) {
    const byKey = s.kept.get(src);
    for (const [key, k] of byKey ?? []) {
      if (recent(k)) tidy(k.c);
      else {
        byKey!.delete(key);
        free(k.c);
      }
    }
  }
}

/** Gives back a canvas's memory, and that of everything made from it. Only for ones that nothing
 *  will draw again. */
export function free(c: HTMLCanvasElement) {
  for (const s of stores) {
    const byKey = s.kept.get(c);
    s.kept.delete(c);
    for (const k of byKey?.values() ?? []) free(k.c);
  }
  c.width = c.height = 1;
}

/** Gives back the memory behind pixels that have been used. */
export const freeBuffer = (b: ArrayBufferLike) => void (b as { transfer?: (size: number) => unknown }).transfer?.(0);
