// The shadow of what's selected, or of the tool.
import { shadowOf, type OwnShadow, type Shadow } from "../shadow";
import type { Ed } from "../ed.svelte";

/** The one showing (of several, the last), and whether they differ in something. */
export function shadowNow(ed: Ed) {
  const { st } = ed;
  const all = (st.picked.length ? st.shared("shadow") : [st.vals.shadow]).filter(Boolean) as Shadow[];
  const looks = all.map((s) => shadowOf(s)!);
  return { raw: all.at(-1), now: looks.at(-1), looks, mixed: (k: keyof OwnShadow) => new Set(looks.map((l) => l[k])).size > 1 };
}
