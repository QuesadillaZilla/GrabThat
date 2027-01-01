// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stripTypeScriptTypes } from "node:module";

// Only the sum: the rest of the file needs Svelte.
const src = readFileSync(new URL("../src/lib/pointed.svelte.ts", import.meta.url), "utf8").split("export class")[0];
const { tipAt } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(src))}`);
const WINDOW = [384, 226];

test("a tooltip comes below the pointer", () => assert.deepEqual(tipAt([100, 50], [60, 20], WINDOW), { x: 92, y: 68 }));
test("with no room below, it comes above", () => assert.equal(tipAt([100, 200], [60, 20], WINDOW).y, 172));
test("it never leaves the window", () => {
  for (const at of [[0, 0], [383, 0], [0, 225], [383, 225], [200, 100]])
    for (const [w, h] of [[40, 20], [232, 62]]) {
      const { x, y } = tipAt(at, [w, h], WINDOW);
      assert.ok(x >= 4 && y >= 4 && x + w <= 380 && y + h <= 222, `${at} ${w}×${h}`);
    }
});
