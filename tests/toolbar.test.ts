// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The saved toolbar as tools come along. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultLayout, only, tidy } from "../src/lib/editor/toolbar.ts";

const { bar, more } = defaultLayout();
const all = [...bar, ...more];
const locked = all.filter((t) => t !== "stack");

test("Stack isn't in the toolbar until it's found", () => {
  assert.deepEqual(only(defaultLayout(), locked), tidy(null, locked));
  assert.ok(!JSON.stringify(tidy({ bar, more }, locked)).includes("stack"));
});

test("once found, it goes beside Arrow in a toolbar of your own", () => {
  assert.deepEqual(tidy({ bar: ["text", "arrow", "crop"], more: ["line"] }, ["text", "arrow", "crop", "line", "stack"]), { bar: ["text", "arrow", "stack", "crop"], more: ["line"] });
  assert.deepEqual(tidy({ bar: ["text"], more: ["line", "arrow"] }, ["text", "arrow", "line", "stack"]), { bar: ["text"], more: ["line", "arrow", "stack"] });
});

test("it stays where you put it", () => {
  const mine = { bar: ["stack", "arrow"], more: ["text"] };
  assert.deepEqual(tidy(mine, ["arrow", "text", "stack"]), mine);
});
