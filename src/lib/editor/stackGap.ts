// The gap of a tolerance stack (stack.ts): what's left between the start of its first arrow and the
// tip of its last. It's offered as soon as there is one (scene.svelte.ts), and once kept it's a line
// like others that follows the arrows. Its label says how it's worked out, or what it comes to.

import type { Ann, LineAnn } from "./doc";
import { GAP, gapColor, inOrder, level, MARK, paletteIn, signOf } from "./stack";
import { stepLabel } from "./render";
import { tailLen, tight } from "./tight";

type P = { x: number; y: number };

// ---- The math --------------------------------------------------------------------------------------

export type Size = { value: number; up: number; down: number; toleranced: boolean; places: number; unit: string };

const NUM = "(\\d+(?:[.,]\\d+)?|[.,]\\d+)";
const SIZE = new RegExp(`^=?\\s*${NUM}\\s*(mm|cm|in|"|″)?\\s*(?:(?:±|\\+\\s*/\\s*[-−–])\\s*${NUM}|\\+\\s*${NUM}\\s*/?\\s*[-−–]\\s*${NUM})?\\s*(mm|cm|in|"|″)?$`, "i");
const places = (s: string) => s.split(/[.,]/)[1]?.length ?? 0;

/** The size typed after a label's letter: "12.5 ±0.1", ".500 +.002/-.001", "12 mm". Null when it
 *  isn't plainly one: better no answer than a wrong one. */
export function sizeIn(text: string | undefined): Size | null {
  const m = (text ?? "").replace(MARK, "").trim().match(SIZE);
  if (!m) return null;
  const nums = [m[1], m[3], m[4], m[5]].filter((s): s is string => !!s);
  // "1,250" may be a thousand or one and a bit.
  if (nums.some((s) => /^[1-9]\d*,\d{3}$/.test(s))) return null;
  const n = (s: string | undefined) => (s ? Number(s.replace(",", ".")) : 0);
  const units = [m[2], m[6]].filter(Boolean).map((u) => u.toLowerCase().replace("″", '"'));
  if (new Set(units).size > 1) return null;
  return { value: n(m[1]), up: n(m[3] ?? m[4]), down: n(m[3] ?? m[5]), toleranced: !!(m[3] || m[4]), places: Math.max(...nums.map(places)), unit: units[0] ?? "" };
}

/** A size as the table has it, each part as it was typed. */
export type Cells = { nominal: string; up: string; down: string };

/** A label's size for the table, or its `words` when it isn't one. */
export function cellsOf(text: string | undefined): Cells & { words: string } {
  const rest = (text ?? "").replace(MARK, "").trim();
  const size = sizeIn(rest);
  if (!size) return { nominal: "", up: "", down: "", words: rest };
  const m = rest.match(SIZE)!;
  const unit = size.unit && (size.unit === '"' ? '"' : ` ${size.unit}`);
  return { nominal: m[1] + unit, up: m[3] ?? m[4] ?? "", down: m[3] ?? m[5] ?? "", words: "" };
}

/** The tolerance once one side of it is typed. The first one goes for both sides, and after that
 *  each is its own. With one emptied there's none. Both can be typed at once: "+0.2/-0.1". */
export function toleranced({ up, down }: Pick<Cells, "up" | "down">, side: "up" | "down", typed: string): Pick<Cells, "up" | "down"> {
  const both = typed.trim().match(/^\+\s*([\d.,]+)\s*\/?\s*[-−–]\s*([\d.,]+)$/);
  if (both) return { up: both[1], down: both[2] };
  const v = typed.trim().replace(/^(±|\+\s*\/\s*[-−–]|[+−–-])\s*/, "");
  if (!v || /^\s*±/.test(typed)) return { up: v, down: v };
  return side === "up" ? { up: v, down: down || v } : { up: up || v, down: v };
}

/** The label's words for a row of the table: "" without a nominal, null if they aren't a size. */
export function sized({ nominal, up, down }: Cells): string | null {
  const n = nominal.trim().replace(/^\+/, "");
  if (!n) return "";
  if (sizeIn(n)?.toleranced) return n; // all of it in one cell
  const same = up === down || Number(up.replace(",", ".")) === Number(down.replace(",", "."));
  const text = !up && !down ? n : same ? `${n} ±${up}` : `${n} +${up}/−${down}`;
  return sizeIn(text) ? text : null;
}

const shown = (v: number, digits: number) => {
  const s = Math.abs(v).toFixed(digits);
  return (v < 0 && Number(s) ? "−" : "") + s;
};
/** Without the zeros at the end that say nothing. */
const short = (v: number, digits: number) => shown(v, digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

/** Its tolerances added up (worst case), as the root of their squares (RSS), which is what to expect
 *  of many, or as those squares added up, before the root (RSS²). */
export type Way = "worst" | "rss" | "rss2";
/** What its label says: the result, only the formula, or just "Gap". */
export type Says = "result" | "formula" | "off";
/** How the gap is shown. It starts without the `math`, and then there's no result: only "Gap". */
export type How = { math: boolean; says: Says; way: Way };
export const HOW: How = { math: false, says: "result", way: "worst" };

/** An arrow along the gap: + if it goes the gap's way. */
export type Term = { plus: boolean; letter: string; text?: string };

/** What a gap comes to. `lacks` are the letters without a size, `loose` those without a tolerance. `square` is RSS². */
export type Sum = { formula: string; lacks: string[]; loose: string[]; units: boolean; value?: string; band?: string; min?: string; max?: string; square?: string };

export function sum(terms: Term[], way: Way = "worst"): Sum {
  const rss = way !== "worst";
  const order = [...terms.filter((t) => t.plus), ...terms.filter((t) => !t.plus)];
  const formula = order.map((t, i) => (i ? (t.plus ? " + " : " − ") : t.plus ? "" : "−") + t.letter).join("");
  const read = terms.map((t) => ({ ...t, size: sizeIn(t.text) }));
  const lacks = read.filter((t) => !t.size).map((t) => t.letter);
  const loose = read.filter((t) => t.size && !t.size.toleranced).map((t) => t.letter);
  const all = read.flatMap((t) => (t.size ? [{ ...t.size, plus: t.plus }] : []));
  const unit = [...new Set(all.map((s) => s.unit).filter(Boolean))];
  const out: Sum = { formula, lacks, loose, units: unit.length < 2 };
  if (lacks.length || !out.units || !all.length) return out;
  const digits = Math.max(...all.map((s) => s.places));
  const u = unit.length ? (unit[0] === '"' ? '"' : ` ${unit[0]}`) : "";
  const value = all.reduce((n, s) => n + (s.plus ? s.value : -s.value), 0);
  out.value = shown(value, digits) + u;
  if (loose.length) return out;
  // The far side of one that's taken away makes the gap smaller.
  const total = (up: boolean) => all.map((s) => (s.plus === up ? s.up : s.down)).reduce((n, v) => n + (rss ? v * v : v), 0);
  const by = (up: boolean) => (rss ? Math.sqrt(total(up)) : total(up));
  const fine = digits + (rss ? 1 : 0);
  const [up, down] = [by(true), by(false)];
  const [a, b] = [short(up, fine), short(down, fine)];
  out.band = (a === b ? `±${a}` : `+${a}/−${b}`) + u;
  out.min = short(value - down, fine) + u;
  out.max = short(value + up, fine) + u;
  if (way === "rss2") {
    const [p, q] = [short(total(true), digits * 2), short(total(false), digits * 2)];
    out.square = (p === q ? p : `+${p}/−${q}`) + (unit.length ? ` ${unit[0] === '"' ? "in" : unit[0]}²` : "");
  }
  return out;
}

/** What the gap's label says: how it's worked out or, with a size on each, the result. */
export function gapText(terms: Term[], { math, says, way }: How = HOW): string {
  if (says === "off" || (!math && says === "result")) return "Gap";
  const { formula, value, band, square } = sum(terms, way);
  if (says === "formula" || !value) return `Gap = ${formula}`;
  if (square) return `Gap ${value}, RSS² ${square}`;
  const unit = value.match(/( [a-z]+|")$/)?.[0] ?? "";
  return band ? `Gap ${value.slice(0, value.length - unit.length)} ${band}${way === "rss" ? " RSS" : ""}` : `Gap ${value}`;
}

// ---- Where it goes ---------------------------------------------------------------------------------

type Place = { from: P; to: P; flat: boolean; at: number; terms: Term[] };

/** Where the stack's gap is and what it says. Null without one: fewer than two arrows that way, or
 *  a loop that ends where it began. */
function place(anns: Ann[]): Place | null {
  const all = inOrder(anns);
  if (all.length < 2) return null;
  const first = all[0];
  const flat = level(first);
  // One across the others doesn't change it, wherever it was drawn.
  const along = all.filter((a) => level(a) === flat);
  const last = along[along.length - 1];
  const from = { x: first.x1, y: first.y1 };
  const to = { x: last.x2, y: last.y2 };
  const [a, b] = flat ? [from.x, to.x] : [from.y, to.y];
  if (along.length < 2 || Math.abs(b - a) <= last.width * 0.5) return null;
  // Too tight for its arrows, they come from outside and need room there.
  const { width, headSize } = anns.find(isGap) ?? bigger(last);
  const out = tight({ x1: a, y1: 0, x2: b, y2: 0, cx: null, cy: null, width, headSize, startSize: headSize, start: "arrow", end: "arrow", gap: true });
  const near = out ? -tailLen("arrow", width, headSize) : last.width * 2;
  // In line with the last arrow's tip, or further from the first until nothing's in its way.
  const across = (p: P) => (flat ? p.y : p.x);
  const step = Math.max(last.width * 4, (last.size ?? 0) * 2);
  const way = across(to) < across(from) ? -1 : 1;
  const [lo, hi] = [Math.min(a, b) + near, Math.max(a, b) - near];
  const blocked = (at: number) =>
    all.some((l) => {
      const [u, v] = flat ? [l.x1, l.x2] : [l.y1, l.y2];
      const [p, q] = flat ? [l.y1, l.y2] : [l.x1, l.x2];
      return Math.min(u, v) < hi && Math.max(u, v) > lo && Math.min(p, q) < at + step * 0.75 && Math.max(p, q) > at - step * 0.75;
    });
  let at = across(to);
  // Those can go between the two rows, if there's room.
  for (let i = 1; out && blocked(at) && i * step < Math.abs(across(to) - across(from)); i++) if (!blocked(across(to) - way * i * step)) at = across(to) - way * i * step;
  for (let i = 0; i < 40 && blocked(at); i++) at += way * step;
  // Up is + but y counts down.
  const ahead = flat ? b > a : b < a;
  const terms = along.map((l) => ({ plus: (signOf(l) === "+") === ahead, letter: stepLabel("ABC", l.stack!), text: l.text }));
  return { from, to, flat, at, terms };
}

/** The arrows along the stack's gap. */
export const termsOf = (anns: Ann[]): Term[] | null => place(anns)?.terms ?? null;

/** What the stack's gap comes to, kept or not. */
export function sumOf(anns: Ann[], way: Way): Sum | null {
  const p = place(anns);
  return p && sum(p.terms, way);
}

/** How a gap that was kept is shown. */
export const howOf = (gap: Partial<How>): How => ({ math: gap.math ?? HOW.math, says: gap.says ?? HOW.says, way: gap.way ?? HOW.way });

export const isGap = (a: Ann): a is LineAnn => a.type === "line" && !!a.gap;
const ends = ({ from, to, flat }: Place, at: number) => (flat ? { x1: from.x, y1: at, x2: to.x, y2: at } : { x1: at, y1: from.y, x2: at, y2: to.y });

/** How much bigger it's drawn than the arrows. */
const bigger = (a: LineAnn) => ({ width: a.width * 1.5, headSize: (a.headSize ?? 1) * 0.85 });

/** The gap to offer: null if there's none, or it's there already. */
export function gapOf(anns: Ann[], id: string, how: How = HOW): LineAnn | null {
  if (anns.some(isGap)) return null;
  const p = place(anns);
  if (!p) return null;
  const like = inOrder(anns).at(-1)!;
  return {
    ...like, id, ...ends(p, p.at), cx: null, cy: null, lx: null, ly: null,
    stack: undefined, joint: undefined, ...GAP, color: gapColor(paletteIn(anns)), ...bigger(like), size: (like.size ?? 15) * 1.2, fill: null, textColor: null, start: "arrow", end: "arrow", startSize: bigger(like).headSize, dash: "solid", taper: false,
    label: !like.label || like.label === "none" ? "rounded" : like.label, text: gapText(p.terms, how),
    gap: { from: p.from, to: p.to, flat: p.flat, at: p.at, off: 0, ...how },
  } as LineAnn;
}

const OFF = 0.01;

/** Keeps the gap on its arrows. Moved by hand, it only goes nearer or further. It goes with the last
 *  of what it measures, and a copy of it is a line like any other. Says whether anything changed. */
export function holdGap(anns: Ann[]): boolean {
  const [a, ...copies] = anns.filter(isGap);
  if (!a) return false;
  for (const c of copies) c.gap = undefined;
  const p = place(anns);
  if (!p) {
    anns.splice(anns.indexOf(a), 1);
    return true;
  }
  const was = a.gap!;
  const now = p.flat ? (a.y1 + a.y2) / 2 : (a.x1 + a.x2) / 2;
  const moved = was.flat === p.flat && Math.abs(now - was.at - was.off) > OFF;
  const off = was.flat !== p.flat ? 0 : moved ? now - p.at : was.off;
  const how = howOf(was);
  // Words of your own stay.
  const own = !!a.text?.trim() && !/^gap\b/i.test(a.text);
  const next = { ...ends(p, p.at + off), cx: null, cy: null, ...(own ? {} : { text: gapText(p.terms, how) }), gap: { from: p.from, to: p.to, flat: p.flat, at: p.at, off, ...how } };
  const same = Object.entries(next).every(([k, v]) => JSON.stringify((a as Record<string, unknown>)[k]) === JSON.stringify(v));
  if (!same) Object.assign(a, next);
  return !same || copies.length > 0;
}
