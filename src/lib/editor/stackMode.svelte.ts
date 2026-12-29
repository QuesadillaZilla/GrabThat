// The switch of Tolerance Stack mode (stack.ts), which only shows with its look in hand.
import { invoke } from "@tauri-apps/api/core";
import { free } from "./canvasStore";
import { newId, type Ann } from "./doc";
import { inOrder, inStack, isSize, isStackLook, SEEN } from "./stack";
import type { Ed } from "./ed.svelte";
import { gapOf, HOW, howOf, isGap, sumOf, type How } from "./stackGap";
import { PICTURE, stackBook } from "./stackSheet";
import { sameLook, styleKeys, type Look } from "./styles";

/** What the side menu has for it: the gap offered or not, how it's worked out, and a color for each letter. */
type Settings = How & { gap: boolean; colors: boolean };
const KEY = "grabthat.toleranceStack.settings";
function saved(): Settings {
  const usual = { ...HOW, gap: true, colors: true };
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(Object.entries(usual).map(([k, v]) => [k, typeof was?.[k] === typeof v ? was[k] : v])) as Settings;
  } catch {
    return usual;
  }
}

export class StackMode {
  ed: Ed;
  #on = $state(localStorage.getItem("grabthat.toleranceStack") === "on");
  /** The how-to is showing (StackHowTo.svelte): as the mode was just found, or asked for. */
  teaching = $state<"found" | "help" | null>(null);
  set = $state(saved());
  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** The look that has the mode, if it's been made. */
  look = $derived.by(() => this.ed.own.of("arrow").find(isStackLook) ?? null);
  /** Settings that can be changed as a stack goes on: the arrows still to come keep them. */
  carries = (key: string) => isSize(key) || (key === "color" && !this.set.colors);
  /** Whether these settings are that look. Its words don't count, nor what it `carries`. */
  #isLook(now: Look): boolean {
    if (!this.look) return false;
    const { look } = this.look;
    const own = (l: Look) => Object.fromEntries(styleKeys(look).filter((k) => !this.carries(k)).map((k) => [k, l[k]]));
    return sameLook(own(now), own(look));
  }
  /** The next arrow would have it. */
  inHand = $derived.by(() => this.#isLook($state.snapshot(this.ed.st.styles.arrow) as Look));
  /** The one selected is in a stack, or is its gap. */
  picked = $derived.by(() => {
    const a = this.ed.st.selected;
    return !!a && (inStack(a) || isGap(a));
  });

  shows = $derived.by(() => {
    const { st } = this.ed;
    if (st.panelTool !== "arrow" || !this.look) return false;
    return st.selected ? this.picked || this.#isLook(st.lookOf("arrow")) : this.inHand;
  });
  get on() {
    return this.#on;
  }
  /** Arrows drawn now join the stack. */
  drawing = $derived(this.#on && this.inHand);

  /** The arrow just drawn: its tip starts the next one. Once it's clicked, its tip can be pulled
   *  like any other's. */
  fresh = $state<string | null>(null);
  /** The tip of the last arrow, which the next one has to line up with. */
  get last() {
    const a = this.drawing ? inOrder(this.ed.st.doc.anns).at(-1) : null;
    return a ? { x: a.x2, y: a.y2 } : null;
  }
  /** The tip of the last arrow, if `p` is on it and the next one would start there. */
  tip(p: { x: number; y: number }) {
    const { st } = this.ed;
    if (!this.drawing || st.tool !== "arrow") return null;
    const a = inOrder(st.doc.anns).at(-1);
    if (!a || (st.selectedIds.includes(a.id) && this.fresh !== a.id)) return null;
    return Math.hypot(p.x - a.x2, p.y - a.y2) * st.zoom <= 10 ? { x: a.x2, y: a.y2 } : null;
  }

  /** The gap so far, shown faintly until it's kept or the next arrow moves it. */
  gap = $derived.by(() => {
    const { st } = this.ed;
    return this.set.gap && this.drawing && st.tool === "arrow" && !st.textEdit ? gapOf($state.snapshot(st.doc.anns) as Ann[], "", howOf(this.set)) : null;
  });
  /** Whether `p` is on its line. */
  onGap({ x, y }: { x: number; y: number }): boolean {
    const g = this.gap;
    const near = 8 / this.ed.st.zoom;
    return !!g && x > Math.min(g.x1, g.x2) - near && x < Math.max(g.x1, g.x2) + near && y > Math.min(g.y1, g.y2) - near && y < Math.max(g.y1, g.y2) + near;
  }
  /** As offered, or where it was dragged. */
  keep = (gap = this.gap) => {
    if (gap) this.ed.s.addAnn({ ...gap, id: newId() });
  };

  /** Shows the how-to, unless it has been seen. */
  #teach() {
    if (localStorage.getItem(SEEN)) return;
    localStorage.setItem(SEEN, "yes");
    this.teaching = "found";
  }

  flip = () => {
    this.#on = !this.#on;
    localStorage.setItem("grabthat.toleranceStack", this.#on ? "on" : "off");
    // On, with something else in hand since: the look comes back.
    if (this.#on && !this.inHand && this.look) Object.assign(this.ed.st.styles.arrow, this.look.look);
    if (this.#on) this.#teach();
  };

  /** From the how-to: its arrow comes to hand, with the mode on. */
  start = () => {
    this.teaching = null;
    if (this.ed.st.tool !== "arrow") this.ed.pickTool("arrow");
    if (!this.#on || !this.inHand) {
      this.#on = false;
      this.flip();
    }
  };

  /** The gap that was kept, if any. It has its own way of being worked out, kept with the picture. */
  kept = $derived.by(() => this.ed.st.doc.anns.find(isGap) ?? null);
  how = $derived<How>(howOf(this.kept?.gap ?? this.set));
  /** What it comes to, for the side menu. */
  sum = $derived.by(() => sumOf($state.snapshot(this.ed.st.doc.anns) as Ann[], this.how.way));

  #save(to: Partial<Settings>) {
    Object.assign(this.set, to);
    localStorage.setItem(KEY, JSON.stringify(this.set));
  }
  /** For the gap that's there and the ones to come. */
  setHow(to: Partial<How>) {
    this.#save(to);
    const id = this.kept?.id;
    if (id) this.ed.s.commit((d) => d.anns.forEach((a) => a.id === id && isGap(a) && Object.assign(a.gap!, to)));
    else this.ed.scene.renderUi();
  }
  /** Saves the stack as an Excel workbook with its picture, asking where. */
  toExcel = async () => {
    const { st } = this.ed;
    const parts = stackBook($state.snapshot(st.doc.anns) as Ann[], st.outW, st.outH);
    if (!parts || !st.info) return;
    const { id } = st.info;
    try {
      const canvas = this.ed.scene.renderOut(st.doc.canvas.scale);
      const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      free(canvas);
      if (!png) throw "the picture is too big";
      // One body: how long the words are, the words, and the picture.
      const words = new TextEncoder().encode(JSON.stringify({ id, parts, picture: PICTURE }));
      const body = await new Blob([new Uint32Array([words.length]), words, png]).arrayBuffer();
      const name = await invoke<string | null>("stack_export", new Uint8Array(body));
      if (name) st.flash(`Saved ${name}`);
    } catch (e) {
      st.flash(`Couldn't save the spreadsheet: ${e}`, 6000);
    }
  };
  /** Off, it isn't offered, and one that was kept goes. */
  flipGap = () => {
    const off = this.set.gap || !!this.kept;
    this.#save({ gap: !off });
    if (off && this.kept) this.ed.s.removeAnn(this.kept.id);
    else this.ed.scene.renderUi();
  };
  flipColors = () => {
    const colors = !this.set.colors;
    const held = this.inHand;
    this.#save({ colors });
    if (colors && held && this.look) this.ed.st.styles.arrow.color = this.look.look.color as string;
  };

  /** The look was just given its name: the arrow tool has it in hand. What's drawn stays as it is. */
  take() {
    const { ed } = this;
    if (!this.look) return;
    if (ed.st.tool !== "arrow") ed.pickTool("arrow");
    ed.st.selectedId = null;
    Object.assign(ed.st.styles.arrow, this.look.look);
    ed.scene.render();
    this.#teach();
  }
}
