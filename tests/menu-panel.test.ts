// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dotAt, ORBIT, RESTING, RIPPLES, inBand, inBloom, isNews, kindAt, nextDelay, polar, waits } from "../src/lib/menuPanel.ts";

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
  assert.ok(!inBloom(polar(-20, -63)), "nor does up and to the left");
});

test("a click finds the dot under it", () => {
  const on = (deg, r = 66) => dotAt(polar(r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)));
  assert.deepEqual(RESTING.map((d) => on(d)), [0, 1, 2, 3, 4, 5]);
  assert.equal(on(48), -1, "in the gap before Repeat");
  assert.equal(on(0, 38), -1, "on the capture button");
});

test("only a capture taken since the last look, in the last 10 minutes, is news", () => {
  const now = 1_800_000_000_000;
  const shot = (id: number, minutes: number) => ({ id, taken: now - minutes * 60_000 });
  assert.equal(isNews(shot(8, 2), 7, now), true);
  assert.equal(isNews(shot(8, 10), 7, now), true);
  assert.equal(isNews(shot(8, 10.1), 7, now), false, "too old");
  assert.equal(isNews(shot(8, 2), 8, now), false, "seen already");
  assert.equal(isNews(shot(6, 2), 7, now), false, "the newest was deleted");
  assert.equal(isNews(shot(8, 2), null, now), false, "just started");
  assert.equal(isNews(undefined, 7, now), false, "nothing there");
});

test("the arrow keys stop at the top and bottom dots; scrolling goes around", () => {
  assert.equal(kindAt(-1, 5, false), 0, "Up on the top dot stays there");
  assert.equal(kindAt(5, 5, false), 4, "Down on the bottom dot stays there");
  assert.equal(kindAt(2, 5, false), 2);
  assert.equal(kindAt(-1, 5, true), 4);
  assert.equal(kindAt(5, 5, true), 0);
});

test("the ripples are as far apart as each other and the orbit", () => {
  const all = [ORBIT, ...RIPPLES];
  assert.deepEqual(new Set(all.slice(1).map((r, i) => r - all[i])).size, 1);
});
