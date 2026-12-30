// The color picker's sums (PRD ED-53): hex and RGB codes to hue, saturation and brightness and
// back, and the main colors of a picture. No DOM.

/** Red, green and blue from 0 to 255, opacity from 0 to 1. */
export type Rgba = { r: number; g: number; b: number; a: number };
/** Hue from 0 to 360; the rest from 0 to 1. */
export type Hsva = { h: number; s: number; v: number; a: number };

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Reads a color as typed or pasted: #RGB, #RRGGBB, either with opacity, `rgb(1, 2, 3)` or
 *  `1, 2, 3`. Null if it isn't one. */
export function parseColor(text: string): Rgba | null {
  const t = text.trim();
  let hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(t)?.[1];
  if (hex) {
    if (hex.length < 6) hex = [...hex].map((c) => c + c).join("");
    const at = (i: number) => parseInt(hex!.slice(i, i + 2), 16);
    return { r: at(0), g: at(2), b: at(4), a: hex.length === 8 ? at(6) / 255 : 1 };
  }
  const m = /^(?:rgba?\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*(\d*\.?\d+)(%?))?\s*\)?;?$/i.exec(t);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number);
  if (Math.max(r, g, b) > 255) return null;
  return { r, g, b, a: m[4] === undefined ? 1 : clamp(+m[4] / (m[5] ? 100 : 1), 0, 1) };
}

const two = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

/** #RRGGBB, or #RRGGBBAA if it's see-through. */
export function toHex({ r, g, b, a }: Rgba): string {
  const o = two(a * 255);
  return `#${two(r)}${two(g)}${two(b)}${o === "ff" ? "" : o}`.toUpperCase();
}

/** The same color written one way, so two can be compared. */
export const sameForm = (c: string | null): string | null => {
  const p = c && parseColor(c);
  return p ? toHex(p) : null;
};
/** Without its opacity. */
export const solid = (c: string) => c.slice(0, 7);
/** What can't have see-through colors: a cover must hide what's under it, a callout's parts lie
 *  over each other, as may a stamp's, and a spotlight has its Darkness. */
export const neverClear = (tool: string | null) => tool === "blur" || tool === "callout" || tool === "spotlight" || tool === "area" || tool === "fill" || tool === "stamp";

export function toHsva({ r, g, b, a }: Rgba): Hsva {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max ? d / max : 0, v: max / 255, a };
}

export function toRgba({ h, s, v, a }: Hsva): Rgba {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * clamp(Math.min(k, 4 - k), 0, 1)));
  };
  return { r: f(5), g: f(3), b: f(1), a };
}

/** The main colors in a picture's pixels: what there's most of, with strong colors counting for
 *  more, and none too close to another. Each is a color some pixel really has. */
export function mainColors(px: Uint8ClampedArray, n = 6): string[] {
  const bins = new Map<number, Map<number, number>>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 250) continue;
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    const bin = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const has = bins.get(bin) ?? new Map<number, number>();
    has.set(c, (has.get(c) ?? 0) + 1);
    bins.set(bin, has);
  }
  const all = [...bins.values()]
    .map((has) => {
      let count = 0;
      let [best, most] = [0, 0];
      for (const [c, k] of has) {
        count += k;
        if (k > most) [best, most] = [c, k];
      }
      const rgb = [best >> 16, (best >> 8) & 255, best & 255];
      const strong = (Math.max(...rgb) - Math.min(...rgb)) / 255;
      return { rgb, score: Math.sqrt(count) * (0.35 + strong) };
    })
    .sort((a, b) => b.score - a.score);
  const picked: number[][] = [];
  for (const { rgb } of all) {
    if (picked.length === n) break;
    if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 48)) picked.push(rgb);
  }
  return picked.map(([r, g, b]) => toHex({ r, g, b, a: 1 }));
}

export const RECENT_MAX = 12;
export const SAVED_MAX = 64;
export type Kept = { recent: string[]; saved: string[] };

/** The colors file as read, leaving out anything that isn't a color. */
export function readKept(d: unknown): Kept {
  const list = (k: string, max: number) => {
    const v = (d as Record<string, unknown> | null)?.[k];
    const all = Array.isArray(v) ? v.flatMap((c) => (typeof c === "string" && sameForm(c)) || []) : [];
    return [...new Set(all)].slice(0, max);
  };
  return { recent: list("recent", RECENT_MAX), saved: list("saved", SAVED_MAX) };
}

/** Puts a color at the front of the recent ones. */
export const withRecent = (recent: string[], c: string) => [c, ...recent.filter((x) => x !== c)].slice(0, RECENT_MAX);
