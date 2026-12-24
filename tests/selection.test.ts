// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { clamp, fits, moved, nudged, selectionRect, sizedRect, whole, windowAt } from "../src/lib/selection.ts";

const zero = { x: 0, y: 0 };

test("a drag in any direction gives the same rectangle", () => {
  const down = selectionRect({ x: 10, y: 20 }, { x: 110, y: 70 }, zero, false, 1000, 800);
  const up = selectionRect({ x: 110, y: 70 }, { x: 10, y: 20 }, zero, false, 1000, 800);
  assert.deepEqual(down, { x: 10, y: 20, w: 100, h: 50 });
  assert.deepEqual(up, down);
});

test("shift squares out to the longer side, toward the pointer", () => {
  // Up and to the left of the anchor: the square grows that way.
  assert.deepEqual(selectionRect({ x: 200, y: 200 }, { x: 150, y: 180 }, zero, true, 1000, 800), { x: 150, y: 150, w: 50, h: 50 });
  // Pointer level with the anchor: still a square, downward (sign of 0 counts as +).
  assert.deepEqual(selectionRect({ x: 100, y: 100 }, { x: 160, y: 100 }, zero, true, 1000, 800), { x: 100, y: 100, w: 60, h: 60 });
  // Pointer on the anchor: nothing to square.
  assert.deepEqual(selectionRect({ x: 100, y: 100 }, { x: 100, y: 100 }, zero, true, 1000, 800), { x: 100, y: 100, w: 0, h: 0 });
});

test("the selection stays on the screen", () => {
  assert.deepEqual(selectionRect({ x: 900, y: 700 }, { x: 1200, y: 950 }, zero, false, 1000, 800), { x: 900, y: 700, w: 100, h: 100 });
  assert.deepEqual(selectionRect({ x: 50, y: 50 }, { x: -30, y: -10 }, zero, false, 1000, 800), { x: 0, y: 0, w: 50, h: 50 });
  // A square pushed past an edge is clipped there, not kept square.
  const r = selectionRect({ x: 950, y: 100 }, { x: 1000, y: 300 }, zero, true, 1000, 800);
  assert.deepEqual(r, { x: 950, y: 100, w: 50, h: 200 });
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
});

test("arrow nudges move the whole selection, its size unchanged", () => {
  const anchor = { x: 10, y: 10 };
  const mouse = { x: 60, y: 40 };
  let s = { anchor, nudge: zero };
  for (let i = 0; i < 3; i++) s = nudged(s.anchor, s.nudge, { x: 1, y: 0 });
  s = nudged(s.anchor, s.nudge, { x: 0, y: -1 });
  assert.deepEqual(s, { anchor: { x: 13, y: 9 }, nudge: { x: 3, y: -1 } });
  assert.deepEqual(selectionRect(s.anchor, mouse, s.nudge, false, 1000, 800), { x: 13, y: 9, w: 50, h: 30 });
});

test("Space moves the anchor with the pointer", () => {
  const anchor = moved({ x: 10, y: 10 }, { x: 60, y: 40 }, { x: 75, y: 30 });
  assert.deepEqual(anchor, { x: 25, y: 0 });
  assert.deepEqual(selectionRect(anchor, { x: 75, y: 30 }, zero, false, 1000, 800), { x: 25, y: 0, w: 50, h: 30 });
});

test("the frontmost window under the pointer is picked; far edges are outside", () => {
  const wins = [
    { id: 1, x: 100, y: 100, w: 200, h: 100, app: "Front", title: "" },
    { id: 2, x: 0, y: 0, w: 1000, h: 800, app: "Back", title: "" },
  ];
  assert.equal(windowAt(wins, 150, 150)?.id, 1);
  assert.equal(windowAt(wins, 300, 150)?.id, 2); // x + w is just past the front one
  assert.equal(windowAt(wins, 100, 100)?.id, 1);
  assert.equal(windowAt(wins, 1000, 10), null);
  assert.equal(windowAt([], 1, 1), null);
});

test("an exact size keeps its size anywhere on the screen", () => {
  const hd = { w: 1280, h: 720 };
  // A Retina screen: half as many points, around the pointer.
  assert.deepEqual(sizedRect(hd, { x: 700, y: 400 }, 2, 2, 1470, 956), { x: 380, y: 220, w: 640, h: 360 });
  // Pushed against each corner, it stays whole.
  assert.deepEqual(sizedRect(hd, { x: 0, y: 0 }, 2, 2, 1470, 956), { x: 0, y: 0, w: 640, h: 360 });
  assert.deepEqual(sizedRect(hd, { x: 1469, y: 955 }, 2, 2, 1470, 956), { x: 830, y: 596, w: 640, h: 360 });
  // Copies halved to 1x: a point is one pixel of the finished picture.
  assert.deepEqual(sizedRect(hd, { x: 700, y: 400 }, 1, 2, 1470, 956), { x: 60, y: 40, w: 1280, h: 720 });
  // Odd sizes and a pointer between pixels: the pixels it covers are exactly the size.
  for (const x of [333.3, 400.25, 401.5]) {
    const r = sizedRect({ w: 801, h: 599 }, { x, y: x }, 2, 2, 1470, 956);
    assert.equal(r.x * 2, Math.round(r.x * 2));
    assert.deepEqual([Math.round(r.w * 2), Math.round(r.h * 2)], [801, 599]);
  }
});

test("typed sizes have to be whole and fit the screen", () => {
  assert.ok(whole(1) && whole(1280));
  for (const bad of [0, -5, 1.5, null, undefined, NaN]) assert.ok(!whole(bad));
  assert.ok(fits({ w: 2940, h: 1912 }, { w: 2940, h: 1912 }));
  assert.ok(!fits({ w: 100, h: 1913 }, { w: 2940, h: 1912 }));
});
