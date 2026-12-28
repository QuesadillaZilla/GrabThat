// The colors: which one is open in the panel, the big picker, the dropper, and the recent and
// saved colors, kept by the app in a file of their own (PRD ED-53, ED-38).
import { invoke } from "@tauri-apps/api/core";
import { mainColors, neverClear, readKept, sameForm, SAVED_MAX, solid, toHex, withRecent, type Kept } from "./color";
import { free } from "./canvasStore";
import type { Ed } from "./ed.svelte";

/** A color that can be changed: a tile in the panel. */
export type Target = {
  id: string;
  label: string;
  value: string | null;
  /** The selected items differ in it. */
  mixed?: boolean;
  allowNone?: boolean;
  /** None means the app picks one that fits. */
  auto?: boolean;
  /** It can't be see-through. */
  opaque?: boolean;
  /** `live` in the middle of a drag. */
  set: (c: string | null, live: boolean) => void;
};

export type ColorTab = "Colors" | "Picture" | "Recent" | "Saved";
export const MAIN = ["#FF3B30", "#FF9F0A", "#FFD60A", "#30D158", "#0A84FF", "#BF5AF2", "#1C1C1E", "#FFFFFF"];

export class Colors {
  ed: Ed;
  /** The color open in the panel. */
  target = $state.raw<Target | null>(null);
  /** The big picker is showing. */
  mixing = $state(false);
  tab = $state<ColorTab>("Colors");
  /** A color that was just saved, for the panel to point out among the saved ones. */
  fresh = $state.raw<string | null>(null);
  /** The dropper just picked a color: the tile it goes into shows it land. */
  landing = $state(false);
  /** The dropper is in hand. */
  dropping = $state(false);
  kept = $state.raw<Kept>({ recent: [], saved: [] });
  #ready: Promise<void>;
  /** A color picked with nothing to put it on: the next thing drawn gets it. */
  #next: string | null = null;
  #used: ReturnType<typeof setTimeout> | undefined;
  #waiting: string | null = null;

  constructor(ed: Ed) {
    this.ed = ed;
    this.#ready = invoke("colors_get").then((d) => {
      this.kept = readKept(d);
    });
    this.#ready.catch((e) => console.error("saved colors not read", e));
  }

  /** The value as it's written, or null for none or several. */
  now = $derived(this.target && !this.target.mixed ? sameForm(this.target.value) : null);

  /** Plain, not state: what's read while a tile goes away is state as it was before. */
  #open: string | null = null;
  open(t: Target) {
    this.#open = t.id;
    this.target = t;
  }
  /** A tile's colors went away: closed, unless another one's are open by now. */
  gone(id: string) {
    if (this.#open === id) this.close();
  }
  close = () => {
    this.#keepUsed();
    this.#open = null;
    this.target = null;
    this.mixing = false;
  };

  /** Puts a color on what's open. */
  set(c: string | null, live = false) {
    const t = this.target;
    if (!t || (!c && !t.allowNone)) return;
    if (c && t.opaque) c = solid(c);
    t.set(c, live);
    if (c) this.used(c, live);
  }

  // ---- Recent and saved ------------------------------------------------------------------------

  /** Notes a color as used. A drag goes through many, so there it's once it has settled. */
  used(c: string, live = false) {
    this.#waiting = c;
    clearTimeout(this.#used);
    if (!live) return this.#keepUsed();
    this.#used = setTimeout(this.#keepUsed, 900);
  }
  /** It was taken back before it settled. */
  unused() {
    this.#waiting = null;
  }
  #keepUsed = () => {
    const c = this.#waiting;
    this.#waiting = null;
    clearTimeout(this.#used);
    // One that's there already keeps its place while the list is in sight, so it doesn't jump.
    if (!c || (this.target && this.tab === "Recent" && this.kept.recent.includes(c)) || this.kept.recent[0] === c) return;
    this.#keep((k) => ({ ...k, recent: withRecent(k.recent, c) })).catch((e) => console.error("recent colors not saved", e));
  };

  /** Adds a color to the saved ones, and shows it there. */
  async save(c: string | null) {
    const { st } = this.ed;
    if (!c) return;
    if (this.kept.saved.includes(c)) {
      this.#show(c);
      return st.flash("Already in your saved colors");
    }
    if (this.kept.saved.length >= SAVED_MAX) return st.flash(`${SAVED_MAX} colors is the most you can save`);
    if (await this.#trySave([...this.kept.saved, c], "Color saved")) this.#show(c);
  }
  #show(c: string) {
    this.tab = "Saved";
    this.fresh = c;
  }

  async forget(c: string) {
    const was = this.kept.saved;
    await this.#trySave(
      was.filter((x) => x !== c),
      "Color removed",
      () => this.#trySave(was, "Color is back"),
    );
  }

  async #trySave(saved: string[], done: string, undo?: () => void) {
    const { st } = this.ed;
    try {
      await this.#keep((k) => ({ ...k, saved }));
      st.flash(done, undo ? 5000 : 1800, undo ?? null);
      return true;
    } catch (e) {
      st.flash(`Couldn't save your colors: ${e}`, 5000);
      return false;
    }
  }

  async #keep(change: (k: Kept) => Kept) {
    await this.#ready; // never save over colors that couldn't be read
    const was = this.kept;
    this.kept = change(was);
    try {
      await invoke("colors_set", { colors: this.kept });
    } catch (e) {
      this.kept = was;
      throw e;
    }
  }

  /** The six main colors of the open capture, as it looks now. */
  picture = $derived.by(() => {
    if (this.ed.st.info == null || this.tab !== "Picture" || !this.target) return [];
    const from = this.ed.scene.cutCanvas;
    if (!from?.width) return [];
    // Single pixels, never blended ones: those would be colors that aren't in it.
    const k = Math.min(1, 200 / Math.max(from.width, from.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(from.width * k));
    c.height = Math.max(1, Math.round(from.height * k));
    const cx = c.getContext("2d", { willReadFrequently: true })!;
    cx.imageSmoothingEnabled = false;
    cx.drawImage(from, 0, 0, c.width, c.height);
    return mainColors(cx.getImageData(0, 0, c.width, c.height).data);
  });

  // ---- The dropper -------------------------------------------------------------------------------

  /** The finished picture, as it would be saved, to read pixels from. */
  #sheet: HTMLCanvasElement | null = null;

  startDrop = () => {
    const { st } = this.ed;
    if (this.dropping) return this.endDrop();
    if (!st.info || st.polyPts) return;
    if (st.bare()) return st.flash("Finish cropping or cutting first");
    if (st.tool === "words") this.ed.words.back();
    this.ed.ptr.ghost(null);
    this.redrawSheet();
    this.dropping = true;
  };
  endDrop = () => {
    this.dropping = false;
    if (this.#sheet) free(this.#sheet);
    this.#sheet = null;
  };
  /** Again after the picture changed. */
  redrawSheet() {
    if (this.#sheet) free(this.#sheet);
    this.#sheet = this.ed.scene.renderOut(this.ed.st.doc.canvas.scale);
  }

  /** The size of a side of the finished picture's pixels, in the image's own. */
  get step() {
    return this.ed.st.outer.w / this.ed.st.outW;
  }
  /** The finished picture's pixel at a point of the image. */
  pixelAt(p: { x: number; y: number }) {
    const { outer: o, outW, outH } = this.ed.st;
    return { x: Math.floor(((p.x - o.x) * outW) / o.w), y: Math.floor(((p.y - o.y) * outH) / o.h) };
  }
  /** A square of pixels `n` on a side around one; what's past the edge is see-through. */
  around(at: { x: number; y: number }, n: number): ImageData | null {
    const half = (n - 1) / 2;
    return this.#sheet?.getContext("2d")?.getImageData(at.x - half, at.y - half, n, n) ?? null;
  }

  /** Puts a picked color where it goes: the color open in the panel, else the main color of
   *  what's selected or of the tool, else the next thing drawn. */
  drop(c: string) {
    const { st, s } = this.ed;
    this.#next = null;
    const key = mainKey(st.panelTool);
    const has = st.selected ? st.shared(key).length > 0 : !!st.panelTool && key in st.styles[st.panelTool];
    const hidden = (st.panelTool === "blur" && st.vals.mode !== "solid") || (st.panelTool === "area" && st.vals.fill !== "color");
    this.landing = true;
    setTimeout(() => (this.landing = false), 100);
    if (this.target) this.set(c);
    else {
      if (has && !hidden) s.setProp(key, neverClear(st.panelTool) ? solid(c) : c);
      else this.#next = c;
      this.used(c);
    }
    st.flash(this.#next ? `${c}, for the next thing you draw` : `Picked ${c}`);
    this.endDrop();
  }

  async copy(c: string) {
    const { st } = this.ed;
    this.endDrop();
    try {
      await invoke("copy_picture_text", { text: c });
      st.flash(`Copied ${c}`);
    } catch (e) {
      st.flash(`Couldn't copy: ${e}`);
    }
  }

  /** Gives a tool that was just picked the color waiting for it. */
  useNext() {
    const { st } = this.ed;
    const t = st.tool;
    if (!this.#next || t === "select" || !st.panelTool) return;
    const style = st.styles[st.panelTool] as Record<string, unknown>;
    const key = mainKey(st.panelTool);
    if (!(key in style) || t === "blur" || t === "area" || t === "spotlight") return;
    style[key] = neverClear(t) ? solid(this.#next) : this.#next;
    this.#next = null;
  }
}

/** The setting that's a tool's main color. */
const mainKey = (t: string | null) => (t === "callout" ? "fill" : t === "spotlight" ? "dim" : "color");

/** A pixel as a color code, or null if there's nothing there. */
export function pixelHex(d: Uint8ClampedArray, i = 0): string | null {
  return d[i + 3] ? toHex({ r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] / 255 }) : null;
}
