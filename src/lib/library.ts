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

/** The days of a month ("2026-12") for a calendar whose weeks start on `start` (0 is Sunday), with
 *  a null for each empty place before the first. */
export function monthGrid(month: string, start = 0): (string | null)[] {
  const [y, m] = month.split("-").map(Number);
  const before = (new Date(y, m - 1, 1).getDay() - start + 7) % 7;
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  return [...Array<null>(before).fill(null), ...days];
}

/** The date, "December 27", with the year when it isn't this one: "December 27, 2025". */
export function dateLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: d.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric",
  });
}

/** "Today" and "Yesterday", otherwise the date. */
export function dayLabel(ms: number, now = Date.now()): string {
  const start = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  // Rounded: a day with a daylight-saving change is 23 or 25 hours long.
  const diff = Math.round((start(now) - start(ms)) / DAY);
  return diff === 0 ? "Today" : diff === 1 ? "Yesterday" : dateLabel(ms, now);
}

/** A day's group. `date` goes after a label that isn't one itself: "Today", "December 29". */
export type Group<T> = { key: string; label: string; date: string; items: T[] };

/** The items by local day, newest day first and newest first within it. */
export function groupByDay<T>(items: T[], when: (it: T) => number, now = Date.now()): Group<T>[] {
  const sorted = [...items].sort((a, b) => when(b) - when(a));
  const out = new Map<string, Group<T>>();
  for (const it of sorted) {
    const t = when(it);
    const key = dayKey(t);
    let g = out.get(key);
    if (!g) {
      const label = dayLabel(t, now);
      const date = dateLabel(t, now);
      out.set(key, (g = { key, label, date: date === label ? "" : date, items: [] }));
    }
    g.items.push(it);
  }
  return [...out.values()];
}

/** The name a capture goes by: the user's own, or the window's, or the app's. */
export const nameOf = (it: { given: string; title: string; app: string }) => it.given || it.title || it.app || "Capture";

/** What to save for a name as typed: nothing if it's empty or the name it came with. */
export function givenName(typed: string, it: { title: string; app: string }): string {
  const to = typed.trim().replace(/\s+/g, " ");
  return to === (it.title || it.app || "Capture") ? "" : to;
}

export type Sort = "taken" | "modified" | "name" | "pixels" | "bytes";
type Sortable = { given: string; title: string; app: string; taken: number; modified: number; width: number; height: number; bytes: number };
// "Page 2" comes before "Page 10".
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const BY: Record<Sort, (a: Sortable, b: Sortable) => number> = {
  taken: (a, b) => a.taken - b.taken,
  modified: (a, b) => a.modified - b.modified,
  name: (a, b) => natural.compare(nameOf(a), nameOf(b)),
  pixels: (a, b) => a.width * a.height - b.width * b.height,
  bytes: (a, b) => a.bytes - b.bytes,
};

/** The items in order, `up` for the oldest, smallest or A first. Ties go newest first. */
export function ordered<T extends Sortable>(list: T[], sort: Sort, up: boolean): T[] {
  return [...list].sort((a, b) => (up ? 1 : -1) * BY[sort](a, b) || b.taken - a.taken);
}

/** How the Library's cards fill a row `width` wide when each is at least `card`: how many, how
 *  many at the smallest and largest sizes, and how wide each comes out. */
export function cardRow(width: number, card: number, gap: number, smallest: number, largest: number) {
  const most = Math.max(1, Math.floor((width + gap) / (smallest + gap)));
  const fewest = Math.min(most, Math.max(1, Math.ceil((width + gap) / (largest + gap))));
  const across = Math.min(most, Math.max(fewest, Math.floor((width + gap) / (card + gap))));
  return { most, fewest, across, wide: (width + gap) / across - gap };
}

/** Where the heading is between two days as the Library scrolls. `days` are the middles of the
 *  day labels, top to bottom; `at` is the middle of the heading's title and `reach` how far
 *  below it a label starts to rise in. Returns the day the title names (-1 for none yet) and
 *  how far the next one has come, 0 to 1. */
export function dayAt(days: number[], at: number, reach: number): { day: number; next: number } {
  let day = -1;
  while (day + 1 < days.length && days[day + 1] <= at) day++;
  const next = day + 1 < days.length ? 1 - (days[day + 1] - at) / reach : 0;
  return { day, next: Math.max(0, next) };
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
