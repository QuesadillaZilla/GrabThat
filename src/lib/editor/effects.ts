// Image effects (PRD ED-19): the outline the picture is cut to (straight, rounded or torn),
// and one-click presets for the Image panel. Shadow and border follow the same outline.
import type { CanvasStyle, Rect } from "./doc";

export type Side = "t" | "r" | "b" | "l";
export const SIDES: { id: Side; label: string }[] = [
  { id: "t", label: "Top" },
  { id: "r", label: "Right" },
  { id: "b", label: "Bottom" },
  { id: "l", label: "Left" },
];

/** Small deterministic random numbers, so a torn edge looks the same every time it is drawn. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * The outline as a polygon, clockwise from the top-left corner. Torn sides zig-zag inward
 * by up to `depth` with teeth about `depth` wide; other sides are straight. Returns null
 * when nothing is torn (the caller then draws a plain or rounded rectangle).
 */
export function tornOutline(f: Rect, sides: string, depth: number, seed = 1, kind: CanvasStyle["edge"] = "torn"): { x: number; y: number }[] | null {
  if (!sides || depth <= 0 || kind === "fade") return null;
  const rand = rng(seed * 2654435761 + Math.round(f.w) * 31 + Math.round(f.h));
  const tooth = Math.max(depth * 1.1, 2);
  const pts: { x: number; y: number }[] = [];
  // Walk each side from its start corner to its end corner; `inward` points into the image.
  const walk = (side: Side, x0: number, y0: number, x1: number, y1: number, ix: number, iy: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (!sides.includes(side)) {
      pts.push({ x: x0, y: y0 });
      return;
    }
    if (kind !== "torn") {
      // Whole waves or teeth, so both corners end alike.
      const [n, fine] = [Math.max(2, Math.round(len / (depth * LONG[kind as keyof typeof LONG]))), kind === "wave" ? 12 : 2];
      for (let i = 0; i < n * fine; i++) {
        const t = i / (n * fine);
        const d = depth * (kind === "wave" ? (1 - Math.cos((i / fine) * Math.PI * 2)) / 2 : i % 2);
        pts.push({ x: x0 + (x1 - x0) * t + ix * d, y: y0 + (y1 - y0) * t + iy * d });
      }
      return;
    }
    const n = Math.max(2, Math.round(len / tooth));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // Corners stay on the edge so neighbouring sides meet cleanly.
      const d = i === 0 ? 0 : depth * (0.15 + 0.85 * rand());
      const jitter = i === 0 ? 0 : (rand() - 0.5) * 0.4;
      const tt = Math.min(1, Math.max(0, t + jitter / n));
      pts.push({ x: x0 + (x1 - x0) * tt + ix * d, y: y0 + (y1 - y0) * tt + iy * d });
    }
  };
  const { x, y, w, h } = f;
  walk("t", x, y, x + w, y, 0, 1);
  walk("r", x + w, y, x + w, y + h, -1, 0);
  walk("b", x + w, y + h, x, y + h, 0, -1);
  walk("l", x, y + h, x, y, 1, 0);
  return pts;
}

/** Traces the image outline onto a canvas context (for clipping, filling or stroking). */
export function traceOutline(
  ctx: { beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void; rect(x: number, y: number, w: number, h: number): void; roundRect?(x: number, y: number, w: number, h: number, r: number): void },
  f: Rect,
  radius: number,
  torn: { x: number; y: number }[] | null,
) {
  ctx.beginPath();
  if (torn) {
    ctx.moveTo(torn[0].x, torn[0].y);
    for (let i = 1; i < torn.length; i++) ctx.lineTo(torn[i].x, torn[i].y);
    ctx.closePath();
  } else if (radius > 0 && ctx.roundRect) {
    ctx.roundRect(f.x, f.y, f.w, f.h, radius);
  } else {
    ctx.rect(f.x, f.y, f.w, f.h);
  }
}

/** One-click looks for the Image panel. Sizes are in points; the editor converts to pixels. */
export type EffectPreset = { id: string; name: string; canvas: Partial<CanvasStyle> };

const NONE: Partial<CanvasStyle> = {
  padding: 0,
  background: "#FFFFFF",
  border: 0,
  radius: 0,
  shadow: false,
  tornSides: "",
  edge: "torn",
};

export const EFFECT_PRESETS: EffectPreset[] = [
  { id: "none", name: "None", canvas: NONE },
  { id: "shadow", name: "Shadow", canvas: { ...NONE, padding: 28, background: null, shadow: true, shadowBlur: 18, shadowOffset: 6, shadowOpacity: 0.4 } },
  { id: "card", name: "Card", canvas: { ...NONE, padding: 28, background: null, radius: 10, shadow: true, shadowBlur: 22, shadowOffset: 8, shadowOpacity: 0.35 } },
  { id: "border", name: "Border", canvas: { ...NONE, border: 2, borderColor: "#1C1C1E" } },
  { id: "torn-bottom", name: "Torn edge", canvas: { ...NONE, padding: 20, background: null, shadow: true, shadowBlur: 10, shadowOffset: 3, shadowOpacity: 0.35, tornSides: "b", tornSize: 7 } },
  { id: "torn-all", name: "Torn paper", canvas: { ...NONE, padding: 20, background: null, shadow: true, shadowBlur: 10, shadowOffset: 3, shadowOpacity: 0.35, tornSides: "trbl", tornSize: 6 } },
  { id: "wave", name: "Wave", canvas: { ...NONE, padding: 20, background: null, shadow: true, shadowBlur: 10, shadowOffset: 3, shadowOpacity: 0.35, tornSides: "b", tornSize: 7, edge: "wave" } },
  { id: "zigzag", name: "Zigzag", canvas: { ...NONE, padding: 20, background: null, shadow: true, shadowBlur: 10, shadowOffset: 3, shadowOpacity: 0.35, tornSides: "tb", tornSize: 7, edge: "zigzag" } },
  { id: "fade", name: "Fade", canvas: { ...NONE, tornSides: "b", edge: "fade", fadeSize: 90 } },
  { id: "backdrop", name: "Backdrop", canvas: { ...NONE, padding: 48, background: "#5E5CE6", radius: 12, shadow: true, shadowBlur: 30, shadowOffset: 10, shadowOpacity: 0.45 } },
];

/** What an effect leaves alone: the output's size, and what's beyond the picture. */
export const KEPT = ["scale", "stretch", "exact", "ppi", "beyond"] as const;
/** How long each wave or tooth of an edge or a seam is, beside its depth (the owner: they looked too alike). */
export const LONG = { wave: 5.6, zigzag: 1.9 };
/** Point-sized fields of CanvasStyle, which the editor stores in image pixels. */
export const POINT_FIELDS = ["padding", "border", "radius"] as const;

/** A copy of the picture whose `sides` fade out over `far` pixels, within `f`, and its border with it. */
export function faded(src: HTMLCanvasElement, f: Rect, sides: string, far: number, border: { color: string; width: number; radius: number }): HTMLCanvasElement {
  const out = document.createElement("canvas");
  [out.width, out.height] = [src.width, src.height];
  const ctx = out.getContext("2d")!;
  ctx.drawImage(src, 0, 0);
  if (border.width > 0) {
    // Twice as wide, and only its inner half, as in the scene.
    ctx.save();
    traceOutline(ctx, f, border.radius, null);
    ctx.clip();
    ctx.lineWidth = border.width * 2;
    ctx.strokeStyle = border.color;
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalCompositeOperation = "destination-out";
  const d = (max: number) => Math.min(far, max);
  const run: Record<Side, [number, number, number, number]> = { t: [0, f.y, 0, f.y + d(f.h)], b: [0, f.y + f.h, 0, f.y + f.h - d(f.h)], l: [f.x, 0, f.x + d(f.w), 0], r: [f.x + f.w, 0, f.x + f.w - d(f.w), 0] };
  for (const s of sides) {
    const g = ctx.createLinearGradient(...run[s as Side]);
    // Eased at both ends, so there's no line where it starts.
    for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, `rgba(0,0,0,${(1 + Math.cos((i / 10) * Math.PI)) / 2})`);
    ctx.fillStyle = g;
    ctx.fillRect(f.x, f.y, f.w, f.h);
  }
  return out;
}
