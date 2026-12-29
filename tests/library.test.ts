// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// A fixed time zone with daylight saving, so day arithmetic is tested across a change.
process.env.TZ = "America/New_York";
import assert from "node:assert/strict";
import test from "node:test";
import { cardRow, dateLabel, dayAt, dayKey, dayLabel, fileSize, givenName, groupByDay, monthGrid, nameOf, ordered, periodRange, snippetParts } from "../src/lib/library.ts";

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

test("day labels: today, yesterday, then the date", () => {
  const date = (t, year?) => new Date(t).toLocaleDateString(undefined, { month: "long", day: "numeric", year });
  assert.equal(dayLabel(at(2026, 12, 22, 0, 1), NOW), "Today");
  assert.equal(dayLabel(at(2026, 12, 21, 23, 59), NOW), "Yesterday");
  for (const day of [20, 16, 15]) assert.equal(dayLabel(at(2026, 12, day), NOW), date(at(2026, 12, day)));
  const lastYear = at(2025, 12, 30);
  assert.equal(dayLabel(lastYear, NOW), date(lastYear, "numeric"));
});

test("today and yesterday have their date beside them, and a date isn't said twice", () => {
  const groups = groupByDay([22, 21, 20].map((d) => ({ t: at(2026, 12, d) })), (i) => i.t, NOW);
  assert.deepEqual(groups.map((g) => g.date), [dateLabel(NOW, NOW), dateLabel(at(2026, 12, 21), NOW), ""]);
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

test("a capture goes by its own name, then its window's, then its app's", () => {
  const it = { given: "", title: "Checkout", app: "Safari" };
  assert.equal(nameOf(it), "Checkout");
  assert.equal(nameOf({ ...it, given: "Bug 41" }), "Bug 41");
  assert.equal(nameOf({ given: "", title: "", app: "" }), "Capture");
  assert.equal(givenName("  Bug \n 41 ", it), "Bug 41");
  assert.equal(givenName("Checkout", it), "", "the name it came with isn't one of its own");
  assert.equal(givenName("  ", it), "");
});

test("captures sort by name and size, both ways, ties newest first", () => {
  const cap = (id, title, side, bytes) => ({ id, given: "", title, app: "Notes", taken: id, modified: id, width: side, height: side, bytes });
  const list = [cap(1, "Page 10", 5, 30), cap(2, "page 2", 9, 10), cap(3, "Page 10", 1, 20)];
  const ids = (sort, up) => ordered(list, sort, up).map((c) => c.id);
  assert.deepEqual(ids("name", true), [2, 3, 1], "2 comes before 10");
  assert.deepEqual(ids("name", false), [3, 1, 2]);
  assert.deepEqual(ids("pixels", false), [2, 1, 3]);
  assert.deepEqual(ids("bytes", true), [2, 3, 1]);
  assert.deepEqual(ids("taken", false), [3, 2, 1]);
});

test("cards fill the row at every size", () => {
  const row = cardRow(985, 210, 14, 118, 486);
  assert.deepEqual([row.most, row.across, row.fewest], [7, 4, 2]);
  assert.equal(row.wide * 4 + 14 * 3, 985);
  assert.equal(cardRow(985, 9999, 14, 118, 486).across, 2, "never wider than the largest");
  assert.equal(cardRow(985, 1, 14, 118, 486).across, 7);
  assert.equal(cardRow(0, 210, 14, 118, 486).across, 1, "before the window is measured");
});

test("the next day rises into the heading as its label reaches it", () => {
  assert.deepEqual(dayAt([80, 500], 30, 40), { day: -1, next: 0 });
  assert.deepEqual(dayAt([50, 500], 30, 40), { day: -1, next: 0.5 });
  assert.deepEqual(dayAt([30, 500], 30, 40), { day: 0, next: 0 });
  assert.deepEqual(dayAt([-400, 40], 30, 40), { day: 0, next: 0.75 });
  assert.deepEqual(dayAt([-400, -20], 30, 40), { day: 1, next: 0 });
  assert.deepEqual(dayAt([], 30, 40), { day: -1, next: 0 });
});

test("a month's calendar starts under the right weekday", () => {
  const dec = monthGrid("2026-12"); // begins on a Tuesday
  assert.deepEqual(dec.slice(0, 3), [null, null, "2026-12-01"]);
  assert.equal(dec.at(-1), "2026-12-31");
  assert.equal(monthGrid("2026-12", 1).indexOf("2026-12-01"), 1); // weeks from Monday
  assert.equal(monthGrid("2026-11", 1).indexOf("2026-11-01"), 6); // a Sunday, so last
  assert.equal(monthGrid("2028-02").filter(Boolean).length, 29);
});
