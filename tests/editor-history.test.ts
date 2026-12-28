// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Undo history limits. Run with `npm test`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
      throw e;
    }
  },
});
const { Histories, History, reorderAnns } = await import("../src/lib/editor/doc.ts");

const snap = (n: number, len = 10) => String(n).padEnd(len, ".");

test("a forgotten step can't be undone or redone", () => {
  const h = new History();
  h.push("a");
  h.push("b");
  assert.equal(h.forget(), "b");
  assert.equal(h.canRedo, false);
  assert.equal(h.undo("b"), "a");
  assert.equal(h.forget(), null);
});

test("undo and redo walk the snapshots back and forth", () => {
  const h = new History();
  h.push("a");
  h.push("b");
  assert.equal(h.undo("c"), "b");
  assert.equal(h.undo("b"), "a");
  assert.equal(h.undo("a"), null);
  assert.equal(h.redo("a"), "b");
  assert.equal(h.redo("b"), "c");
  assert.equal(h.redo("c"), null);
});

test("a new change clears redo", () => {
  const h = new History();
  h.push("a");
  h.undo("b");
  assert.ok(h.canRedo);
  h.push("x");
  assert.ok(!h.canRedo);
  assert.equal(h.size, 2); // only "x" is left
});

test("keeps at most the given number of steps, dropping the oldest", () => {
  const h = new History(3);
  for (let i = 0; i < 10; i++) h.push(snap(i));
  const got = [];
  for (let s; (s = h.undo("now")) !== null; ) got.push(s);
  assert.deepEqual(got, [snap(9), snap(8), snap(7)]);
});

test("keeps to the byte budget, dropping the oldest", () => {
  // Each snapshot is 100 characters, 200 bytes; 1000 bytes holds five.
  const h = new History(500, 1000);
  for (let i = 0; i < 20; i++) h.push(snap(i, 100));
  assert.ok(h.size <= 1000);
  const got = [];
  for (let s; (s = h.undo(snap(99, 100))) !== null; ) got.push(s);
  assert.equal(got.length, 5);
  assert.equal(got[0], snap(19, 100));
  assert.equal(got[4], snap(15, 100));
});

test("redo past the budget trims the oldest too", () => {
  const h = new History(500, 1000);
  for (let i = 0; i < 5; i++) h.push(snap(i, 100));
  h.undo(snap(5, 100));
  // Redo with a much bigger current document: the oldest steps go to make room.
  h.redo(snap(6, 300));
  assert.ok(h.size <= 1000, `size ${h.size}`);
  assert.ok(h.canUndo);
});

test("a snapshot bigger than the budget is still one undo step", () => {
  const h = new History(500, 100);
  h.push(snap(1, 500));
  assert.ok(h.canUndo);
  assert.equal(h.undo("now"), snap(1, 500));
});

test("size accounts for everything held", () => {
  const h = new History();
  h.push("aa");
  h.push("bbb");
  assert.equal(h.size, 10);
  h.undo("cccc"); // past: aa; future: cccc
  assert.equal(h.size, 12);
  h.clear();
  assert.equal(h.size, 0);
});

// A small document, as saved: `n` tells them apart.
const doc = (n: number) => JSON.stringify({ anns: [{ id: `a${n}`, type: "text" }] });
const withStep = (from: string) => {
  const h = new History();
  h.push(from);
  return h;
};

test("coming back to a capture carries on with its undo steps", () => {
  const all = new Histories();
  all.park(1, withStep(doc(0)), doc(1));
  all.park(2, withStep(doc(5)), doc(6));
  assert.equal(all.take(1, doc(1)).undo(doc(1)), doc(0));
  assert.equal(all.take(2, doc(6)).undo(doc(6)), doc(5));
  assert.ok(!all.take(1, doc(1)).canUndo, "only handed out once");
});

test("a capture that changed meanwhile starts a new history", () => {
  const all = new Histories();
  all.park(1, withStep(doc(0)), doc(1));
  assert.ok(!all.take(1, doc(2)).canUndo);
});

test("parked histories keep to the budget, the oldest going first", () => {
  const all = new Histories(doc(0).length * 2 * 2);
  for (const id of [1, 2, 3]) all.park(id, withStep(doc(0)), doc(id));
  assert.ok(!all.take(1, doc(1)).canUndo);
  assert.ok(all.take(2, doc(2)).canUndo);
  assert.ok(all.take(3, doc(3)).canUndo);
});

test("a history knows the stamps of your own its steps need", () => {
  const h = new History();
  h.push('{"anns":[{"type":"stamp","value":"own:s1"},{"type":"stamp","value":"icon:check"}]}');
  assert.deepEqual(h.pictures, ["s1"]);
});

test("a history knows the pasted images its steps need", () => {
  const h = new History();
  h.push('{"anns":[{"type":"picture","picture":"p1"}]}');
  h.push('{"anns":[{"type":"picture","picture":"p1"},{"type":"picture","picture":"p2"}]}');
  assert.deepEqual(h.pictures, ["p1", "p2"]);
});

test("several annotations move one step together and stop at the ends", () => {
  const order = (start: string, ids: string, dir: 1 | -1) => {
    const anns = [...start].map((id) => ({ id })) as never[];
    reorderAnns(anns, [...ids], dir);
    return anns.map((a: { id: string }) => a.id).join("");
  };
  assert.equal(order("abcd", "ab", 1), "cabd");
  assert.equal(order("abcd", "cd", -1), "acdb");
  assert.equal(order("abcd", "ac", 1), "badc");
  assert.equal(order("abcd", "cd", 1), "abcd");
  assert.equal(order("abcd", "bd", 1), "acbd");
  assert.equal(order("abcd", "a", -1), "abcd");
});
