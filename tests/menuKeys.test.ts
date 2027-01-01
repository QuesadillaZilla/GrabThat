// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { EDITS, PLAYS, barItem, keyInit } from "../src/lib/menuKeys.ts";

test("menu shortcuts play with ⌘ on a Mac and Ctrl elsewhere", () => {
  assert.deepEqual(keyInit(PLAYS["save-as"], true), { key: "s", shiftKey: true, metaKey: true, ctrlKey: false, bubbles: true, cancelable: true });
  assert.deepEqual(keyInit(PLAYS.save, false), { key: "s", shiftKey: false, metaKey: false, ctrlKey: true, bubbles: true, cancelable: true });
});

test("'!' plays the key bare: Delete is plain Backspace, not ⌘⌫ (which trashes)", () => {
  const del = keyInit(EDITS.delete, true);
  assert.equal(del.key, "Backspace");
  assert.equal(del.metaKey || del.ctrlKey || del.shiftKey, false);
  const trash = keyInit(PLAYS.trash, true);
  assert.equal(trash.key, "Backspace");
  assert.equal(trash.metaKey, true);
});

test("every entry plays a real key", () => {
  for (const keys of [...Object.values(PLAYS), ...Object.values(EDITS)]) {
    const k = keyInit(keys, true).key;
    assert.ok(k.length === 1 || k === "Backspace", `${keys} plays ${k}`);
  }
});

test("without a menu bar, the page knows its other shortcuts", () => {
  assert.equal(barItem(",", false), "settings");
  assert.equal(barItem("I", true), "import");
  assert.equal(barItem("i", false), undefined, "that's the capture's details");
  assert.equal(barItem("P", false), "print");
  assert.equal(barItem("s", false), undefined, "the editor has it");
});
