// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Painted parts of a picture, and how they follow cuts and turns. Run with `npm test`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
      throw e;
    }
  },
});
const { bent, boxAround, CLEAR, coverage, difference, itemsNow, laid, meets, pack, placeNow, put, unpack } = await import("../src/lib/editor/painted.ts");
const { applyCut, changeCut, removeCuts } = await import("../src/lib/editor/cutout.ts");
const { emptyDoc, upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { turnDoc } = await import("../src/lib/editor/turn.ts");
const { loosen, nextStep, stepCounts } = await import("../src/lib/editor/steps.ts");

const O = 0xff000000;
/** Every pixel its own color, from 1. */
const grid = (w, h) => Uint32Array.from({ length: w * h }, (_, i) => O + i + 1);
const cut = (axis, at, size, more = {}) => ({ axis, at, size, seam: "straight", gap: 0, depth: 0, ...more });

test("pixels come back from runs as they were", () => {
  for (const px of [grid(7, 5), new Uint32Array(35), Uint32Array.from({ length: 35 }, (_, i) => (i % 9 < 5 ? 0 : O + 7))]) assert.deepEqual(unpack(pack(px, 7, 5)), px);
  assert.equal(pack(new Uint32Array(1000), 100, 10).len.length, 1);
});

test("a difference holds only what changed, and what became see-through", () => {
  const before = grid(6, 4);
  const after = before.slice();
  after[6 + 2] = O + 99;
  after[12 + 4] = 0;
  const { box, px } = difference(before, after, 6, 4);
  assert.deepEqual(box, { x: 2, y: 1, w: 3, h: 2 });
  assert.deepEqual([...px], [O + 99, 0, 0, 0, 0, CLEAR]);
  put(before, 6, 4, box.x, box.y, { ...box, px });
  assert.deepEqual(before, after);
  assert.equal(difference(before, after, 6, 4), null);
  assert.equal(boxAround(new Uint32Array(6), 3, 2), null);
});

/** A picture of `W` by `H` as the document shows it: cuts of plain pixels, parts in their place. */
function shown(d, src, W, H, parts) {
  let [px, w, h] = [src.slice(), W, H];
  for (let n = 0; n <= d.cuts.length; n++) {
    for (const p of d.patches) if (p.at === n) put(px, w, h, Math.round(p.x), Math.round(p.y), laid(p, parts[p.painted]));
    const c = d.cuts[n];
    if (!c) break;
    const keep = Array.from({ length: c.axis === "x" ? w : h }, (_, i) => i).filter((i) => i < c.at || i >= c.at + c.size);
    const [nw, nh] = c.axis === "x" ? [keep.length, h] : [w, keep.length];
    px = Uint32Array.from({ length: nw * nh }, (_, i) => (c.axis === "x" ? px[Math.floor(i / nw) * w + keep[i % nw]] : px[keep[Math.floor(i / nw)] * w + (i % nw)]));
    [w, h] = [nw, nh];
  }
  return { w, h, px };
}
const painted = (x, y, w, h, at) => ({ x, y, w, h, fill: "clear", at, painted: "f1" });
const ink = Uint32Array.from({ length: 12 }, (_, i) => O + 1000 + i);

test("a cut goes through a painted part as through the picture, and taking it away brings all of it back", () => {
  const d = emptyDoc();
  d.patches = [painted(3, 2, 4, 3, 0)];
  const parts = { f1: pack(ink, 4, 3) };
  const src = grid(10, 8);
  const before = shown(d, src, 10, 8, parts);
  applyCut(d, cut("x", 4, 2));
  const after = shown(d, src, 10, 8, parts);
  assert.deepEqual([...after.px.slice(2 * 8 + 3, 2 * 8 + 5)], [O + 1000, O + 1003]);
  assert.deepEqual(placeNow(d, d.patches[0]), { x: 3, y: 2, w: 2, h: 3 });
  removeCuts(d);
  assert.deepEqual(shown(d, src, 10, 8, parts), before);
});

test("what was painted after a cut keeps to both sides of it when it's taken away", () => {
  const d = emptyDoc();
  applyCut(d, cut("x", 4, 3));
  d.patches = [painted(2, 1, 4, 3, 1)];
  changeCut(d, 0, null);
  const [p] = d.patches;
  assert.deepEqual([p.x, p.w, p.at], [2, 7, 0]);
  const { w, px } = laid(p, pack(ink, 4, 3));
  const row = [...px.slice(0, w)].map((c) => c - O - 1000);
  assert.deepEqual([row[0], row[1], row.at(-2), row.at(-1)], [0, 1, 2, 3]);
  assert.ok(row.every((v, i) => !i || v >= row[i - 1]), "stretched over the strip, so nothing shows through");
  assert.deepEqual(bent(undefined, 10, (v) => v), undefined);
});

test("turning and flipping takes painted parts and what's in them along, and back", () => {
  const measure = () => ({ w: 1, h: 1 });
  const part = pack(ink, 4, 3);
  for (const op of ["left", "right", "side", "down"]) {
    const d = emptyDoc();
    d.patches = [{ ...painted(3, 2, 4, 3, 0), items: [{ id: "a", type: "step", x: 4, y: 3 }] }];
    applyCut(d, cut("x", 8, 1));
    const was = JSON.parse(JSON.stringify(d.patches));
    turnDoc(d, op, { w: 10, h: 8 }, measure);
    const { w, h, px } = laid(d.patches[0], part);
    // Pixel by pixel, by where each one's middle goes.
    const to = { right: (x, y) => [8 - y, x], left: (x, y) => [y, 10 - x], side: (x, y) => [10 - x, y], down: (x, y) => [x, 8 - y] }[op];
    for (let i = 0; i < 12; i++) {
      const [x, y] = to(3 + (i % 4) + 0.5, 2 + Math.floor(i / 4) + 0.5);
      const [u, v] = [Math.floor(x) - d.patches[0].x, Math.floor(y) - d.patches[0].y];
      assert.ok(u >= 0 && v >= 0 && u < w && v < h);
      assert.equal(px[v * w + u], ink[i], `${op} ${i}`);
    }
    const [x, y] = to(4, 3);
    assert.deepEqual([d.patches[0].items[0].x, d.patches[0].items[0].y], [x, y]);
    const [sw, sh] = op === "left" || op === "right" ? [8, 10] : [10, 8];
    turnDoc(d, { left: "right", right: "left", side: "side", down: "down" }[op], { w: sw, h: sh }, measure);
    assert.deepEqual([...laid(d.patches[0], part).px], [...ink]);
    assert.deepEqual([d.patches[0].x, d.patches[0].y], [was[0].x, was[0].y]);
  }
});

test("a bent part can be turned too", () => {
  const d = emptyDoc();
  applyCut(d, cut("x", 4, 3));
  d.patches = [painted(2, 1, 4, 3, 1)];
  changeCut(d, 0, null);
  const part = pack(ink, 4, 3);
  const was = laid(d.patches[0], part);
  turnDoc(d, "side", { w: 20, h: 8 }, () => ({ w: 1, h: 1 }));
  const now = laid(d.patches[0], part);
  const flipped = Array.from({ length: was.w * was.h }, (_, i) => was.px[Math.floor(i / was.w) * was.w + was.w - 1 - (i % was.w)]);
  // The strip in between may round to either neighbor.
  assert.deepEqual([now.w, now.h], [was.w, was.h]);
  assert.ok(flipped.filter((c, i) => c !== now.px[i]).length <= was.h);
});

test("parts meet only where both have pixels", () => {
  const corner = (n) => pack(Uint32Array.from({ length: 16 }, (_, i) => (i === n ? O : 0)), 4, 4);
  const at = (x) => painted(x, 0, 4, 4, 0);
  assert.equal(meets(at(0), corner(0), at(0), corner(5)), false);
  assert.equal(meets(at(0), corner(5), at(1), corner(4)), true);
});

test("words under paint are found, through later cuts too", () => {
  const d = emptyDoc();
  d.patches = [painted(20, 10, 40, 20, 0)];
  const over = pack(new Uint32Array(800).fill(O), 40, 20);
  assert.equal(coverage(d, d.patches[0], over)({ x: 22, y: 12, w: 20, h: 10 }), 1);
  assert.equal(coverage(d, d.patches[0], over)({ x: 0, y: 12, w: 40, h: 10 }), 0.5);
  applyCut(d, cut("x", 0, 10));
  assert.equal(coverage(d, d.patches[0], over)({ x: 12, y: 12, w: 20, h: 10 }), 1);
});

test("flattened items follow the cuts made since", () => {
  const d = emptyDoc();
  d.patches = [{ ...painted(0, 0, 40, 20, 0), items: [{ id: "a", type: "step", x: 30, y: 5 }, { id: "b", type: "step", x: 12, y: 5 }] }];
  applyCut(d, cut("x", 10, 5));
  assert.deepEqual(itemsNow(d, d.patches[0]).map((a) => [a.id, a.x]), [["a", 25]]);
  assert.equal(d.patches[0].items[0].x, 30, "the stored ones aren't changed");
});

test("holes from before 0.5 stay on top of the cuts there were", () => {
  const d = upgradeDoc({ cuts: [cut("x", 1, 1)], patches: [{ x: 0, y: 0, w: 1, h: 1, fill: "auto" }] });
  assert.equal(d.patches[0].at, 1);
});

test("steps keep their numbers when others are flattened", () => {
  const step = (id, more = {}) => ({ id, type: "step", color: "#FF3B30", textColor: null, shape: "circle", seq: "123", restart: false, ...more });
  const flat = [{ items: [step("a", { is: 1 }), step("c", { is: 3 })] }];
  const left = [step("b", { is: 2 }), step("d", { is: 4 })];
  assert.deepEqual([...stepCounts(left, flat).values()], [2, 4]);
  loosen(left, flat);
  assert.deepEqual([...stepCounts(left, flat).values()], [2, 4]);
  assert.equal(nextStep(left, step("x"), flat), 5);
  const all = [step("a", { is: 1 }), step("b", { is: 2 }), step("c", { is: 3 })];
  loosen(all, []);
  assert.ok(all.every((a) => !("is" in a)));
});
