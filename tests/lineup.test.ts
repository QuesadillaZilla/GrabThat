// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Snapping, aligning, spacing and pasting in place. Run with `npm test`.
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
const { alignMoves, linesOf, placeMove, snapAlong, snapCorner, snapMove, snapPoint, snapResize, spaceMoves } = await import("../src/lib/editor/lineup.ts");
const { snapAngle } = await import("../src/lib/editor/doc.ts");

const box = (x, y, w, h) => ({ x, y, w, h });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg ?? ""} ${a} is not ${b}`);
const seen = (b) => {
  const [c, s] = [Math.cos(b.rotation), Math.sin(b.rotation)];
  const p = [[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]].map(([u, v]) => [b.x + u * c - v * s, b.y + u * s + v * c]);
  const [xs, ys] = [p.map((q) => q[0]), p.map((q) => q[1])];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};

test("dragging: an edge or the middle snaps from within the distance, not from further", () => {
  const lines = linesOf([box(100, 100, 50, 50)]);
  assert.equal(snapMove(box(104, 300, 80, 20), lines, 6).dx, -4);
  assert.equal(snapMove(box(107, 300, 30, 20), lines, 6).dx, 3, "its middle, to the other's");
  assert.equal(snapMove(box(107, 300, 17, 20), lines, 6).dx, 0, "an edge doesn't go to a middle");
  const far = snapMove(box(200, 300, 80, 20), lines, 6);
  assert.deepEqual(far, { dx: 0, dy: 0, guides: [] });
  assert.deepEqual(snapMove(box(104, 300, 80, 20), [], 6).guides, [], "nothing to snap to while ⌘ is held");
});

test("same size: the guide goes through the middles, not along an edge", () => {
  const { dx, dy, guides } = snapMove(box(103, 300, 50, 50), linesOf([box(100, 100, 50, 50)]), 6);
  assert.deepEqual([dx, dy], [-3, 0]);
  assert.deepEqual(guides, [{ axis: "x", at: 125, from: 100, to: 350, page: false }]);
});

test("a guide reaches over everything that lines up there", () => {
  const { guides } = snapMove(box(101, 300, 30, 30), linesOf([box(100, 100, 50, 50), box(100, 600, 70, 20)]), 6);
  assert.deepEqual(guides, [{ axis: "x", at: 100, from: 100, to: 620, page: false }]);
});

test("the picture's middle, across and down, and its edges", () => {
  const lines = [...linesOf([box(0, 0, 1600, 1000)], true), ...linesOf([box(100, 100, 50, 50)])];
  const mid = snapMove(box(747, 452, 100, 100), lines, 6);
  assert.deepEqual([mid.dx, mid.dy], [3, -2]);
  assert.deepEqual(mid.guides.map((g) => [g.axis, g.at, g.page]), [["x", 800, true], ["y", 500, true]]);
  const corner = snapMove(box(1497, 903, 100, 100), lines, 6);
  assert.deepEqual([corner.dx, corner.dy], [3, -3]);
});

test("resizing: only the edge being pulled moves", () => {
  const lines = linesOf([box(300, 0, 50, 50)]);
  const how = { sx: 1, sy: 1, ratio: false, centered: false, round: false };
  const { box: b, guides } = snapResize({ ...box(100, 200, 196, 90), rotation: 0 }, how, lines, 6);
  near(b.w, 200);
  assert.deepEqual([b.x, b.y, b.h], [100, 200, 90]);
  assert.equal(guides.length, 1);
  const left = snapResize({ ...box(303, 200, 100, 90), rotation: 0 }, { ...how, sx: -1, sy: 0 }, lines, 6).box;
  near(left.x, 300);
  near(left.x + left.w, 403, "the far side stays");
  // Its left edge is on a line too, but isn't the one being pulled.
  assert.deepEqual(snapResize({ ...box(302, 200, 400, 90), rotation: 0 }, how, lines, 6).guides, []);
});

test("resizing with its proportions kept, or from the middle", () => {
  const lines = linesOf([box(300, 0, 50, 50)]);
  const b = snapResize({ ...box(100, 200, 196, 98), rotation: 0 }, { sx: 1, sy: 1, ratio: true, centered: false, round: false }, lines, 6).box;
  near(b.x + b.w, 300);
  near(b.w / b.h, 2);
  const c = snapResize({ ...box(100, 200, 196, 98), rotation: 0 }, { sx: 1, sy: 0, ratio: false, centered: true, round: false }, lines, 6).box;
  near(c.x + c.w, 300);
  near(c.x + c.w / 2, 198, "the middle stays");
});

test("resizing something turned: what you see of it meets the line", () => {
  for (const deg of [20, 45, 90, 130, -70, 180]) {
    const b = { ...box(400, 400, 200, 120), rotation: (deg * Math.PI) / 180 };
    const right = seen(b).right;
    const { box: n, guides } = snapResize(b, { sx: 1, sy: 1, ratio: false, centered: false, round: false }, linesOf([box(right + 3, 0, 900, 10)]), 6);
    if (!guides.length) continue; // that edge is the corner that stays
    near(seen(n).right, right + 3, `${deg}°`);
    near(n.x, 400);
  }
  const b = { ...box(400, 400, 200, 120), rotation: Math.PI / 6 };
  const rx = Math.hypot(100 * Math.cos(b.rotation), 60 * Math.sin(b.rotation));
  const cx = 400 + 100 * Math.cos(b.rotation) - 60 * Math.sin(b.rotation);
  const { box: n, guides } = snapResize(b, { sx: 1, sy: 0, ratio: false, centered: false, round: true }, linesOf([box(cx + rx + 3, 0, 900, 10)]), 6);
  assert.equal(guides.length, 1);
  near(n.x + (n.w / 2) * Math.cos(b.rotation) - 60 * Math.sin(b.rotation) + Math.hypot((n.w / 2) * Math.cos(b.rotation), 60 * Math.sin(b.rotation)), cx + rx + 3, "an ellipse");
});

test("three steps placed by hand: lined up and spaced evenly in two clicks", () => {
  const go = (all, by) => all.map((b, i) => ({ ...b, x: b.x + by[i].dx, y: b.y + by[i].dy }));
  let all = [box(250, 196, 34, 34), box(446, 188, 34, 34), box(372, 222, 34, 34)];
  all = go(all, alignMoves(all, "middle"));
  assert.equal(new Set(all.map((b) => b.y)).size, 1);
  all = go(all, spaceMoves(all, "x"));
  assert.deepEqual(all.map((b) => b.x), [250, 446, 348], "the outer two stay, whatever order they're in");
  assert.deepEqual(spaceMoves(all, "x").map((m) => m.dx), [0, 0, 0], "once is enough");
});

test("aligning goes by the box around them all", () => {
  const all = [box(10, 10, 20, 20), box(50, 40, 60, 10)];
  assert.deepEqual(alignMoves(all, "left").map((m) => m.dx), [0, -40]);
  assert.deepEqual(alignMoves(all, "right").map((m) => m.dx), [80, 0]);
  assert.deepEqual(alignMoves(all, "center").map((m) => m.dx), [40, -20]);
  assert.deepEqual(alignMoves(all, "top").map((m) => m.dy), [0, -30]);
  assert.deepEqual(alignMoves(all, "bottom").map((m) => m.dy), [20, 0]);
});

test("different sizes: the gaps are the same, not the middles", () => {
  const all = [box(0, 0, 100, 10), box(110, 0, 20, 10), box(300, 0, 40, 10)];
  const at = spaceMoves(all, "x").map((m, i) => all[i].x + m.dx);
  assert.deepEqual(at, [0, 190, 300]);
});

test("paste in place on another picture", () => {
  const full = box(0, 0, 1600, 1000);
  const logo = box(1400, 20, 120, 80);
  assert.deepEqual(placeMove(logo, full, full), { dx: 0, dy: 0 });
  const small = placeMove(logo, full, box(0, 0, 800, 600));
  assert.deepEqual(small, { dx: -720, dy: 0 }, "smaller: the nearest spot inside");
  assert.deepEqual(placeMove(logo, box(100, 0, 1500, 1000), box(20, 10, 1500, 1000)), { dx: -80, dy: 10 }, "by what shows of each");
  assert.deepEqual(placeMove(box(1550, 20, 120, 80), full, full), { dx: 0, dy: 0 }, "what hangs over the edge still does");
  assert.equal(placeMove(box(0, 0, 900, 100), full, box(0, 0, 800, 600)).dx, 0, "too big to fit: from the edge");
});

test("drawing: a corner goes to edges, a line's end to middles too", () => {
  const lines = linesOf([box(100, 100, 50, 50)]);
  assert.deepEqual(snapPoint({ x: 154, y: 300 }, lines, 6, true).p, { x: 150, y: 300 });
  assert.deepEqual(snapPoint({ x: 128, y: 300 }, lines, 6, true).p, { x: 128, y: 300 }, "not a middle");
  assert.deepEqual(snapPoint({ x: 128, y: 97 }, lines, 6).p, { x: 125, y: 100 });
  assert.equal(snapPoint({ x: 128, y: 97 }, lines, 6).guides.length, 2);
  assert.deepEqual(snapPoint({ x: 160, y: 300 }, lines, 6).guides, [], "too far");
});

test("drawing a square: it stays one, whichever way it's drawn", () => {
  const lines = linesOf([box(100, 100, 50, 50)]);
  for (const [from, p, x] of [[{ x: 20, y: 200 }, { x: 96, y: 250 }, 100], [{ x: 300, y: 300 }, { x: 153, y: 280 }, 150]]) {
    const { p: q, guides } = snapCorner(from, p, true, lines, 6);
    near(q.x, x);
    near(Math.abs(q.x - from.x), Math.abs(q.y - from.y), "square");
    assert.equal(guides.length, 1);
  }
  assert.deepEqual(snapCorner({ x: 0, y: 0 }, { x: 97, y: 153 }, false, lines, 6).p, { x: 100, y: 150 });
  const still = { x: 40, y: 40 };
  assert.ok(Number.isFinite(snapCorner(still, still, true, lines, 6).p.x), "before it's gone anywhere");
});

test("drawing a line at 45°: it reaches the guide without turning", () => {
  const lines = linesOf([box(100, 100, 50, 50)]);
  const { p, guides } = snapAlong({ x: 0, y: 30 }, { x: 97, y: 127 }, lines, 6);
  near(p.x - 0, p.y - 30, "45°");
  assert.equal(guides.length, 1);
  const flat = snapAlong({ x: 0, y: 103 }, { x: 96, y: 103 }, lines, 6);
  assert.deepEqual(flat.p, { x: 100, y: 103 }, "a level line isn't pulled off its level");
});

test("⇧ on the end of a line: the nearest 15°, as long as it was", () => {
  for (const [at, to] of [[4, 0], [11, 15], [33, 30], [50, 45], [64, 60], [70, 75], [86, 90], [-100, -105]]) {
    const [r, t] = [at, to].map((d) => (d * Math.PI) / 180);
    const p = snapAngle(10, 20, 10 + 200 * Math.cos(r), 20 + 200 * Math.sin(r));
    near(p.x, 10 + 200 * Math.cos(t), `${at}°`);
    near(p.y, 20 + 200 * Math.sin(t), `${at}°`);
  }
});
