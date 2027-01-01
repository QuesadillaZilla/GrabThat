// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

test("every list of fonts that starts with the Mac's has one for other systems", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.(svelte|ts|css|html)$/.test(f));
  const missing = files.flatMap((f) =>
    [...readFileSync(`src/${f}`, "utf8").matchAll(/-apple-system[^;`{}]*?sans-serif/g)].filter((m) => !m[0].includes("system-ui")).map(() => f),
  );
  assert.deepEqual(missing, []);
});
