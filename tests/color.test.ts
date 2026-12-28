// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The color picker's sums. Run with `npm test`.
import assert from "node:assert/strict";
import test from "node:test";
import { mainColors, parseColor, readKept, sameForm, toHex, toHsva, toRgba, withRecent } from "../src/lib/editor/color.ts";

test("colors are read as people write them", () => {
  assert.deepEqual(parseColor("#FF3B30"), { r: 255, g: 59, b: 48, a: 1 });
  assert.deepEqual(parseColor(" f00 "), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor("rgb(1, 2, 3)"), { r: 1, g: 2, b: 3, a: 1 });
  assert.deepEqual(parseColor("12, 34, 56"), { r: 12, g: 34, b: 56, a: 1 });
  assert.equal(parseColor("rgba(1,2,3,0.5)").a, 0.5);
  assert.equal(parseColor("rgb(1 2 3 / 50%)").a, 0.5);
  for (const bad of ["", "red", "#12345", "300, 1, 1", "1, 2"]) assert.equal(parseColor(bad), null, bad);
});

test("opacity is only written when there is some", () => {
  assert.equal(sameForm("#ff3b3040"), "#FF3B3040");
  assert.equal(sameForm("#ff3b30ff"), "#FF3B30");
  assert.equal(sameForm(null), null);
});

test("every color survives the trip through hue and back", () => {
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) assert.equal(toHex(toRgba(toHsva({ r, g, b, a: 1 }))), toHex({ r, g, b, a: 1 }));
});

test("a picture's main colors are real ones, and a small strong one counts", () => {
  const px = new Uint8ClampedArray(4 * 1000);
  for (let i = 0; i < 1000; i++) px.set(i < 900 ? [250, 250, 250, 255] : i < 950 ? [10, 132, 255, 255] : i < 990 ? [28, 28, 30, 255] : [9, 9, 9, 0], i * 4);
  const found = mainColors(px);
  assert.deepEqual([...found].sort(), ["#0A84FF", "#1C1C1E", "#FAFAFA"]);
});

test("recent colors: the newest first, twelve at most, none twice", () => {
  let r = [];
  for (let i = 0; i < 20; i++) r = withRecent(r, toHex({ r: i, g: 0, b: 0, a: 1 }));
  assert.equal(r.length, 12);
  r = withRecent(r, r[5]);
  assert.equal(new Set(r).size, 12);
  assert.equal(r[0], "#0E0000");
});

test("a colors file with nonsense in it still reads", () => {
  assert.deepEqual(readKept(null), { recent: [], saved: [] });
  assert.deepEqual(readKept({ recent: ["#fff", 3, "x", "#FFFFFF"], saved: "no" }), { recent: ["#FFFFFF"], saved: [] });
});
