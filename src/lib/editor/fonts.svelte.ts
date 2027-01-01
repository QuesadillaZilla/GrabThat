// The fonts on this computer, and the ones used lately.
import { invoke } from "@tauri-apps/api/core";
import { FONTS } from "./doc";

const KEY = "grabthat.fonts";
const KEPT = 5;
const own = (font: string) => FONTS.some((f) => f.id === font);

class Fonts {
  /** Every family there is, by name; null until they've been listed. */
  all = $state.raw<string[] | null>(null);
  recent = $state.raw<string[]>([]);
  #names = $derived(new Set(this.all?.map((n) => n.toLowerCase())));
  #asked = false;

  constructor() {
    try {
      const was: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      if (Array.isArray(was)) this.recent = was.filter((n) => typeof n === "string").slice(0, KEPT);
    } catch {
      // Not ours to read: start again.
    }
  }

  /** Lists them, the first time they're needed. */
  load() {
    if (this.#asked) return;
    this.#asked = true;
    invoke<string[]>("font_families").then(
      (all) => (this.all = all),
      (e) => {
        this.#asked = false;
        console.error("fonts not listed", e);
      },
    );
  }

  /** Whether text in it shows in the system's font instead. Not until the fonts are known. */
  missing = (font: string) => !own(font) && !!this.all && !this.#names.has(font.toLowerCase());

  used(font: string) {
    if (own(font)) return;
    this.recent = [font, ...this.recent.filter((f) => f !== font)].slice(0, KEPT);
    localStorage.setItem(KEY, JSON.stringify(this.recent));
  }
}

export const fonts = new Fonts();
