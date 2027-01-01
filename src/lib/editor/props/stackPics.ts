// The pictures for the choices of a tolerance stack: its gap, the math and the colors.
import type { Choice } from "../panel/icons";
import { PALETTES, type Palette } from "../stack";

const svg = (b: string) => `<svg viewBox="0 0 48 34" width="48" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${b}</svg>`;
const words = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="-apple-system,system-ui,sans-serif" font-size="12" font-weight="700" fill="currentColor" stroke="none">${t}</text>`;

const ends = '<path d="M5 6v22M43 6v22" opacity=".45"/>';
const says = (t: string) => svg(`${ends}<path d="M9 25h30M12.5 21.5L9 25l3.5 3.5M35.5 21.5L39 25l-3.5 3.5"/>${words(24, 16, t)}`);
/** Whether the gap is drawn, and what its label says. */
export const GAPS: Choice[] = [
  { id: "none", label: "No gap drawn", name: "None", svg: svg(`<g stroke-dasharray="1 4">${ends}</g>`) },
  { id: "off", label: "The label only says Gap", name: "Gap", svg: says("Gap") },
  { id: "formula", label: "The label says how the gap is worked out", name: "Formula", svg: says("A−B") },
  { id: "result", label: "The label says what the gap comes to, once every arrow has a size", name: "Result", svg: says("0.5") },
];

const base = '<path d="M5 28h38" opacity=".45"/>';
const bell = '<path d="M6 28C16 28 17 8 24 8s8 20 18 20z" fill="currentColor" fill-opacity=".16"/>';
/** How the tolerances are added up. */
export const MATHS: Choice[] = [
  { id: "off", label: "No math", name: "Off", svg: svg(`${base}<path d="M24 22v6" opacity=".45"/>`) },
  { id: "worst", label: "Worst case: every tolerance at its limit, added up", name: "Worst", svg: svg(`${base}<path d="M10 28V11h28v17" fill="currentColor" fill-opacity=".16"/>`) },
  { id: "rss", label: "RSS: the root of the squares added up, what to expect of many parts", name: "RSS", svg: svg(base + bell) },
  { id: "rss2", label: "RSS²: the squares added up, before the root", name: "RSS²", svg: svg(base + bell + words(37, 14, "²")) },
];

const bars = (c: string[]) => svg(c.map((k, i) => `<path d="M${[6, 14, 6][i]} ${[8, 17, 26][i]}H${[42, 42, 30][i]}" stroke="${k}" stroke-width="5"/>`).join(""));
/** A palette by its first three colors. */
export const palettePic = (p: Palette): Choice => ({ id: p.id, label: p.label, name: p.name, svg: bars(p.colors.slice(0, 3)) });
/** `one`: the color the next arrows have when it's your own. */
export const colorPics = (one: string): Choice[] => [
  ...PALETTES.map(palettePic),
  { id: "one", label: "The color you pick", name: "Your own", svg: bars([one, one, one]) },
];
