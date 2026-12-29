// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Cutting strips out, adding space, and changing them later. Run with `npm test`.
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
const { emptyDoc } = await import("../src/lib/editor/doc.ts");
const { applyCut, changeCut, cutSize, placeOf, removeCuts } = await import("../src/lib/editor/cutout.ts");
const { turnDoc, turnSize } = await import("../src/lib/editor/turn.ts");

const space = (at, gap, axis = "y") => ({ axis, at, size: 0, seam: "straight", gap, depth: 0, fill: "stretch" });
const cut = (at, size, axis = "y") => ({ axis, at, size, seam: "straight", gap: 0, depth: 0 });
const box = (id, y, h = 20) => ({ id, type: "shape", shape: "rect", x: 10, y, w: 30, h, points: [], rotation: 0 });
const step = (id, y) => ({ id, type: "step", x: 5, y });
const ys = (d) => Object.fromEntries(d.anns.map((a) => [a.id, a.h === undefined ? a.y : [a.y, a.h]]));
const doc = (...anns) => Object.assign(emptyDoc(), { anns });
const size = (d) => d.cuts.reduce((s, c) => cutSize(c, s.w, s.h), { w: 400, h: 300 });

test("space pushes what's after it along, and deleting it puts everything back", () => {
  const d = doc(box("a", 10), box("b", 200), step("s", 100));
  d.crop = { x: 0, y: 50, w: 100, h: 200 };
  const was = JSON.stringify(d);
  applyCut(d, space(100, 60));
  assert.deepEqual(ys(d), { a: [10, 20], b: [260, 20], s: 100 });
  assert.equal(d.crop.h, 260);
  assert.deepEqual(size(d), { w: 400, h: 360 });
  changeCut(d, 0, null);
  assert.equal(JSON.stringify(d), was);
});

test("each can be changed or deleted with others around it", () => {
  const make = (list) => {
    const d = doc(box("a", 10), box("b", 250));
    for (const c of list) applyCut(d, { ...c });
    return d;
  };
  // A space at 50, a cut after it, columns, and a space after that.
  const all = [space(50, 40), cut(120, 30), cut(20, 50, "x"), space(170, 25)];
  const d = make(all);
  changeCut(d, 0, null);
  assert.deepEqual(d, make([cut(80, 30), cut(20, 50, "x"), space(130, 25)]));
  const e = make(all);
  changeCut(e, 0, { gap: 100 });
  assert.deepEqual(e, make([space(50, 100), cut(180, 30), cut(20, 50, "x"), space(230, 25)]));
  const f = make(all);
  changeCut(f, 1, null);
  assert.deepEqual(f, make([all[0], all[2], space(200, 25)]));
  assert.deepEqual(placeOf(make(all).cuts, 0), { axis: "y", a: 50, b: 90 });
  removeCuts(e);
  assert.deepEqual(ys(e), { a: [10, 20], b: [250, 20] });
});

test("what's put in the space isn't squashed or lost", () => {
  const d = doc(box("under", 200));
  applyCut(d, space(100, 80));
  d.anns.push(box("in", 120, 40), step("n", 130), { id: "c", type: "callout", x: 50, y: 110, w: 60, h: 30, rotation: 0, tails: [{ x: 60, y: 285 }] });
  applyCut(d, cut(20, 10));
  changeCut(d, 0, { gap: 90 });
  assert.deepEqual(ys(d), { under: [280, 20], in: [110, 40], n: 120, c: [100, 30] });
  changeCut(d, 0, null);
  assert.deepEqual(ys(d), { under: [190, 20], in: [110, 40], n: 120, c: [100, 30] });
  assert.equal(d.anns.find((a) => a.id === "c").tails[0].y, 195);
});

test("a cut that grows takes what's in it, and one that was only in the space goes with it", () => {
  const d = doc(box("a", 130), box("b", 200));
  applyCut(d, cut(100, 20));
  changeCut(d, 0, { size: 60 });
  assert.deepEqual(ys(d), { b: [140, 20] });
  const e = doc(box("b", 200));
  applyCut(e, space(100, 80));
  applyCut(e, cut(120, 30));
  changeCut(e, 0, null);
  assert.deepEqual(e.cuts, []);
  assert.deepEqual(ys(e), { b: [200, 20] });
});

test("a blur over a strip that was cut out covers it again when that cut is deleted", () => {
  const d = doc({ id: "r", type: "blur", x: 0, y: 40, w: 100, h: 100, shape: "rect" });
  applyCut(d, cut(60, 50));
  applyCut(d, space(10, 30));
  changeCut(d, 0, null);
  assert.deepEqual(ys(d), { r: [70, 100] });
});

test("only the look changing moves nothing", () => {
  const d = doc(box("a", 90, 40));
  applyCut(d, space(100, 60));
  const was = ys(d);
  changeCut(d, 0, { fill: "clear", edge: "torn", depth: 6 });
  assert.deepEqual(ys(d), was);
  assert.equal(d.cuts[0].edge, "torn");
});

test("added space turns with the picture", () => {
  for (const op of ["left", "right", "side", "down"]) {
    const a = doc(), b = doc();
    applyCut(a, space(120, 40));
    turnDoc(a, op, { w: 400, h: 300 }, () => ({ w: 1, h: 1 }));
    const s = turnSize(op, { w: 400, h: 300 });
    assert.deepEqual(cutSize(a.cuts[0], s.w, s.h), turnSize(op, { w: 400, h: 340 }));
    assert.equal(a.cuts[0].at, op === "right" || op === "down" ? 180 : 120, op);
    removeCuts(a);
    turnDoc(b, op, { w: 400, h: 300 }, () => ({ w: 1, h: 1 }));
    assert.deepEqual(a, b);
  }
});
