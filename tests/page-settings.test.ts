// @ts-nocheck: node runs this directly; the app's type checker has no node types.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keep, kept } from "../src/lib/pageSettings.ts";

function storage(of: Record<string, string>) {
  const s = Object.create({
    getItem(k: string) { return (this as Record<string, string>)[k] ?? null; },
    setItem(k: string, v: string) { (this as Record<string, string>)[k] = v; },
    removeItem(k: string) { delete (this as Record<string, string>)[k]; },
  });
  return Object.assign(s, of) as Storage;
}

test("what the pages keep moves, but for what's about one Mac", () => {
  const old = storage({ "grabthat.motion": "off", "grabthat.opened": "1", other: "x" });
  assert.deepEqual(kept(old), { "grabthat.motion": "off" });
  const now = storage({ "grabthat.snap": "off", "grabthat.opened": "1", other: "y" });
  keep(now, { "grabthat.motion": "off", "grabthat.opened": "9", evil: "z" });
  assert.deepEqual({ ...now }, { "grabthat.motion": "off", "grabthat.opened": "1", other: "y" });
});
