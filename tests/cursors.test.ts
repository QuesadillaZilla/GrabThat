// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// The editor's pointers. Run with `npm test`.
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
const { CURSOR_STYLES, cursorCss, cursorPicture } = await import("../src/lib/cursors.ts");
const { TOOLS } = await import("../src/lib/editor/tools.ts");

const NAMES = [...TOOLS.map((t) => t.id).filter((id) => id !== "stack"), "item", "resize", "turn", "hand"];
const art = (...of) => decodeURIComponent(cursorPicture(...of));

test("every style has a pointer for every tool and for what's under it", () => {
  for (const { id } of CURSOR_STYLES)
    for (const name of NAMES) {
      const css = cursorCss(id, name);
      assert.doesNotMatch(css, /undefined|NaN/, `${id} ${name}`);
      if (id === "mac") continue;
      assert.doesNotMatch(art(id, name), /undefined|NaN/, `${id} ${name}`);
      const [, x, y] = css.match(/2x\) ([\d.]+) ([\d.]+), [a-z-]+$/).map(Number);
      assert.ok(x >= 0 && x < 32 && y >= 0 && y < 32, `${id} ${name} points outside itself`);
    }
});

test("a step shows what the next one will say", () => {
  for (const style of ["default", "cross"]) assert.match(art(style, "step", { step: "12" }), />12<\/text>/);
  assert.notEqual(cursorCss("pixel", "step", { step: "3" }), cursorCss("pixel", "step", { step: "4" }));
  assert.match(art("pixel", "step", { step: "AB" }), />AB<\/text>/);
});

test("a resize shows which way it goes", () => {
  for (const { id } of CURSOR_STYLES) {
    const way = (angle) => cursorCss(id, "resize", { angle });
    assert.equal(new Set([0, 45, 90, 135].map(way)).size, 4, id);
    assert.deepEqual([way(180), way(-45), way(47)], [way(0), way(135), way(45)], id);
  }
});
