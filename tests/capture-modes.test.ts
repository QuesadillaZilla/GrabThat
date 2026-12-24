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

test("the label says what to do, with the size and delay only where they apply", () => {
  assert.equal(howTo("image", null, null), "Drag to select");
  assert.equal(howTo("image", "1280 × 720", 5), "Click to capture 1280 × 720 · 5 s delay");
  assert.equal(howTo("window", "1280 × 720", 3), "Click a window, or drag a region · 3 s delay");
  assert.equal(howTo("scroll", null, 5), "Click a window, or drag over the part that scrolls");
  assert.equal(howTo("text", null, 5), "Drag over the text");
});
