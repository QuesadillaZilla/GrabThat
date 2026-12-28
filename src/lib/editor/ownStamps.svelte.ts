// Stamps you've added yourself: pictures kept by the app (stamps.rs), listed here by id.
import { RECENT_STAMPS, withStamp } from "./stamps";
import { invoke } from "@tauri-apps/api/core";
import { keepStamps, loadById } from "./pictures";

const RECENT = "grabthat.stamps";
function readRecent(): string[] {
  try {
    const d: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(d) ? d.filter((v) => typeof v === "string").slice(0, RECENT_STAMPS) : [];
  } catch {
    return [];
  }
}

export class OwnStamps {
  /** The stamps placed last, the app's and your own. */
  recent = $state.raw(readRecent());
  used(value: string) {
    this.recent = withStamp(this.recent, value);
    localStorage.setItem(RECENT, JSON.stringify(this.recent));
  }

  /** In the order they're shown, once their pictures are loaded. */
  ids = $state.raw<string[]>([]);
  #fetch: (id: string) => Promise<HTMLCanvasElement>;
  #ready: Promise<void>;

  constructor(fetch: (id: string) => Promise<HTMLCanvasElement>) {
    this.#fetch = fetch;
    this.#ready = invoke<string[] | null>("stamps_get").then((ids) => this.#show(ids ?? []));
    this.#ready.catch((e) => console.error("your stamps not read", e));
  }

  /** Adds image files the user picks, or the clipboard's image. Returns the new ones. */
  async add(paste: boolean): Promise<string[]> {
    await this.#ready; // never save over a list that couldn't be read
    const added = await invoke<string[]>("stamps_add", { paste });
    if (added.length) await this.#show([...this.ids, ...added]);
    return added;
  }

  /** Takes one off the list. Captures it's on keep it. */
  remove = (id: string) => this.#save(this.ids.filter((i) => i !== id));

  putBack = (id: string, at: number) => this.#save(this.ids.toSpliced(at, 0, id));

  async #save(ids: string[]) {
    await invoke("stamps_set", { ids });
    await this.#show(ids);
  }

  async #show(ids: string[]) {
    keepStamps(ids);
    await loadById(ids, this.#fetch);
    this.ids = ids;
  }
}
