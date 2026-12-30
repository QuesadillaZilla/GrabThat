// The colors of a tool or of what's selected, as the panel shows and changes them.
import { neverClear } from "../color";
import type { Target } from "../colors.svelte";
import type { Ed } from "../ed.svelte";

export type ColorOf = Target & { mixes?: (string | null)[]; /** Its tile was opened. */ opened?: () => void };

/** One property that's a color. With `allowNone` it can be none, or for an `auto` one, whatever fits. */
export const colorOf = (ed: Ed, key: string, label: string, { allowNone = false, auto = false } = {}): ColorOf => ({
  id: `prop-${key}`,
  label,
  allowNone,
  auto,
  get value() {
    return (ed.st.vals[key] as string | null | undefined) ?? null;
  },
  get mixed() {
    return ed.st.mixed(key);
  },
  get mixes() {
    return ed.st.mixed(key) ? (ed.st.shared(key) as (string | null)[]) : undefined;
  },
  get opaque() {
    return neverClear(ed.st.panelTool);
  },
  set: (c, live) => ed.s.setProp(key, c, live),
});
