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

const NAMES = [...TOOLS.map((t) => t.id).filter((id) => id !== "stack"), "wand", "item", "resize", "turn", "hand"];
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

const step = (more) => ({ step: { text: "1", color: "#0A84FF", ink: "#FFFFFF", shape: "circle", size: 18, opacity: 1, ...more } });

test("a step's pointer is the step a click puts down", () => {
  for (const style of ["default", "cross", "pixel"]) {
    assert.match(art(style, "step", step({ text: "AB" })), />AB<\/text>/);
    assert.match(art(style, "step", step({})), /#0A84FF/, "its color");
    const all = [{}, { text: "2" }, { shape: "square" }, { shape: "pin" }, { color: "#30D158" }, { ink: "#000000" }].map((m) => cursorCss(style, "step", step(m)));
    assert.equal(new Set(all).size, all.length, style);
  }
  const r = (size) => Number(art("default", "step", step({ size })).match(/ r="([\d.]+)"/)[1]);
  assert.deepEqual([r(18), r(36)], [18 * 0.85, 36 * 0.85], "as big as it will be");
  assert.ok(r(500) * 2 < 100 && r(1) > 5, "within what a pointer can be");
});

test("a resize shows which way it goes", () => {
  for (const { id } of CURSOR_STYLES) {
    const way = (angle) => cursorCss(id, "resize", { angle });
    assert.equal(new Set([0, 45, 90, 135].map(way)).size, 4, id);
    assert.deepEqual([way(180), way(-45), way(47)], [way(0), way(135), way(45)], id);
  }
});
