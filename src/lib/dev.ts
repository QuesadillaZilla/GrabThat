// The Dev menu, a hidden page of Settings: ten clicks on the icon in About bring it (About.svelte),
// and it's shown off the first time Settings has it (DevEntrance.svelte). Kept in localStorage.
// Also what its Stack switch does: puts the hidden tool (editor/stack.ts) out of sight, as if it
// had never been found, with its looks set aside until it's switched on or found again.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { isStackLook, SEEN } from "./editor/stack";

const KEY = "grabthat.dev";
export const CLICKS = 10;

/** Whether it was found: "new" until it's been shown off. */
export const devMenu = () => localStorage.getItem(KEY) as "new" | "yes" | null;
export const findDev = () => localStorage.setItem(KEY, "new");
export const devShown = () => localStorage.setItem(KEY, "yes");
export const hideDev = () => localStorage.removeItem(KEY);

// ---- The Stack tool ----

const KEPT = "grabthat.toleranceStack.kept";
/** The looks in quick-styles.json, as they are in the file. */
type File = Record<string, { name: string }[]>;

/** The file without what shows that Stack was found, and what that was, with any `before` from the
 *  last time it was set aside. */
export function withoutStack(file: File, before: File = {}): { file: File; kept: File } {
  const { stack = [], arrow = [], ...rest } = file;
  const [named, others] = [arrow.filter(isStackLook), arrow.filter((o) => !isStackLook(o))];
  const all = (now: File[string], was: File[string] = []) => [...now, ...was.filter((o) => !now.some((n) => n.name === o.name))];
  return { file: others.length ? { ...rest, arrow: others } : rest, kept: { stack: all(stack, before.stack), arrow: all(named, before.arrow) } };
}
export const withStack = (file: File, kept: File): File => ({
  ...file,
  ...(kept.arrow?.length ? { arrow: [...(file.arrow ?? []), ...kept.arrow] } : {}),
  ...(kept.stack?.length ? { stack: kept.stack } : {}),
});

const aside = (): File => JSON.parse(localStorage.getItem(KEPT) ?? "{}");
const read = async () => ((await invoke<File | null>("quick_styles_get")) ?? {}) as File;
const isOn = (f: File) => !!f.stack?.length || !!f.arrow?.some(isStackLook);

/** On, off, or null: not found yet, which isn't for the Dev menu to give away. */
export async function stackState(): Promise<boolean | null> {
  return isOn(await read()) || (localStorage.getItem(KEPT) ? false : null);
}

export async function setStack(on: boolean) {
  const was = await read();
  if (isOn(was) === on) return;
  if (on) {
    await invoke("quick_styles_set", { styles: withStack(was, aside()) });
    localStorage.removeItem(KEPT);
    localStorage.setItem(SEEN, "yes");
  } else {
    const { file, kept } = withoutStack(was, aside());
    localStorage.setItem(KEPT, JSON.stringify(kept)); // first, so they're never lost
    await invoke("quick_styles_set", { styles: file });
    localStorage.removeItem(SEEN); // finding it again is the whole surprise
  }
  emit("styles:changed").catch(() => {});
}
