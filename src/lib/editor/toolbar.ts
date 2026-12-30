// Which tools sit in the editor's top bar and which under More, in the user's order.
import type { Tool } from "./doc";

export type Layout = { bar: Tool[]; more: Tool[] };
export type Zone = keyof Layout;

const KEY = "grabthat.toolbar";

export const defaultLayout = (): Layout => ({
  bar: ["select", "area", "arrow", "stack", "text", "callout", "shape", "step", "stamp", "highlighter", "blur", "crop"],
  more: ["fill", "line", "pen", "spotlight", "magnify", "cut"],
});

export const only = (l: Layout, all: Tool[]): Layout => ({ bar: l.bar.filter((t) => all.includes(t)), more: l.more.filter((t) => all.includes(t)) });

/** Makes a saved layout whole: every tool there is exactly once. Tools added since go under More, but
 *  Stack beside Arrow. */
export function tidy(saved: unknown, all: Tool[]): Layout {
  const s = (saved ?? {}) as Partial<Record<Zone, unknown>>;
  if (!Array.isArray(s.bar) || !Array.isArray(s.more)) return only(defaultLayout(), all);
  const left = new Set(all);
  const take = (list: unknown[]) => list.filter((t): t is Tool => left.delete(t as Tool));
  const bar = take(s.bar);
  const more = take(s.more);
  if (left.delete("stack")) {
    const by = bar.includes("arrow") ? bar : more;
    by.splice(by.indexOf("arrow") + 1, 0, "stack");
  }
  return { bar, more: [...more, ...left] };
}

export function loadLayout(all: Tool[]): Layout {
  try {
    return tidy(JSON.parse(localStorage.getItem(KEY) ?? "null"), all);
  } catch {
    return only(defaultLayout(), all);
  }
}

export const saveLayout = (l: Layout) => localStorage.setItem(KEY, JSON.stringify(l));

/** The layout with `t` moved to `index` of `zone`, counted without `t` itself. */
export function moveTool(l: Layout, t: Tool, zone: Zone, index: number): Layout {
  const next = { bar: l.bar.filter((x) => x !== t), more: l.more.filter((x) => x !== t) };
  next[zone].splice(Math.max(0, index), 0, t);
  return next;
}
