// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Freed canvases must never be ones still on screen. Run with `npm test`.
import assert from "node:assert/strict";
import test from "node:test";
import { CanvasStore, free, newTurn, tidy } from "../src/lib/editor/canvasStore.ts";

const canvas = (w = 100, h = 50) => ({ width: w, height: h });
const freed = (c) => c.width === 1 && c.height === 1;

test("what the last two redraws used stays; older versions are freed", () => {
  const [store, src] = [new CanvasStore(80), canvas()];
  newTurn();
  const a = store.get(src, "a", () => canvas());
  tidy(src);
  newTurn();
  const b = store.get(src, "b", () => canvas());
  tidy(src);
  assert.equal(store.get(src, "b", () => assert.fail("made twice")), b);
  assert.ok(!freed(a) && !freed(b));
  newTurn();
  store.get(src, "b", () => assert.fail("made twice"));
  tidy(src);
  assert.ok(freed(a) && !freed(b));
  assert.notEqual(store.get(src, "a", () => canvas()), a);
});

test("making room never empties one this redraw is using", () => {
  const [store, src] = [new CanvasStore(2), canvas()];
  newTurn();
  const made = ["a", "b", "c", "d"].map((k) => store.get(src, k, () => canvas()));
  assert.ok(made.every((c) => !freed(c)));
});

test("freeing a picture frees everything made from it, and nothing else", () => {
  const [layers, patches] = [new CanvasStore(6), new CanvasStore(80)];
  const [src, other] = [canvas(), canvas()];
  newTurn();
  const layer = layers.get(src, "l", () => canvas());
  const patch = patches.get(layer, "p", () => canvas());
  const kept = layers.get(other, "l", () => canvas());
  free(src);
  assert.ok([src, layer, patch].every(freed));
  assert.ok(!freed(kept) && !freed(other));
});

test("old covers go, also those made from a layer that stays", () => {
  const [layers, patches] = [new CanvasStore(6), new CanvasStore(80)];
  const src = canvas();
  newTurn();
  const layer = layers.get(src, "l", () => canvas());
  const patch = patches.get(layer, "p", () => canvas());
  for (let i = 0; i < 2; i++) {
    newTurn();
    layers.get(src, "l", () => assert.fail("made twice"));
    tidy(src);
  }
  assert.ok(!freed(layer) && freed(patch));
});
