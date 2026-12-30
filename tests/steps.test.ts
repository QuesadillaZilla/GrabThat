// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// What each step says. Run with `npm test`.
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
const { nextStep, stepCounts } = await import("../src/lib/editor/steps.ts");

const red = { color: "#FF3B30", textColor: null, shape: "circle", seq: "123" };
const orange = { color: "#FF9500", textColor: null, shape: "circle", seq: "ABC" };
const pin = { color: "#BF5AF2", textColor: null, shape: "pin", seq: "123" };
const steps = (...looks) => looks.map((l, i) => ({ id: `s${i}`, type: "step", size: 18, restart: false, ...l }));
const says = (anns) => [...stepCounts(anns).values()];

test("each look has its own count, however they're mixed", () => {
  const all = steps(red, orange, orange, pin, red, pin, orange);
  assert.deepEqual(says(all), [1, 1, 2, 1, 2, 2, 3]);
  assert.deepEqual([red, orange, pin, { ...red, color: "#0A84FF" }].map((l) => nextStep(all, l)), [3, 4, 3, 1]);
});

test("size doesn't make another look, small letters do", () => {
  assert.deepEqual(says(steps(red, { ...red, size: 40, color: "#ff3b30" }, orange, { ...orange, seq: "abc" })), [1, 2, 1, 1]);
});

test("starting again is only for that look", () => {
  assert.deepEqual(says(steps(red, orange, red, { ...red, restart: true }, orange, red)), [1, 1, 2, 1, 2, 2]);
});
