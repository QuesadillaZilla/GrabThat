// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { keys } from "../src/lib/platform.ts";

test("shortcuts read naturally away from a Mac", () => {
  assert.equal(keys("Save  ⇧⌘S", "windows"), "Save  Ctrl+Shift+S");
  assert.equal(keys("Move to the Trash  ⌘⌫", "linux"), "Move to the Trash  Delete");
  assert.equal(keys("⇧ for a square · ⌫ deletes · ⌘C copies", "windows"), "Shift for a square · Backspace deletes · Ctrl+C copies");
  assert.equal(keys("⌘[ and ⌘]", "windows"), "Ctrl+[ and Ctrl+]");
  assert.equal(keys("⇧-click for several · ⌥-click copies", "windows"), "Shift+click for several · Alt+click copies");
  assert.equal(keys("Add to the selection (⇧)", "windows"), "Add to the selection (Shift)");
  assert.equal(keys("Smaller  ⌘− · Larger  ⌘+ · one  ⌘-", "windows"), "Smaller  Ctrl+− · Larger  Ctrl++ · one  Ctrl+");
  assert.equal(keys("press Return", "windows"), "press Enter");
  assert.equal(keys("↩", "windows"), "Enter");
  assert.equal(keys("press Return · ⇧-click", "mac"), "press Return · ⇧-click");
  assert.equal(keys("Save  ⇧⌘S", "mac"), "Save  ⇧⌘S");
});
