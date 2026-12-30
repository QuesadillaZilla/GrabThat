// Flatten (PRD ED-48): items become part of the picture, so Fill and Select reach them, and can be
// taken out again until something's painted over them. What they looked like is kept as pixels in
// a painted part (painted.ts), with the items themselves.

import type { Ann, Doc, Patch, Rect } from "./doc";
import { growPage, isPixels, overlaps } from "./doc";
import { mapAnn, type Cut } from "./cutout";
import { painting } from "./paint";
import { difference, itemsNow, meets, placeNow, stageOf } from "./painted";
import { painted } from "./pictures";
import { boxOf, buildNode, extent, lineBox } from "./render";
import { free } from "./canvasStore";
import { kindOf, tidyGroups } from "./several";
import { inStack } from "./stack";
import { isGap } from "./stackGap";
import { loosen, stepCounts } from "./steps";
import type { Ed } from "./ed.svelte";

/** One flattening on the picture. */
export type Flat = { at: number; name: string; /** Something was put over it since. */ over: boolean };

const NAMES: Record<string, string> = { "pen strokes": "Pen stroke", "lifted pieces": "Piece", "pasted images": "Picture", text: "Text" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What to call some items: "Callout", "3 callouts" or "5 items". */
export function called(items: Ann[]): string {
  const kinds = new Set(items.map(kindOf));
  const [kind] = kinds;
  if (items.length === 1) return NAMES[kind] ?? cap(kind.slice(0, -1));
  return `${items.length} ${kinds.size > 1 ? "items" : kind === "text" ? "texts" : kind}`;
}

export class Flattening {
  ed: Ed;
  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** What's been flattened, the last first. */
  list = $derived.by<Flat[]>(() => {
    const { patches } = this.ed.st.doc;
    return patches.flatMap((p, at) => (p.items?.length ? [{ at, name: called(p.items), over: this.#over(at) }] : [])).reverse();
  });

  /** Whether anything put on later touches this one. */
  #over(i: number): boolean {
    const d = $state.snapshot(this.ed.st.doc) as Doc;
    const p = d.patches[i];
    const box = placeNow(d, p);
    return d.patches.slice(i + 1).some((q) => {
      const other = placeNow(d, q);
      if (!box || !other || !overlaps(box, other)) return false;
      const [a, b] = [painted(p.painted!), q.painted ? painted(q.painted) : undefined];
      return a && b && stageOf(d, p) === stageOf(d, q) ? this.#meets(p, a, q, b) : true;
    });
  }
  #known = new Map<string, boolean>();
  #meets(p: Patch, a: Parameters<typeof meets>[1], q: Patch, b: Parameters<typeof meets>[1]) {
    const key = JSON.stringify([p, q].map(({ x, y, w, h, painted, turn, bend }) => [x, y, w, h, painted, turn, bend]));
    let is = this.#known.get(key);
    if (is === undefined) {
      if (this.#known.size > 500) this.#known.clear();
      this.#known.set(key, (is = meets(p, a, q, b)));
    }
    return is;
  }

  /** The flattening at a point of the picture, the one on top. */
  under({ x, y }: { x: number; y: number }): Flat | null {
    const { st } = this.ed;
    const d = st.doc;
    return (
      this.list.find(({ at }) => itemsNow(d, $state.snapshot(d.patches[at]) as Patch).some((a) => {
        const b = a.type === "line" || a.type === "pen" ? boxOf(a, st.px) : lineBox(a, st.px);
        return x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h;
      })) ?? null
    );
  }

  /** All that has to go in with `ids` so that nothing looks different: what they lie on, effects
   *  that would show them otherwise, and the rest of a tolerance stack. */
  #with(ids: string[]): Set<string> {
    const { st, scene } = this.ed;
    const all = scene.anns();
    const everywhere: Rect = { x: -1e6, y: -1e6, w: 2e6, h: 2e6 };
    const box = (a: Ann): Rect => (a.type === "spotlight" ? everywhere : (extent(a, st.px)?.full ?? boxOf(a, st.px)));
    const boxes = all.map(box);
    const into = new Set(ids);
    const sees = (a: Ann) => (a.type === "blur" && a.mode !== "solid") || (a.type === "spotlight" && a.blur > 0) || a.type === "magnify";
    for (let more = true; more; ) {
      more = false;
      const add = (a: Ann) => !into.has(a.id) && (into.add(a.id), (more = true));
      const stack = all.some((a) => into.has(a.id) && (inStack(a) || isGap(a)));
      const lit = all.some((a) => into.has(a.id) && a.type === "spotlight");
      all.forEach((a, i) => {
        if (into.has(a.id)) return;
        if ((stack && (inStack(a) || isGap(a))) || (lit && a.type === "spotlight")) return void add(a);
        const source = a.type === "magnify" ? { x: a.sx - a.sr, y: a.sy - a.sr, w: a.sr * 2, h: a.sr * 2 } : null;
        for (const [j, b] of all.entries()) {
          if (!into.has(b.id) || i === j) continue;
          if ((overlaps(boxes[i], boxes[j]) && (i < j || (sees(a) && !isPixels(b))) && this.#touch(a, b, boxes[i], boxes[j])) || (source && overlaps(source, boxes[j]))) return void add(a);
        }
      });
    }
    return into;
  }

  /** Whether two items whose boxes overlap really do: a line's box is mostly empty. */
  #touch(a: Ann, b: Ann, ra: Rect, rb: Rect): boolean {
    const thin = (x: Ann) => x.type === "line" || x.type === "pen" || x.type === "callout" || (x.type === "shape" && !x.fill);
    if (!thin(a) && !thin(b)) return true;
    const x = Math.max(ra.x, rb.x);
    const y = Math.max(ra.y, rb.y);
    const [w, h] = [Math.min(ra.x + ra.w, rb.x + rb.w) - x, Math.min(ra.y + ra.h, rb.y + rb.h) - y];
    // Both drawn small where they overlap, and looked at for a spot that has something of each.
    const k = Math.min(1, 300 / Math.max(w, h));
    const { scene } = this.ed;
    const seen = [a, b].map((it) => {
      const node = buildNode(it, "8", scene.rctx(false));
      const c = node.toCanvas({ x, y, width: w, height: h, pixelRatio: k });
      const px = new Uint32Array(c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.buffer);
      node.destroy();
      free(c);
      return px;
    });
    return seen[0].some((c, i) => c >>> 24 && seen[1][i] >>> 24);
  }

  flattenPicked = () => this.flatten(this.ed.st.selectedIds);
  flattenAll = () => this.flatten(this.ed.st.doc.anns.map((a) => a.id));

  /** Makes these items part of the picture, as one undo step. */
  flatten(ids: string[]) {
    const { st, s, scene, text } = this.ed;
    if (st.textEdit) text.finish(true);
    s.endLive();
    if (!st.info || !ids.length) return;
    const chosen = ids.length;
    const into = this.#with(ids);
    const was = s.doc;
    const d = $state.snapshot(was) as Doc;

    // What goes past the picture's edge gets room on it.
    const frame = $state.snapshot(st.frame) as Rect;
    const past = growPage(frame, d.anns.filter((a) => into.has(a.id) && !d.cropped.includes(a.id)).flatMap((a) => extent(a, st.px) ?? []));
    const sides = [frame.x - past.x, frame.y - past.y, past.x + past.w - frame.x - frame.w, past.y + past.h - frame.y - frame.h].map((v) => Math.max(0, Math.ceil(v)));
    const c = d.canvas;
    if (sides.some((v) => v) && (c.padding || c.border || c.radius || c.shadow || c.tornSides))
      return st.flash("It goes past the picture's edge, onto the background. Move it onto the picture to flatten it", 5000);
    const added = sides.some((v) => v) ? makeRoom(d, frame, sides, st.backdrop ?? "clear") : 0;

    let part: ReturnType<typeof difference> = null;
    try {
      // Drawn from a changed document for a moment. Nothing is shown before it's put back.
      if (added) s.doc = d;
      const [before, after] = [scene.onImage(new Set()), scene.onImage(into)];
      part = difference(new Uint32Array(before.data.buffer), new Uint32Array(after.data.buffer), before.width, before.height);
    } finally {
      if (added) {
        s.doc = was;
        scene.syncBase(false);
      }
    }
    if (!part) return st.flash("Nothing of it shows on the picture", 3000);

    const counts = stepCounts(d.anns, d.patches);
    const items = d.anns.filter((a) => into.has(a.id)).map((a) => (a.type === "step" ? { ...a, is: counts.get(a.id) } : a));
    const before = items.map((a) => d.anns.slice(d.anns.findIndex((b) => b.id === a.id)).find((b) => !into.has(b.id))?.id ?? null);
    const patch: Patch = { ...painting(this.ed, d, part), items, before, ...(added ? { room: sides } : {}) };
    d.patches.push(patch);
    d.anns = d.anns.filter((a) => !into.has(a.id));
    d.cropped = d.cropped.filter((i) => !into.has(i));
    // The steps that are left keep the numbers they had.
    for (const a of d.anns) if (a.type === "step" && !a.restart && !a.is) a.is = counts.get(a.id);
    loosen(d.anns, d.patches);
    tidyGroups(d.anns);
    st.selectedIds = [];
    s.commit((doc) => void Object.assign(doc, { cuts: d.cuts, crop: d.crop, patches: d.patches, anns: d.anns, cropped: d.cropped }));
    const extra = into.size - chosen;
    st.flash(`Flattened ${called(items).toLowerCase()}${extra > 0 ? `, with what ${chosen > 1 ? "they overlap" : "it overlaps"}` : ""}`, extra > 0 ? 3500 : 1800);
  }

  /** Takes the items of a flattening out of the picture again. */
  unflatten = (at: number) => {
    const { st, s } = this.ed;
    s.endLive();
    const d = $state.snapshot(st.doc) as Doc;
    const p = d.patches[at];
    if (!p?.items) return;
    if (this.#over(at)) return st.flash("Something was put over it since, so it can't come out", 4000);
    const items = itemsNow(d, p);
    d.patches.splice(at, 1);
    items.forEach((a, i) => {
      const spot = d.anns.findIndex((b) => b.id === p.before?.[i]);
      d.anns.splice(spot < 0 ? d.anns.length : spot, 0, a);
    });
    if (p.room && at === d.patches.length) takeRoom(d, p.room);
    loosen(d.anns, d.patches);
    s.commit((doc) => void Object.assign(doc, { cuts: d.cuts, crop: d.crop, patches: d.patches, anns: d.anns }));
    this.ed.pickTool("select");
    st.selectedIds = items.map((a) => a.id);
    this.ed.scene.renderUi();
    st.flash(`Unflattened ${called(items).toLowerCase()}`);
  };
}

/** Moves everything on the picture along one axis. */
function shift(d: Doc, axis: "x" | "y", by: number) {
  const all = { axis, at: -1e9, size: 0, seam: "straight", gap: by, depth: 0, fill: "clear" } as Cut;
  for (const a of d.anns) mapAnn(all, a);
  if (d.crop) d.crop[axis] += by;
}

/** Adds room at the sides of what shows (left, top, right, bottom), in the color that's behind. */
function makeRoom(d: Doc, f: Rect, sides: number[], fill: string): number {
  const [l, t, r, b] = sides;
  const band = (axis: "x" | "y", at: number, gap: number) => {
    if (!gap) return;
    d.cuts.push({ axis, at, size: 0, seam: "straight", gap, depth: 0, fill } as Cut);
  };
  const crop = d.crop;
  band("x", f.x + f.w, r);
  band("y", f.y + f.h, b);
  band("x", f.x, l);
  if (l) shift(d, "x", l);
  band("y", f.y, t);
  if (t) shift(d, "y", t);
  if (crop) d.crop = { x: f.x, y: f.y, w: f.w + l + r, h: f.h + t + b };
  return sides.filter((v) => v).length;
}

/** Takes it away again, if it's as it was. */
function takeRoom(d: Doc, [l, t, r, b]: number[]) {
  const n = [l, t, r, b].filter((v) => v).length;
  const mine = d.cuts.slice(-n);
  const want = [r && ["x", r], b && ["y", b], l && ["x", l], t && ["y", t]].filter((v) => v);
  if (JSON.stringify(mine.map((c) => [c.axis, c.gap])) !== JSON.stringify(want) || d.patches.some((p) => (p.at ?? 0) > d.cuts.length - n)) return;
  d.cuts = d.cuts.slice(0, -n);
  const crop = d.crop;
  if (l) shift(d, "x", -l);
  if (t) shift(d, "y", -t);
  if (crop) d.crop = { x: crop.x + l, y: crop.y + t, w: crop.w - l - r, h: crop.h - t - b };
}
