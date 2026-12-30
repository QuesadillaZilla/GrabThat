// The words in a picture, once they've been read: their order, picking a run of them, and which
// ones can be seen at all. Only plain data here; ./pictureText.svelte.ts has the pointer's side.

import { overlaps, type Ann, type Doc, type Patch, type Rect } from "./doc";
import { itemsNow, placeNow } from "./painted";
import { covered, rowsOf, type Form } from "./region";

/** A line as it was read, in pixels of the original picture. */
export type RawLine = Rect & { words: (Rect & { text: string })[]; links: Link[] };
/** Words `from` to `to` of a line (both included), and where they lead. */
export type Link = { from: number; to: number; url: string };

export type Word = Rect & { text: string; line: number; /** Its place in its line. */ at: number };
export type Line = Rect & {
  row: number;
  /** Lines right under one another, as in a paragraph or a table's column. */
  block: number;
  links: Link[];
};
export type Page = { lines: Line[]; words: Word[] };

const right = (r: Rect) => r.x + r.w;
const bottom = (r: Rect) => r.y + r.h;

/** Puts lines in reading order: rows from the top, each from the left (as Grab Text does). */
export function arrange(raw: RawLine[]): Page {
  const rows: RawLine[][] = [];
  for (const l of [...raw].sort((a, b) => a.y - b.y)) {
    const mid = l.y + l.h / 2;
    const row = rows.at(-1);
    if (row?.some((o) => mid > o.y && mid < bottom(o))) row.push(l);
    else rows.push([l]);
  }
  const lines: Line[] = [];
  const words: Word[] = [];
  let blocks = 0;
  rows.forEach((row, r) => {
    for (const l of row.sort((a, b) => a.x - b.x)) {
      // The line it follows on from: just above, about as tall, and over or under it.
      const above = lines.findLast((o) => {
        const gap = l.y - bottom(o);
        const shared = Math.min(right(l), right(o)) - Math.max(l.x, o.x);
        const [low, tall] = [Math.min(l.h, o.h), Math.max(l.h, o.h)];
        return o.row < r && gap < tall * 0.9 && tall < low * 1.5 && shared > Math.min(l.w, o.w) * 0.5;
      });
      const line = lines.push({ x: l.x, y: l.y, w: l.w, h: l.h, row: r, block: above?.block ?? blocks++, links: l.links }) - 1;
      l.words.forEach((w, at) => words.push({ ...w, line, at }));
    }
  });
  return { lines, words };
}

/** The words from `a` to `b`, by number, whichever comes first. Within one paragraph or column
 *  only its own lines are taken, not what's beside them. */
export function between(p: Page, a: number, b: number): number[] {
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  const block = (i: number) => p.lines[p.words[i].line].block;
  const one = block(lo) === block(hi) ? block(lo) : null;
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) if (one === null || block(i) === one) out.push(i);
  return out;
}

/** Words as text: a line each, a tab across a wide gap so tables paste into spreadsheets, and an
 *  empty line between paragraphs. */
export function textOf(p: Page, picked: number[]): string {
  let out = "";
  let was: Word | null = null;
  for (const i of picked) {
    const w = p.words[i];
    if (was && was.line === w.line) out += " ";
    else if (was) {
      const [a, b] = [p.lines[was.line], p.lines[w.line]];
      if (a.row === b.row) out += b.x - right(a) > b.h * 1.5 ? "\t" : " ";
      else out += b.y - bottom(a) > Math.max(a.h, b.h) * 0.9 ? "\n\n" : "\n";
    }
    out += w.text;
    was = w;
  }
  return out;
}

/** The nearest of some boxes to a point: its number, or -1. */
export function nearest(boxes: (Rect | null)[], p: { x: number; y: number }): number {
  let best = -1;
  let least = Infinity;
  boxes.forEach((r, i) => {
    if (!r) return;
    const d = Math.hypot(Math.max(r.x - p.x, 0, p.x - right(r)), Math.max(r.y - p.y, 0, p.y - bottom(r)));
    if (d < least) [best, least] = [i, d];
  });
  return best;
}

const solid = (fill: string | null, opacity: number) => !!fill && opacity >= 0.9 && !(fill.length === 9 && parseInt(fill.slice(7), 16) < 230);

/** Tells whether a word can't be seen on the page, so it can't be copied either. Anything meant
 *  to hide counts as soon as it reaches a word: a blur of any kind, a solid shape, a part that
 *  was erased. `box` gives what an item covers, and `cover` how much of a word is painted over. */
export function hider(d: Pick<Doc, "anns" | "patches" | "crop"> & Partial<Pick<Doc, "cuts">>, box: (a: Ann) => Rect, cover: (p: Patch) => ((r: Rect) => number) | null = () => null): (r: Rect) => boolean {
  const hides: Rect[] = [];
  /** On top of the picture without being meant to hide it: a word goes when its middle does. */
  const covers: Rect[] = [];
  /** Spotlights, if what's around them can't be read: they share one background. */
  let beams: (Rect & Form)[] = [];
  const cuts = { cuts: d.cuts ?? [] };
  const painted: ((r: Rect) => number)[] = [];
  for (const p of d.patches) {
    if (!p.painted) hides.push(...[placeNow(cuts, p) ?? []].flat());
    else if (!p.items) painted.push(...[cover(p) ?? []].flat());
  }
  // What was flattened hides words as it did before.
  for (const a of [...d.patches.flatMap((p) => (p.items ? itemsNow(cuts, p) : [])), ...d.anns]) {
    if (a.type === "blur" && a.rows) hides.push(...rowsOf(a));
    else if (a.type === "blur" || (a.type === "shape" && solid(a.fill, a.opacity))) hides.push(box(a));
    else if ((a.type === "callout" && solid(a.fill, a.opacity)) || (a.type === "text" && solid(a.bg, a.opacity))) covers.push(box(a));
    else if ((a.type === "picture" || a.type === "piece") && a.opacity >= 0.9) covers.push(box(a));
    else if (a.type === "spotlight") beams.push(a);
  }
  const last = beams.at(-1) as Extract<Ann, { type: "spotlight" }> | undefined;
  if (last && !(last.blur > 0 || last.dimOpacity > 0.95)) beams = [];
  return (r) => {
    // A read word's box has room above and below it, which may be touched.
    const [mx, my] = r.w >= r.h ? [0, r.h * 0.15] : [r.w * 0.15, 0];
    const w = { x: r.x + mx, y: r.y + my, w: r.w - mx * 2, h: r.h - my * 2 };
    const within = (o: Rect) => w.x >= o.x - 1 && w.y >= o.y - 1 && right(w) <= right(o) + 1 && bottom(w) <= bottom(o) + 1;
    const mid = { x: r.x + r.w / 2, y: r.y + r.h / 2, w: 0.01, h: 0.01 };
    return hides.some((o) => overlaps(o, w)) || painted.some((f) => f(w) > 0.9) || covers.some((o) => overlaps(o, mid)) || (beams.length > 0 && !beams.some((o) => covered(o, w) === 1)) || (!!d.crop && !within(d.crop));
  };
}

type P = { x: number; y: number };
/** The box, turned so that lines run across it, on a picture turned on its side. */
const level = (r: Rect, side: boolean): Rect => (side ? { x: r.y, y: r.x, w: r.h, h: r.w } : r);

/** The word a pointer means: of the lines over and under the nearest word, the one closest to the
 *  pointer's height, and there the nearest word. The nearest word alone can be on the line above or
 *  below, past the end of a short line. */
export function wordAt(page: Page, boxes: (Rect | null)[], p: P, side: boolean): number {
  const at = boxes.map((b) => b && level(b, side));
  const q = side ? { x: p.y, y: p.x } : p;
  const near = nearest(at, q);
  if (near < 0) return near;
  /** Where each line starts and ends, as far as it can be seen. */
  const ends = new Map<number, [number, number]>();
  at.forEach((r, i) => {
    if (!r) return;
    const [from, to] = ends.get(page.words[i].line) ?? [Infinity, -Infinity];
    ends.set(page.words[i].line, [Math.min(from, r.x), Math.max(to, right(r))]);
  });
  const [from, to] = ends.get(page.words[near].line)!;
  const column = at.map((r, i) => {
    const e = ends.get(page.words[i].line);
    return r && e && e[0] < to && from < e[1] ? r : null;
  });
  const off = (r: Rect) => Math.abs(r.y + r.h / 2 - q.y);
  let on = near;
  column.forEach((r, i) => {
    if (r && off(r) < off(at[on]!)) on = i;
  });
  const row = (i: number) => page.lines[page.words[i].line].row;
  return nearest(column.map((r, i) => (row(i) === row(on) ? r : null)), q);
}

/** The words a drag from `p` to `q` goes over: from the one at `p` to the one at `q`, as when
 *  selecting text. None when it doesn't touch any. */
export function dragged(page: Page, boxes: (Rect | null)[], p: P, q: P, side: boolean): number[] {
  const drag = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x) || 0.01, h: Math.abs(p.y - q.y) || 0.01 };
  const over = level(drag, side);
  // A read word's box has room above and below it: brushing that isn't touching the line.
  const cores = boxes.map((b) => {
    if (!b) return null;
    const l = level(b, side);
    const c = { ...l, y: l.y + l.h * 0.2, h: l.h * 0.6 };
    return c.y < bottom(over) && over.y < bottom(c) ? c : null;
  });
  const hit = cores.map((c) => (c && overlaps(c, over) ? c : null));
  if (!hit.some((c) => c)) return [];
  const [u, v] = side ? [{ x: p.y, y: p.x }, { x: q.y, y: q.x }] : [p, q];
  let [a, b] = [wordAt(page, cores, u, false), wordAt(page, cores, v, false)];
  if (page.words[a].line === page.words[b].line) [a, b] = [nearest(hit, u), nearest(hit, v)];
  return between(page, a, b).filter((i) => boxes[i]);
}

/** One strip over the words of each line, as tall as each other where the lines are about the
 *  same size. `room` is what's added around them, for a line 1 tall. */
export function strips(page: Page, boxes: (Rect | null)[], picked: number[], side: boolean, room: number): Rect[] {
  const lines = new Map<number, Rect>();
  for (const i of picked) {
    const b = boxes[i];
    if (!b) continue;
    const l = level(b, side);
    const was = lines.get(page.words[i].line);
    if (!was) lines.set(page.words[i].line, { ...l });
    else {
      const [x, y] = [Math.min(was.x, l.x), Math.min(was.y, l.y)];
      lines.set(page.words[i].line, { x, y, w: Math.max(right(was), right(l)) - x, h: Math.max(bottom(was), bottom(l)) - y });
    }
  }
  const all = [...lines.values()];
  return all.map((l) => {
    const tall = Math.max(...all.map((o) => o.h).filter((h) => h < l.h * 1.35));
    const more = Math.max(room * tall, 1);
    const h = tall + more * 2;
    return level({ x: l.x - more, y: l.y + l.h / 2 - h / 2, w: l.w + more * 2, h }, side);
  });
}
