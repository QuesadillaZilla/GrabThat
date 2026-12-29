// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Where a line's label goes. Run with `npm test`.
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
const { colorName, freeName, styleName } = await import("../src/lib/editor/styleNames.ts");
const { beside, caught, centerAt, leaderTo, outward } = await import("../src/lib/editor/labelSpot.ts");
const { turnAnn } = await import("../src/lib/editor/turn.ts");

const near = (a, b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6, JSON.stringify([a, b]));
const dir = (deg) => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) });

test("a label goes above a line, whichever way it points, and right of an upright one", () => {
  near(outward(dir(0)), { x: 0, y: -1 });
  near(outward(dir(180)), { x: 0, y: -1 });
  near(outward(dir(90)), { x: 1, y: 0 });
  near(outward(dir(-90)), { x: 1, y: 0 });
  for (const lean of [-95, -85, 85, 95]) assert.ok(outward(dir(lean)).x > 0.9, "nearly upright is no different");
  for (const deg of [-50, 50, 130, -130]) assert.ok(outward(dir(deg)).y < 0);
});

test("beside a line, it clears it by its own half size and some", () => {
  near(beside(dir(0), 40, 28, 20), { x: 0, y: -34 });
  near(beside(dir(-90), 40, 28, 20), { x: 40, y: 0 });
});

test("a label being dragged catches straight out from the line, and back on it", () => {
  near(caught({ x: 4, y: -80 }, dir(0), 6, 14), { x: 0, y: -80 });
  near(caught({ x: 4, y: 80 }, dir(0), 6, 14), { x: 0, y: 80 });
  near(caught({ x: 30, y: -80 }, dir(0), 6, 14), { x: 30, y: -80 });
  near(caught({ x: 4, y: -80 }, dir(0), 0, 14), { x: 4, y: -80 });
  near(caught({ x: 60, y: 2 }, dir(0), 6, 14), { x: 60, y: 2 });
  near(caught({ x: 5, y: 9 }, dir(0), 6, 14), { x: 0, y: 0 });
});

test("the leader ends at the label's edge, and there's none on the line", () => {
  near(leaderTo({ x: 0, y: 0 }, { x: -20, y: -94, w: 40, h: 28 }), { x: 0, y: -66 });
  near(leaderTo({ x: 0, y: 0 }, { x: 40, y: -14, w: 40, h: 28 }), { x: 40, y: 0 });
  assert.equal(leaderTo({ x: 0, y: 0 }, { x: -20, y: -14, w: 40, h: 28 }), null);
  assert.equal(leaderTo({ x: 0, y: 0 }, { x: -5, y: -3, w: 40, h: 28 }), null);
});

test("a label that was dragged turns and flips along with the picture", () => {
  const line = () => ({ type: "line", x1: 10, y1: 20, x2: 60, y2: 20, cx: null, cy: null, lx: 5, ly: -40 });
  const after = (op) => {
    const a = line();
    turnAnn(op, { w: 100, h: 80 }, a, () => ({ w: 0, h: 0 }));
    return { x: a.lx, y: a.ly };
  };
  near(after("right"), { x: 40, y: 5 });
  near(after("side"), { x: -5, y: -40 });
  near(after("down"), { x: 5, y: 40 });
});

test("a label has as much line on both sides, between the bar and the back of the head", () => {
  const [len, bar, head] = [100, 4, 16];
  const at = centerAt(len, bar, head) * len;
  assert.equal(Math.round((at - bar) * 1e6), Math.round((len - head - at) * 1e6));
  assert.equal(centerAt(80, 16, 16), 0.5);
  assert.equal(centerAt(0, 4, 16), 0.5);
  assert.ok(centerAt(5, 4, 16) >= 0.15, "never past the end of a tiny one");
});
