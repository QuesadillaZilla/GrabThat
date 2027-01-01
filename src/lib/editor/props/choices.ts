// The pictures the side panel's choices show.

import { SEAMS } from "../cutout";
import { HEADS } from "../doc";
import { keys } from "../../platform";
import { blurSvg, cutSvg, dashSvg, edgeSvg, headSvg, highlightSvg, labelSvg, lens, modeSvg, selectSvg, pointSvg, seamSvg, softShape, softSvg, solidShape, spaceSvg, spotShape, waySvg, whereSvg, type Choice } from "../panel/icons";
import type { Ed } from "../ed.svelte";

const pics = (list: [id: string, label: string, name?: string][], draw: (id: string) => string): Choice[] => list.map(([id, label, name]) => ({ id, label, name, svg: draw(id) }));

export const DASHES = pics([["solid", "Solid"], ["dash", "Dashed"], ["dot", "Dotted"]], (id) => dashSvg(id as "solid"));
export const STARTS: Choice[] = HEADS.map((h) => ({ id: h.id, label: h.label, svg: headSvg(h.id, "start") }));
export const ENDS: Choice[] = HEADS.map((h) => ({ id: h.id, label: h.label, svg: headSvg(h.id, "end") }));
export const LABELS = pics([["none", "No label", "None"], ["rounded", "Rounded"], ["pill", "Pill"], ["square", "Square"], ["words", "Words only", "Words"]], labelSvg);

const FOUR: [string, string, string?][] = [["rect", "Rectangle"], ["rounded", "Rounded rectangle", "Rounded"], ["ellipse", "Ellipse"], ["polygon", "Polygon"]];
export const SHAPES = pics(FOUR, softShape);
export const SPOTS = pics(FOUR, spotShape);
export const HL_SHAPES = pics(FOUR, solidShape);
export const BLUR_SHAPES = HL_SHAPES.filter((s) => s.id !== "rounded");
/** The shapes a highlight, blur or spotlight can have now. A polygon is drawn a corner at a time, so
 *  it's offered while its tool is in hand. */
export const canBe = (ed: Ed, all: Choice[]) => (ed.st.tool === "select" && ed.st.vals.shape !== "polygon" ? all.filter((o) => o.id !== "polygon") : all);

export const CALLOUTS = pics([["rounded", "Rounded"], ["rect", "Square"], ["oval", "Oval"], ["pill", "Pill"], ["cloud", "Cloud"], ["burst", "Burst"], ["sign", "Signpost"], ["folded", "Folded"]], (id) => softSvg(id));
export const POINTS = pics([["l", "Points left"], ["r", "Points right"], ["u", "Points up"], ["d", "Points down"]], pointSvg);
export const EDGES = pics([["rounded", "Rounded"], ["torn", "Torn"], ["wave", "Wave"], ["zigzag", "Zigzag"], ["fade", "Fade"]], edgeSvg);
/** On the shape in use. */
export const tails = (shape: string) => pics([["none", "No tail", "None"], ["wedge", "Wedge"], ["line", "Arrow"], ["bubbles", "Thought bubbles", "Bubbles"]], (id) => softSvg(shape, id));
export const STEP_SHAPES = pics([["circle", "Circle"], ["square", "Square"], ["pin", "Pin"]], softShape);
export const SEQS = pics([["123", "Numbers"], ["ABC", "Capitals"], ["abc", "Small letters"]], (id) => `<b class="seq">${[...id].join(" ")}</b>`);
export const BLURS = pics([["pixelate", "Pixelate"], ["blur", "Blur"], ["noise", "Scramble"], ["solid", "Solid color", "Solid"]], blurSvg);
export const LENSES = pics([["circle", "Circle"], ["square", "Square"]], lens);
export const MARKS = pics([["pen", "Pen"], ["line", "Line"], ["shape", "Shape"]], highlightSvg);
export const AXES = pics([["y", "Rows"], ["x", "Columns"]], cutSvg);
export const CUTS = pics(SEAMS, seamSvg);
export const WAYS = pics([["cut", "Cut out", "Cut Out"], ["add", "Add space", "Add Space"]], waySvg);
/** What added space looks like. */
export const spaces = (axis: string) => pics([["stretch", "Stretch the picture beside it", "Stretch"], ["band", "A band with its own fill, outline and edge", "Band"]], (id) => spaceSvg(id, axis));
export const AREA_SHAPES = pics([["rect", "Rectangle"], ["ellipse", "Ellipse"], ["free", "Freehand"], ["polygon", "Polygon"], ["wand", "Magic Wand"]], selectSvg);
/** What the next selection does. */
export const MODES = pics([["new", "Start a new selection", "New"], ["add", keys("Add to the selection (⇧)"), "Add"], ["cut", keys("Subtract from the selection (⌥)"), "Subtract"]], modeSvg);
/** How far a click with Fill or the magic wand reaches. */
export const WHERE = pics([["one", "Only the area you click, up to where the color changes", "Connected Area"], ["all", "That color wherever it is in the picture", "All Matching Colors"]], whereSvg);
export const AREA_FILLS: Choice[] = [
  { id: "clear", label: "See-through", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><rect x="2" y="3" width="30" height="18" rx="3" fill="#8E8E93"/><g fill="#fff"><rect x="10" y="8" width="14" height="8"/></g><g fill="#C7C7CC"><rect x="10" y="8" width="3.5" height="4"/><rect x="17" y="8" width="3.5" height="4"/><rect x="13.5" y="12" width="3.5" height="4"/><rect x="20.5" y="12" width="3.5" height="4"/></g></svg>` },
  { id: "auto", label: "Auto-fill (match surroundings)", name: "Auto-fill", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><defs><linearGradient id="af" x1="0" x2="1"><stop offset="0" stop-color="#5E5CE6"/><stop offset="1" stop-color="#64D2FF"/></linearGradient></defs><rect x="2" y="3" width="30" height="18" rx="3" fill="url(#af)"/><rect x="10" y="8" width="14" height="8" fill="none" stroke="#fff" stroke-width="1.2" stroke-dasharray="2 1.6"/></svg>` },
  { id: "color", label: "Color", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><rect x="2" y="3" width="30" height="18" rx="3" fill="#8E8E93"/><rect x="10" y="8" width="14" height="8" fill="#FFD60A"/></svg>` },
];
