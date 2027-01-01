// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { first, NAMES } from "../src/lib/names.ts";

test("only the Mac's words name the Mac's things", () => {
  for (const os of ["windows", "linux"])
    assert.doesNotMatch(JSON.stringify(NAMES[os]), /Mac|Finder|Quick Look|menu bar|SF Pro|Reduce Motion|[⌘⌥⌃⇧]/, os);
  assert.doesNotMatch(JSON.stringify(NAMES.linux), /Windows|Explorer|Recycle|Win"/);
  assert.equal(first(NAMES.windows.another), "Another computer");
});

test("the pages take such words from the list", () => {
  const root = new URL("../src/", import.meta.url);
  for (const f of readdirSync(root, { recursive: true }).filter((f) => /\.(svelte|ts)$/.test(f) && !/lib[\\/]names\.ts$/.test(f))) {
    const text = readFileSync(new URL(f, root), "utf8").replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|\s)\/\/.*$/gm, "");
    const found = text.match(/in Finder|the Trash|to Trash|Quick Look|(this|your|another|other|new) Mac\b|menu bar/i);
    assert.equal(found, null, `${f} says "${found}"`);
  }
});
