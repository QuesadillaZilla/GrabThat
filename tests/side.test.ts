// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dotAt, inBloom, OPENED, ORBIT, polar, RESTING, turnedOver } from "../src/lib/menuPanel.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** A place on the sidebar's dial, as MenuPanel reads it. */
const on = (x, y) => {
  const p = polar(x, y);
  const a = turnedOver(p.a);
  return { r: p.r, a: a > 180 ? a - 360 : a };
};

test("the sidebar's ring has the kinds below the button, from left to right", () => {
  const places = RESTING.map((a) => {
    const at = (turnedOver(a) * Math.PI) / 180;
    return [ORBIT * Math.cos(at), ORBIT * Math.sin(at)];
  });
  assert.deepEqual(places.map(([x]) => x), places.map(([x]) => x).sort((a, b) => a - b), "left to right");
  assert.ok(places.every(([, y]) => y > 0), "below the button");
  assert.deepEqual(places.map(([x, y]) => dotAt(on(x, y))), [0, 1, 2, 3, 4, 5], "a click finds the one under it");
  assert.equal(dotAt(on(0, -66)), -1, "nothing above it");
  assert.equal(dotAt(on(-43, -50)), -1, "nor on the pointer button");
  for (const a of OPENED) {
    const at = (turnedOver(a) * Math.PI) / 180;
    assert.ok(inBloom(on(ORBIT * Math.cos(at), ORBIT * Math.sin(at))), "open, they're all in reach");
  }
});

test("the tab's windows may hear from the app, and have a page", () => {
  assert.ok(JSON.parse(read("src-tauri/capabilities/capture-tools.json")).windows.includes("tab-*"));
  assert.match(read("src/routes/+page.ts"), /startsWith\("tab-"\)/);
});

test("only Windows has the side tab", () => {
  assert.match(read("src-tauri/src/platform/mac/mod.rs"), /side_tab: false/);
  assert.match(read("src-tauri/src/platform/windows/mod.rs"), /side_tab: cfg!\(windows\)/);
});
