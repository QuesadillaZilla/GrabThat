// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Quick Styles saved by the user, as read back from their file. Run with `npm test`.
import assert from "node:assert/strict";
import test from "node:test";
import { defaultStyles, pickLook, readSaved } from "../src/lib/editor/styles.ts";

test("a saved look keeps only the settings its tool has", () => {
  const look = pickLook("arrow", { color: "#FF0000", x: 5, id: "a", points: [1] }, { width: 9 });
  assert.deepEqual(look, { color: "#FF0000", width: 9 });
});

test("saved styles read back whole, with gaps filled from the defaults", () => {
  const full = { ...defaultStyles().text, color: "#123456" };
  assert.deepEqual(readSaved({ text: [full] }), { text: [full] });
  assert.deepEqual(readSaved({ arrow: [{ color: "#00FF00" }] }), { arrow: [{ ...defaultStyles().arrow, color: "#00FF00" }] });
});

test("anything that isn't a look for a real tool is left out", () => {
  assert.deepEqual(readSaved(null), {});
  assert.deepEqual(readSaved("x"), {});
  assert.deepEqual(readSaved({ select: [{}], constructor: [{}], nope: [{}], arrow: "x", text: [null, 3, []] }), {});
});
