// Which tools sit in the editor's top bar and which under More, in the user's order.
import type { Tool } from "./doc";

export type Layout = { bar: Tool[]; more: Tool[] };
export type Zone = keyof Layout;

const KEY = "grabthat.toolbar";

export const defaultLayout = (): Layout => ({
  bar: ["select", "area", "arrow", "text", "callout", "shape", "step", "stamp", "highlighter", "blur", "crop"],
  more: ["line", "pen", "spotlight", "magnify", "cut"],
});

/** Makes a saved layout whole: every tool exactly once, with tools added since under More. */
export function tidy(saved: unknown, all: Tool[]): Layout {
  const s = (saved ?? {}) as Partial<Record<Zone, unknown>>;
  if (!Array.isArray(s.bar) || !Array.isArray(s.more)) return defaultLayout();
  const left = new Set(all);
  const take = (list: unknown[]) => list.filter((t): t is Tool => left.delete(t as Tool));
  const bar = take(s.bar);
  const more = take(s.more);
  return { bar, more: [...more, ...left] };
}

export function loadLayout(all: Tool[]): Layout {
  try {
    return tidy(JSON.parse(localStorage.getItem(KEY) ?? "null"), all);
  } catch {
    return defaultLayout();
  }
}

export const saveLayout = (l: Layout) => localStorage.setItem(KEY, JSON.stringify(l));

/** The layout with `t` moved to `index` of `zone`, counted without `t` itself. */
export function moveTool(l: Layout, t: Tool, zone: Zone, index: number): Layout {
  const next = { bar: l.bar.filter((x) => x !== t), more: l.more.filter((x) => x !== t) };
  next[zone].splice(Math.max(0, index), 0, t);
  return next;
}
