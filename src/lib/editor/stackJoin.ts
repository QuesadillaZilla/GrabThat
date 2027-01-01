// Arrows that are already there going into a tolerance stack (stack.ts) and out of it, from the
// right-click menu.
import type { Ann, LineAnn } from "./doc";
import { STANDARD, inOrder, inStack, joined, level, levels, marked, square, stacked, type Ends, type Palette } from "./stack";
import { cellsOf, isGap, sized } from "./stackGap";
import type { LineStyle } from "./styles";

/** Whether it can be the next arrow: one that goes more or less the way the stack goes. */
export function joins(a: Ann, anns: Ann[]): a is LineAnn {
  if (a.type !== "line" || a.locked || inStack(a) || isGap(a)) return false;
  const flat = levels(anns);
  return flat === null || level(a) === flat;
}

/** Makes it the next arrow, as if it had been drawn there: straight, in the stack's own look (`style`,
 *  in image pixels), and starting in line with the last one's tip. A size on its label stays there,
 *  and other words become its description. */
export function join(a: LineAnn, anns: Ann[], style: LineStyle, colors: Palette | false = STANDARD) {
  const flat = levels(anns);
  const last = inOrder(anns).at(-1);
  // One with its head at the start points that way.
  const back = a.start !== "none" && a.start !== "bar" && a.end === "none";
  const [from, tip] = back ? [{ x: a.x2, y: a.y2 }, { x: a.x1, y: a.y1 }] : [{ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }];
  let to = square(from, tip, flat);
  let start = from;
  if (last) {
    start = joined(from, { x: last.x2, y: last.y2 }, flat);
    const was = to.x - from.x + (to.y - from.y);
    const now = to.x - start.x + (to.y - start.y);
    // It's stretched to there. Where that would turn it around, or leave next to nothing, it moves.
    if (now / was < 0.25) to = { x: to.x + start.x - from.x, y: to.y + start.y - from.y };
  }
  const ends: Ends = { x1: start.x, y1: start.y, x2: to.x, y2: to.y };
  const { words, ...cells } = cellsOf(a.label && a.label !== "none" ? a.text : "");
  const next = stacked({ ...a, ...style, ...ends }, anns, colors);
  const size = sized(cells);
  const text = marked("", ends, next.stack!) + (size ? ` ${size}` : "");
  Object.assign(a, next, { cx: null, cy: null, lx: null, ly: null, text, note: a.note ?? (words || undefined) });
}

/** Makes it an ordinary arrow where it is. Its label keeps the size, without the letter. */
export function leave(a: LineAnn) {
  const { words, ...cells } = cellsOf(a.text);
  const text = sized(cells) || words;
  Object.assign(a, { stack: undefined, text }, text ? {} : { label: "none" });
}
