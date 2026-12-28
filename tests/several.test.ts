// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Resizing several items together, groups, and shared settings. Run with `npm test`.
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
const { copies, kindOf, mates, resized, sharedKey, tidyGroups, unitsOf } = await import("../src/lib/editor/several.ts");
const { turnedBox } = await import("../src/lib/editor/doc.ts");

const box = (x, y, w, h) => ({ x, y, w, h });
const shape = (b, more = {}) => ({ id: "s", type: "shape", shape: "rect", ...b, points: [], rotation: 0, width: 4, ...more });
const near = (a, b, msg = "") => assert.ok(Math.abs(a - b) < 0.001, `${msg} ${a} is not ${b}`);
const nearBox = (a, b, msg) => ["x", "y", "w", "h"].forEach((k) => near(a[k], b[k], `${msg ?? ""} ${k}`));

test("a corner keeps the gaps in proportion, and scales words and lines", () => {
  const from = box(100, 100, 400, 200);
  const to = box(100, 100, 800, 400);
  const [a, b] = [box(100, 100, 100, 50), box(300, 150, 200, 150)];
  const [A, B] = [a, b].map((r) => resized(shape(r), r, from, to, true));
  near(B.x - (A.x + A.w), 2 * (b.x - (a.x + a.w)));
  assert.equal(A.width, 8);
  const text = { id: "t", type: "text", x: 200, y: 120, size: 20, outlineWidth: 1, rotation: 30 };
  assert.deepEqual(resized(text, box(200, 120, 90, 24), from, to, true), { x: 300, y: 140, size: 40, outlineWidth: 2 });
  const line = resized({ type: "line", x1: 100, y1: 100, x2: 500, y2: 300, cx: null, cy: null, width: 3 }, from, from, to, true);
  assert.deepEqual(line, { x1: 100, y1: 100, x2: 900, y2: 500, cx: null, cy: null, width: 6 });
});

test("a magnifier's view grows, and what it looks at stays", () => {
  const p = resized({ type: "magnify", x: 200, y: 200, sx: 40, sy: 40, sr: 10, zoom: 2, width: 4 }, box(180, 180, 40, 40), box(100, 100, 200, 200), box(100, 100, 300, 300), true);
  assert.deepEqual(p, { x: 250, y: 250, zoom: 3, width: 6 });
});

test("a side makes boxes wider; words, steps and pictures keep their size", () => {
  const from = box(100, 100, 400, 200);
  const to = box(100, 100, 600, 200);
  const r = box(100, 100, 100, 50);
  const p = resized(shape(r), r, from, to, false);
  nearBox(p, box(100, 100, 150, 50));
  assert.equal(p.width, undefined, "nor does the line get thicker");
  const step = { type: "step", x: 470, y: 130, size: 60 };
  assert.deepEqual(resized(step, box(440, 100, 60, 60), from, to, false), { x: 670, y: 130 }, "at the end, it stays at the end");
  const logo = { type: "picture", x: 100, y: 120, w: 80, h: 40 };
  assert.deepEqual(resized(logo, box(100, 120, 80, 40), from, to, false), { x: 100, y: 120 });
});

test("a side, with boxes turned on their side or upside down", () => {
  const from = box(0, 0, 400, 200);
  const to = box(0, 0, 800, 200);
  for (const rotation of [90, 180, -90]) {
    const a = shape(box(200, 100, 60, 40), { rotation });
    const was = turnedBox(a);
    const now = turnedBox({ ...a, ...resized(a, was, from, to, false) });
    nearBox(now, box(was.x * 2, was.y, was.w * 2, was.h), `${rotation}°`);
  }
  const tilted = shape(box(100, 50, 60, 40), { rotation: 30 });
  assert.equal(resized(tilted, turnedBox(tilted), from, to, false).w, undefined, "at an angle it only moves");
});

test("groups: the whole of it, and copies are groups of their own", () => {
  const anns = [{ id: "a", type: "step", group: "g" }, { id: "b", type: "step" }, { id: "c", type: "step", group: "g", locked: true }];
  assert.deepEqual(mates(anns, "c"), ["a", "c"]);
  assert.deepEqual(mates(anns, "b"), ["b"]);
  assert.deepEqual(unitsOf(anns).map((u) => u.map((a) => a.id)), [["a", "c"], ["b"]]);
  const more = copies(anns);
  assert.equal(more[0].group, more[2].group);
  assert.notEqual(more[0].group, "g");
  assert.equal(new Set([...anns, ...more].map((a) => a.id)).size, 6);
  assert.ok(!("locked" in more[2]), "a copy isn't locked");
  assert.ok(!("group" in copies([anns[0]])[0]), "one alone isn't a group");
  const left = [{ id: "a", group: "g" }, { id: "b" }];
  tidyGroups(left);
  assert.ok(!("group" in left[0]));
});

test("what stands for a setting in a mix", () => {
  const callout = { type: "callout", color: "#000", fill: "#f00", width: 0 };
  assert.equal(sharedKey(callout, "color"), "fill");
  assert.equal(sharedKey(callout, "width"), null, "an outline isn't added by a line width");
  assert.equal(sharedKey({ type: "blur", color: "#000" }, "color"), null);
  assert.equal(sharedKey({ type: "line", width: 3 }, "width"), "width");
  assert.equal(kindOf({ type: "line", start: "none", end: "arrow" }), "arrows");
  assert.equal(kindOf({ type: "line", start: "none", end: "none" }), "lines");
});
