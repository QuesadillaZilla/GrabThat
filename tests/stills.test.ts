// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { split } from "../src/lib/editor/stills.ts";

// Each item is a name; the ones with "h" are highlights. Boxes are 10 wide, at the number in the name.
const at = (n: string) => (n.includes("?") ? null : { x: +n.replace(/\D/g, ""), y: 0, w: 10, h: 10 });
const run = (items: string[], ...moving: string[]) => split(items, new Set(moving), (n) => n.startsWith("h"), at);

test("what's beneath and above a moving item each share a still", () => {
  assert.deepEqual(run(["a0", "h0", "b0", "m0", "c0", "d0"], "m0"), [["a0", "h0", "b0"], "m0", ["c0", "d0"]]);
  assert.deepEqual(run(["m0", "a0"], "m0"), ["m0", ["a0"]]);
  assert.deepEqual(run(["a0", "m0"], "m0"), [["a0"], "m0"]);
});

test("a highlight above is drawn by itself, and what's on it stays on it", () => {
  assert.deepEqual(run(["m0", "a0", "h0", "b5", "c50"], "m0"), ["m0", ["a0", "c50"], "h0", "b5"]);
  // d overlaps b, which waits for the highlight, so it waits too.
  assert.deepEqual(run(["m0", "h0", "b5", "d14", "e40"], "m0"), ["m0", ["e40"], "h0", "b5", "d14"]);
});

test("an item that could be anywhere keeps its place among highlights", () => {
  assert.deepEqual(run(["m0", "h0", "?1", "a90"], "m0"), ["m0", "h0", "?1", "a90"]);
  assert.deepEqual(run(["m0", "?1", "a90"], "m0"), ["m0", ["?1", "a90"]]);
});

test("items between two moving ones stay between them", () => {
  assert.deepEqual(run(["a0", "m0", "b0", "c0", "n0", "d0"], "m0", "n0"), [["a0"], "m0", ["b0", "c0"], "n0", ["d0"]]);
});
