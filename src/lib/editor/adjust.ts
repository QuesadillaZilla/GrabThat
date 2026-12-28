// The picture's color adjustments (PRD ED-40): settings in the document, applied to a copy of the
// capture. They're turned into plain steps, which the graphics chip runs on every pixel at once
// (adjustGpu.ts); a filter (ED-41) is more steps.

export type Adjust = {
  /** All from -100 to 100, but hue: degrees from -180 to 180. 0 changes nothing. */
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  gamma: number;
};
export const noAdjust = (): Adjust => ({ brightness: 0, contrast: 0, saturation: 0, hue: 0, gamma: 0 });

export const ADJUSTS: { key: keyof Adjust; label: string; max: number }[] = [
  { key: "brightness", label: "Brightness", max: 100 },
  { key: "contrast", label: "Contrast", max: 100 },
  { key: "saturation", label: "Saturation", max: 100 },
  { key: "hue", label: "Hue", max: 180 },
  { key: "gamma", label: "Gamma", max: 100 },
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
