// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Quick Styles saved by the user, as read back from their file. Run with `npm test`.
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
const { defaultStyles, hasStyle, isNewLook, pickLook, QUICK, quickOf, readSaved, seenLook, toSave, usualLook } = await import("../src/lib/editor/styles.ts");

test("a saved look keeps only the settings its tool has", () => {
  const look = pickLook("arrow", { color: "#FF0000", x: 5, id: "a", points: [1] }, { width: 9 });
  assert.deepEqual(look, { color: "#FF0000", width: 9 });
});

test("saved styles read back whole, with gaps filled from the defaults", () => {
  const full = { ...defaultStyles().text, color: "#123456" };
  assert.deepEqual(readSaved({ text: [{ ...full, name: "Mine" }] }), { text: [{ name: "Mine", look: full }] });
  assert.deepEqual(readSaved({ arrow: [{ color: "#00FF00" }] }), { arrow: [{ name: "Green arrow", look: { ...defaultStyles().arrow, color: "#00FF00" } }] });
});

test("anything that isn't a look for a real tool is left out", () => {
  assert.deepEqual(readSaved(null), {});
  assert.deepEqual(readSaved("x"), {});
  assert.deepEqual(readSaved({ select: [{}], constructor: [{}], nope: [{}], arrow: "x", text: [null, 3, []] }), {});
});

test("names and order survive the file, and styles from before names get one each", () => {
  const { arrow } = defaultStyles();
  const kept = readSaved({ arrow: [{ ...arrow, name: "Look here" }, arrow, { ...arrow, width: 9 }] });
  assert.deepEqual(kept.arrow?.map((o) => o.name), ["Look here", "Red arrow", "Red arrow 2"]);
  assert.deepEqual(readSaved(JSON.parse(JSON.stringify(toSave(kept)))), kept);
});

test("a style's plain name says its color and kind", () => {
  const s = defaultStyles();
  assert.equal(styleName("arrow", { ...s.arrow, dash: "dash" }), "Red dashed arrow");
  assert.equal(styleName("shape", { ...s.shape, shape: "ellipse", color: "#0A84FF", fill: "#0A84FF" }), "Blue filled oval");
  assert.equal(styleName("highlighter", s.highlighter), "Yellow highlight");
  assert.equal(styleName("blur", s.blur), "Scramble");
  assert.equal(styleName("spotlight", s.spotlight), "Spotlight");
  for (const t of Object.keys(s)) assert.match(styleName(t, s[t]), /^[A-Z][a-z ]+$/);
  assert.equal(freeName("Red arrow", ["Red arrow", "Red arrow 2"]), "Red arrow 3");
});

test("colors have everyday names", () => {
  const say = { "#FF3B30": "Red", "#FF9F0A": "Orange", "#FFD60A": "Yellow", "#30D158": "Green", "#64D2FF": "Blue", "#0A84FF": "Blue", "#BF5AF2": "Purple", "#FF375F": "Pink", "#A2845E": "Brown", "#FFFFFF": "White", "#8E8E93": "Gray", "#1C1C1E": "Black", "#00C7BE": "Teal", "#FF6FD8": "Pink", "#EC5E17": "Orange", "#5E5CE6": "Purple" };
  for (const [hex, name] of Object.entries(say)) assert.equal(colorName(hex), name, hex);
});

test("only a look that isn't there yet can be saved", () => {
  for (const t of Object.keys(QUICK)) {
    const start = defaultStyles()[t];
    assert.ok(!isNewLook(t, start, []), `${t} as it starts`);
    for (const q of QUICK[t]) assert.ok(!isNewLook(t, pickLook(t, { ...start, ...q.style }), []), `${t}: ${q.name}`);
  }
  const mine = pickLook("arrow", { ...defaultStyles().arrow, width: 11 });
  assert.ok(isNewLook("arrow", mine, []));
  assert.ok(!isNewLook("arrow", mine, [{ name: "Mine", look: mine }]));
  // Sizes go to pixels and back.
  assert.ok(!isNewLook("arrow", { ...mine, width: 11.0000001 }, [{ name: "Mine", look: mine }]));
  // A Quick Style over a size of your own, just used, then changed.
  assert.ok(!isNewLook("arrow", { ...mine, opacity: 0.5 }, [], { ...mine, opacity: 0.5 }));
  assert.ok(isNewLook("arrow", { ...mine, opacity: 0.6 }, [], { ...mine, opacity: 0.5 }));
});

test("no two Quick Styles of a tool look alike", () => {
  // The color you'd name each by. Spotlight's only darken.
  const main = { shape: "color", callout: null, spotlight: null };
  for (const t of Object.keys(QUICK)) {
    const start = defaultStyles()[t];
    const names = QUICK[t].map((q) => q.short ?? q.name);
    assert.equal(new Set(names).size, names.length, t);
    for (const q of QUICK[t]) {
      const look = pickLook(t, { ...start, ...q.style });
      assert.equal(QUICK[t].filter((o) => hasStyle(look, o.style)).length, 1, `${t}: ${q.name}`);
      assert.equal(quickOf(t, look), q);
    }
    if (t in main) continue;
    const seen = QUICK[t].map((q) => (q.name === "Label" || q.name === "Tag" ? q.style.bg : q.style.color));
    assert.equal(new Set(seen).size, seen.length, `${t} colors`);
  }
  assert.ok(hasStyle({ ...defaultStyles().arrow, color: "#ff3b30" }, QUICK.arrow[0].style));
  // What's usual is the Quick Style's in use, over how the tool starts.
  assert.equal(usualLook("arrow", { ...defaultStyles().arrow, ...QUICK.arrow[1].style, opacity: 0.4 }).width, 9);
  assert.equal(usualLook("arrow", { ...defaultStyles().arrow, width: 12 }).width, 5);
});

test("a saved arrow from when both heads had one size keeps it at both ends", () => {
  const { startSize: _, ...old } = { ...defaultStyles().arrow, headSize: 1.8 };
  const { look } = readSaved({ arrow: [old] }).arrow[0];
  assert.deepEqual([look.startSize, look.headSize], [1.8, 1.8]);
});

test("a label's look is saved with its words, and one that's off doesn't count", () => {
  const labeled = QUICK.arrow.find((q) => q.name === "Labeled").style;
  const look = pickLook("arrow", { ...defaultStyles().arrow, ...labeled });
  // Other words are still the Labeled style, but can be kept as one of your own.
  assert.ok(hasStyle({ ...look, text: "Click" }, labeled));
  assert.ok(isNewLook("arrow", { ...look, text: "Click" }, []));
  assert.equal(styleName("arrow", { ...look, text: "Click" }), "Click");
  assert.equal(styleName("arrow", defaultStyles().arrow), "Red arrow");
  // Taken off again: only the line is left.
  const off = seenLook("arrow", { ...defaultStyles().arrow, text: "Click", size: 60 });
  assert.deepEqual(off, defaultStyles().arrow);
});
