// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Redaction must not leak. Run with `npm test`.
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
const { growPage, insertAnn, raiseBlur, redactionsOn, upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { palette, scramble } = await import("../src/lib/editor/noise.ts");

const BLOCK = 4;
/** An image of whole blocks, each "#" black and anything else white. */
function image(rows: string[]): Pixels {
  const [width, height] = [rows[0].length * BLOCK, rows.length * BLOCK];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = rows[(y / BLOCK) | 0][(x / BLOCK) | 0] === "#" ? 0 : 255;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  return { data, width, height };
}

const blur = (id: string, x: number, y: number, w: number, h: number): BlurAnn => ({ id, type: "blur", x, y, w, h, mode: "noise", color: "#000000", intensity: 5 });
const piece = (id: string, x: number, y: number, src = { x: 0, y: 0, w: 50, h: 50 }): PieceAnn => ({ id, type: "piece", x, y, w: 50, h: 50, src, opacity: 1, shadow: false });
const arrow = { id: "arrow", type: "line" } as Ann;
const order = (a: Ann[]) => a.map((x) => x.id).join(" ");

test("scramble doesn't depend on where the dark parts are", () => {
  const a = scramble(image(["##......", "##......"]), BLOCK, "id");
  const b = scramble(image([".#.#.#..", "......#."]), BLOCK, "id");
  assert.deepEqual(a, b);
});

test("scramble is opaque, in the area's colours, and holds still", () => {
  const src = image(["#..#..#.", ".#...#.."]);
  const out = scramble(src, BLOCK, "id");
  for (let i = 0; i < out.length; i += 4) {
    assert.equal(out[i + 3], 255);
    assert.ok(out[i] <= 12 || out[i] >= 243, `unexpected shade ${out[i]}`);
  }
  assert.deepEqual(out, scramble(src, BLOCK, "id"));
  assert.notDeepEqual(out, scramble(src, BLOCK, "other"));
});

test("only a rough palette is kept", () => {
  const p = palette(image(["#.......", "........"]), BLOCK);
  assert.ok(p.length <= 10);
  assert.deepEqual(new Set(p.map(String)), new Set(["0,0,0", "255,255,255"]));
});

test("a blur goes over a moved piece it covers, and under other annotations", () => {
  const over = [piece("piece", 200, 200), arrow];
  insertAnn(over, blur("blur", 210, 210, 20, 20));
  assert.equal(order(over), "piece blur arrow");
  const apart = [piece("piece", 200, 200), arrow];
  insertAnn(apart, blur("blur", 0, 0, 20, 20));
  assert.equal(order(apart), "blur piece arrow");
});

test("dragging a blur onto a piece lifts it over the piece", () => {
  const anns = [blur("blur", 0, 0, 20, 20), piece("piece", 200, 200), arrow];
  raiseBlur(anns, "blur");
  assert.equal(order(anns), "blur piece arrow");
  Object.assign(anns[0], { x: 210, y: 210 });
  raiseBlur(anns, "blur");
  assert.equal(order(anns), "piece blur arrow");
});

test("a lifted piece takes its redactions along, in old projects too", () => {
  const hide = blur("blur", 10, 10, 20, 20);
  assert.deepEqual(redactionsOn([hide, blur("far", 90, 90, 5, 5)], { x: 0, y: 0, w: 50, h: 50 }), [hide]);
  const old = upgradeDoc({ anns: [hide, piece("piece", 200, 200)] });
  assert.deepEqual((old.anns[1] as PieceAnn).redact, [hide]);
});

test("a blur goes over a pasted image it covers", () => {
  const pic = { ...piece("pic", 100, 0), type: "picture", picture: "p1", iw: 50, ih: 50 } as unknown as Ann;
  const anns: Ann[] = [pic, arrow];
  insertAnn(anns, blur("over", 110, 10, 20, 20));
  insertAnn(anns, blur("away", 400, 10, 20, 20));
  assert.equal(order(anns), "away pic over arrow");
  Object.assign(anns[0], { x: 110 });
  raiseBlur(anns, "away");
  assert.equal(order(anns), "pic away over arrow");
});

test("the page grows only on sides something goes past, and an old crop keeps what it cut", () => {
  const sheet = { x: 0, y: 0, w: 100, h: 80 };
  const at = (x: number, y: number, w: number, h: number) => ({ core: { x, y, w, h }, full: { x: x - 5, y: y - 5, w: w + 10, h: h + 10 } });
  assert.deepEqual(growPage(sheet, []), sheet);
  assert.deepEqual(growPage(sheet, [at(0, 0, 100, 80)]), sheet); // touching isn't past
  assert.deepEqual(growPage(sheet, [at(60, 10, 70, 20)]), { x: 0, y: 0, w: 135, h: 80 });
  assert.deepEqual(growPage(sheet, [at(-20, -10, 30, 30), at(10, 70, 20, 40)]), { x: -25, y: -15, w: 125, h: 130 });
  assert.deepEqual(upgradeDoc({ anns: [arrow], crop: sheet }).cropped, ["arrow"]);
  assert.deepEqual(upgradeDoc({ anns: [arrow] }).cropped, []);
});
