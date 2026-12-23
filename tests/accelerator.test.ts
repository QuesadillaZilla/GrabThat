// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { heldKeys, recordKey } from "../src/lib/accelerator.ts";

const press = (code, mods = {}, key = code) => ({ key, code, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

test("modifiers come first, in a fixed order, then the key's place on the keyboard", () => {
  assert.deepEqual(recordKey(press("Digit1", { metaKey: true, ctrlKey: true, shiftKey: true, altKey: true }, "!")), {
    kind: "set",
    accel: "shift+control+alt+super+Digit1",
  });
  // ⌥ changes the character typed (å), not the shortcut.
  assert.deepEqual(recordKey(press("KeyA", { altKey: true }, "å")), { kind: "set", accel: "alt+KeyA" });
  // A key on its own can be a shortcut too (F-keys).
  assert.deepEqual(recordKey(press("F5")), { kind: "set", accel: "F5" });
});

test("a modifier alone, or a held key repeating, waits", () => {
  assert.deepEqual(recordKey(press("ShiftLeft", { shiftKey: true }, "Shift")), { kind: "wait" });
  assert.deepEqual(recordKey(press("MetaRight", { metaKey: true }, "Meta")), { kind: "wait" });
  assert.deepEqual(recordKey({ ...press("KeyS", { metaKey: true }), repeat: true }), { kind: "wait" });
});

test("bare Esc cancels and bare ⌫ or ⌦ clears; with a modifier they're shortcuts", () => {
  assert.deepEqual(recordKey(press("Escape")), { kind: "cancel" });
  assert.deepEqual(recordKey(press("Backspace")), { kind: "clear" });
  assert.deepEqual(recordKey(press("Delete")), { kind: "clear" });
  assert.deepEqual(recordKey(press("Escape", { shiftKey: true })), { kind: "set", accel: "shift+Escape" });
  assert.deepEqual(recordKey(press("Backspace", { metaKey: true })), { kind: "set", accel: "super+Backspace" });
});

test("held modifiers read in the Mac's order", () => {
  assert.deepEqual(heldKeys({ shiftKey: true, ctrlKey: true, altKey: false, metaKey: true }), ["⌃", "⇧", "⌘"]);
  assert.deepEqual(heldKeys({ shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }), []);
});
