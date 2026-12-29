// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The picture's color adjustments (PRD ED-40) and items' shadows (PRD ED-44). Run with `npm test`.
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
const { ADJUSTS, applySteps, FILTERS, MAX_STEPS, noAdjust, sharpen, stepsFor } = await import("../src/lib/editor/adjust.ts");
const { emptyDoc, upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { isUsual, reshade, shadowOf, shadowRoom, shadowVec } = await import("../src/lib/editor/shadow.ts");
const { defaultStyles, pickLook, readSaved, toSave } = await import("../src/lib/editor/styles.ts");

const one = (a, ...px) => {
  const d = new Uint8ClampedArray([...px, 200]);
  applySteps(d, stepsFor({ ...noAdjust(), ...a }));
  return [...d];
};

test("with everything at zero there's nothing to do", () => {
  assert.deepEqual(stepsFor(noAdjust()), []);
  assert.deepEqual(upgradeDoc({}).adjust, noAdjust());
  assert.deepEqual(upgradeDoc({ adjust: { hue: 20 } }).adjust, { ...noAdjust(), hue: 20 });
  assert.equal(JSON.stringify(upgradeDoc(emptyDoc())), JSON.stringify(emptyDoc()));
});

test("each adjustment does what it says, and leaves how see-through a pixel is", () => {
  assert.deepEqual(one({ brightness: 70 }, 100, 40, 200), [150, 60, 255, 200]);
  assert.deepEqual(one({ brightness: -70 }, 100, 40, 200), [50, 20, 100, 200]);
  assert.deepEqual(one({ contrast: 60 }, 128, 40, 230), [128, 0, 255, 200]);
  const gray = one({ saturation: -100 }, 200, 100, 30);
  assert.ok(gray[0] === gray[1] && gray[1] === gray[2]);
  assert.deepEqual(one({ saturation: 100 }, 90, 90, 90), [90, 90, 90, 200]);
  assert.deepEqual(one({ hue: 120 }, 90, 90, 90), [90, 90, 90, 200]);
  const turned = one({ hue: 120 }, 200, 30, 30);
  assert.ok(turned[1] > turned[0], "red turns toward green");
  const light = one({ gamma: 50 }, 0, 100, 255);
  assert.ok(light[0] === 0 && light[1] > 130 && light[2] === 255);
  assert.deepEqual(one({ hue: 180 }, 60, 120, 90), one({ hue: -180 }, 60, 120, 90));
  assert.ok(stepsFor(Object.fromEntries(ADJUSTS.map((a) => [a.key, a.max]))).length <= MAX_STEPS);
});

test("filters do what they say, and all fit on the graphics chip together", () => {
  const gray = one({ gray: 100 }, 200, 100, 30);
  assert.ok(gray[0] === gray[1] && gray[1] === gray[2]);
  assert.deepEqual(one({ invert: 100 }, 200, 100, 0), [55, 155, 255, 200]);
  const sepia = one({ sepia: 100 }, 128, 128, 128);
  assert.ok(sepia[0] > sepia[1] && sepia[1] > sepia[2]);
  assert.deepEqual(stepsFor({ ...noAdjust(), sharpen: 100 }), [], "sharpening isn't a step");
  assert.ok(stepsFor(Object.fromEntries([...ADJUSTS.map((a) => [a.key, a.max]), ...FILTERS.map((f) => [f.key, 50])])).length <= MAX_STEPS);
});

test("sharpening leaves flat color alone, sets edges apart, and works in strips", () => {
  const [w, h] = [6, 8];
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([i % w < 3 ? 100 : 160, (i * 37) % 251, 90, 255], i * 4);
  const whole = sharpen(px, w, h, 50, 2);
  const at = (d, x, y, c) => d[(y * w + x) * 4 + c];
  assert.equal(at(whole, 0, 4, 2), 90);
    assert.ok(at(whole, 2, 4, 0) < 100 && at(whole, 3, 4, 0) > 160);
  const strip = sharpen(px.slice(w * 4, 7 * w * 4), w, 2, 50, 2, 2);
  assert.deepEqual([...strip], [...whole.slice(3 * w * 4, 5 * w * 4)]);
  // What's see-through beside a pixel has no say.
  const edge = new Uint8ClampedArray([200, 200, 200, 255, 0, 0, 0, 0]);
  assert.deepEqual([...sharpen(edge, 2, 1, 100)], [...edge]);
});

test("shadows from before look as they did", () => {
  const black = "rgba(0,0,0,0.38)";
  assert.deepEqual(shadowVec(true, 2), { x: 0, y: 3, blur: 10, color: black });
  assert.deepEqual(shadowVec(5, 2), { x: 0, y: 0, blur: 18, color: black });
  assert.deepEqual(shadowVec(6, 1), { x: 3, y: 0, blur: 5, color: black });
  const slant = shadowVec(1, 1);
  assert.ok(Math.abs(slant.x + 2.2) < 1e-9 && Math.abs(slant.y + 2.2) < 1e-9 && slant.blur === 5);
  assert.equal(shadowVec(false, 2), null);
  for (const s of [true, 1, 5, 8]) assert.equal(shadowRoom(s), 14);
  assert.equal(shadowRoom(false), 0);
});

test("changing a shadow keeps the rest of it", () => {
  assert.equal(reshade(true, { dir: 9 }), 9, "still as it comes");
  const far = reshade(9, { distance: 20 });
  assert.deepEqual(far, { ...shadowOf(9), distance: 20 });
  assert.equal(reshade(far, { dir: 2 }).distance, 20);
  assert.equal(reshade(far, { distance: shadowOf(9).distance }), 9, "back to only a direction");
  assert.equal(reshade(reshade(5, { color: "#FF0000" }), { dir: 4 }).distance, 3, "all round has no distance to keep");
  const red = reshade(true, { color: "#FF0000" });
  assert.equal(reshade(red, { color: "#000000" }), true);
  assert.ok(isUsual(true) && isUsual(7) && !isUsual(red));
  assert.equal(shadowVec(red, 1).color, "rgba(255,0,0,0.38)");
  assert.ok(shadowRoom(reshade(8, { distance: 40, softness: 60 })) > 100);
});

test("a saved style remembers its shadow, and a bad one from the file does no harm", () => {
  const shadow = reshade(3, { strength: 0.8, color: "#0A84FF" });
  const look = pickLook("arrow", { ...defaultStyles().arrow, shadow });
  const back = readSaved(JSON.parse(JSON.stringify(toSave({ arrow: [{ name: "Blue", look }] }))));
  assert.deepEqual(back.arrow[0].look.shadow, shadow);
  assert.deepEqual(shadowOf({ dir: "x", distance: 9999, softness: null, strength: 4, color: "url(x)" }), { dir: 8, distance: 200, softness: 5, strength: 1, color: "#000000" });
});
