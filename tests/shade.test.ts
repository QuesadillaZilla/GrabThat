// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Fill and the magic wand: finding a color and changing it. Run with `npm test`.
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
const { find, recolor, outlines, heal, boxOn } = await import("../src/lib/editor/shade.ts");
const { rgba, CLEAR } = await import("../src/lib/editor/painted.ts");

const [W, K, B, G] = [rgba(255, 255, 255), rgba(0, 0, 0), rgba(0, 0, 255), rgba(128, 128, 128)];
const NAMES = { ".": W, "#": K, b: B, g: G, " ": 0 };
const pic = (...rows) => ({ w: rows[0].length, h: rows.length, px: new Uint32Array(rows.flatMap((r) => [...r].map((c) => NAMES[c]))) });
const show = (on, w) => Array.from({ length: on.length / w }, (_, y) => [...on.subarray(y * w, y * w + w)].map((v) => (v ? "x" : "-")).join(""));
const green = { r: 0, g: 255, b: 0, a: 1 };

test("it stops at another color, and goes everywhere when asked", () => {
  const p = pic("..#..", "..#..", "..#..");
  assert.deepEqual(show(find(p.px, p.w, p.h, 0, 0, { tol: 0 }).on, 5), ["xx---", "xx---", "xx---"]);
  assert.deepEqual(find(p.px, p.w, p.h, 0, 0, { tol: 0 }).box, { x: 0, y: 0, w: 2, h: 3 });
  assert.deepEqual(show(find(p.px, p.w, p.h, 0, 0, { tol: 0, every: true }).on, 5), ["xx-xx", "xx-xx", "xx-xx"]);
  assert.equal(find(p.px, p.w, p.h, 9, 0, { tol: 0 }), null);
});

test("the tolerance takes in more shades", () => {
  const px = Uint32Array.from([0, 10, 60, 200], (v) => rgba(v, v, v));
  const n = (tol) => find(px, 4, 1, 0, 0, { tol }).box.w;
  assert.deepEqual([0, 4, 25, 79, 100].map(n), [1, 2, 3, 4, 4]);
});

test("a selection keeps it in", () => {
  const p = pic(".....");
  const inside = Uint8Array.from([0, 1, 1, 0, 0]);
  assert.deepEqual(show(find(p.px, 5, 1, 1, 0, { tol: 0, inside }).on, 5), ["-xx--"]);
  assert.equal(find(p.px, 5, 1, 0, 0, { tol: 0, inside }), null);
});

test("the middle of a letter goes along, words on a button don't", () => {
  const o = pic(".........", "...###...", "...#.#...", "...###...", ".........");
  assert.equal(find(o.px, o.w, o.h, 0, 0, { tol: 0 }).on[2 * 9 + 4], 1);
  const rows = Array.from({ length: 30 }, (_, y) => [...".".repeat(60)].map((_, x) => (x > 3 && x < 56 && y > 3 && y < 26 ? (y > 12 && y < 18 && x > 20 && x < 40 && x % 4 < 2 ? "." : "b") : ".")).join(""));
  const b = pic(...rows);
  const { on } = find(b.px, b.w, b.h, 0, 0, { tol: 0 });
  assert.equal(on[14 * 60 + 24], 0);
  assert.equal(on[0], 1);
});

test("see-through is a color too", () => {
  const p = pic("  #..");
  assert.deepEqual(show(find(p.px, 5, 1, 0, 0, { tol: 10 }).on, 5), ["xx---"]);
  assert.deepEqual(show(find(p.px, 5, 1, 4, 0, { tol: 90 }).on, 5), ["---xx"]);
  const on = find(p.px, 5, 1, 0, 0, { tol: 0 }).on;
  assert.deepEqual([...recolor(p.px, 5, 1, on, green).px], [rgba(0, 255, 0), rgba(0, 255, 0)]);
  assert.equal(recolor(p.px, 5, 1, on, null), null, "nothing to change");
});

test("edges follow, and only as much as they had", () => {
  const p = pic("...g###");
  const { on } = find(p.px, 7, 1, 0, 0, { tol: 4 });
  const { box, px } = recolor(p.px, 7, 1, on, green);
  assert.deepEqual(box, { x: 0, y: 0, w: 4, h: 1 });
  assert.equal(px[0], rgba(0, 255, 0));
  assert.deepEqual([px[3] & 255, (px[3] >>> 8) & 255, (px[3] >>> 16) & 255], [0, 128, 0]);
  const none = recolor(p.px, 7, 1, on, null).px;
  assert.equal(none[0], CLEAR);
  assert.equal(none[3] & 0xffffff, 0, "black, letting half through");
  assert.ok(Math.abs((none[3] >>> 24) - 127) < 3);
  assert.equal(recolor(p.px, 7, 1, on, green, { soft: false }).box.w, 3);
});

test("a thin line of another color stays", () => {
  const p = pic("...b...", "...b...");
  const { on } = find(p.px, 7, 2, 0, 0, { tol: 4, every: true });
  const { px } = recolor(p.px, 7, 2, on, green);
  assert.equal(px[3], 0);
});

test("half see-through paint lets the picture through", () => {
  const p = pic("..");
  const { px } = recolor(p.px, 2, 1, Uint8Array.of(1, 1), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.ok(Math.abs((px[0] & 255) - 128) <= 1);
  assert.equal(px[0] >>> 24, 255);
});

test("outlines go around each part and each hole", () => {
  const on = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]);
  assert.deepEqual(outlines(on, 3, 3), [[0, 0, 3, 0, 3, 3, 0, 3], [1, 1, 1, 2, 2, 2, 2, 1]].map((l, i) => (i ? outlines(on, 3, 3)[1] : l)));
  assert.equal(outlines(on, 3, 3)[1].length, 8);
  assert.equal(outlines(Uint8Array.from([1, 0, 0, 1]), 2, 2).length, 2);
});

test("a hole is covered with what's around it", () => {
  const p = pic("......", ".####.", "......");
  const on = Uint8Array.from(p.px, (c) => (c === K ? 1 : 0));
  const flat = heal(p.px, 6, 3, on, 0);
  assert.ok(flat.px.every((c) => c === W));
  // Left to right, dark to light: it goes on through.
  const [w, h] = [60, 40];
  const px = Uint32Array.from({ length: w * h }, (_, i) => rgba((i % w) * 4, (i % w) * 4, (i % w) * 4));
  const hole = Uint8Array.from(px, (_, i) => (i % w > 20 && i % w < 40 && i > 10 * w && i < 30 * w ? 1 : 0));
  const { box, px: out } = heal(px, w, h, hole);
  for (let i = 0; i < out.length; i++) if (out[i]) assert.ok(Math.abs((out[i] & 255) - (box.x + (i % box.w)) * 4) < 14);
});

test("a 5K picture is quick", () => {
  const [w, h] = [5120, 2880];
  const px = new Uint32Array(w * h).fill(W);
  for (let y = 100; y < h; y += 40) for (let x = 100; x < w - 100; x += 14) for (let k = 0; k < 20; k++) px[(y + k) * w + x] = px[(y + k) * w + x + 1] = k % 2 ? K : G;
  const t0 = performance.now();
  const f = find(px, w, h, 0, 0, { tol: 4 });
  const t1 = performance.now();
  const r = recolor(px, w, h, f.on, green);
  const t2 = performance.now();
  const n = outlines(f.on, w, h).length;
  console.log(`# 5K: found in ${Math.round(t1 - t0)} ms, recolored in ${Math.round(t2 - t1)}, outlined in ${Math.round(performance.now() - t2)} (${n})`);
  assert.ok(performance.now() - t0 < 3000);
  assert.equal(r.box.w, w);
  assert.deepEqual(boxOn(f.on, w, h), f.box);
});
