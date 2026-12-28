// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Selecting words in the picture, and never the hidden ones. Run with `npm test`.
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
const { arrange, between, dragged, hider, nearest, textOf, wordAt } = await import("../src/lib/editor/words.ts");

/** A line of 10 px letters, 20 px tall. */
const line = (text, x, y) => {
  let at = x;
  const words = text.split(" ").map((t) => {
    const w = { text: t, x: at, y, w: t.length * 10, h: 20 };
    at += w.w + 10;
    return w;
  });
  return { x, y, w: at - 10 - x, h: 20, words, links: [] };
};
const find = (p, text) => p.words.findIndex((w) => w.text === text);
const pick = (p, a, b) => textOf(p, between(p, find(p, a), find(p, b)));

test("two lines of a paragraph, whichever way they're dragged over", () => {
  const p = arrange([line("Please call by Friday", 0, 26), line("Your table is booked", 0, 0), line("See you", 0, 90)]);
  assert.equal(pick(p, "table", "call"), "table is booked\nPlease call");
  assert.equal(pick(p, "call", "table"), "table is booked\nPlease call");
  assert.equal(pick(p, "Friday", "See"), "Friday\n\nSee", "an empty line between paragraphs");
});

test("a paragraph beside another keeps to itself", () => {
  const p = arrange([line("left one", 0, 0), line("right one", 300, 2), line("left two", 0, 26), line("right two", 300, 28)]);
  assert.equal(textOf(p, between(p, 0, 5)), "left one\nleft two");
  assert.equal(textOf(p, p.words.map((_, i) => i)), "left one\tright one\nleft two\tright two");
});

test("the nearest word, past the ones that are hidden", () => {
  const boxes = [null, { x: 0, y: 0, w: 10, h: 10 }, { x: 50, y: 0, w: 10, h: 10 }];
  assert.equal(nearest(boxes, { x: 40, y: 80 }), 2);
  assert.equal(nearest([null], { x: 0, y: 0 }), -1);
});

test("past the end of a short last line, the selection stays on that line", () => {
  const p = arrange([line("a long line of words that goes on", 0, 0), line("and then", 0, 26), line("beside it", 500, 26)]);
  const at = (x, y, boxes = p.words, side = false) => p.words[wordAt(p, boxes, { x, y }, side)].text;
  assert.equal(p.words[nearest(p.words, { x: 300, y: 30 })].text, "goes", "the line above is nearer");
  assert.equal(at(300, 30), "then");
  assert.equal(at(300, 10), "goes");
  assert.equal(at(300, 90), "then", "below everything");
  assert.equal(at(480, 30), "beside", "the next column once that's nearer");
  const apart = arrange([line("short", 0, 0), line("a much longer line further down", 0, 60), line("beside it", 500, 60)]);
  assert.equal(apart.words[wordAt(apart, apart.words, { x: 280, y: 8 }, false)].text, "short", "between paragraphs too");
  assert.equal(apart.words[wordAt(apart, apart.words, { x: 520, y: 200 }, false)].text, "beside", "below its own column");
  const hidden = p.words.map((w) => (w.text === "then" ? null : w));
  assert.equal(at(300, 30, hidden), "and");
  const turned = p.words.map((w) => ({ x: w.y, y: w.x, w: w.h, h: w.w }));
  assert.equal(at(30, 300, turned, true), "then", "on a picture turned on its side");
  const over = dragged(p, p.words, { x: 0, y: 36 }, { x: 260, y: 31 }, false);
  assert.equal(textOf(p, over), "and then", "Follow the text too");
});

test("nothing hidden can be copied", () => {
  const box = (a) => ({ x: a.x, y: a.y, w: a.w, h: a.h });
  const at = (x, y, w, h) => ({ x, y, w, h });
  const hides = (anns, r, more = {}) => hider({ anns, patches: [], crop: null, ...more }, box)(r);
  const word = at(100, 100, 80, 20);
  for (const mode of ["blur", "pixelate", "solid", "noise"]) assert.ok(hides([{ type: "blur", mode, ...at(170, 90, 200, 40) }], word), "even when it only reaches the last letter");
  assert.ok(!hides([{ type: "blur", ...at(90, 118, 200, 40) }], word), "a blur on the line below only touches its room");
  const shape = { type: "shape", ...at(90, 90, 100, 40), opacity: 1 };
  assert.ok(hides([{ ...shape, fill: "#000000" }], word));
  assert.ok(!hides([{ ...shape, fill: null }], word), "a frame around it");
  assert.ok(!hides([{ ...shape, fill: "#FFFF00", opacity: 0.4 }], word), "a tint");
  assert.ok(!hides([{ ...shape, fill: "#FFFF0066" }], word));
  assert.ok(hides([{ type: "callout", fill: "#FFFFFF", opacity: 1, ...at(120, 90, 200, 60) }], word));
  assert.ok(!hides([{ type: "callout", fill: "#FFFFFF", opacity: 1, ...at(170, 90, 200, 60) }], word));
  assert.ok(hides([], word, { patches: [at(150, 100, 50, 50)] }), "erased");
  assert.ok(hides([], word, { crop: at(120, 0, 500, 500) }), "partly cropped out");
  assert.ok(!hides([], word, { crop: at(90, 90, 500, 500) }));
  const beam = { type: "spotlight", dimOpacity: 0.5, blur: 6, ...at(300, 300, 50, 50) };
  assert.ok(hides([beam], word), "blurred around a spotlight");
  assert.ok(!hides([{ ...beam, blur: 0 }], word), "only dimmed");
});
