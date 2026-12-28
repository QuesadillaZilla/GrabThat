// The finished picture's exact size and pixel density (PRD ED-33). A size is kept as a part of
// the page's own (`scale`, and `stretch` for a height out of proportion), so it still makes
// sense after a crop.
import type { CanvasStyle } from "./doc";

type Size = { w: number; h: number };
type Scaling = Pick<CanvasStyle, "scale" | "stretch">;

/** Longest side, and most pixels, of a finished picture. Matches `pasted.rs`. */
export const MAX_SIDE = 20_000;
export const MAX_PIXELS = 90_000_000;
/** Pixels per inch that can be typed. */
export const PPI = { min: 10, max: 2400 };

/** The finished size, in whole pixels. */
export const outSize = (page: Size, c: Scaling): Size => ({
  w: Math.max(1, Math.round(page.w * c.scale)),
  h: Math.max(1, Math.round(page.h * c.scale * c.stretch)),
});

/** What to keep once a width or a height is typed. `locked` keeps the proportions. */
export function typeSize(page: Size, c: Scaling, side: "w" | "h", typed: number, locked: boolean): Scaling {
  const px = Math.min(MAX_SIDE, Math.max(1, Math.round(typed)));
  const now = outSize(page, c);
  let next: Scaling;
  if (locked) next = { scale: side === "w" ? px / page.w : px / (page.h * c.stretch), stretch: c.stretch };
  else {
    const w = side === "w" ? px : now.w;
    const h = side === "h" ? px : now.h;
    next = { scale: w / page.w, stretch: (h * page.w) / (page.h * w) };
  }
  // The other side follows, so it can be what's too big.
  const got = outSize(page, next);
  const fit = Math.min(1, MAX_SIDE / got.w, MAX_SIDE / got.h, Math.sqrt(MAX_PIXELS / (got.w * got.h)));
  return { ...next, scale: next.scale * fit };
}

/** What the size means, in a line. */
export function sizeNote(page: Size, c: Scaling): string {
  const { w, h } = outSize(page, c);
  const of = `${Math.round(page.w)} × ${Math.round(page.h)}`;
  // More than rounding to whole pixels explains.
  if (Math.abs(w * page.h - h * page.w) > Math.max(page.w, page.h)) return `The proportions differ from the original (${of}), so it will look stretched.`;
  if (w > page.w || h > page.h) return `Bigger than the original (${of}), so it may look soft.`;
  if (w === Math.round(page.w) && h === Math.round(page.h)) return "The original size.";
  return `${Math.max(1, Math.round((w / page.w) * 100))}% of the original, ${of}.`;
}

/** How big it is on paper. */
export function printNote(out: Size, ppi: number): string {
  const inches = (px: number) => String(Math.round((px / ppi) * 10) / 10 || 0.1);
  return `Prints ${inches(out.w)} × ${inches(out.h)} inches. The pixels don't change.`;
}
