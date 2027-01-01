// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Tolerance Stack mode. Run with `npm test`.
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
const { colorName, freeName, styleName } = await import("../src/lib/editor/styleNames.ts");
const { attached, closeUp, colorOf, COLORS, GAP, isStackLook, joined, levels, marked, markStack, CLASSIC, PALETTES, paletteIn, partner, repaint, signed, signOf, square, stacked } = await import("../src/lib/editor/stack.ts");

const { defaultStyles, QUICK } = await import("../src/lib/editor/styles.ts");

const up = { x1: 0, y1: 100, x2: 0, y2: 0 };
const down = { x1: 0, y1: 0, x2: 0, y2: 100 };
const left = { x1: 100, y1: 0, x2: 0, y2: 0 };
const right = { x1: 0, y1: 0, x2: 100, y2: 0 };
const arrow = (id, ends) => ({ id, type: "line", label: "rounded", text: "", color: "#0A84FF", cx: null, cy: null, ...ends });
/** Draws them one after another. */
const draw = (...ends) => ends.reduce((anns, e, i) => [...anns, stacked(arrow(`a${i}`, e), anns)], []);

test("a look with that name, or one like it, finds the tool", () => {
  const is = (name) => isStackLook({ name, look: {} });
  for (const name of ["Tolerance Stack", "  tolerance  stack ", "tol stack", "Tol. Stack", "TOLSTACK", "tol-stack", "Tolerance Stack-up", "tolerances stackup", "My tol stack 2"]) assert.ok(is(name), name);
  for (const name of ["Stack", "Tolerance", "Tall stack", "Atoll stack", "Toll stack", "My arrow"]) assert.ok(!is(name), name);
});

test("up and right are plus, down and left are minus", () => {
  assert.deepEqual([up, right, down, left].map(signOf), ["+", "+", "−", "−"]);
});

test("arrows go straight up, down or across", () => {
  assert.deepEqual(square({ x: 10, y: 10 }, { x: 90, y: 40 }), { x: 90, y: 10 });
  assert.deepEqual(square({ x: 10, y: 10 }, { x: 20, y: -50 }), { x: 10, y: -50 });
});

test("each is the next letter in another color", () => {
  const all = draw(up, down, left, right);
  assert.deepEqual(all.map((a) => a.text), ["+A", "−B", "−C", "+D"]);
  assert.equal(new Set(all.map((a) => a.color)).size, 4);
  assert.equal(all[0].color, "#E8323C", "every stack starts with it");
});

test("letters go past Z, and the colors go round without two the same in a row", () => {
  const all = draw(...Array(28).fill(up));
  assert.deepEqual([all[25].text, all[26].text, all[27].text], ["+Z", "+AA", "+AB"]);
  assert.ok(all.every((a, i) => !i || a.color !== all[i - 1].color));
});

const seen = (all) => all.map((a) => [a.text, a.color]);

test("deleting one moves the letters and their colors along", () => {
  const all = draw(up, down, left, right);
  const preset = draw(up, left, right);
  all.splice(1, 1);
  assert.ok(markStack(all));
  assert.deepEqual(seen(all), seen(preset));
  assert.deepEqual(all.map((a) => a.text), ["+A", "−B", "+C"]);
  assert.ok(!markStack(all), "nothing left to change");
  assert.deepEqual(seen([stacked(arrow("n", up), all)]), seen(draw(up, up, up, up).slice(3)));
});

test("a color you gave one stays until its letter changes", () => {
  const all = draw(up, up, up);
  all[2].color = "#123456";
  assert.ok(!markStack(all));
  assert.equal(all[2].color, "#123456");
  all.splice(0, 1);
  markStack(all);
  assert.deepEqual(seen(all), seen(draw(up, up)));
});

test("a copy goes last, and bringing one to the front changes no letters", () => {
  const all = draw(up, up, up);
  all.push({ ...all[0], id: "copy" });
  markStack(all);
  assert.deepEqual(seen(all), seen(draw(up, up, up, up)));
  all.push(all.shift());
  assert.ok(!markStack(all));
  assert.equal(all.at(-1).text, "+A");
});

test("the tool starts at the first color, which no arrow look has", () => {
  assert.equal(defaultStyles().stack.color, COLORS[0]);
  assert.ok(QUICK.arrow.every((q) => q.style.color !== COLORS[0]), "no two arrow looks share a color");
  assert.equal(stacked({ ...arrow("a", up), color: "#FF6FD8" }, []).color, COLORS[0]);
});

test("turning one changes its sign", () => {
  const [a] = draw(up);
  assert.equal(signed(a.text, down), "−A");
  Object.assign(a, down);
  markStack([a]);
  assert.equal(a.text, "−A");
});

test("a size typed after the letter stays, and so do words of your own", () => {
  assert.equal(marked("+A 12.5 ±0.1", down, 2), "−B 12.5 ±0.1");
  assert.equal(marked("-A", up, 3), "+C");
  assert.equal(marked("Gap", up, 3), "Gap");
  assert.equal(marked("", up, 3), "+C");
});

test("ordinary arrows are left alone", () => {
  const plain = { ...arrow("p", up), text: "+Q" };
  markStack([plain]);
  assert.equal(plain.text, "+Q");
  assert.equal(draw(up).length && stacked(arrow("n", up), [plain]).text, "+A");
});

test("the next arrow has the size the tool has now, and the ones before keep theirs", () => {
  const all = draw(up, down).map((a) => ({ ...a, width: 5, size: 15 }));
  const next = stacked({ ...arrow("n", up), width: 9, size: 24 }, all);
  assert.deepEqual([next.width, next.size, next.text], [9, 24, "+C"]);
  markStack([...all, next]);
  assert.deepEqual(all.map((a) => [a.width, a.size]), [[5, 15], [5, 15]]);
});

// ---- The gap -----------------------------------------------------------------------------------------

const { cellsOf, gapOf, gapText, holdGap, sized, sizeIn, sum, termsOf, toleranced } = await import("../src/lib/editor/stackGap.ts");
const { stackBook, stackRows } = await import("../src/lib/editor/stackSheet.ts");
const MATH = { math: true, says: "result", way: "worst" };
const T = (plus, letter, text) => ({ plus, letter, text: `${plus ? "+" : "−"}${letter}${text ? " " + text : ""}` });
/** A housing 300 wide, and two parts that leave 70. */
const box = () => draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 }).map((a) => ({ ...a, width: 5, size: 15, headSize: 1 }));
const gapIn = (anns) => anns.find((a) => a.gap);
const kept = () => ((anns) => [...anns, gapOf(anns, "gap", MATH)])(box());

test("a size is read only when it plainly is one", () => {
  const read = (t) => ((s) => s && [s.value, s.up, s.down])(sizeIn(t));
  assert.deepEqual(read("+A 12.5 ±0.1"), [12.5, 0.1, 0.1]);
  assert.deepEqual(read("−B 12.5 +/-0.1 mm"), [12.5, 0.1, 0.1]);
  assert.deepEqual(read("+A .500 +.002/-.001"), [0.5, 0.002, 0.001]);
  assert.deepEqual(read("+A 12,5 ±0,1"), [12.5, 0.1, 0.1]);
  assert.deepEqual(read("+A 7"), [7, 0, 0]);
  for (const t of ["+A", "+A lid", "+A 1,250", "+A 12 mm ±0.1 in", "+A 12.5 ±", "+A 1/2", undefined]) assert.equal(read(t), null, t);
});

test("the gap says how it's worked out until every size is there", () => {
  assert.equal(gapText([T(true, "A"), T(false, "B"), T(false, "C")], MATH), "Gap = A − B − C");
  assert.equal(gapText([T(true, "A", "30"), T(false, "B")], MATH), "Gap = A − B");
  assert.equal(gapText([T(false, "A"), T(true, "B")], MATH), "Gap = B − A");
});

test("with sizes it's the result, tolerances added up", () => {
  assert.equal(gapText([T(true, "A", "30 ±0.1"), T(false, "B", "17.5 ±0.1"), T(false, "C", "12 ±0.1")], MATH), "Gap 0.5 ±0.3");
  assert.equal(gapText([T(true, "A", "30 +0.2/-0.1"), T(false, "B", "29.5 +0/-0.3")], MATH), "Gap 0.5 +0.5/−0.1");
  assert.equal(gapText([T(true, "A", "10 ±0.1"), T(false, "B", "10.2 ±0.1")], MATH), "Gap −0.2 ±0.2", "it doesn't fit");
  assert.equal(gapText([T(true, "A", "30 ±0.1"), T(false, "B", "29")], MATH), "Gap 1.0", "not every one has a tolerance");
  assert.equal(gapText([T(true, "A", "30 mm ±0.1"), T(false, "B", "1 in ±0.1")], MATH), "Gap = A − B", "units don't mix");
  assert.equal(gapText([T(true, "A", "0.3 ±0.1"), T(false, "B", "0.1 ±0.2")], MATH), "Gap 0.2 ±0.3", "no crumbs");
});

test("it runs from the first start to the last tip, level with the last", () => {
  const g = gapOf(box(), "g", MATH);
  assert.deepEqual([g.x1, g.y1, g.x2, g.y2, g.text, g.stack], [40, 200, 110, 200, "Gap = A − B − C", undefined]);
  assert.deepEqual([g.color, g.edge], [GAP.color, GAP.edge], "it stands out");
  assert.ok(!COLORS.includes(GAP.color) && g.width > box().at(-1).width);
  assert.equal(gapOf(box().slice(0, 1), "g"), null);
  const closed = draw(right, left);
  assert.equal(gapOf(closed.map((a) => ({ ...a, width: 5 })), "g"), null, "nothing's left");
});

test("walked from the other side the signs turn around, and the gap is still what's left", () => {
  const all = draw({ x1: 110, y1: 200, x2: 340, y2: 200 }, { x1: 340, y1: 30, x2: 40, y2: 30 }).map((a) => ({ ...a, width: 5, size: 15 }));
  assert.equal(gapOf(all, "g", MATH).text, "Gap = B − A");
});

test("upright too, and arrows across it don't count", () => {
  const all = draw({ x1: 0, y1: 300, x2: 0, y2: 0 }, { x1: 0, y1: 0, x2: 50, y2: 0 }, { x1: 50, y1: 0, x2: 50, y2: 200 }).map((a) => ({ ...a, width: 5, size: 15 }));
  const g = gapOf(all, "g", MATH);
  assert.deepEqual([g.x1, g.y1, g.x2, g.y2, g.text], [50, 300, 50, 200, "Gap = A − C"]);
});

test("it steps aside when an arrow is in its way", () => {
  const all = draw({ x1: 0, y1: 50, x2: 100, y2: 50 }, { x1: 100, y1: 50, x2: 200, y2: 50 }).map((a) => ({ ...a, width: 5, size: 15 }));
  assert.ok(gapOf(all, "g", MATH).y1 >= 80);
});

test("kept, it follows the arrows and takes no letter", () => {
  const all = kept();
  assert.ok(!holdGap(all), "nothing to do");
  assert.equal(gapOf(all, "again", MATH), null, "only one");
  Object.assign(all[2], { x2: 90, y1: 220, y2: 220 });
  assert.ok(holdGap(all));
  assert.deepEqual([gapIn(all).x2, gapIn(all).y1], [90, 220]);
  assert.ok(!markStack(all));
  all.splice(1, 1);
  markStack(all);
  holdGap(all);
  assert.equal(gapIn(all).text, "Gap = A − B");
  all.splice(1, 1);
  holdGap(all);
  assert.equal(gapIn(all), undefined, "nothing to measure");
});

test("moved by hand it only goes nearer or further, and all together it goes along", () => {
  const all = kept();
  const by = (a, dx, dy) => Object.assign(a, { x1: a.x1 + dx, x2: a.x2 + dx, y1: a.y1 + dy, y2: a.y2 + dy });
  by(gapIn(all), 30, 40);
  holdGap(all);
  assert.deepEqual([gapIn(all).x1, gapIn(all).x2, gapIn(all).y1], [40, 110, 240]);
  all.forEach((a) => by(a, 10, 100));
  holdGap(all);
  assert.deepEqual([gapIn(all).x1, gapIn(all).y1], [50, 340]);
  by(all[2], 0, 10);
  holdGap(all);
  assert.equal(gapIn(all).y1, 350, "still as far off");
});

test("its own words stay, and a copy is a plain line", () => {
  const all = kept();
  gapIn(all).text = "Clearance";
  all.push({ ...structuredClone(gapIn(all)), id: "copy" });
  assert.ok(holdGap(all));
  assert.equal(gapIn(all).text, "Clearance");
  assert.equal(all.filter((a) => a.gap).length, 1);
});

const three = [T(true, "A", "30 ±0.1"), T(false, "B", "17.5 ±0.1"), T(false, "C", "12 ±0.1")];

test("the label can be only the formula, or the tolerances by RSS", () => {
  assert.equal(gapText(three, { math: true, says: "formula", way: "worst" }), "Gap = A − B − C");
  assert.equal(gapText(three, { math: false, says: "result", way: "worst" }), "Gap", "without the math there's no result");
  assert.equal(gapText(three), "Gap", "which is how it starts");
  assert.equal(gapText(three, { math: true, says: "off", way: "worst" }), "Gap");
  assert.equal(gapText(three, { math: true, says: "result", way: "rss" }), "Gap 0.5 ±0.17 RSS");
  assert.equal(gapText([T(true, "A", "3 mm ±0.3"), T(false, "B", "1 mm ±0.4")], { math: true, says: "result", way: "rss" }), "Gap 2.0 ±0.5 mm RSS");
  assert.equal(gapText([T(true, "A", "3 mm ±0.3"), T(false, "B", "1 mm ±0.4")], { math: true, says: "result", way: "rss2" }), "Gap 2.0 mm, RSS² 0.25 mm²");
});

test("the readout has the smallest and largest, and says what's missing", () => {
  const { value, band, min, max } = sum(three);
  assert.deepEqual([value, band, min, max], ["0.5", "±0.3", "0.2", "0.8"]);
  const squared = sum(three, "rss2");
  assert.deepEqual([squared.square, squared.min, squared.max], ["0.03", "0.33", "0.67"]);
  assert.equal(sum([T(true, "A", "10 ±0.2"), T(false, "B", "9.9 ±0.1")]).min, "−0.2", "it can be under nothing");
  assert.deepEqual(sum([T(true, "A", "30"), T(false, "B")]).lacks, ["B"]);
  assert.deepEqual(sum([T(true, "A", "30"), T(false, "B", "2 ±1")]).loose, ["A"]);
});

test("a kept gap keeps how it's worked out", () => {
  const all = kept();
  all[0].text = "+A 30 ±0.1"; all[1].text = "−B 17.5 ±0.1"; all[2].text = "−C 12 ±0.1";
  gapIn(all).gap.way = "rss";
  holdGap(all);
  assert.equal(gapIn(all).text, "Gap 0.5 ±0.17 RSS");
});

test("without colors in order, arrows keep their own", () => {
  const all = [up, down, up].reduce((anns, e, i) => [...anns, stacked(arrow(`a${i}`, e), anns, false)], []);
  assert.ok(all.every((a) => a.color === "#0A84FF"));
  all.splice(0, 1);
  markStack(all, false);
  assert.deepEqual(all.map((a) => [a.text, a.color]), [["−A", "#0A84FF"], ["+B", "#0A84FF"]]);
});

test("an arrow across the others doesn't move the gap", () => {
  const all = kept();
  all.push({ ...stacked(arrow("x", { x1: 300, y1: 250, x2: 300, y2: 330 }), all), width: 5, size: 15 });
  assert.ok(!holdGap(all));
  assert.deepEqual([gapIn(all).x2, gapIn(all).y1, gapIn(all).text], [110, 200, "Gap = A − B − C"]);
});

test("the table has a label's size, and writes it back", () => {
  assert.deepEqual(cellsOf("+A 12.5 ±0.1"), { nominal: "12.5", up: "0.1", down: "0.1", words: "" });
  assert.deepEqual(cellsOf("−B .500 +.002/-.001 in"), { nominal: ".500 in", up: ".002", down: ".001", words: "" });
  assert.deepEqual(cellsOf("+A Shaft"), { nominal: "", up: "", down: "", words: "Shaft" });
  const row = (nominal, up = "", down = up) => sized({ nominal, up, down });
  assert.equal(row("12.5", "0.1"), "12.5 ±0.1");
  assert.equal(row("12.5", "0.1", "0.10"), "12.5 ±0.1");
  assert.equal(row("12.5 mm", "0.2", "0.1"), "12.5 mm +0.2/−0.1");
  assert.equal(row("12.5", "0.2", "0"), "12.5 +0.2/−0", "one side only");
  assert.equal(row("12.5"), "12.5");
  assert.equal(row("12.5 ±0.2"), "12.5 ±0.2", "all typed in one cell");
  assert.equal(row("", "0.1"), "", "it waits for its nominal");
  for (const [n, t] of [["abc", ""], ["12.5", "x"], ["-3", ""]]) assert.equal(row(n, t), null);
  for (const text of ["12.5 ±0.1", ".500 in +.002/−.001", '3" ±0.1']) assert.deepEqual(sizeIn(sized(cellsOf(text))), sizeIn(text));
});

test("a tolerance is the same both ways until one side is changed", () => {
  const none = { up: "", down: "" };
  const same = { up: "0.1", down: "0.1" };
  assert.deepEqual(toleranced(none, "up", "0.1"), same);
  assert.deepEqual(toleranced(none, "down", "-0.1"), same);
  assert.deepEqual(toleranced(same, "up", "+0.2"), { up: "0.2", down: "0.1" });
  assert.deepEqual(toleranced(same, "down", "0"), { up: "0.1", down: "0" });
  assert.deepEqual(toleranced({ up: "0.2", down: "0.1" }, "down", ""), none, "emptied, there's none");
  assert.deepEqual(toleranced(same, "up", "±0.3"), { up: "0.3", down: "0.3" });
  assert.deepEqual(toleranced(none, "up", "+0.2/-0.1"), { up: "0.2", down: "0.1" });
});

test("the spreadsheet has each arrow, and the same answers as the app", () => {
  const all = box();
  Object.assign(all[0], { text: "+A 30 ±0.1", note: "Housing <&>" });
  all[1].text = "−B 12.5 ±0.1";
  all[2].text = "−C 17 +0.2/−0.15";
  const { rows } = stackRows(all);
  assert.deepEqual(rows[3], [{ say: "+A" }, { say: "Housing <&>" }, { n: 1 }, { n: 30 }, { n: 0.1 }, { n: 0.1 }, null, ...rows[3].slice(7)]);
  assert.deepEqual(rows.slice(3, 6).map((r) => r.slice(7).map((c) => c.v)), [[30, 0.1, 0.1], [-12.5, 0.1, 0.1], [-17, 0.15, 0.2]], "taken away: its − makes the gap larger");
  assert.deepEqual(rows[5].slice(2, 6), [{ n: -1 }, { n: 17 }, { n: 0.2 }, { n: 0.15 }]);
  const answers = (name) => rows.find((r) => r[0]?.say === name).slice(2, 7).map((c) => c && Number(c.v.toFixed(4)));
  assert.deepEqual(answers("Worst case"), [0.1, 0.5, 0.35, 0.4, 0.85]);
  assert.deepEqual(answers("RSS²"), [null, null, 0.0425, 0.06, null]);
  const { min, max } = sum(termsOf(all));
  assert.deepEqual([min, max], ["0.1", "0.85"]);

  const xml = Object.fromEntries(stackBook(all, 1800, 1120))["xl/worksheets/sheet1.xml"];
  assert.ok(!/SUMPRODUCT|\([A-J]\d+:[A-J]\d+[<>=*^+]/.test(xml), "Numbers can't do math on a column inside a formula");
  assert.ok(xml.includes("Housing &lt;&amp;&gt;"));
  all[2].text = "−C";
  assert.equal(stackRows(all).rows.find((r) => r[0]?.say === "RSS")[3].v, null, "no answer without every size");
  all[2].text = "−C 1 in";
  all[1].text = "−B 1 mm";
  assert.ok(!stackRows(all).rows.some((r) => r[0]?.say === "RSS"), "units don't mix");
  assert.equal(stackBook([], 1, 1), null);
});

test("the next arrow lines up with the last tip", () => {
  const tip = { x: 100, y: 50 };
  assert.deepEqual(joined({ x: 130, y: 200 }, tip, true), { x: 100, y: 200 }, "level: straight below it");
  assert.deepEqual(joined({ x: 130, y: 70 }, tip, false), { x: 130, y: 50 }, "upright: straight across from it");
  assert.deepEqual(joined(tip, tip, true), tip);
});

test("the first arrow sets the way for the rest", () => {
  const all = box();
  assert.equal(levels([]), null);
  assert.equal(levels(all), true);
  assert.equal(levels(draw({ x1: 0, y1: 0, x2: 2, y2: 90 })), false);
  assert.equal(levels([all[0]], all[0].id), null, "on its own it can go either way");
  assert.equal(levels(all, all[0].id), true, "with others it can't");
  assert.deepEqual(square({ x: 10, y: 10 }, { x: 20, y: -50 }, true), { x: 20, y: 10 });
  assert.deepEqual(square({ x: 10, y: 10 }, { x: 90, y: 40 }, false), { x: 10, y: 40 });
});

test("attached arrows follow a move", () => {
  const all = box(); // A along the top, B under its tip, C touching B
  const move = (i, dx, dy) => {
    const a = all[i];
    const rest = attached(all, new Map([[a.id, { x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy }]]));
    return all.map((b) => ((e) => e && [e.x1, e.y1, e.x2, e.y2])(rest.get(b.id)));
  };
  assert.deepEqual(move(0, 10, 0), [undefined, [350, 200, 210, 200], undefined], "B is stretched to A's tip");
  assert.deepEqual(move(0, 0, 50), [undefined, undefined, undefined], "still straight above it");
  assert.deepEqual(move(1, 10, 5), [[40, 30, 350, 30], undefined, [220, 205, 110, 205]], "both sides of it");
  assert.deepEqual(move(2, 0, 9), [undefined, [340, 209, 210, 209], undefined], "touching ones go along");
  all[1].locked = true;
  assert.deepEqual(move(0, 10, 0), [undefined, undefined, undefined]);
  // A corner: the upright one goes sideways whole, and the one after it is stretched.
  const turn = draw({ x1: 0, y1: 0, x2: 100, y2: 0 }, { x1: 100, y1: 0, x2: 100, y2: 80 }, { x1: 100, y1: 80, x2: 30, y2: 80 });
  const by = attached(turn, new Map([[turn[0].id, { x1: 0, y1: 5, x2: 120, y2: 5 }]]));
  assert.deepEqual([...by.values()], [{ x1: 120, y1: 5, x2: 120, y2: 80 }, { x1: 120, y1: 80, x2: 30, y2: 80 }]);
  assert.equal(attached(turn, new Map(turn.map((a) => [a.id, a]))).size, 0, "all of them moved");
});

const { beside, dashAll, holdJoints, jointAt, placeAt, placeOf, setPlace } = await import("../src/lib/editor/stackOrder.ts");
const { join, joins, leave } = await import("../src/lib/editor/stackJoin.ts");
const look = defaultStyles().stack;

test("an arrow that's there can be the next one, in line with the last tip", () => {
  const all = draw({ x1: 0, y1: 0, x2: 300, y2: 0 });
  const a = arrow("n", { x1: 280, y1: 80, x2: 100, y2: 90 });
  Object.assign(a, { text: "12.5 ±0.1", label: "words", cx: 5, cy: 5 });
  assert.ok(joins(a, all));
  join(a, all, look);
  assert.deepEqual([a.x1, a.y1, a.x2, a.y2, a.cx, a.text, a.stack, a.color, a.label], [300, 80, 100, 80, null, "−B 12.5 ±0.1", 2, COLORS[1], "rounded"]);
  assert.ok(!joins(a, [...all, a]), "once is enough");
});

test("one that lining up would turn around is moved, with its length", () => {
  const all = draw({ x1: 0, y1: 0, x2: 300, y2: 0 });
  const a = { ...arrow("n", { x1: 100, y1: 50, x2: 200, y2: 50 }), text: "Spacer" };
  join(a, all, look);
  assert.deepEqual([a.x1, a.x2, a.text, a.note], [300, 400, "+B", "Spacer"]);
});

test("one with its head at the start goes the way it points, and one across the stack can't join", () => {
  const a = { ...arrow("n", right), start: "arrow", end: "none" };
  join(a, [], look);
  assert.deepEqual([a.x1, a.x2, a.text, a.end], [100, 0, "−A", "arrow"]);
  assert.ok(!joins(arrow("m", up), [a]));
  assert.ok(!joins({ ...arrow("m", left), locked: true }, [a]));
});

test("taken out, it keeps its size, and the rest move up", () => {
  const all = draw(right, left, right);
  all[0].text = "+A 30";
  leave(all[0]);
  leave(all[1]);
  markStack(all);
  assert.deepEqual(all.map((a) => [a.text, a.label, a.stack]), [["30", "rounded", undefined], ["", "none", undefined], ["+A", "rounded", 1]]);
});

test("the second arrow of the entrance never looks like the first", () => {
  assert.equal(partner("#FF6FD8"), colorOf(2));
  assert.equal(partner("#2f7bff"), colorOf(1));
  assert.equal(partner("#0A84FF"), colorOf(1));
  assert.equal(partner("#30D158"), colorOf(2));
});

test("with one gone, the ones after it close up", () => {
  const at = (all, ...gone) => [...closeUp(all, new Set(gone.map((i) => all[i].id)))].map(([id, m]) => [all.findIndex((a) => a.id === id), m.dx, m.dy]);
  const four = () => draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 }, { x1: 110, y1: 200, x2: 80, y2: 200 });
  assert.deepEqual(at(four(), 1), [[2, 130, 0], [3, 130, 0]], "C starts under A's tip, and D goes along");
  assert.deepEqual(at(four(), 1, 2), [[3, 230, 0]]);
  assert.deepEqual(at(four(), 0), [], "without the first, the rest are chained already");
  assert.deepEqual(at(four(), 3), []);
  const apart = four();
  apart[2].x1 = 190;
  assert.deepEqual(at(apart, 1), [], "one that was moved away stays");
  const locked = four();
  locked[2].locked = true;
  assert.deepEqual(at(locked, 1), []);
  const upright = draw({ x1: 0, y1: 100, x2: 0, y2: 0 }, { x1: 20, y1: 0, x2: 20, y2: 40 }, { x1: 20, y1: 40, x2: 20, y2: 70 });
  assert.deepEqual(at(upright, 1), [[2, 0, -40]]);
});

test("one put at another place lines the others up around it", () => {
  const four = () => draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 }, { x1: 110, y1: 200, x2: 80, y2: 200 });
  const put = (all, i, to) => {
    const ids = all.map((a) => a.id);
    setPlace(all, ids[i], to);
    markStack(all);
    return ids.map((id) => all.find((a) => a.id === id)).map((a) => [a.text, a.x1, a.x2]);
  };
  const a = ["+A", 40, 340];
  assert.deepEqual(put(four(), 2, 1), [a, ["−C", 240, 110], ["−B", 340, 240], ["−D", 110, 80]], "C goes between A and B");
  assert.deepEqual(put(four(), 1, 3), [a, ["−D", 210, 80], ["−B", 340, 240], ["−C", 240, 210]]);
  assert.deepEqual(put(four(), 2, 0), [["+B", 40, 340], ["−C", 340, 210], ["−A", 140, 40], ["−D", 210, 180]], "the longer of the two firsts stays");
  const back = four();
  const was = JSON.stringify(back);
  for (const [i, to] of [[2, 0], [2, 2], [0, 1], [0, 0], [3, 0], [3, 3]]) put(back, i, to);
  assert.equal(JSON.stringify(back), was, "and back again");
  const locked = four();
  locked[2].locked = true;
  assert.deepEqual(put(locked, 3, 2)[2], ["−D", 210, 110], "a locked one stays");
  const colored = four();
  put(colored, 2, 1);
  assert.deepEqual(colored.map((x) => x.color), [1, 3, 2, 4].map(colorOf), "colors go by place");
  const upright = draw({ x1: 0, y1: 100, x2: 0, y2: 0 }, { x1: 20, y1: 0, x2: 20, y2: 40 }, { x1: 20, y1: 40, x2: 20, y2: 70 });
  setPlace(upright, upright[2].id, 1);
  assert.deepEqual(upright.map((x) => [x.y1, x.y2]), [[100, 0], [30, 70], [0, 30]]);
});

test("dropped at a joint, it goes there", () => {
  const all = draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 }, { x1: 110, y1: 200, x2: 80, y2: 200 });
  const at = (i, x, y) => placeAt(i, jointAt(all, { x, y }));
  assert.equal(jointAt(all, { x: 345, y: 100 }).off, 5, "anywhere between a tip and the next start");
  assert.equal(at(2, 330, 120), 1, "C between A and B");
  assert.deepEqual([at(2, 200, 205), at(2, 120, 190)], [2, 2], "at its own ends it stays");
  assert.deepEqual([at(2, 70, 200), at(2, 30, 40), at(0, 345, 100)], [3, 0, 0]);
  assert.deepEqual([115, 25, 230].map((y) => beside(all, { x: 0, y })), [0, 5, 30]);
  assert.equal(jointAt([], { x: 0, y: 0 }), null);
  assert.deepEqual(placeOf(all, all[3].id), { at: 3, of: 4 });
  assert.equal(placeOf(all, "none"), null);
});

test("dashed lines at every joint, with one hidden", () => {
  const all = draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 });
  all.push(arrow("other", up));
  const on = () => (holdJoints(all), all.map((a) => a.joint));
  dashAll(all, true);
  assert.deepEqual(on(), [null, { x: 340, y: 30 }, { x: 210, y: 200 }, undefined], "not on what isn't in the stack");
  all[1].joint = undefined;
  assert.deepEqual(on(), [null, undefined, { x: 210, y: 200 }, undefined], "the hidden one stays hidden");
  dashAll(all, false);
  assert.deepEqual(on(), [undefined, undefined, undefined, undefined]);
});

test("a joint's dashed line keeps to the tip before it", () => {
  const all = draw({ x1: 40, y1: 30, x2: 340, y2: 30 }, { x1: 340, y1: 200, x2: 210, y2: 200 }, { x1: 210, y1: 200, x2: 110, y2: 200 });
  all[1].joint = null;
  assert.equal(holdJoints(all), true);
  assert.deepEqual(all[1].joint, { x: 340, y: 30 });
  assert.equal(holdJoints(all), false, "nothing to change");
  setPlace(all, all[1].id, 0);
  holdJoints(all);
  assert.equal(all[1].joint, null, "none before the first, but it's kept");
  assert.equal(all[2].joint, undefined);
  delete all[1].stack;
  holdJoints(all);
  assert.equal(all[1].joint, undefined, "gone once it's out of the stack");
});

const { tight } = await import("../src/lib/editor/tight.ts");

test("too short for its ends, only a stack's arrow or gap comes from outside", () => {
  const line = { x1: 100, y1: 50, x2: 108, y2: 50, cx: null, cy: null, width: 5, size: 15, headSize: 1, start: "arrow", end: "arrow" };
  assert.equal(tight(line), null, "a normal arrow stays as it is");
  const g = tight({ ...line, gap: {} });
  assert.deepEqual(g.ends.map((e) => [e.at.x, e.at.y]), [[100, 50], [108, 50]]);
  assert.ok(g.ends[0].tail.x < 100 && g.ends[1].tail.x > 108, "pointing in");
  const s = tight({ ...line, stack: 1 });
  assert.ok(s.lifted && s.ends[0].at.y < 50, "beside the ones in line with it");
  assert.equal(tight({ ...line, x2: 200, gap: {} }), null, "back inside with room");
  assert.equal(tight({ ...line, stack: 1, side: 0 }), null, "not while it's drawn");
});

test("a short vector still points the way it goes", () => {
  const ends = { cx: null, cy: null, width: 5, size: 15, headSize: 1, start: "bar", end: "arrow", stack: 1 };
  // Its arrowhead points from the end of its line to where it is.
  const way = (v) => {
    const [from, to] = tight({ ...ends, ...v }).ends;
    assert.deepEqual([from.kind, to.kind, to.tail], ["arrow", "bar", null]);
    return [Math.sign(from.at.x - from.tail.x), Math.sign(from.at.y - from.tail.y)];
  };
  assert.deepEqual(way({ x1: 108, y1: 50, x2: 100, y2: 50 }), [-1, 0], "− goes left");
  assert.deepEqual(way({ x1: 100, y1: 50, x2: 108, y2: 50 }), [1, 0], "+ goes right");
  assert.deepEqual(way({ x1: 50, y1: 100, x2: 50, y2: 108 }), [0, 1], "− goes down");
  assert.deepEqual(way({ x1: 50, y1: 108, x2: 50, y2: 100 }), [0, -1], "+ goes up");
});

test("a very small gap is still offered", () => {
  const all = box();
  Object.assign(all[2], { x2: 46 });
  const g = gapOf(all, "g", MATH);
  assert.deepEqual([g.x1, g.x2], [40, 46]);
  assert.ok(tight(g));
});

// ---- Palettes -------------------------------------------------------------------------------------

const palette = (id) => PALETTES.find((p) => p.id === id);
const drawIn = (p, n) => Array.from({ length: n }).reduce((anns, _, i) => [...anns, stacked(arrow(`a${i}`, up), anns, p)], []);

test("no two palettes have the same color for a letter, and none has the gap's", () => {
  const known = [...PALETTES, CLASSIC];
  for (let n = 0; n < 24; n++) {
    const all = known.map((p) => p.colors[n % p.colors.length]);
    assert.equal(new Set(all).size, known.length, `letter ${n + 1}`);
    assert.ok(!all.includes(GAP.color) && known.every((p) => !p.gap || !all.includes(p.gap)));
  }
  assert.ok(known.every((p) => p.colors.every((c) => /^#[0-9A-F]{6}$/.test(c)) && new Set(p.colors).size === p.colors.length));
});

test("there are two to pick from, and the first is the usual one", () => {
  assert.deepEqual(PALETTES.map((p) => p.name), ["Standard", "Prism"]);
  assert.deepEqual(draw(up, up).map((a) => a.color), COLORS.slice(0, 2));
});

test("a stack is drawn in its palette, and goes on in it", () => {
  const all = drawIn(palette("standard"), 9);
  assert.deepEqual(all.map((a) => a.color), [...COLORS, COLORS[0]]);
  assert.equal(paletteIn(all).id, "standard");
  all.splice(0, 1);
  markStack(all, paletteIn(all));
  assert.deepEqual(all.map((a) => a.color), COLORS);
  assert.ok(PALETTES.every((p) => drawIn(p, 2).every((a) => !("edge" in a))), "only the gap has an edge");
});

test("another palette is for every arrow but the ones you colored", () => {
  const all = drawIn(palette("standard"), 3);
  all[0].color = "#123456";
  all[1].edge = GAP.edge;
  assert.equal(paletteIn(all).id, "standard", "the next one still tells");
  repaint(all, palette("prism"));
  assert.deepEqual(all.map((a) => a.color), ["#123456", ...palette("prism").colors.slice(1, 3)]);
  assert.ok(all.every((a) => a.edge === undefined), "an edge goes");
  repaint(all, palette("standard"), true);
  assert.deepEqual(all.map((a) => a.color), COLORS.slice(0, 3));
  assert.equal(paletteIn([]), undefined);
  for (const a of all) a.color = "#123456";
  repaint(all, palette("prism"));
  assert.deepEqual(all.map((a) => a.color), palette("prism").colors.slice(0, 3), "with none left in a palette, they all change");
});

test("a stack from before 0.5.1 keeps its colors until you pick others", () => {
  const all = drawIn(CLASSIC, 2);
  all.push(gapOf(all, "g"));
  assert.equal(all.at(-1).color, "#FFD60A");
  assert.ok(!markStack(all, paletteIn(all)));
  const next = stacked(arrow("n", up), all, paletteIn(all));
  assert.deepEqual([next.color, next.edge], [CLASSIC.colors[2], undefined]);
  repaint(all, palette("standard"));
  assert.deepEqual(all.map((a) => [a.color, a.edge]), [[COLORS[0], undefined], [COLORS[1], undefined], [GAP.color, GAP.edge]]);
});

test("the gap is the yellow, but for one you colored", () => {
  const all = drawIn(palette("prism"), 2);
  all.push(gapOf(all, "g"));
  assert.deepEqual([all.at(-1).color, all.at(-1).edge], [GAP.color, GAP.edge]);
  all.at(-1).color = "#123456";
  repaint(all, palette("standard"));
  assert.equal(all.at(-1).color, "#123456");
  assert.equal(gapOf(draw(up, up), "g").color, GAP.color);
});
