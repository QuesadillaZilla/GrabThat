// The picture's color adjustments (PRD ED-40): settings in the document, applied to a copy of the
// capture. They're turned into plain steps, which the graphics chip runs on every pixel at once
// (adjustGpu.ts). Filters (ED-41) are more steps. Sharpening isn't one: it looks at the pixels
// around each, and goes first.

export type Adjust = {
  /** All from -100 to 100, but hue: degrees from -180 to 180. 0 changes nothing. */
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  gamma: number;
  /** From 0 to 100. */
  sharpen: number;
  /** Filters, each from 0 (off) to 100. */
  gray: number;
  sepia: number;
  invert: number;
};
export const noAdjust = (): Adjust => ({ brightness: 0, contrast: 0, saturation: 0, hue: 0, gamma: 0, sharpen: 0, ...noFilters() });
export const noFilters = () => ({ gray: 0, sepia: 0, invert: 0 });
/** Every color setting as it was, leaving a filter on. */
export const noColors = () => Object.fromEntries(ADJUSTS.map((a) => [a.key, 0])) as Partial<Adjust>;
export type Filter = keyof ReturnType<typeof noFilters>;
export const FILTERS: { key: Filter; label: string }[] = [
  { key: "gray", label: "Grayscale" },
  { key: "sepia", label: "Sepia" },
  { key: "invert", label: "Invert" },
];

export const ADJUSTS: { key: Exclude<keyof Adjust, Filter>; label: string; max: number; /** It only goes up from 0. */ up?: boolean }[] = [
  { key: "brightness", label: "Brightness", max: 100 },
  { key: "contrast", label: "Contrast", max: 100 },
  { key: "saturation", label: "Saturation", max: 100 },
  { key: "hue", label: "Hue", max: 180 },
  { key: "gamma", label: "Gamma", max: 100 },
  { key: "sharpen", label: "Sharpen", max: 100, up: true },
];

/** One thing done to a pixel, with red, green and blue from 0 to 1. What comes out is kept in
 *  that range before the next. */
export type Step = {
  /** What each of red, green and blue becomes, as shares of the three (row by row). */
  mix: number[];
  /** Added to all three after that. */
  add: number;
  /** And then the power they're raised to. */
  power: number;
};
const SAME = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** The most steps the graphics chip is given at once. */
export const MAX_STEPS = 12;

const times = (k: number) => SAME.map((v) => v * k);
// How much of a color's lightness each of the three carries, as the web's own filters have it.
const [LR, LG, LB] = [0.213, 0.715, 0.072];

/** Toward the gray of the same lightness (0), or away from it (over 1). */
const saturate = (s: number) => [
  LR + (1 - LR) * s, LG - LG * s, LB - LB * s,
  LR - LR * s, LG + (1 - LG) * s, LB - LB * s,
  LR - LR * s, LG - LG * s, LB + (1 - LB) * s,
];

/** Around the color wheel, keeping the lightness. */
function hueTurn(deg: number) {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [
    LR + c * (1 - LR) - s * LR, LG - c * LG - s * LG, LB - c * LB + s * (1 - LB),
    LR - c * LR + s * 0.143, LG + c * (1 - LG) + s * 0.14, LB - c * LB - s * 0.283,
    LR - c * LR - s * (1 - LR), LG - c * LG + s * LG, LB + c * (1 - LB) + s * LB,
  ];
}

/** The steps for some adjustments. None when they're all at zero: the picture is then left as it is. */
export function stepsFor(a: Adjust): Step[] {
  const out: Step[] = [];
  if (a.brightness) out.push({ mix: times(1 + a.brightness / 140), add: 0, power: 1 });
  if (a.contrast) {
    const k = 1 + a.contrast / 120;
    out.push({ mix: times(k), add: 0.5 - k / 2, power: 1 });
  }
  if (a.saturation) out.push({ mix: saturate(1 + a.saturation / 100), add: 0, power: 1 });
  if (a.hue) out.push({ mix: hueTurn(a.hue), add: 0, power: 1 });
  if (a.gamma) out.push({ mix: SAME, add: 0, power: 2 ** (-a.gamma / 70) });
  if (a.gray) out.push({ mix: saturate(1 - a.gray / 100), add: 0, power: 1 });
  if (a.sepia) {
    const [full, k] = [[0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], a.sepia / 100];
    out.push({ mix: SAME.map((v, i) => v + (full[i] - v) * k), add: 0, power: 1 });
  }
  if (a.invert) out.push({ mix: times(1 - a.invert / 50), add: a.invert / 100, power: 1 });
  return out;
}

/** How far the strongest sharpening takes a pixel from the ones around it. */
export const SHARPEST = 2;
/** Away from the average of the eight pixels around each, `far` pixels off, for when there's no
 *  graphics chip to do it. `px` has `top` rows above the `rows` wanted, and may have more below,
 *  to look at. */
export function sharpen(px: Uint8ClampedArray, w: number, rows: number, by: number, far = 1, top = 0): Uint8ClampedArray<ArrayBuffer> {
  const [out, k, all] = [new Uint8ClampedArray(w * rows * 4), (by / 100) * SHARPEST, px.length / (w * 4)];
  for (let y = 0; y < rows; y++) {
    const at = y + top;
    const [up, down] = [Math.max(0, at - far) * w, Math.min(all - 1, at + far) * w];
    for (let x = 0; x < w; x++) {
      const [o, i] = [(y * w + x) * 4, (at * w + x) * 4];
      const [l, r] = [Math.max(0, x - far), Math.min(w - 1, x + far)];
      const around = [at * w + l, at * w + r, up + x, down + x, up + l, up + r, down + l, down + r];
      for (let c = 0; c < 3; c++) {
        // A see-through neighbor has no color to go by.
        let off = 0;
        for (const n of around) off += ((px[i + c] - px[n * 4 + c]) * px[n * 4 + 3]) / 255;
        out[o + c] = px[i + c] + (off / 8) * k;
      }
      out[o + 3] = px[i + 3];
    }
  }
  return out;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The same as the graphics chip does, for when there's none to use. Changes `px` (red, green,
 *  blue and alpha, 0 to 255) in place. */
export function applySteps(px: Uint8ClampedArray, steps: Step[]) {
  if (!steps.length) return;
  for (let i = 0; i < px.length; i += 4) {
    let [r, g, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    for (const { mix: m, add, power } of steps) {
      const [x, y, z] = [r, g, b];
      r = clamp(m[0] * x + m[1] * y + m[2] * z + add);
      g = clamp(m[3] * x + m[4] * y + m[5] * z + add);
      b = clamp(m[6] * x + m[7] * y + m[8] * z + add);
      if (power !== 1) [r, g, b] = [r ** power, g ** power, b ** power];
    }
    px[i] = r * 255;
    px[i + 1] = g * 255;
    px[i + 2] = b * 255;
  }
}
