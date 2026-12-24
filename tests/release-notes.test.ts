// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import test from "node:test";
import { releaseNotes } from "../src/lib/releaseNotes.ts";

const flat = (md) => releaseNotes(md).map((l) => `${l.kind}: ${l.pieces.map((p) => (p.bold ? `<${p.text}>` : p.text)).join("")}`);

test("release notes: headings, points and bold, without the install part", () => {
  const md = "Two things.\r\n\r\n### New\r\n- **No tail.** Pick it in the Tail menu.\r\n\r\n### Install or update\r\nQuit GrabThat first.\r\n- SHA\r\n\r\n### Fixed\r\n- Shadows";
  assert.deepEqual(flat(md), ["text: Two things.", "heading: New", "point: <No tail.> Pick it in the Tail menu.", "heading: Fixed", "point: Shadows"]);
});

test("release notes: links and code become their words, and HTML stays text", () => {
  assert.deepEqual(flat("See [the page](https://example.com) and `⌘C`"), ["text: See the page and ⌘C"]);
  assert.deepEqual(flat("<img src=x onerror=alert(1)>"), ["text: <img src=x onerror=alert(1)>"]);
  assert.deepEqual(flat(""), []);
});
