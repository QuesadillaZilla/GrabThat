// Which annotations can share a still picture while others are dragged (itemsLayer.ts).

import type { Rect } from "./doc";

const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** What to draw while `moving` moves, bottom first: single items, and lists that don't change and
 *  can share a still. `box` is all an item covers, or null when that isn't known. */
export function split<T>(items: T[], moving: Set<T>, blends: (n: T) => boolean, box: (n: T) => Rect | null): (T | T[])[] {
  const first = items.findIndex((n) => moving.has(n));
  if (first < 0) return items.length ? [items] : [];
  // Highlights beneath have the picture under them in the same still.
  const out: (T | T[])[] = first ? [items.slice(0, first)] : [];
  let still: T[] = [];
  let after: T[] = [];
  const close = () => {
    if (still.length) out.push(still);
    out.push(...after);
    still = [];
    after = [];
  };
  for (const n of items.slice(first)) {
    if (moving.has(n)) {
      close();
      out.push(n);
      continue;
    }
    // Above a highlight, but clear of it: it looks the same drawn before it.
    const b = box(n);
    const clear = !after.length || (b && after.every((o) => {
      const c = box(o);
      return c && !meets(b, c);
    }));
    if (!blends(n) && clear) still.push(n);
    else after.push(n);
  }
  close();
  return out;
}
