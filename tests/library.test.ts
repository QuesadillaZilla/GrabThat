// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// A fixed time zone with daylight saving, so day arithmetic is tested across a change.
process.env.TZ = "America/New_York";
import assert from "node:assert/strict";
import test from "node:test";
import { dayKey, dayLabel, fileSize, groupByDay, periodRange, snippetParts } from "../src/lib/library.ts";

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const NOW = at(2026, 12, 22, 9);

test("periods cover whole local days, months and years", () => {
  assert.deepEqual(periodRange("2026-12-21"), [at(2026, 12, 21, 0), at(2026, 12, 22, 0)]);
  // December runs into January of the next year.
  assert.deepEqual(periodRange("2026-12"), [at(2026, 12, 1, 0), at(2027, 1, 1, 0)]);
  assert.deepEqual(periodRange("2026"), [at(2026, 1, 1, 0), at(2027, 1, 1, 0)]);
  // The day the clocks go forward is 23 hours long, and still one period.
  const [from, to] = periodRange("2026-03-08");
  assert.equal(to - from, 23 * 3600000);
  // Leap day.
  assert.deepEqual(periodRange("2028-02-29"), [at(2028, 2, 29, 0), at(2028, 3, 1, 0)]);
});

test("day labels: today, yesterday, the past week, then the date", () => {
  assert.equal(dayLabel(at(2026, 12, 22, 0, 1), NOW), "Today");
  assert.equal(dayLabel(at(2026, 12, 21, 23, 59), NOW), "Yesterday");
  const wed = at(2026, 12, 16);
  assert.equal(dayLabel(wed, NOW), new Date(wed).toLocaleDateString(undefined, { weekday: "long" }));
  const old = at(2026, 12, 15);
  assert.equal(dayLabel(old, NOW), new Date(old).toLocaleDateString(undefined, { month: "long", day: "numeric" }));
  const lastYear = at(2025, 12, 30);
  assert.equal(dayLabel(lastYear, NOW), new Date(lastYear).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }));
});

test("a day across a daylight-saving change is still yesterday", () => {
  assert.equal(dayLabel(at(2026, 3, 7, 23), at(2026, 3, 8, 1)), "Yesterday");
  assert.equal(dayLabel(at(2026, 10, 31, 23), at(2026, 11, 1, 23)), "Yesterday");
});

test("future dates get their date, never a weekday", () => {
  const weekdays = new Set([...Array(7)].map((_, i) => new Date(2026, 11, 20 + i).toLocaleDateString(undefined, { weekday: "long" })));
  for (const days of [1, 2, 6, 40]) {
    const t = NOW + days * 86400000;
    const label = dayLabel(t, NOW);
    assert.ok(!weekdays.has(label) && label !== "Today" && label !== "Yesterday", `${days} days ahead read ${label}`);
  }
  // Next year's date says which year.
  assert.match(dayLabel(at(2027, 1, 2), NOW), /2027/);
});

test("groups are one per day, newest first, with unique keys", () => {
  const items = [
    { id: 1, t: at(2026, 12, 22, 8) },
    { id: 2, t: at(2026, 12, 15) },
    { id: 3, t: at(2026, 12, 22, 10) },
    // Tomorrow and six days ago both used to read "Wednesday": two groups, one key.
    { id: 4, t: at(2026, 12, 23) },
    { id: 5, t: at(2026, 12, 16) },
    { id: 6, t: at(2026, 12, 15, 1) },
  ];
  const groups = groupByDay(items, (i) => i.t, NOW);
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.map((i) => i.id)]),
    [
      ["2026-12-23", [4]],
      ["2026-12-22", [3, 1]],
      ["2026-12-16", [5]],
      ["2026-12-15", [2, 6]],
    ],
  );
  assert.equal(new Set(groups.map((g) => g.key)).size, groups.length);
  assert.equal(new Set(groups.map((g) => g.label)).size, groups.length);
  assert.equal(groups[1].label, "Today");
  assert.deepEqual(groupByDay([], (i) => i.t, NOW), []);
});

test("day keys are local and zero-padded", () => {
  assert.equal(dayKey(at(2026, 3, 5, 0, 0)), "2026-03-05");
  assert.equal(dayKey(at(2026, 3, 4, 23, 59)), "2026-03-04");
});

test("search snippets split into plain and matched parts", () => {
  assert.deepEqual(snippetParts("Total \u0001due\u0002 now"), [
    { t: "Total ", hit: false },
    { t: "due", hit: true },
    { t: " now", hit: false },
  ]);
  // Line breaks and runs of spaces read as one space; empty pieces are dropped.
  assert.deepEqual(snippetParts("\u0001a\u0002\u0001b\u0002\n\n  c"), [
    { t: "a", hit: true },
    { t: "b", hit: true },
    { t: " c", hit: false },
  ]);
  // A match left open runs to the end.
  assert.deepEqual(snippetParts("x \u0001y z"), [
    { t: "x ", hit: false },
    { t: "y z", hit: true },
  ]);
  assert.deepEqual(snippetParts(""), []);
});

test("file sizes read as Finder's do", () => {
  assert.deepEqual([0, 1, 999, 1000, 819600, 999499, 999500, 1440000].map(fileSize), ["0 bytes", "1 byte", "999 bytes", "1 KB", "820 KB", "999 KB", "1.0 MB", "1.4 MB"]);
});
