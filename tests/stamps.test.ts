// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The stamps and finding them (PRD ED-49). Run with `npm test`.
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
const { findStamps, RECENT_STAMPS, STAMP_COLOR, STAMP_GROUPS, stampOf, STAMPS, takesColor, withStamp } = await import("../src/lib/editor/stamps.ts");
const { upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { sharedKey } = await import("../src/lib/editor/several.ts");

const names = (q) => findStamps(q).map((s) => s.id);

test("every stamp has its own id, a name and a group", () => {
  assert.ok(STAMPS.length >= 150);
  assert.equal(new Set(STAMPS.map((s) => s.id)).size, STAMPS.length);
  for (const g of STAMP_GROUPS) assert.ok(STAMPS.some((s) => s.group === g), g);
  for (const s of STAMPS) {
    assert.ok(s.name && s.words, s.id);
    if (s.id.startsWith("art:")) assert.match(s.art.d, /^M[-\d. a-zA-Z]+$/, s.id);
  }
});

test("the ones from before are still there", () => {
  for (const id of ["check", "cross", "warning", "info", "question", "star", "heart", "block", "pointer", "new"]) assert.ok(stampOf(`icon:${id}`), id);
  for (const e of "👍 👎 ✅ ❌ ⚠️ ❓ ❗ 💡 🔥 ⭐ ❤️ 👀 🎉 🐛 🚀 📌 👉 👈 👆 👇 😀 🤔 😬 🙏".split(" ")) assert.ok(stampOf(e), e);
});

test("plain words find a stamp, the closest first", () => {
  assert.ok(names("tick").includes("art:check") && names("check").includes("art:check"));
  assert.equal(names("check")[0], "icon:check");
  assert.equal(names("laptop")[0], "art:laptop");
  assert.ok(names("mac hand")[0] === "icon:hand");
  assert.ok(names("EMAIL").includes("art:mail"));
  assert.ok(names("wi-fi").includes("art:wifi") && names("wifi").includes("art:wifi"));
  assert.deepEqual(names("👍"), ["👍"]);
  assert.deepEqual(names("  "), []);
  assert.deepEqual(names("zebra"), []);
});

test("only one-color stamps take a color", () => {
  assert.ok(takesColor("art:check") && takesColor("badge:DONE"));
  assert.ok(!takesColor("icon:check") && !takesColor("👍") && !takesColor("own:s1") && !takesColor(undefined));
  assert.equal(upgradeDoc({ anns: [{ type: "stamp", value: "icon:check" }] }).anns[0].color, STAMP_COLOR);
  assert.equal(sharedKey({ type: "stamp", value: "👍", color: "#FFFFFF" }, "color"), null);
  assert.equal(sharedKey({ type: "stamp", value: "art:star", color: "#FFFFFF" }, "color"), "color");
});

test("the stamps used last come first, once each", () => {
  let r = [];
  for (const v of ["a", "b", "a", "c", "d", "e", "f", "g"]) r = withStamp(r, v);
  assert.equal(r.length, RECENT_STAMPS);
  assert.deepEqual(r.slice(0, 3), ["g", "f", "e"]);
});
