// @ts-nocheck
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the editor's window is allowed to close itself once it has saved", () => {
  // Tauri's onCloseRequested ends in window.destroy(). Without this permission the red close
  // button does nothing.
  assert.match(read("src/lib/Editor.svelte"), /onCloseRequested/);
  const { windows, permissions } = JSON.parse(read("src-tauri/capabilities/default.json"));
  assert.ok(windows.includes("editor"));
  assert.ok(permissions.includes("core:window:allow-destroy"));
});
