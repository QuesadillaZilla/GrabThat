// Where a tolerance stack's arrows (stack.ts) meet, and putting one in another place in the order:
// dropped on a joint with ⌘, by its row in the table, or with Move Earlier and Move Later.
import { moveAnn, type Ann } from "./doc";
import { STANDARD, dressed, inOrder, inStack, levels, type Ends, type Palette } from "./stack";

type Line = ReturnType<typeof inOrder>[number];
type P = { x: number; y: number };

const start = (a: Ends, flat: boolean) => (flat ? a.x1 : a.y1);
const tip = (a: Ends, flat: boolean) => (flat ? a.x2 : a.y2);

/** The arrows in order, with that one at `to` (from 0). */
function ordered(was: Line[], id: string, to: number) {
  const order = was.filter((a) => a.id !== id);
  order.splice(to, 0, was.find((a) => a.id === id)!);
  return order;
}

/** The one that stays where it is: the first, or if that's another one now, the longer of the two. So
 *  what goes around the others stays, and going back puts everything where it was. */
function staying(was: Line[], order: Line[], flat: boolean): Line {
  const long = (a: Line) => Math.abs(tip(a, flat) - start(a, flat));
  return was.find((a) => a.locked) ?? (long(order[0]) > long(was[0]) ? order[0] : was[0]);
}

/** How far each goes along the stack's way for `order`, so each starts in line with the tip before it.
 *  One stays (`staying`), and so do locked ones. Two that were already one after the other stay as far
 *  apart as they were. */
function shifts(was: Line[], order: Line[], flat: boolean): number[] {
  const apart = (i: number) => {
    const at = was.indexOf(order[i]);
    return at > 0 && was[at - 1] === order[i - 1] ? start(order[i], flat) - tip(order[i - 1], flat) : 0;
  };
  const out = order.map(() => 0);
  const stays = order.indexOf(staying(was, order, flat));
  for (let i = stays + 1; i < order.length; i++) if (!order[i].locked) out[i] = tip(order[i - 1], flat) + out[i - 1] + apart(i) - start(order[i], flat);
  for (let i = stays - 1; i >= 0; i--) if (!order[i].locked) out[i] = start(order[i + 1], flat) + out[i + 1] - apart(i + 1) - tip(order[i], flat);
  return out;
}

/** Its place in the order (from 0), and how many there are. Null if it isn't in the stack. */
export function placeOf(anns: Ann[], id: string): { at: number; of: number } | null {
  const all = inOrder(anns);
  const at = all.findIndex((a) => a.id === id);
  return at < 0 ? null : { at, of: all.length };
}

/** Where one arrow meets the next, or the chain's start or end: from the tip before it to the start
 *  after it. `at` counts from 0, the chain's start. */
export type Joint = { at: number; tip: P; start: P };

export function joints(anns: Ann[]): Joint[] {
  const all = inOrder(anns);
  return [...all, null].map((next, at) => {
    const tip = at ? { x: all[at - 1].x2, y: all[at - 1].y2 } : null;
    const start = next ? { x: next.x1, y: next.y1 } : null;
    return { at, tip: (tip ?? start)!, start: (start ?? tip)! };
  });
}

/** The joint nearest to `p`, and how far from it that is. */
export function jointAt(anns: Ann[], p: P): (Joint & { off: number }) | null {
  let best: (Joint & { off: number }) | null = null;
  for (const j of anns.some(inStack) ? joints(anns) : []) {
    const [dx, dy] = [j.start.x - j.tip.x, j.start.y - j.tip.y];
    const k = Math.max(0, Math.min(1, ((p.x - j.tip.x) * dx + (p.y - j.tip.y) * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(p.x - j.tip.x - dx * k, p.y - j.tip.y - dy * k);
    if (!best || off < best.off) best = { ...j, off };
  }
  return best;
}

/** How far `p` is from the chain, across the way it goes. */
export function beside(anns: Ann[], p: P): number {
  const flat = levels(anns);
  const at = inOrder(anns).flatMap((a) => (flat ? [a.y1, a.y2] : [a.x1, a.x2]));
  const v = flat ? p.y : p.x;
  return Math.max(0, Math.min(...at) - v, v - Math.max(...at));
}

/** The place an arrow gets when it's dropped at a joint. At either end of its own it stays. */
export const placeAt = (own: number, joint: Joint) => (joint.at > own ? joint.at - 1 : joint.at);

/** Shows a dashed line at every joint, or at none. The first arrow has it too, for when it moves. */
export function dashAll(anns: Ann[], on: boolean) {
  for (const a of anns) if (inStack(a)) a.joint = on ? (a.joint ?? null) : undefined;
}

/** Keeps the dashed lines at the joints (`joint`) on the tips they start from. Says whether anything changed. */
export function holdJoints(anns: Ann[]): boolean {
  let changed = false;
  const all = inOrder(anns);
  for (const a of anns) {
    if (a.type !== "line" || a.joint === undefined) continue;
    const before = all[all.indexOf(a as Line) - 1];
    const now = !inStack(a) ? undefined : before ? { x: before.x2, y: before.y2 } : null;
    if (now?.x === a.joint?.x && now?.y === a.joint?.y && (now === undefined) === (a.joint === undefined) && (now === null) === (a.joint === null)) continue;
    a.joint = now;
    changed = true;
  }
  return changed;
}

/** Puts it there, and lines the others up around it. Each letter's color goes with it, as in
 *  `markStack`, which does the labels. */
export function setPlace(anns: Ann[], id: string, to: number, colors: Palette | false = STANDARD) {
  const was = inOrder(anns);
  const flat = levels(anns)!;
  const order = ordered(was, id, to);
  const by = shifts(was, order, flat);
  for (const [i, a] of order.entries()) {
    if (by[i]) Object.assign(a, moveAnn(a, flat ? by[i] : 0, flat ? 0 : by[i]));
    if (a.stack !== i + 1) Object.assign(a, { stack: i + 1, ...dressed(i + 1, colors, a.edge) });
  }
}
