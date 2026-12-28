// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ARROW, arrowAt, popoverPath } from "../src/lib/popover.ts";

test("the arrow points at the icon, and stops before the corners", () => {
  assert.equal(arrowAt(192, 384), 192);
  assert.equal(arrowAt(300, 384), 300);
  assert.ok(arrowAt(380, 384) < 384 - 30);
  assert.ok(Math.abs(arrowAt(4, 384) + arrowAt(380, 384) - 384) < 1e-6);
});

test("the outline is closed, inside the body, and only the arrow stands out", () => {
  const path = popoverPath(384, 202, 192);
  assert.match(path, /^M[^NaN]*Z$/);
  const ends = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[A-Z]|$)/g)].map((m) => [+m[1], +m[2]]);
  assert.ok(ends.length > 10);
  for (const [x, y] of ends) assert.ok(x >= 0 && x <= 384 && y <= 202 && y >= -ARROW, `${x}, ${y}`);
});

test("with the arrow on the right, only it stands out there", () => {
  const path = popoverPath(292, 400, 250, "right");
  assert.match(path, /^M[^NaN]*Z$/);
  const ends = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[A-Z]|$)/g)].map((m) => [+m[1], +m[2]]);
  for (const [x, y] of ends) assert.ok(x >= 0 && x <= 292 + ARROW && y >= 0 && y <= 400, `${x}, ${y}`);
  const out = ends.filter(([x]) => x > 292).map(([, y]) => y);
  assert.ok(out.length && out.every((y) => Math.abs(y - 250) < 16));
});
