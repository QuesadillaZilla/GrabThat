// The library's dates, day groups and search snippets (Library.svelte), kept apart from the
// page so they can be tested on their own. Times are milliseconds; days are the local day.

const DAY = 86400000;

/** The local day a time falls on, "2026-12-21": unique per day, so it keys the day groups. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A timeline period, a year ("2026"), a month ("2026-12") or a day ("2026-12-21"), as the
 *  times it covers: from its first moment up to (not including) the next period's. */
export function periodRange(key: string): [number, number] {
  const [y, m, d] = key.split("-").map(Number);
  if (d) return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
  if (m) return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()];
  return [new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime()];
}

/** "Today", "Yesterday", a weekday for the last week, otherwise the date (with the year when
 *  it isn't this one). A time after today (a clock that was wrong, an imported file dated
 *  ahead) gets its date, never a weekday that would read as the past week. */
export function dayLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  // Rounded: a day with a daylight-saving change is 23 or 25 hours long.
  const diff = Math.round((today.getTime() - day.getTime()) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

export type Group<T> = { key: string; label: string; items: T[] };

/** The items by local day, newest day first and newest first within it. */
export function groupByDay<T>(items: T[], when: (it: T) => number, now = Date.now()): Group<T>[] {
  const sorted = [...items].sort((a, b) => when(b) - when(a));
  const out = new Map<string, Group<T>>();
  for (const it of sorted) {
    const t = when(it);
    const key = dayKey(t);
    let g = out.get(key);
    if (!g) out.set(key, (g = { key, label: dayLabel(t, now), items: [] }));
    g.items.push(it);
  }
  return [...out.values()];
}

/** Splits a search snippet into plain and matched parts. The app marks each match with \x01
 *  before and \x02 after; runs of white space (line breaks in the text read) become one space. */
export function snippetParts(snippet: string): { t: string; hit: boolean }[] {
  const out: { t: string; hit: boolean }[] = [];
  let hit = false;
  for (const piece of snippet.split(/([\u0001\u0002])/)) {
    if (piece === "\u0001") hit = true;
    else if (piece === "\u0002") hit = false;
    else if (piece) out.push({ t: piece.replace(/\s+/g, " "), hit });
  }
  return out;
}

/** The full date and time, "Wednesday, December 23, 2026 at 11:17 PM". */
export function wholeDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
}

/** A file's size the way Finder says it, in thousands: "820 KB", "1.4 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  if (bytes < 999500) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}
