// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_POSES, MENU_POSES, fitShape, moonPhase, poseAt, tornEdge } from "../src/lib/pile.ts";

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test("cards lie where the spec says, and blend between places without a jump", () => {
  for (const poses of [MENU_POSES, CARD_POSES]) {
    [0, 1, 2, 3].forEach((rel) => assert.deepEqual([...poseAt(rel, poses)], [...poses[rel + 1]]));
    assert.equal(poseAt(-1, poses)[4], 0);
    assert.equal(poseAt(9, poses)[4], 0, "far behind is hidden");
    for (let rel = -1; rel < 5; rel += 0.01) {
      const [a, b] = [poseAt(rel, poses), poseAt(rel + 0.01, poses)];
      assert.ok(Math.abs(a[1] - b[1]) < 1, `y jumps at ${rel}`);
      assert.ok(Math.abs(a[4] - b[4]) < 0.03, `opacity jumps at ${rel}`);
    }
  }
});

test("shapes fit as the spec's table says", () => {
  const fit = (w, h) => fitShape(w, h, 174, 108);
  const screen = fit(1440, 900);
  assert.deepEqual([screen.blur, screen.tear, screen.y], [false, null, 0]);
  assert.ok(screen.w >= 174 && screen.h >= 108, "fills the card");
  const phone = fit(390, 844);
  assert.deepEqual([phone.blur, phone.tear], [true, null]);
  near(phone.h, 108);
  const page = fit(1200, 5400);
  assert.deepEqual([page.blur, page.tear, page.y], [true, "bottom", 0]);
  near(page.w, 0.55 * 174);
  const toolbar = fit(1400, 64);
  assert.deepEqual([toolbar.blur, toolbar.tear, toolbar.x], [true, "right", 0]);
  near(toolbar.h, 0.28 * 108);
  assert.deepEqual([fit(5120, 1440).blur, fit(5120, 1440).tear], [true, null], "a very wide screen isn't torn");
  assert.equal(fit(1300, 1000).blur, false);
  assert.equal(fit(2000, 1000).blur, false);
});

test("a tiny capture is drawn at twice its size at most", () => {
  const icon = fitShape(48, 48, 168, 104, 1);
  assert.deepEqual([icon.w, icon.h, icon.blur], [96, 96, true]);
  assert.equal(fitShape(48, 48, 168, 104, 2).w, 48, "48 px is 24 points on a Retina screen");
  assert.equal(fitShape(60, 40, 168, 104, 1).w, 120, "even one of the filling shapes");
  const strip = fitShape(100, 4, 168, 104, 2);
  assert.equal(strip.tear, null, "nothing to tear when it all shows");
});

test("a capture always tears the same way, near its edge", () => {
  assert.equal(tornEdge("bottom", 168, 104, 7), tornEdge("bottom", 168, 104, 7));
  assert.notEqual(tornEdge("bottom", 168, 104, 7), tornEdge("bottom", 168, 104, 8));
  const deep = [...tornEdge("bottom", 168, 104, 7).matchAll(/([\d.]+)px ([\d.]+)px/g)].map((m) => +m[2]).filter((y) => y > 0);
  assert.ok(deep.length > 15 && deep.every((y) => y >= 104 - 12.1 && y <= 104 - 5.9), String(deep));
});

test("the moon is full at none, and covered by thirds", () => {
  [[0, -106], [3, -55.3], [5, -26.5], [10, 0], [60, 0]].forEach(([s, x]) => near(moonPhase(s), x));
  assert.ok(moonPhase(4) > moonPhase(3) && moonPhase(4) < moonPhase(5));
  // The share of a disc that another the same size covers, moved sideways by that much of its width.
  const covered = (p) => ((x) => (2 / Math.PI) * (Math.acos(x) - x * Math.sqrt(1 - x * x)))(Math.min(1, Math.abs(p) / 100));
  near(covered(moonPhase(3)), 1 / 3, 0.01);
  near(covered(moonPhase(5)), 2 / 3, 0.01);
});
