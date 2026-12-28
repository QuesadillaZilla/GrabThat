// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Highlights, blurs and spotlights that follow the text, and their other shapes. Run with `npm test`.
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
const { arrange, dragged, hider, strips } = await import("../src/lib/editor/words.ts");
const { covered, fromCorners, fromRows, rowsOf } = await import("../src/lib/editor/region.ts");
const { applyCut, removeCuts } = await import("../src/lib/editor/cutout.ts");
const { turnAnn } = await import("../src/lib/editor/turn.ts");
const { emptyDoc, insertAnn } = await import("../src/lib/editor/doc.ts");

const line = (text, x, y, h = 20) => {
  let at = x;
  const words = text.split(" ").map((t) => {
    const o = { text: t, x: at, y, w: t.length * 10, h };
    at += o.w + 10;
    return o;
  });
  return { x, y, w: at - 10 - x, h, words, links: [] };
};
const page = arrange([line("Your table is booked", 0, 0), line("Please call by Friday", 0, 26, 18), line("Far away", 0, 200)]);
const boxes = page.words.map(({ x, y, w, h }) => ({ x, y, w, h }));
const said = (p, q, side = false, b = boxes) => dragged(page, b, p, q, side).map((i) => page.words[i].text).join(" ");
const blur = (over) => ({ id: "b", type: "blur", mode: "noise", color: "#000000", intensity: 5, ...over });
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.01, `${a} is not ${b}`));
const flat = (r) => [r.x, r.y, r.w, r.h];

test("a drag takes the words it goes over, whichever way it goes", () => {
  assert.equal(said({ x: 60, y: 10 }, { x: 90, y: 36 }), "table is booked Please call");
  assert.equal(said({ x: 90, y: 36 }, { x: 60, y: 10 }), "table is booked Please call");
  assert.equal(said({ x: 60, y: 10 }, { x: 130, y: 10 }), "table is", "along one line");
  assert.equal(said({ x: 60, y: 10 }, { x: 130, y: 21 }), "table is", "brushing the next line isn't taking it");
  assert.equal(said({ x: 400, y: 5 }, { x: 600, y: 30 }), "", "beside the words");
  assert.equal(said({ x: 0, y: 80 }, { x: 300, y: 150 }), "", "between paragraphs");
});

test("strips are as tall as each other, and cover each word with room to spare", () => {
  const picked = dragged(page, boxes, { x: 60, y: 10 }, { x: 90, y: 36 }, false);
  const s = strips(page, boxes, picked, false, 0.2);
  assert.equal(s.length, 2);
  assert.equal(s[0].h, s[1].h);
  for (const i of picked) assert.ok(s.some((r) => r.x < boxes[i].x && r.y < boxes[i].y && r.x + r.w > boxes[i].x + boxes[i].w && r.y + r.h > boxes[i].y + boxes[i].h));
});

test("a picture turned on its side", () => {
  const turned = boxes.map((b) => ({ x: 300 - b.y - b.h, y: b.x, w: b.h, h: b.w }));
  assert.equal(said({ x: 290, y: 60 }, { x: 264, y: 90 }, true, turned), "table is booked Please call");
  const s = strips(page, turned, [1, 2], true, 0.2);
  assert.ok(s.length === 1 && s[0].h > s[0].w);
});

test("strips turn with the picture", () => {
  const a = blur(fromRows([{ x: 50, y: 0, w: 100, h: 20 }, { x: 0, y: 30, w: 80, h: 20 }]));
  turnAnn("right", { w: 400, h: 300 }, a, () => ({ w: 0, h: 0 }));
  near(rowsOf(a).flatMap(flat), [280, 50, 20, 100, 250, 0, 20, 80]);
});

test("a polygon turns and is cut with the picture", () => {
  const d = emptyDoc();
  d.anns = [blur({ shape: "polygon", ...fromCorners([0, 0, 100, 0, 50, 100]) })];
  turnAnn("side", { w: 200, h: 200 }, d.anns[0], () => ({ w: 0, h: 0 }));
  near(d.anns[0].pts, [1, 0, 0, 0, 0.5, 1]);
  applyCut(d, { axis: "y", at: 40, size: 20, seam: "straight", gap: 0, depth: 0 });
  near(flat(d.anns[0]), [100, 0, 100, 80]);
});

for (const gap of [0, 10])
  test(`a hidden line that was cut out is still hidden when the cut is taken away (gap ${gap})`, () => {
    const rows = [{ x: 0, y: 0, w: 100, h: 20 }, { x: 0, y: 50, w: 100, h: 20 }, { x: 0, y: 100, w: 100, h: 20 }];
    for (const [at, size] of [[40, 40], [-10, 40], [90, 40]]) {
      const d = emptyDoc();
      d.anns = [blur(fromRows(rows))];
      applyCut(d, { axis: "y", at: Math.max(0, at), size, seam: "wave", gap, depth: 0 });
      removeCuts(d);
      for (const r of rows) assert.equal(covered(d.anns[0], r), 1, `line at ${r.y}, cut at ${at}`);
    }
  });

test("only what an area covers is hidden, or shown", () => {
  const say = (anns) => {
    const hidden = hider({ anns, patches: [], crop: null }, (a) => a);
    return page.words.filter((_, i) => !hidden(boxes[i])).map((w) => w.text).join(" ");
  };
  const over = fromRows([{ x: 48, y: -2, w: 200, h: 23 }, { x: -2, y: 25, w: 64, h: 22 }]);
  assert.equal(say([blur(over)]), "Your call by Friday Far away");
  const spot = (o) => ({ id: "s", type: "spotlight", dim: "#000000", dimOpacity: 0.6, blur: 6, shape: "rect", ...o });
  assert.equal(say([spot(over)]), "table is booked Please");
  assert.equal(say([spot(over), spot({ x: -5, y: 190, w: 200, h: 40 })]), "table is booked Please Far away", "two share a background");
  assert.equal(say([spot({ x: 0, y: 0, w: 200, h: 44, shape: "ellipse" })]).includes("Your"), false, "a corner of an oval's box isn't lit");
});

test("spotlights share the newest one's background", () => {
  const anns = [];
  const spot = (id, dimOpacity) => ({ id, type: "spotlight", x: 0, y: 0, w: 9, h: 9, shape: "rect", dim: "#000000", dimOpacity, blur: 0 });
  insertAnn(anns, spot("a", 0.6));
  insertAnn(anns, spot("b", 0.3));
  assert.deepEqual(anns.map((a) => a.dimOpacity), [0.3, 0.3]);
});
