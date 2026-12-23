// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { carryOver } from "../src/lib/renamed.ts";

/** Just enough of localStorage, in insertion order like the real one. */
function storage(init) {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    all: () => Object.fromEntries(m),
  };
}

test("old keys move to the new name, and every one is moved", () => {
  // Several in a row: removing while walking the store by index would skip every other one.
  const s = storage({ "snapmark.a": "1", "snapmark.b": "2", "snapmark.c": "3", other: "x" });
  carryOver(s);
  assert.deepEqual(s.all(), { other: "x", "grabthat.a": "1", "grabthat.b": "2", "grabthat.c": "3" });
});

test("a value already under the new name is kept; the old one still goes", () => {
  const s = storage({ "snapmark.sort": "taken", "grabthat.sort": "modified" });
  carryOver(s);
  assert.deepEqual(s.all(), { "grabthat.sort": "modified" });
});

test("running again changes nothing; only the exact prefix counts", () => {
  const s = storage({ "snapmark.x": "", snapmarkish: "keep", "Snapmark.y": "keep" });
  carryOver(s);
  const once = s.all();
  carryOver(s);
  assert.deepEqual(s.all(), once);
  // An empty saved value is a value, and moves too.
  assert.deepEqual(once, { snapmarkish: "keep", "Snapmark.y": "keep", "grabthat.x": "" });
});
