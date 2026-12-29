// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The editor's plain helpers. Run with `npm test`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The app's modules import each other without the .ts extension (Vite finds them); so can node.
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
const { bounds, moveAnn } = await import("../src/lib/editor/doc.ts");
const { faint, quickSvg } = await import("../src/lib/editor/preview.ts");
const { defaultStyles } = await import("../src/lib/editor/styles.ts");
const { toolOf } = await import("../src/lib/editor/tools.ts");

test("bounds of flat points", () => {
  assert.deepEqual(bounds([10, 20, 4, 30, 8, 5]), { x: 4, y: 5, w: 6, h: 25 });
  assert.deepEqual(bounds([3, 4]), { x: 3, y: 4, w: 0, h: 0 });
});

test("moveAnn moves every kind of point", () => {
  assert.deepEqual(moveAnn({ type: "line", x1: 0, y1: 0, x2: 10, y2: 10, cx: null, cy: 5 }, 2, 3), { x1: 2, y1: 3, x2: 12, y2: 13, cx: null, cy: 8 });
  assert.deepEqual(moveAnn({ type: "pen", points: [1, 1, 2, 2] }, 10, 20), { points: [11, 21, 12, 22] });
  assert.deepEqual(moveAnn({ type: "callout", x: 0, y: 0, tails: [{ x: 5, y: 5 }] }, 1, 1), { x: 1, y: 1, tails: [{ x: 6, y: 6 }] });
  assert.deepEqual(moveAnn({ type: "magnify", x: 0, y: 0, sx: 9, sy: 9 }, 1, 2), { x: 1, y: 2 });
});

test("toolOf picks the tool whose styles fit", () => {
  assert.equal(toolOf({ type: "line", start: "none", end: "none" }), "line");
  assert.equal(toolOf({ type: "line", start: "none", end: "arrow" }), "arrow");
  assert.equal(toolOf({ type: "line", start: "bar", end: "arrow", stack: 1 }), "stack");
  assert.equal(toolOf({ type: "line", start: "arrow", end: "arrow", gap: {} }), "stack");
  assert.equal(toolOf({ type: "pen", highlight: true }), "highlighter");
  assert.equal(toolOf({ type: "highlight" }), "highlighter");
  assert.equal(toolOf({ type: "piece" }), "area");
  assert.equal(toolOf({ type: "blur" }), "blur");
});

test("Quick Style previews escape style values", () => {
  const evil = '"/><script>alert(1)</script><x a="';
  const s = defaultStyles();
  for (const tool of ["arrow", "shape", "text", "callout", "step", "pen", "highlighter", "blur", "spotlight", "magnify"]) {
    const look = { ...s[tool], color: evil, fill: evil, bg: evil, outline: evil, outlineWidth: 1, dim: evil, textColor: evil, mode: "solid" };
    const svg = quickSvg(tool, look);
    assert.ok(!svg.includes("<script>"), `${tool}: ${svg}`);
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), tool);
  }
});

test("A callout without a tail previews as the bubble alone", () => {
  const look = { ...defaultStyles().callout, width: 0 };
  assert.match(quickSvg("callout", { ...look, tail: "wedge" }), /<path/);
  assert.doesNotMatch(quickSvg("callout", { ...look, tail: "none" }), /<path|<circle/);
});

test("Quick Style previews keep their own markup", () => {
  const svg = quickSvg("arrow", { ...defaultStyles().arrow, end: "arrow", dash: "dash" });
  assert.match(svg, /<path d="M/);
  assert.match(svg, /stroke-dasharray="/);
});

test("only looks with nothing but white, or nothing but black, are faint", () => {
  const arrow = defaultStyles().arrow;
  assert.equal(faint("arrow", { ...arrow, color: "#FFFFFF" }), "pale");
  assert.equal(faint("arrow", { ...arrow, color: "#1C1C1E" }), "dark");
  assert.equal(faint("arrow", { ...arrow, color: "#FFD60A" }), null);
  const text = { ...defaultStyles().text, color: "#FFFFFF", outline: null, outlineWidth: 0, bg: null };
  assert.equal(faint("text", text), "pale");
  assert.equal(faint("text", { ...text, bg: "#000000" }), null);
  assert.equal(faint("text", { ...text, outline: "#000000", outlineWidth: 2 }), null);
});
