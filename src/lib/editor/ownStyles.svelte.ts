// Quick Styles you've saved yourself, kept by the app in a file of their own.
import { invoke } from "@tauri-apps/api/core";
import { isStackLook, SHOWN, STACK_NAME } from "./stack";
import { freeName, NAME_MAX, styleName } from "./styleNames";
import { defaultStyles, readSaved, sameLook, toSave, type Look, type Own, type Saved, type StyledTool } from "./styles";

export class OwnStyles {
  items = $state.raw<Saved>({});
  #ready: Promise<void>;

  constructor() {
    this.#ready = this.#read();
    this.#ready.catch((e) => console.error("saved styles not read", e));
  }
  async #read() {
    this.items = readSaved(await invoke("quick_styles_get"));
    this.waiting = !!this.#old && !localStorage.getItem(SHOWN);
  }
  /** The file was changed from Settings (dev.ts). */
  async reread() {
    await this.#ready;
    await this.#read();
  }

  /** The arrow look that had the mode in 0.4.4, before Stack was a tool. It's kept in the file, as
   *  what shows that it was found, but isn't among the arrow's looks. */
  #old = $derived(this.items.stack?.length ? null : (this.items.arrow?.find(isStackLook) ?? null));
  /** The Stack tool (stack.ts) was found. The file has a look under its name for that. */
  unlocked = $derived(!!this.items.stack?.length || !!this.#old);
  /** It was found in 0.4.4, and its button hasn't been shown yet. */
  waiting = $state(false);

  of = (t: StyledTool): Own[] => (this.items[t] ?? []).filter((o) => o !== this.#old);

  /** Stack goes in the toolbar, if it isn't there. */
  async unlock() {
    await this.#ready;
    if (this.unlocked) return;
    await this.#set("stack", [{ name: STACK_NAME, look: defaultStyles().stack }]);
  }

  /** Keeps a look under a plain name. Null if it's there already. */
  async add(t: StyledTool, look: Look): Promise<Own | null> {
    await this.#ready; // never save over styles that couldn't be read
    if (this.of(t).some((o) => sameLook(o.look, look))) return null;
    // Never the name that finds Stack, which would hide it as 0.4.4's look (`#old`).
    const named = styleName(t, look);
    const name = t === "arrow" && isStackLook({ name: named }) ? styleName(t, { ...look, label: "none" }) : named;
    const own = { name: freeName(name, this.of(t).map((o) => o.name)), look };
    await this.#set(t, [...this.of(t), own]);
    return own;
  }

  /** Puts a removed one back where it was. */
  async putBack(t: StyledTool, own: Own, at: number) {
    await this.#ready;
    await this.#set(t, this.of(t).toSpliced(at, 0, own));
  }

  async remove(t: StyledTool, own: Own) {
    await this.#ready;
    await this.#set(t, this.of(t).filter((o) => o !== own));
  }

  /** Gives a style a new name. An empty one keeps the old. */
  async rename(t: StyledTool, own: Own, to: string): Promise<Own> {
    await this.#ready;
    const name = to.trim().slice(0, NAME_MAX);
    if (!name || name === own.name) return own;
    const next = { ...own, name };
    await this.#set(t, this.of(t).map((o) => (o === own ? next : o)));
    return next;
  }

  /** Moves a style to another place among its tool's. */
  async move(t: StyledTool, own: Own, to: number) {
    await this.#ready;
    const rest = this.of(t).filter((o) => o !== own);
    const next = rest.toSpliced(to, 0, own);
    if (next.some((o, i) => o !== this.of(t)[i])) await this.#set(t, next);
  }

  async #set(t: StyledTool, own: Own[]) {
    const was = this.items;
    this.items = { ...was, [t]: t === "arrow" && this.#old ? [this.#old, ...own] : own }; // at once, so a dragged one doesn't jump back
    try {
      await invoke("quick_styles_set", { styles: toSave(this.items) });
    } catch (e) {
      this.items = was;
      throw e;
    }
  }
}
