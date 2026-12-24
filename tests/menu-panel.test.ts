// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nextDelay, pileOrder, waits } from "../src/lib/menuPanel.ts";

test("the delay goes round, and an unknown one starts over", () => {
  assert.deepEqual([0, 3, 5, 10].map(nextDelay), [3, 5, 10, 0]);
  assert.equal(nextDelay(7), 0);
});

test("scrolling and text captures have no pointer or delay", () => {
  assert.deepEqual((["region", "window", "full", "scroll", "text"] as const).filter(waits), ["region", "window", "full"]);
});

test("a capture brought forward leads the pile, and the rest keep their order", () => {
  const pile = [{ id: 9 }, { id: 7 }, { id: 4 }];
  assert.deepEqual(pileOrder(pile, null), [9, 7, 4]);
  assert.deepEqual(pileOrder(pile, 4), [4, 9, 7]);
  assert.deepEqual(pileOrder(pile, 1), [9, 7, 4], "one that's gone changes nothing");
});
