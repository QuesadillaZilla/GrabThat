// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stay } from "../src/lib/pillStay.ts";

const [LEFT, ICON, MOST] = [500, 24, 90];

test("a pill pointed at in its own place doesn't move", () => {
  for (let x = LEFT; x <= LEFT + ICON; x++) assert.equal(stay(LEFT, 60, x, MOST), 0);
});

test("a pill reached while it's aside, or on its way, stays under the pointer", () => {
  for (const words of [45, 60, 120])
    for (let aside = 0; aside <= MOST; aside++)
      for (let x = LEFT - aside; x <= LEFT - aside + ICON; x++) {
        const s = stay(LEFT, words, x, MOST);
        assert.ok(s >= 0 && s <= MOST);
        assert.ok(LEFT - s - words <= x && x <= LEFT - s + ICON, `words ${words}, aside ${aside}, x ${x}`);
      }
});
