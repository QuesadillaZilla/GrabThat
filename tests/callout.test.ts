// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The shapes of callouts and the space around their words (PRD ED-30). Run with `npm test`.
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
const { around, budding, clearOf, foldOf, reshaped, roomy, SPACE_MOST, spaceFor, wordsOf } = await import("../src/lib/editor/callout.ts");
const { upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { defaultStyles, readSaved } = await import("../src/lib/editor/styles.ts");

const SHAPES = ["rounded", "rect", "oval", "pill", "cloud", "burst", "folded", "sign"];
const kinds = SHAPES.flatMap((shape) => (shape === "sign" ? ["r", "l", "u", "d"] : ["r"]).map((points) => ({ shape, points, size: 20 })));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} isn't ${b}`);

test("every shape's box has just the room asked for, however long or tall the words", () => {
  for (const k of kinds)
    for (const [w, h] of [[200, 40], [40, 200], [60, 60], [1, 30], [900, 24]]) {
      const box = around(k, w, h);
      const r = clearOf({ ...k, ...box });
      const say = JSON.stringify([k, w, h]);
      near(r.w, w, say);
      near(r.h, h, say);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= box.w + 1e-6 && r.y + r.h <= box.h + 1e-6, say);
    }
});

test("trying other shapes and spaces, then going back, changes nothing", () => {
  const start = { shape: "rounded", points: "r", size: 20, space: 24, x: 100, y: 50, w: 300, h: 90, rotation: 30 };
  let a = start;
  const to = (patch) => {
    const next = { ...a, ...patch };
    a = { ...next, ...reshaped(next, a) };
  };
  for (const k of kinds) {
    to(k);
    for (let i = 0; i < 40; i++) to({ space: a.space + 1 });
    for (let i = 0; i < 40; i++) to({ space: a.space - 1 });
  }
  to({ shape: "rounded", points: "r" });
  for (const k of ["x", "y", "w", "h"]) near(a[k], start[k], k);
  // Between the shapes there were, a box keeps the size it was given.
  to({ shape: "pill" });
  near(a.w, 300, "pill");
});

test("callouts and looks from before keep the space they had", () => {
  const [a] = upgradeDoc({ anns: [{ id: "a", type: "callout", x: 0, y: 0, w: 200, h: 80, size: 40, shape: "rounded" }] }).anns;
  assert.equal(a.space, 24);
  assert.deepEqual(wordsOf(a), { x: 24, y: 24, w: 152, h: 32 });
  const { space, points, ...old } = { ...defaultStyles().callout, size: 30 };
  assert.equal(readSaved({ callout: [old] }).callout[0].look.space, 18);
  assert.equal(readSaved({ callout: [{ ...old, space: 3 }] }).callout[0].look.space, 3);
});

test("space goes with the words' size, up to the slider's end", () => {
  assert.equal(spaceFor(12, 20, 100), 60);
  assert.equal(spaceFor(60, 100, 20), 12);
  assert.equal(spaceFor(40, 8, 120), 120 * SPACE_MOST);
  assert.equal(spaceFor(0, 20, 100), 0);
});

test("a folded note's corner stays small on a big note, and its box fits either way", () => {
  assert.equal(foldOf(100, 100, 20), 29);
  assert.equal(foldOf(50, 100, 20), 16);
  assert.equal(foldOf(900, 900, 20), 29);
  for (const size of [8, 20, 60, 200]) {
    const a = { shape: "folded", points: "r", size };
    const box = around(a, 200, 90);
    near(clearOf({ ...a, ...box }).h, 90, `size ${size}`);
  }
});

test("a new callout is whole once some of its tail shows, and one without a tail always", () => {
  const at = (x, y, tail = "wedge") => ({ x: x - 50, y: y - 20, w: 100, h: 40, tail, tails: [{ x: 0, y: 0 }] });
  assert.equal(roomy(at(0, 0), 1), false, "on the spot");
  assert.equal(roomy(at(55, 0), 1), false, "beside it, with no tail to see");
  assert.equal(roomy(at(61, 0), 1), true);
  assert.equal(roomy(at(0, -31), 1), true, "it's less tall than wide");
  assert.equal(roomy(at(0, 0, "none"), 1), true);
});

test("a new callout grows from a dot to just what it will be, around the same middle", () => {
  for (const shape of SHAPES) {
    const a = { shape, points: "r", size: 20, x: 100, y: 50, w: 120, h: 50, tails: [{ x: 0, y: 0 }] };
    const at = { x: 160, y: 75 };
    assert.deepEqual(budding(a, 1, at), a);
    let was = 0;
    for (const by of [0, 0.2, 0.5, 0.9]) {
      const b = budding(a, by, at);
      near(b.x + b.w / 2, 160, shape);
      near(b.y + b.h / 2, 75, shape);
      assert.ok(b.w > was && b.w < a.w && b.h < a.h, shape);
      assert.deepEqual(b.tails, a.tails);
      was = b.w;
    }
    const dot = budding(a, 0, at);
    near(dot.w, dot.h, "a dot is round");
  }
});
