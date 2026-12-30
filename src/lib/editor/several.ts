// Several items as one: resizing them together, groups, copies, and the settings they share.
// Only plain data here; ./scene.svelte.ts has the box to pull.

import { takesColor } from "./stamps";
import { moveAnn, newId, type Ann, type Rect } from "./doc";

/** Everything in the same group as `id`, or just that. */
export function mates(anns: Ann[], id: string): string[] {
  const g = anns.find((a) => a.id === id)?.group;
  return g ? anns.filter((a) => a.group === g).map((a) => a.id) : [id];
}

/** Items as the things they make up: each group is one, and so is each item in none. */
export function unitsOf(anns: Ann[]): Ann[][] {
  const out = new Map<string, Ann[]>();
  for (const a of anns) {
    const key = a.group ? "g" + a.group : a.id;
    out.set(key, [...(out.get(key) ?? []), a]);
  }
  return [...out.values()];
}

/** A group of one isn't a group. */
export function tidyGroups(anns: Ann[]) {
  const n = new Map<string, number>();
  for (const a of anns) if (a.group) n.set(a.group, (n.get(a.group) ?? 0) + 1);
  for (const a of anns) if (a.group && n.get(a.group)! < 2) delete a.group;
}

/** Copies with ids of their own. Groups stay groups, apart from the ones copied, and nothing is
 *  locked. */
export function copies(anns: Ann[]): Ann[] {
  const out = JSON.parse(JSON.stringify(anns)) as Ann[];
  const groups = new Map<string, string>();
  for (const a of out) {
    a.id = newId();
    delete a.locked;
    if (a.type === "step") delete a.is;
    if (!a.group) continue;
    if (!groups.has(a.group)) groups.set(a.group, newId());
    a.group = groups.get(a.group);
  }
  tidyGroups(out);
  return out;
}

/** The setting that stands for `key` when different kinds are selected, if this one has it. A
 *  callout's color is its fill, and its outline isn't a line width. */
export function sharedKey(a: Ann, key: string): string | null {
  if (key === "color" && a.type === "callout") return "fill";
  if (key === "color" && a.type === "blur") return null;
  if (key === "color" && a.type === "stamp" && !takesColor(a.value)) return null;
  if (key === "width" && (a.type === "callout" || (a.type === "pen" && a.highlight))) return null;
  return key in a ? key : null;
}

/** What to call all of one kind, as in "Select all arrows". */
export function kindOf(a: Ann): string {
  switch (a.type) {
    case "line":
      return a.start === "none" && a.end === "none" ? "lines" : "arrows";
    case "pen":
      return a.highlight ? "highlights" : "pen strokes";
    case "piece":
      return "lifted pieces";
    case "picture":
      return "pasted images";
    case "text":
      return "text";
    case "magnify":
      return "magnifiers";
    default:
      return a.type + "s";
  }
}

/** What to change on an item when the box around several goes from `from` to `to`. `box` is the
 *  item's own box, as it's lined up by. From a corner everything grows in proportion, words and
 *  lines included. From a side only boxes get wider or taller: words, steps, stamps and pictures
 *  keep their size, and their place between the two ends. */
export function resized(a: Ann, box: Rect, from: Rect, to: Rect, corner: boolean): Record<string, unknown> {
  const kx = from.w > 0 ? to.w / from.w : 1;
  const ky = corner ? kx : from.h > 0 ? to.h / from.h : 1;
  const X = (x: number) => to.x + (x - from.x) * kx;
  const Y = (y: number) => to.y + (y - from.y) * ky;
  const points = (pts: number[]) => pts.map((v, i) => (i % 2 ? Y(v) : X(v)));
  /** A length, which only a corner changes. */
  const len = (v: number) => (corner ? v * kx : v);

  if (a.type === "line")
    return { x1: X(a.x1), y1: Y(a.y1), x2: X(a.x2), y2: Y(a.y2), cx: a.cx == null ? null : X(a.cx), cy: a.cy == null ? null : Y(a.cy), width: len(a.width), ...(a.size ? { size: len(a.size) } : {}), ...(a.lx != null && a.ly != null ? { lx: len(a.lx), ly: len(a.ly) } : {}) };
  if (a.type === "pen") return { points: points(a.points), width: len(a.width) };
  if (a.type === "shape" && a.shape === "polygon") return { x: X(a.x), y: Y(a.y), w: a.w * kx, h: a.h * ky, points: points(a.points), width: len(a.width) };

  if (corner) {
    const at = { x: X(a.x), y: Y(a.y) };
    switch (a.type) {
      case "shape":
        return { ...at, w: a.w * kx, h: a.h * ky, points: points(a.points), width: a.width * kx };
      case "callout":
        return { ...at, w: a.w * kx, h: a.h * ky, size: a.size * kx, width: a.width * kx, space: a.space * kx, tails: a.tails.map((t) => ({ x: X(t.x), y: Y(t.y) })) };
      case "text":
        return { ...at, size: a.size * kx, outlineWidth: a.outlineWidth * kx, ...(a.wrap ? { wrap: a.wrap * kx } : {}) };
      case "step":
      case "stamp":
        return { ...at, size: a.size * kx };
      case "magnify":
        // What it looks at stays put.
        return { ...at, zoom: a.zoom * kx, width: a.width * kx };
      default:
        return { ...at, w: a.w * kx, h: a.h * ky };
    }
  }

  const quarters = ("rotation" in a && a.rotation ? a.rotation : 0) / 90;
  const stretches = a.type === "shape" || a.type === "callout" || a.type === "blur" || a.type === "highlight" || a.type === "spotlight";
  if (stretches && Math.abs(quarters - Math.round(quarters)) < 1e-3) {
    // Level, or turned on its side: the box you see is stretched, and its own width and height follow.
    const [cx, cy] = [X(box.x + box.w / 2), Y(box.y + box.h / 2)];
    const odd = Math.round(quarters) % 2 !== 0;
    const [w, h] = odd ? [a.w * ky, a.h * kx] : [a.w * kx, a.h * ky];
    const tails = a.type === "callout" ? { tails: a.tails.map((t) => ({ x: X(t.x), y: Y(t.y) })) } : {};
    if (a.type === "shape" && a.shape === "ellipse") return { x: cx - w / 2, y: cy - h / 2, w, h };
    const t = (Math.round(quarters) * Math.PI) / 2;
    const [cos, sin] = [Math.cos(t), Math.sin(t)];
    return { x: cx - (w / 2) * cos + (h / 2) * sin, y: cy - (w / 2) * sin - (h / 2) * cos, w, h, ...tails };
  }
  const slide = (at: number, size: number, f0: number, f: number, t0: number, t: number) => {
    const room = f - size;
    return t0 + (room > 0.01 ? (at - f0) / room : 0.5) * (t - size) - at;
  };
  return moveAnn(a, kx === 1 ? to.x - from.x : slide(box.x, box.w, from.x, from.w, to.x, to.w), ky === 1 ? to.y - from.y : slide(box.y, box.h, from.y, from.h, to.y, to.h));
}
