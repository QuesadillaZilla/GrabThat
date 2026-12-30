// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The Dev page's Stack switch. Run with `npm test`.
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
const { withoutStack, withStack } = await import("../src/lib/dev.ts");

const mine = { name: "Mine", color: "#111111" };
const old = { name: "tol stack", color: "#222222" };
const file = { arrow: [mine, old], stack: [{ name: "Tolerance Stack" }, { name: "Thin" }], text: [{ name: "Note" }] };

test("Stack off takes away only what finds it, and on brings it all back", () => {
  const { file: rest, kept } = withoutStack(file);
  assert.deepEqual(rest, { arrow: [mine], text: [{ name: "Note" }] });
  assert.deepEqual(withStack(rest, kept), file);
});

test("found again and switched off again, the first looks are still kept", () => {
  const { kept } = withoutStack(file);
  const again = withoutStack({ arrow: [mine], stack: [{ name: "Tolerance Stack" }] }, kept);
  assert.deepEqual(again.kept.stack.map((o) => o.name), ["Tolerance Stack", "Thin"]);
  assert.deepEqual(again.kept.arrow, [old]);
});
