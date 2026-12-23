// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { keys } from "../src/lib/platform.ts";

test("shortcuts read naturally away from a Mac", () => {
  assert.equal(keys("Save  ⇧⌘S", "windows"), "Save  Ctrl+Shift+S");
  assert.equal(keys("Move to the Trash  ⌘⌫", "linux"), "Move to the Trash  Ctrl+Backspace");
  assert.equal(keys("⇧ for a square · ⌫ deletes · ⌘C copies", "windows"), "Shift for a square · Backspace deletes · Ctrl+C copies");
  assert.equal(keys("⌘[ and ⌘]", "windows"), "Ctrl+[ and Ctrl+]");
  assert.equal(keys("Save  ⇧⌘S", "mac"), "Save  ⇧⌘S");
});
