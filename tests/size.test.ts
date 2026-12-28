// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The finished picture's exact size (PRD ED-33). Run with `npm test`.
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
const { MAX_PIXELS, MAX_SIDE, outSize, printNote, sizeNote, typeSize } = await import("../src/lib/editor/size.ts");
const { turnDoc } = await import("../src/lib/editor/turn.ts");

const page = { w: 3200, h: 1920 };
const whole = { scale: 1, stretch: 1 };

test("a typed width or height is exactly what comes out, whatever the picture's size", () => {
  for (const [w, h] of [[3200, 1920], [1437, 803], [777, 5001], [13, 7]])
    for (const px of [1, 99, 600, 1200, 1201, 1999]) {
      assert.equal(outSize({ w, h }, typeSize({ w, h }, whole, "w", px, true)).w, Math.min(px, MAX_SIDE), `${w} wide to ${px}`);
      const tall = outSize({ w, h }, typeSize({ w, h }, whole, "h", px, false));
      assert.deepEqual(tall, { w, h: px }, "unlocked, the width stays");
    }
  assert.deepEqual(outSize(page, typeSize(page, whole, "w", 1200, true)), { w: 1200, h: 720 });
  assert.deepEqual(outSize(page, typeSize(page, whole, "h", 720, true)), { w: 1200, h: 720 });
});

test("a stretched picture keeps its new proportions once they're locked", () => {
  const wide = typeSize(page, typeSize(page, whole, "w", 1000, false), "h", 1000, false);
  assert.deepEqual(outSize(page, wide), { w: 1000, h: 1000 });
  assert.deepEqual(outSize(page, typeSize(page, wide, "w", 500, true)), { w: 500, h: 500 });
});

test("nothing gets bigger than can be made", () => {
  const { w, h } = outSize(page, typeSize(page, whole, "w", 1e9, true));
  assert.ok(w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS * 1.001, `${w} x ${h}`);
});

test("the line under the fields says what the size does", () => {
  const say = (side, px, locked = true) => sizeNote(page, typeSize(page, whole, side, px, locked));
  assert.equal(sizeNote(page, whole), "The original size.");
  assert.equal(say("w", 1600), "50% of the original, 3200 × 1920.");
  assert.match(say("w", 4000), /^Bigger than the original/);
  assert.match(say("w", 1000, false), /stretched/);
  assert.equal(sizeNote({ w: 1437, h: 803 }, typeSize({ w: 1437, h: 803 }, whole, "w", 100, true)), "7% of the original, 1437 × 803.");
  assert.equal(printNote({ w: 1600, h: 960 }, 144), "Prints 11.1 × 6.7 inches. The pixels don't change.");
});

test("a quarter turn takes the stretch with it", () => {
  const d = emptyDoc();
  Object.assign(d.canvas, typeSize(page, whole, "w", 1000, false));
  turnDoc(d, "right", page, () => ({ w: 0, h: 0 }));
  assert.deepEqual(outSize({ w: page.h, h: page.w }, d.canvas), { w: 1920, h: 1000 });
});
