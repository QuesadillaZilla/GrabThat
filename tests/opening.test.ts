// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { OPENING_SECONDS, openingAt } from "../src/lib/opening.ts";

test("the opening starts empty", () => {
  for (const [part, v] of Object.entries(openingAt(0))) assert.equal(v, part === "drawn" ? 1 : 0, part);
});

test("the opening ends as the plain welcome: everything shown, the drawn icon gone", () => {
  const end = openingAt(OPENING_SECONDS);
  for (const part of ["name", "tag", "icon", "rest", "travel"]) assert.equal(end[part], 1, part);
  for (const part of ["drawn", "disc", "press"]) assert.equal(end[part], 0, part);
});

test("the real icon is fully in before the drawn one starts to go", () => {
  for (let t = 0; t <= OPENING_SECONDS; t += 1 / 60) {
    const s = openingAt(t);
    if (s.drawn < 1) assert.equal(s.icon, 1, `at ${t.toFixed(2)} s`);
    if (s.icon > 0) assert.equal(s.travel, 1, `at ${t.toFixed(2)} s`);
  }
});
