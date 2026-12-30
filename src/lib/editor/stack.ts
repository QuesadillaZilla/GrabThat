// The Stack tool, a surprise for mechanical engineers: arrows for the loop of a tolerance
// stack. They run level or upright. Up and right are +, down and left are −, and each is the next
// letter in the next color: +A, −B, +C. It's only there once you tried to
// give an arrow look of your own its name, or one like it (stackMode.svelte.ts). An arrow in a stack knows it is (`stack`), so its sign and
// letter keep up as arrows are turned, deleted or undone.

import type { Ann, LineAnn } from "./doc";
import { stepLabel } from "./render";
import type { Own } from "./styles";

export const STACK_NAME = "Tolerance Stack";
/** Kept once it has been found and its how-to shown. After that it's only in the side menu. */
export const SEEN = "grabthat.toleranceStack.seen";
/** Kept once the button was shown to someone who found it in 0.4.4, before it was a tool. */
export const SHOWN = "grabthat.toleranceStack.shown";
/** Its name, or one like it: "tol stack", "Tolerance Stack-up", "My tol. stack 2". */
const NAMED = /\btol(eranc\w*|s)?[\s._-]*stack/i;
export const isStackLook = (o: Pick<Own, "name">) => NAMED.test(o.name);

export type Ends = Pick<LineAnn, "x1" | "y1" | "x2" | "y2">;
type P = { x: number; y: number };

export const inStack = (a: Ann): a is Extract<Ann, { type: "line" }> => a.type === "line" && !!a.stack;

/** Whether it goes across, not up or down. */
export const level = ({ x1, y1, x2, y2 }: Ends) => Math.abs(x2 - x1) >= Math.abs(y2 - y1);

/** The way a stack goes: its first arrow sets it, level or not, and the others go that way too.
 *  Null while there's none, `but` for one that may still go either way. */
export function levels(anns: Ann[], but?: string): boolean | null {
  const all = inOrder(anns);
  return all.some((a) => a.id !== but) ? level(all[0]) : null;
}

/** A point in line with `from`: straight up, down, left or right of it, whichever is nearest, or
 *  only the way `flat` says. Exactly so, without the crumbs an angle leaves. */
export function square(from: P, p: P, flat: boolean | null = null): P {
  return (flat ?? Math.abs(p.x - from.x) >= Math.abs(p.y - from.y)) ? { x: p.x, y: from.y } : { x: from.x, y: p.y };
}

/** Where the next arrow starts, pressed at `at`: in line with the last one's tip, straight above or
 *  below it for a level arrow (`flat`) and straight across for an upright one. So nothing is left
 *  out between them. */
export const joined = (at: P, tip: P, flat: boolean | null): P => (flat ? { x: tip.x, y: at.y } : { x: at.x, y: tip.y });

/** The nearest two points can be and still be lined up. */
const CLOSE = 1;

/** Where the arrows attached to the ones in `moved` go with them. One is attached to the next when
 *  they line up as `joined` has them. It keeps its direction: it's stretched along it, and goes
 *  along sideways if they touch, which can take the one after it too. Locked ones stay. */
export function attached(anns: Ann[], moved: Map<string, Ends>): Map<string, Ends> {
  const all = inOrder(anns);
  const now = all.map((a) => ({ ...(moved.get(a.id) ?? { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2 }) }));
  const went = all.map((a) => moved.has(a.id));
  /** Puts one end of the `i`th at the end it's attached to: across for `x`, up or down for `y`. */
  const pull = (i: number, end: 1 | 2, to: P, x: boolean, y: boolean) => {
    if (moved.has(all[i].id) || all[i].locked) return;
    const n = now[i];
    const [dx, dy] = [x ? to.x - n[`x${end}`] : 0, y ? to.y - n[`y${end}`] : 0];
    if (!dx && !dy) return;
    n[`x${end}`] += dx;
    n[`y${end}`] += dy;
    const other = end === 1 ? 2 : 1;
    if (level(all[i])) n[`y${other}`] += dy;
    else n[`x${other}`] += dx;
    went[i] = true;
  };
  const joints = all.slice(1).map((b, i) => {
    const a = all[i];
    const [x, y] = [Math.abs(a.x2 - b.x1) <= CLOSE, Math.abs(a.y2 - b.y1) <= CLOSE];
    // Only lined up, it's the way the later one goes that counts. Touching, both do.
    return x && y ? { x, y } : level(b) ? { x, y: false } : { x: false, y };
  });
  for (let i = 0; i < joints.length; i++) if (went[i]) pull(i + 1, 1, { x: now[i].x2, y: now[i].y2 }, joints[i].x, joints[i].y);
  for (let i = joints.length - 1; i >= 0; i--) if (went[i + 1]) pull(i, 2, { x: now[i + 1].x1, y: now[i + 1].y1 }, joints[i].x, joints[i].y);
  return new Map(all.flatMap((a, i) => (went[i] && !moved.has(a.id) ? [[a.id, now[i]] as const] : [])));
}

/** How far the arrows after the ones in `gone` go to close up the chain: each starts in line with the
 *  tip that's before it now. They go along the stack's way only, with their length. One that wasn't
 *  attached, or is locked, stays, and so do the ones after it. */
export function closeUp(anns: Ann[], gone: ReadonlySet<string>): Map<string, { dx: number; dy: number }> {
  const all = inOrder(anns);
  const flat = levels(anns);
  const start = (a: Ends) => (flat ? a.x1 : a.y1);
  const tip = (a: Ends) => (flat ? a.x2 : a.y2);
  const out = new Map<string, { dx: number; dy: number }>();
  let by = 0;
  /** The tip of the last one that's left, and whether each since then was attached to the next. */
  let last: number | null = null;
  let chained = true;
  let missing = false;
  for (const [i, a] of all.entries()) {
    if (i && Math.abs(tip(all[i - 1]) - start(a)) > CLOSE) chained = false;
    if (gone.has(a.id)) {
      missing = true;
      continue;
    }
    if (last === null || !chained || a.locked) by = 0;
    else if (missing) by = last - start(a);
    if (by) out.set(a.id, flat ? { dx: by, dy: 0 } : { dx: 0, dy: by });
    last = tip(a) + by;
    chained = true;
    missing = false;
  }
  return out;
}

/** Up and right count as +, down and left as −. */
export function signOf({ x1, y1, x2, y2 }: Ends): "+" | "−" {
  const [dx, dy] = [x2 - x1, y2 - y1];
  return (Math.abs(dx) >= Math.abs(dy) ? dx > 0 : dy < 0) ? "+" : "−";
}

/** The sign and letter at the start of a label. What's typed after them stays, as in "+A 12.5". */
export const MARK = /^[+−-][A-Z]+(?![A-Za-z])/;

/** The label an arrow has as the `n`th of its stack (from 1). One with words of its own keeps them. */
export function marked(text: string | undefined, ends: Ends, n: number): string {
  const mark = signOf(ends) + stepLabel("ABC", n);
  return text?.trim() ? text.replace(MARK, mark) : mark;
}

/** The label with its sign as the arrow points now, while it's being turned. */
export const signed = (text: string | undefined, ends: Ends) => (text && MARK.test(text) ? signOf(ends) + text.slice(1) : (text ?? ""));

/** The gap's color and its edge, which shows it on a white picture. It's what a stack is for, so no
 *  arrow comes near its yellow. */
export const GAP = { color: "#FFD60A", edge: "#1C1C1E" };
/** The colors in order, the same for every stack: a dull one, then around the color wheel from
 *  green. The first is the tool's too (styles.ts): none of the arrow's own looks has it. */
export const COLORS = ["#7C8AA0", "#30D158", "#30B0C7", "#0A84FF", "#BF5AF2", "#FF6FD8", "#FF3B30", "#A2734C"];
/** What's thrown when the tool is found. */
export const PARTY = [GAP.color, ...COLORS.slice(1)];

/** The color that goes with the `n`th letter (from 1). */
export const colorOf = (n: number) => COLORS[(n - 1) % COLORS.length];
/** One to go beside `color`: the second arrow's, or the first's if they'd look alike. */
export function partner(color: string) {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [rgb(color), rgb(colorOf(2))];
  return Math.hypot(...a.map((v, i) => v - b[i])) < 110 ? colorOf(1) : colorOf(2);
}

/** The stack's arrows by their letters, whatever is in front of what. A copy, which has the letter
 *  of the one it's from, goes last. */
export function inOrder(anns: Ann[]) {
  const taken = new Set<unknown>();
  const [first, copies]: Extract<Ann, { type: "line" }>[][] = [[], []];
  for (const a of anns.filter(inStack)) {
    (taken.has(a.stack) ? copies : first).push(a);
    taken.add(a.stack);
  }
  return [...first.sort((a, b) => Number(a.stack) - Number(b.stack)), ...copies];
}

/** Goes over the stack in order: with one gone, the later ones take the letters and colors before
 *  theirs. A color you gave one stays until its letter changes, or for good without `colors`. Says
 *  whether anything changed. */
export function markStack(anns: Ann[], colors = true): boolean {
  let changed = false;
  for (const [i, a] of inOrder(anns).entries()) {
    const n = i + 1;
    if (a.stack !== n) {
      Object.assign(a, { stack: n, ...(colors ? { color: colorOf(n) } : {}) });
      changed = true;
    }
    if (!a.label || a.label === "none") continue; // its label was taken off
    const text = marked(a.text, a, n);
    if (text === a.text) continue;
    a.text = text;
    changed = true;
  }
  return changed;
}

/** Whether a setting is a size. Those can be changed as a stack goes on: the arrows still to come
 *  keep the new one, and the ones already there stay as they are. */
export const isSize = (key: string) => ["width", "startSize", "headSize", "size"].includes(key);

/** Makes an arrow just drawn the next of the stack, in the next color or (without `colors`) its own. */
export function stacked(a: LineAnn, anns: Ann[], colors = true): LineAnn {
  const n = anns.filter(inStack).length + 1;
  return { ...a, stack: n, color: colors ? colorOf(n) : a.color, text: marked("", a, n) };
}
