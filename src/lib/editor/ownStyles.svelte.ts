// Quick Styles you've saved yourself, kept by the app in a file of their own.
import { invoke } from "@tauri-apps/api/core";
import { stackLook } from "./stack";
import { freeName, NAME_MAX, styleName } from "./styleNames";
import { readSaved, sameLook, toSave, type Look, type Own, type Saved, type StyledTool } from "./styles";

export class OwnStyles {
  items = $state.raw<Saved>({});
  #ready: Promise<void>;

  constructor() {
    this.#ready = invoke("quick_styles_get").then((d) => {
      const saved = readSaved(d);
      this.items = saved.arrow ? { ...saved, arrow: saved.arrow.map(stackLook) } : saved;
    });
    this.#ready.catch((e) => console.error("saved styles not read", e));
  }

  of = (t: StyledTool): Own[] => this.items[t] ?? [];

  /** One name sets the color of an arrow (stack.ts). */
  #named = (t: StyledTool, own: Own) => (t === "arrow" ? stackLook(own) : own);

  /** Keeps a look under a plain name. Null if it's there already. */
  async add(t: StyledTool, look: Look): Promise<Own | null> {
    await this.#ready; // never save over styles that couldn't be read
    if (this.of(t).some((o) => sameLook(o.look, look))) return null;
    const own = this.#named(t, { name: freeName(styleName(t, look), this.of(t).map((o) => o.name)), look });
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
    const next = this.#named(t, { ...own, name });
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
    this.items = { ...was, [t]: own }; // at once, so a dragged one doesn't jump back
    try {
      await invoke("quick_styles_set", { styles: toSave(this.items) });
    } catch (e) {
      this.items = was;
      throw e;
    }
  }
}
