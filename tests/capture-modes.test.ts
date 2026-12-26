// @ts-nocheck
import assert from "node:assert/strict";
import { test } from "node:test";
import { MODES, howTo, modeFor } from "../src/lib/captureModes.ts";

test("every kind of capture has its own key, clear of the bar's settings", () => {
  const keys = MODES.map((m) => m.key);
  assert.equal(new Set([...keys, "Z", "D", "P"]).size, keys.length + 3);
  for (const m of MODES) assert.equal(modeFor(m.key.toLowerCase()), m.id);
  assert.equal(modeFor("x"), null);
});

test("the capture button says what to do, with an exact size too", () => {
  assert.equal(howTo("image", false), "Drag to select");
  assert.equal(howTo("image", true), "Click to capture");
  assert.equal(howTo("window", true), "Click a window, or drag a region");
  assert.equal(howTo("scroll", false), "Click a window, or drag over the part that scrolls");
  assert.equal(howTo("text", false), "Drag over the text");
});
