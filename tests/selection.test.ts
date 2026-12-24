// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { clamp, controlsAt, fits, moved, nudged, resized, selectionRect, shifted, sizedRect, whole, windowAt } from "../src/lib/selection.ts";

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

test("pulling an edge or corner moves only that side", () => {
  const r = { x: 100, y: 100, w: 200, h: 100 };
  const pull = (h, x, y, square = false) => resized(r, h, { x, y }, square, 1000, 800);
  assert.deepEqual(pull("e", 50, 99), { x: 100, y: 100, w: 250, h: 100 });
  assert.deepEqual(pull("w", 50, 99), { x: 150, y: 100, w: 150, h: 100 });
  assert.deepEqual(pull("n", 99, -40), { x: 100, y: 60, w: 200, h: 140 });
  assert.deepEqual(pull("s", 99, 40), { x: 100, y: 100, w: 200, h: 140 });
  assert.deepEqual(pull("nw", -10, -20), { x: 90, y: 80, w: 210, h: 120 });
  assert.deepEqual(pull("se", 10, 20), { x: 100, y: 100, w: 210, h: 120 });
});

test("a pulled edge stops at the screen's edge, and short of the opposite side", () => {
  const r = { x: 100, y: 100, w: 200, h: 100 };
  const pull = (h, x, y, square = false) => resized(r, h, { x, y }, square, 1000, 800);
  assert.deepEqual(pull("nw", -900, -900), { x: 0, y: 0, w: 300, h: 200 });
  assert.deepEqual(pull("se", 9000, 9000), { x: 100, y: 100, w: 900, h: 700 });
  assert.deepEqual(pull("w", 900, 0), { x: 290, y: 100, w: 10, h: 100 });
  assert.deepEqual(resized({ x: 5, y: 5, w: 4, h: 4 }, "e", { x: -50, y: 0 }, false, 1000, 800), { x: 5, y: 5, w: 4, h: 4 });
  // Square from a corner, and still on the screen; an edge alone ignores it.
  assert.deepEqual(pull("nw", -10, 0, true), { x: 100, y: 0, w: 200, h: 200 });
  assert.deepEqual(pull("se", 50, 0, true), { x: 100, y: 100, w: 250, h: 250 });
  assert.deepEqual(pull("e", 50, 0, true), { x: 100, y: 100, w: 250, h: 100 });
});

test("a selection moves whole and stays on the screen", () => {
  const r = { x: 100, y: 100, w: 200, h: 100 };
  assert.deepEqual(shifted(r, { x: 5, y: -5 }, 1000, 800), { x: 105, y: 95, w: 200, h: 100 });
  assert.deepEqual(shifted(r, { x: 9000, y: -900 }, 1000, 800), { x: 800, y: 0, w: 200, h: 100 });
});

test("the controls sit below a selection, above it, or inside when it fills the screen", () => {
  const at = (r) => controlsAt(r, 1000, 800);
  assert.deepEqual(at({ x: 400, y: 100, w: 200, h: 100 }), { x: 500, y: 260, place: "below" });
  assert.deepEqual(at({ x: 400, y: 600, w: 200, h: 150 }), { x: 500, y: 540, place: "above" });
  assert.deepEqual(at({ x: 0, y: 0, w: 1000, h: 800 }), { x: 500, y: 740, place: "inside" });
  assert.equal(at({ x: 0, y: 100, w: 20, h: 20 }).x, 150);
  assert.equal(at({ x: 980, y: 100, w: 20, h: 20 }).x, 850);
});
