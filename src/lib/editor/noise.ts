// Scramble redaction: looks pixelated, but isn't made from the pixels it covers. Pixelating
// keeps each block's average in place, which can be matched back to short text such as a card
// number. Here only a rough palette of the area is kept (a few rounded colours and roughly how
// common each is), and every block picks from it at random, so the arrangement says nothing
// about what was underneath.

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const COLOURS = 6;

/** A repeatable random sequence, so the pattern holds still while you work and in exports. */
function random(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The area's main colours, rounded, each repeated by its rough share (in eighths). */
export function palette(src: Pixels, block: number): [number, number, number][] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let y = 0; y < src.height; y += block)
    for (let x = 0; x < src.width; x += block) {
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let v = y; v < Math.min(src.height, y + block); v++)
        for (let u = x; u < Math.min(src.width, x + block); u++) {
          const i = (v * src.width + u) * 4;
          if (src.data[i + 3] < 128) continue;
          r += src.data[i];
          g += src.data[i + 1];
          b += src.data[i + 2];
          n++;
        }
      if (!n) continue;
      [r, g, b] = [r / n, g / n, b / n];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bin.n++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bins.set(key, bin);
      total++;
    }
  const round = (v: number) => Math.round(v / 17) * 17;
  return [...bins.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[0] - b[0])
    .slice(0, COLOURS)
    .flatMap(([, c]) => Array.from({ length: Math.max(1, Math.round((8 * c.n) / total)) }, () => [round(c.r / c.n), round(c.g / c.n), round(c.b / c.n)] as [number, number, number]));
}

/** Blocks of the area's colours in random places, the size of `src`. Blocks that are wholly
 *  see-through (past the edge of the image) stay see-through; everything else is opaque. */
export function scramble(src: Pixels, block: number, seed: string): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(src.width * src.height * 4);
  const colours = palette(src, block);
  if (!colours.length) return out;
  const next = random(seed);
  for (let y = 0; y < src.height; y += block)
    for (let x = 0; x < src.width; x += block) {
      const c = colours[Math.floor(next() * colours.length)];
      const shade = Math.round((next() - 0.5) * 20);
      const [y1, x1] = [Math.min(src.height, y + block), Math.min(src.width, x + block)];
      let covered = false;
      for (let v = y; v < y1 && !covered; v++) for (let u = x; u < x1; u++) if (src.data[(v * src.width + u) * 4 + 3]) covered = true;
      if (!covered) continue;
      for (let v = y; v < y1; v++)
        for (let u = x; u < x1; u++) {
          const i = (v * src.width + u) * 4;
          out[i] = c[0] + shade;
          out[i + 1] = c[1] + shade;
          out[i + 2] = c[2] + shade;
          out[i + 3] = 255;
        }
    }
  return out;
}
