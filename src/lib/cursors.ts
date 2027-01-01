// The editor's pointers: one for each tool and for what's under it, in three styles. They're drawn
// here on a 32 pt square, dark with a light edge so they show on any picture. The style is picked
// in Settings, kept in localStorage and sent to the other windows when it changes. Which pointer
// shows when is up to editor/cursor.ts.
import { emit } from "@tauri-apps/api/event";
import type { StepAnn, Tool } from "./editor/doc";
import { TOOLS, WAND } from "./editor/tools";
import { onEvent } from "./events";

/** What a pointer can be besides a tool: over an item, on a handle that resizes (its angle is
 *  given apart) or turns, and holding Space. */
export type CursorName = Exclude<Tool, "words" | "stack"> | "wand" | "item" | "resize" | "turn" | "hand";
export type CursorStyle = "default" | "cross" | "pixel" | "mac";

export const CURSOR_STYLES: { id: CursorStyle; label: string; note?: string }[] = [
  { id: "default", label: "Default", note: "The toolbar's icons, in bold" },
  { id: "cross", label: "Cross", note: "A fine cross to aim with" },
  { id: "pixel", label: "Pixel", note: "Like the first Macs" },
  // Nothing is drawn for it: the system shows its own. Its id is from when that was only the Mac.
  { id: "mac", label: "System pointer" },
];

const KEY = "grabthat.cursors";
const EVENT = "cursors";
const isStyle = (v: unknown): v is CursorStyle => CURSOR_STYLES.some((s) => s.id === v);

export function savedCursors(): CursorStyle {
  const v = localStorage.getItem(KEY);
  return isStyle(v) ? v : "default";
}
export function setCursors(style: CursorStyle) {
  localStorage.setItem(KEY, style);
  emit(EVENT, style).catch(() => {});
}
export const watchCursors = (changed: (style: CursorStyle) => void) => onEvent<CursorStyle>(EVENT, changed);

// ---- Drawing ------------------------------------------------------------------------------------

/** What's drawn, and the point in it that does the pointing. */
type Drawn = { art: string; x: number; y: number; /** How big its square is, when that isn't 32. */ box?: number };

const INK = "#1c1c1e";
const FONT = "-apple-system,system-ui,sans-serif";

const TOOL = Object.fromEntries(TOOLS.map((t) => [t.id, t.icon])) as Record<string, string>;
TOOL.wand = WAND;
/** Shapes the toolbar doesn't have, on its 24-point grid. `resize` points down to the right. */
const EXTRA: Record<string, string> = {
  item: "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3",
  resize: "M5 5l14 14M5 11V5h6M19 13v6h-6",
  turn: "M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5",
  hand: "M7 12V6.5a1.5 1.5 0 0 1 3 0V5a1.5 1.5 0 0 1 3 0v1.5a1.5 1.5 0 0 1 3 0V8a1.5 1.5 0 0 1 3 0v6.5c0 4-2.5 6.5-6 6.5-3 0-4.8-1.2-6.2-3.8L4.3 13a1.5 1.5 0 0 1 2.7-1.5z",
};
/** Turned about the middle, for a resize that isn't down to the right. */
const turned = (art: string, by: number) => (by ? `<g transform="rotate(${by} 16 16)">${art}</g>` : art);
/** A step's letters get smaller as there are more of them. */
const fit = (s: string, size: number) => size * [1, 1, 0.84, 0.66][Math.min(3, s.length)];

/** The step a click puts down: what it says, its look, and how big it is on the screen. */
export type StepLook = { text: string; color: string; ink: string; shape: StepAnn["shape"]; size: number; opacity: number };
const STEP: StepLook = { text: "1", color: "#FF3B30", ink: "#fff", shape: "circle", size: 13, opacity: 1 };

/** Default and Cross: the step itself, as `stepNode` in render.ts draws it and as big, as far as a
 *  pointer can be. A hairline around it keeps a white one in sight on white. */
function stepped({ text, color, ink, shape, size, opacity }: StepLook): Drawn {
  const s = Math.max(9, Math.min(44, Math.round(size * 2) / 2));
  const r = s * 0.85;
  const edge = Math.max(1.5, s * 0.09);
  const room = edge + 1.5;
  const tall = shape === "pin" ? r * 3 + edge : r * 2;
  const box = Math.max(32, 2 * Math.ceil(tall / 2 + room));
  const [x, y] = [box / 2, shape === "pin" ? Math.round((box - tall) / 2 + r) : box / 2];
  const at = (turn: number) => `${x + r * Math.cos(turn * Math.PI)} ${y + r * Math.sin(turn * Math.PI)}`;
  const body = (more: string) =>
    shape === "circle"
      ? `<circle cx="${x}" cy="${y}" r="${r}" ${more}/>`
      : shape === "square"
        ? `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" rx="${r * 0.28}" ${more}/>`
        : `<path d="M${at(0.78)}A${r} ${r} 0 1 1 ${at(0.22)}L${x} ${y + r * 2}z" stroke-linejoin="miter" ${more}/>`;
  const font = s * (text.length > 2 ? 0.75 : 1);
  const art =
    body(`stroke="#000" stroke-opacity=".45" stroke-width="${edge + 1.5}"`) +
    `<g opacity="${Math.max(0.4, opacity)}">${body(`fill="${color}" stroke="#fff" stroke-width="${edge}"`)}` +
    `<text x="${x}" y="${y + font * 0.355}" text-anchor="middle" font-family="${FONT}" font-size="${font}" font-weight="700" fill="${ink}">${text}</text></g>`;
  return { art, x, y, box };
}

/** Default: the toolbar's own icons at its own size, filled in, beside a small Move pointer whose
 *  tip does the pointing. A stamp goes where its middle is, so it has none. */
function bar(name: CursorName, angle: number): Drawn {
  const DARK = "#000";
  const EDGE = 3.5;
  const own = name === "stamp";
  const tool = name in TOOL;
  const alone = !tool || own || name === "select";
  const k = alone ? 0.92 : name === "pen" ? 0.86 : 0.75;
  const at = name === "select" ? "translate(.5 .8) scale(.92)" : alone ? "translate(5 5) scale(.92)" : name === "pen" ? "translate(9.6 10.2) scale(.86)" : "translate(12 12) scale(.75)";
  const d = tool ? TOOL[name] : EXTRA[name];
  const put = (d: string, w: number, fill: boolean, color: string, to = at, by = k) =>
    `<path d="${d}" transform="${to}" fill="${fill ? color : "none"}" stroke="${color}" stroke-width="${w / by}"/>`;
  const filled = ["select", "arrow", "shape", "callout", "stamp", "highlighter", "blur", "spotlight", "cut", "item", "resize", "hand"].includes(name);
  const w = (filled ? 1.5 : 2.3) + (name === "pen" ? 0.7 : 0);
  let art = "";
  if (!alone) {
    const tip = (w: number, fill: boolean, color: string) => put(TOOL.select, w, fill, color, "translate(-1.1 .6) scale(.69)", 0.69);
    art += tip(1.4 + EDGE, true, "#fff") + tip(1.4, true, DARK);
  }
  // White behind the ones with an inside, so what's under them doesn't show through.
  const inside = ["hand", "select", "callout", "stamp", "blur", "highlighter", "shape", "magnify", "fill"].includes(name);
  const base = name === "magnify" ? "M10.5 4a6.5 6.5 0 1 0 .01 0zM15.5 15.5L20 20" : d;
  art += put(base, w + EDGE, filled || inside, "#fff");
  if (name === "item") art += put("M12 3l9 9-9 9-9-9z", 1, true, "#fff");
  if (name === "shape") {
    const round = "M17.5 11a3.5 3.5 0 1 1-.01 0";
    art += put("M3 5h12v10H3z", w, true, DARK) + put(round, w + 1.8, true, "#fff") + put(round, w, true, DARK);
  } else if (name === "magnify") art += put(base, 2, true, DARK) + put("M8 10.5h5M10.5 8v5", 1.4, false, "#fff");
  else art += put(d, w, filled, DARK);
  if (name === "turn") art += put("M20 3v5h-5z", 1.4, true, DARK);
  const [x, y] = name === "select" ? [6, 4] : alone ? [16, 16] : [3, 3];
  return { art: name === "resize" ? turned(art, angle - 45) : art, x, y };
}

/** Cross: a fine cross with the tool small beside it. */
function cross(name: CursorName, angle: number): Drawn {
  const two = (d: string, fill = "none", to = "", k = 1) =>
    [["#fff", 4.6, fill === "none" ? "none" : "#fff"], [INK, 1.7, fill]]
      .map(([color, w, f]) => `<path d="${d}"${to && ` transform="${to}"`} stroke="${color}" stroke-width="${+w / k}" fill="${f}"/>`)
      .join("");
  switch (name) {
    case "select":
      return { art: two("M6 3l15 11.5-7 1.5-4 6.5z", INK), x: 6, y: 3 };
    case "item":
      return { art: two("M16 5v22M5 16h22M12.5 8.5L16 5l3.5 3.5M12.5 23.5L16 27l3.5-3.5M8.5 12.5L5 16l3.5 3.5M23.5 12.5L27 16l-3.5 3.5"), x: 16, y: 16 };
    case "text":
      return { art: two("M12 5c2.5 0 4 1 4 3v16c0 2-1.5 3-4 3M20 5c-2.5 0-4 1-4 3M16 24c0 2 1.5 3 4 3M13.5 19h5"), x: 16, y: 16 };
    case "pen":
      return { art: two("M4 28l2-7L21 6a2.8 2.8 0 0 1 4 0l1 1a2.8 2.8 0 0 1 0 4L11 26zM18.5 8.5l5 5", "#fff") + '<path d="M4 28l1.2-4.2 3 3z" fill="#ff3b30"/>', x: 4, y: 28 };
    case "highlighter":
      return { art: two("M5 27l2.5-7L18 7.5 25.5 14 14.5 25z", "#fff") + `<path d="M5 27l2.5-7 7 5z" fill="#ffd60a" stroke="${INK}" stroke-width="1.7"/>`, x: 5, y: 27 };
    case "stamp":
      return { art: '<path d="M16 4l3.6 7.7 8.4 1-6.2 5.7 1.7 8.3L16 22.5l-7.5 4.2 1.7-8.3L4 12.7l8.4-1z" fill="#ffd60a" fill-opacity=".9" stroke="#fff" stroke-width="2"/>', x: 16, y: 16 };
    case "crop":
      return { art: two("M10 3v19h19M3 10h19v19"), x: 10, y: 10 };
    case "cut":
      return { art: two("M4 4l17 17M4 21L21 4", "none", "translate(1 1)") + `<g fill="#fff" stroke="${INK}" stroke-width="1.7"><circle cx="24.5" cy="24" r="3.2"/><circle cx="24.5" cy="4.5" r="3.2"/></g>`, x: 14, y: 14 };
    case "resize":
      return { art: turned(two("M5 16h22M9 12l-4 4 4 4M23 12l4 4-4 4"), angle), x: 16, y: 16 };
    case "turn":
      return { art: two("M25 16a9 9 0 1 1-3-6.7M23 4v5.5h-5.5"), x: 16, y: 16 };
    case "hand":
      return { art: two("M10 16V8.5a2 2 0 0 1 4 0V7a2 2 0 0 1 4 0v1.5a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0V19c0 5-3 8-7.5 8-4 0-6-1.5-8-5l-3.2-5.2a1.9 1.9 0 0 1 3.2-2z", "#fff"), x: 16, y: 16 };
    default:
      return { art: two("M10 2v5M10 13v5M2 10h5M13 10h5") + two(TOOL[name], "none", "translate(15.5 15) scale(.62)", 0.62), x: 10, y: 10 };
  }
}

// Pixel: 16 by 16 squares, like the first Mac's. `#` is ink, `.` white; the light edge goes around
// whatever is drawn. Those with no place of their own sit beside a small cross.
const CROSS = "   #   |   #   |   #   |### ###|   #   |   #   |   #   ";
const BESIDE: Partial<Record<CursorName, string>> = {
  area: "# # # #|       |#     #|       |#     #|       |# # # #",
  wand: "    # #|     # |    # #|   #   |  #    | #     |#      ",
  fill: "  #    | #.#   |#...#  |#bbb## | #b# ##|  #  ##|      #",
  arrow: "   ####|     ##|    # #|   #  #|  #    | #     |#      ",
  line: "      #|     # |    #  |   #   |  #    | #     |#      ",
  magnify: " ###   |#...#  |#...#  |#...#  | ####  |    ## |     ##",
  callout: " ##### |#.....#|#.....#|#.....#| ##### | ##    | #     ",
  shape: "#####  |#...#  |#..### |###...#|  #...#|  #...#|   ### ",
  blur: "   #   |  #b#  | #bbb# |#bbbbb#|#b.bbb#|#bb.bb#| ##### ",
  spotlight: "#  #  #|  ###  | #yyy# |##yyy##| #yyy# |  ###  |#  #  #",
};
/** Where it goes in the grid, its rows, and the point that does the pointing. */
const ALONE: Partial<Record<CursorName, [number, number, string, number, number]>> = {
  select: [2, 1, "#|##|###|####|#####|######|#######|########|#####|## ##|#  ##|    ##|    ##", 5, 3],
  text: [5, 2, "## ##|  #|  #|  #|  #| ###|  #|  #|  #|  #|## ##", 15, 15],
  pen: [2, 2, "        ##  |       #rr# |      #.#rr#|     #yy.#r#|    #yyyy.# |   #yyyy#   |  #yyyy#    | #yyyy#     | #.yy#      | #..#       |####        |##          ", 5, 27],
  highlighter: [2, 2, "       ##   |      #..#  |     #....# |    #......#|   #......# |   #.....#  |  #y#...#   |  #yy#.#    | #yyyy#     | #yy##      |####        ", 5, 25],
  step: [2, 2, "", 15, 15],
  stamp: [1, 2, "      #      |     #y#     |     #y#     |    #yyy#    |#####yyy#####| #yyyyyyyyy# |  #yyyyyyy#  |   #yyyyy#   |   #yyyyy#   |  #yyy#yyy#  |  #y## ##y#  | ##       ## ", 16, 16],
  crop: [2, 2, "  #|  #|##########|  #      #|  #      #|  #      #|  #      #|  #      #|  #      #|  ##########|         #|         #", 9, 9],
  cut: [2, 2, "#         #|##       ##| ##     ## |  ##   ##  |   ## ##   |    ###    |    ###    |   ## ##   | ###   ### |#..#   #..#|#..#   #..#| ##     ## ", 15, 15],
  item: [1, 1, "      #      |     ###     |    #####    |      #      |  #   #   #  | ##   #   ## |#############| ##   #   ## |  #   #   #  |      #      |    #####    |     ###     |      #      ", 15, 15],
  resize: [2, 2, "####       |###        |####       |# ###      |   ###     |    ###    |     ###   |      ### #|       ####|        ###|       ####", 15, 15],
  turn: [2, 2, "   #####  #|  #     ###| #      ###|#      ####|#          |#          |#         #| #       # |  #     #  |   #####   ", 15, 15],
  hand: [1, 1, "    ## ##     |   #..#..##   |   #..#..#.## |   #..#..#.#.#| ###..#..#.#.#|#..#.........#|#............#| #...........#|  #.........# |  #.........# |   #.......#  |    #.....#   |    #######   ", 15, 15],
};
/** A step's shapes, over the same middle. */
const STEPS: Record<StepAnn["shape"], string> = {
  circle: "   #####   |  #ooooo#  | #ooooooo# |#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#| #ooooooo# |  #ooooo#  |   #####   ",
  square: " ######### |#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#| ######### ",
  pin: "   #####   |  #ooooo#  | #ooooooo# |#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#|#ooooooooo#| #ooooooo# |  #ooooo#  |   #ooo#   |    #o#    |     #     ",
};
const LEVEL = "  #       #  | ##       ## |#############| ##       ## |  #       #  ";
const NUMBERS = ["###|# #|# #|# #|###", " # |## | # | # |###", "###|  #|###|#  |###", "###|  #| ##|  #|###", "# #|# #|###|  #|  #", "###|#  |###|  #|###", "###|#  |###|# #|###", "###|  #|  #| # | # ", "###|# #|###|# #|###", "###|# #|###|  #|###"];
const PAINT: Record<string, string> = { "#": INK, ".": "#fff", b: "#40a9ff", y: "#ffd60a", r: "#ff6b5e" };

function pixel(name: CursorName, look: StepLook, angle: number): Drawn {
  const step = look.text;
  const grid = new Map<string, string>();
  const put = (x: number, y: number, rows: string, ink = "#") =>
    rows.split("|").forEach((r, j) => [...r].forEach((c, i) => c !== " " && grid.set(`${x + i},${y + j}`, c === "#" ? ink : c)));
  const across = (rows: string) => rows.split("|").map((r) => [...r.padEnd(11)].reverse().join("")).join("|");
  const upright = (rows: string) => [...rows.split("|")[0]].map((_, i) => rows.split("|").map((r) => r[i]).join("")).join("|");
  let [x, y] = [9, 9];
  const own = ALONE[name];
  if (own) {
    const quarter = (Math.round(angle / 45) + 4) % 4; // 0 level, 1 down to the right, 2 upright, 3 up
    if (name === "step") put(own[0], own[1], STEPS[look.shape]);
    else if (name !== "resize" || quarter === 1) put(own[0], own[1], own[2]);
    else if (quarter === 3) put(own[0], own[1], across(own[2]));
    else if (quarter) put(5, 1, upright(LEVEL));
    else put(1, 5, LEVEL);
    [x, y] = [own[3], own[4]];
  } else {
    put(1, 1, CROSS);
    put(8, 8, BESIDE[name] ?? "");
  }
  let over = "";
  // Letters, and three numbers or more, are too much for the squares.
  if (name === "step" && /^\d\d?$/.test(step)) [...step].forEach((c, i) => put(step.length > 1 ? 4 + i * 4 : 6, 5, NUMBERS[+c], "n"));
  else if (name === "step") over = `<text x="15" y="19" text-anchor="middle" font-family="Menlo,monospace" font-size="${fit(step, 12)}" font-weight="700" fill="${look.ink}">${step}</text>`;
  const paint: Record<string, string> = { ...PAINT, o: look.color, n: look.ink };
  const edge = new Set<string>();
  for (const at of grid.keys()) {
    const [i, j] = at.split(",").map(Number);
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (!grid.has(`${i + a},${j + b}`)) edge.add(`${i + a},${j + b}`);
  }
  const box = (at: string, c: string) => {
    const [i, j] = at.split(",").map(Number);
    return `<rect x="${i * 2}" y="${j * 2}" width="2" height="2" fill="${c}"/>`;
  };
  return { art: `<g shape-rendering="crispEdges">${[...edge].map((at) => box(at, "#fff")).join("")}${[...grid].map(([at, c]) => box(at, paint[c])).join("")}</g>${over}`, x, y };
}

/** The system's own, for what it already has one for. */
function macs(name: CursorName, angle: number): string {
  if (name === "resize") return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][(Math.round(angle / 45) + 4) % 4];
  return name === "turn" || name === "hand" ? "grab" : "default";
}

export type CursorLook = { /** The next step. */ step?: StepLook; /** Which way a resize goes, in degrees: 0 is level, 45 down to the right. */ angle?: number };

function draw(style: Exclude<CursorStyle, "mac">, name: CursorName, { step = STEP, angle = 45 }: CursorLook): Drawn {
  if (style === "pixel") return pixel(name, step, angle);
  if (name === "step") return stepped(step);
  return style === "cross" ? cross(name, angle) : bar(name, angle);
}

/** A picture of a pointer, `size` points across, or as much more as it's bigger than others. */
export function cursorPicture(style: Exclude<CursorStyle, "mac">, name: CursorName, look: CursorLook = {}, size = 32): string {
  const { art, box = 32 } = draw(style, name, look);
  const across = (size * box) / 32;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="${across}" viewBox="0 0 ${box} ${box}" fill="none" stroke-linecap="round" stroke-linejoin="round">${art}</svg>`)}`;
}

const made = new Map<string, string>();

/** A pointer for the `cursor` style. */
export function cursorCss(style: CursorStyle, name: CursorName, look: CursorLook = {}): string {
  // Resizing one way is resizing the other; and it's made for every 15 degrees, not each.
  const angle = (((Math.round((look.angle ?? 45) / 15) * 15) % 180) + 180) % 180;
  if (style === "mac") return macs(name, angle);
  const key = [style, name, name === "resize" ? angle : "", name === "step" ? JSON.stringify(look.step) : ""].join();
  let css = made.get(key);
  if (!css) {
    const { x, y } = draw(style, name, { ...look, angle });
    // Twice the size and said to be, so it's sharp on Retina.
    css = `-webkit-image-set(url("${cursorPicture(style, name, { ...look, angle }, 64)}") 2x) ${x} ${y}, ${macs(name, angle)}`;
    if (made.size > 200) made.clear(); // long runs of steps
    made.set(key, css);
  }
  return css;
}
