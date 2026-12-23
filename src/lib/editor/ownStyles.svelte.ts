// Quick Styles you've saved yourself, kept by the app in a file of their own.
import { invoke } from "@tauri-apps/api/core";
import { readSaved, type Look, type Saved, type StyledTool } from "./styles";

export class OwnStyles {
  items = $state<Saved>({});
  #ready: Promise<void>;

  constructor() {
    this.#ready = invoke("quick_styles_get").then((d) => {
      this.items = readSaved(d);
    });
    this.#ready.catch((e) => console.error("saved styles not read", e));
  }

  of = (t: StyledTool): Look[] => this.items[t] ?? [];

  /** Keeps a look. False if it's there already. */
  async add(t: StyledTool, look: Look, at = this.of(t).length): Promise<boolean> {
    await this.#ready; // never save over styles that couldn't be read
    const same = JSON.stringify(look);
    if (this.of(t).some((l) => JSON.stringify(l) === same)) return false;
    await this.#save({ ...this.items, [t]: this.of(t).toSpliced(at, 0, look) });
    return true;
  }

  async remove(t: StyledTool, i: number) {
    await this.#ready;
    await this.#save({ ...this.items, [t]: this.of(t).toSpliced(i, 1) });
  }

  async #save(next: Saved) {
    await invoke("quick_styles_set", { styles: $state.snapshot(next) });
    this.items = next;
  }
}
