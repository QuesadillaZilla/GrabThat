// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dotAt, inBand, inBloom, nextDelay, polar, waits } from "../src/lib/menuPanel.ts";

test("the delay goes round, and an unknown one starts over", () => {
  assert.deepEqual([0, 3, 5, 10].map(nextDelay), [3, 5, 10, 0]);
  assert.equal(nextDelay(7), 0);
});

test("scrolling and text captures have no pointer or delay", () => {
  assert.deepEqual((["region", "window", "full", "scroll", "text"] as const).filter(waits), ["region", "window", "full"]);
});

test("only the band around the dots opens them", () => {
  assert.ok(inBand(polar(66, 0)));
  assert.ok(!inBand(polar(0, 0)) && !inBand(polar(38, 0)), "not the capture button");
  assert.ok(!inBand(polar(-50, -43)), "not the pointer button, on the far side");
  assert.ok(!inBand(polar(86, 0)) && inBloom(polar(86, 0)), "farther out keeps them open but doesn't open them");
  assert.ok(!inBloom(polar(0, -66)), "nor does straight up");
});

test("a click finds the dot under it", () => {
  const on = (deg, r = 66) => dotAt(polar(r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)));
  assert.deepEqual([-52, -26, 0, 26, 52].map((d) => on(d)), [0, 1, 2, 3, 4]);
  assert.equal(on(13), -1, "between two");
  assert.equal(on(0, 38), -1, "on the capture button");
});
