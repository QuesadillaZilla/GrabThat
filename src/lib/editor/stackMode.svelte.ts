// The Stack tool (stack.ts) at work: whether it has been found, the gap it offers and its settings.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { free } from "./canvasStore";
import { newId, type Ann, type LineAnn } from "./doc";
import { STANDARD, colorOf, inOrder, inStack, isSize, PALETTES, paletteIn, repaint, SEEN, SHOWN, type Palette } from "./stack";
import type { Ed } from "./ed.svelte";
import { gapOf, HOW, howOf, isGap, sumOf, type How, type Says, type Way } from "./stackGap";
import { join, joins, leave } from "./stackJoin";
import { dashAll, jointAt, placeOf } from "./stackOrder";
import { PICTURE, stackBook } from "./stackSheet";
import { defaultStyles, type Styles } from "./styles";
import { still } from "../motion";
import { TOOLS } from "./tools";

/** What the side menu has for it: the gap offered or not, how it's worked out, a color for each
 *  letter and from which palette, and a dashed line at each joint. */
type Settings = How & { gap: boolean; colors: boolean; palette: string; dashes: boolean };
/** The tool coming into the toolbar (StackEntrance.svelte): the look it's drawn from, that look's
 *  picture in the side panel if it's there, and whether a click or a key skips to the end. */
export type Entrance = { look: Styles["arrow"]; tile: Element | null; skips: boolean };
const KEY = "grabthat.toleranceStack.settings";
function saved(): Settings {
  const usual = { ...HOW, gap: true, colors: true, palette: STANDARD.id, dashes: false };
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(Object.entries(usual).map(([k, v]) => [k, typeof was?.[k] === typeof v ? was[k] : v])) as Settings;
  } catch {
    return usual;
  }
}

export class StackMode {
  ed: Ed;
  /** The how-to is showing (StackHowTo.svelte): as it was just found, or asked for. */
  teaching = $state<"found" | "help" | null>(null);
  set = $state(saved());
  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** It's in the toolbar once it's found: an arrow look was given its name. */
  tools = $derived.by(() => (this.ed.own.unlocked && !this.ed.own.waiting ? TOOLS : TOOLS.filter((t) => t.id !== "stack")));
  /** Settings that can be changed as a stack goes on: the arrows still to come keep them. */
  carries = (key: string) => isSize(key) || (key === "color" && !this.set.colors);
  /** The one selected is in a stack, or is its gap. */
  picked = $derived.by(() => {
    const a = this.ed.st.selected;
    return !!a && (inStack(a) || isGap(a));
  });

  /** Arrows drawn now join the stack. */
  drawing = $derived.by(() => this.ed.st.tool === "stack");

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
    if (!this.drawing) return null;
    const a = inOrder(st.doc.anns).at(-1);
    if (!a || (st.selectedIds.includes(a.id) && this.fresh !== a.id)) return null;
    return Math.hypot(p.x - a.x2, p.y - a.y2) * st.zoom <= 10 ? { x: a.x2, y: a.y2 } : null;
  }

  /** The gap so far, shown faintly until it's kept or the next arrow moves it. */
  gap = $derived.by(() => {
    const { st } = this.ed;
    return this.set.gap && this.drawing && !st.textEdit ? gapOf($state.snapshot(st.doc.anns) as Ann[], "", howOf(this.set)) : null;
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

  done = () => (this.teaching = null);

  entrance = $state.raw<Entrance | null>(null);
  /** Its button is there to see: not yet while it's on its way. */
  landed = $state(true);
  #then = { land() {}, end() {} };
  land = () => {
    this.landed = true;
    this.#then.land();
  };
  end = () => {
    this.entrance = null;
    this.#then.end();
  };
  /** Plays it, with what to do as it lands and once it's over. */
  #enter(e: Entrance, land = () => {}, end = () => {}) {
    this.#then = { land, end };
    if (still()) return land(), end();
    this.landed = false;
    this.entrance = e;
  }

  /** From the how-to: its tool comes to hand. */
  start = () => {
    this.done();
    if (!this.drawing) this.ed.pickTool("stack");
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
  /** What its choices show as picked: the gap's label, or none without a gap, and the math. */
  gapSays = $derived.by<Says | "none">(() => {
    const { math, says } = this.how;
    return !this.set.gap && !this.kept ? "none" : !math && says === "result" ? "off" : says;
  });
  mathNow = $derived.by<Way | "off">(() => (this.how.math ? this.how.way : "off"));
  /** The result can't be told without the math, so that comes on too. */
  pickGap(to: Says | "none") {
    if ((to === "none") === (this.gapSays !== "none")) this.flipGap();
    if (to !== "none") this.setHow({ says: to, ...(to === "result" && !this.how.math ? { math: true } : {}) });
  }
  /** What the next arrow gets its color from: the palette the picture's stack has, or else the one
   *  picked last. None with a color of your own. */
  get palette(): Palette | false {
    return this.set.colors && (paletteIn(this.ed.st.doc.anns) ?? PALETTES.find((p) => p.id === this.set.palette) ?? STANDARD);
  }
  /** Picks a palette, which the arrows that are there get too, or `null` for a color of your own. */
  pickPalette = (id: string | null) => {
    const [to, own] = [PALETTES.find((p) => p.id === id), !this.set.colors];
    this.#save(to ? { colors: true, palette: to.id } : { colors: false });
    if (to && this.ed.st.doc.anns.some(inStack)) this.ed.s.commit((d) => repaint(d.anns, to, own || undefined));
  };
  /** Dashed lines at the joints that are there and the ones to come. `dash` changes a single one. */
  flipDashes = () => {
    const dashes = !this.set.dashes;
    this.#save({ dashes });
    if (this.ed.st.doc.anns.some(inStack)) this.ed.s.commit((d) => dashAll(d.anns, dashes));
  };

  /** Puts the picked arrows in the stack, one after another, as they're layered. */
  join = () => {
    const { st, s } = this.ed;
    const { stack } = $state.snapshot(st.styles);
    const style = { ...stack, width: stack.width * st.px, size: stack.size * st.px };
    const ids = new Set(st.selectedIds);
    s.commit((d) => {
      for (const a of [...d.anns]) {
        if (!ids.has(a.id) || !joins(a, d.anns)) continue;
        join(a, d.anns, style, this.palette);
        if (this.set.dashes) a.joint = null; // holdJoints puts it on the tip before
      }
    });
  };
  leave = () => {
    const ids = new Set(this.ed.st.selectedIds);
    this.ed.s.commit((d) => {
      const out = d.anns.filter((a) => ids.has(a.id) && inStack(a) && !a.locked) as LineAnn[];
      this.ed.s.closeStack(d, out.map((a) => a.id));
      out.forEach(leave);
    });
  };

  /** The place in the order of the arrow that's selected, if it's one that can be moved. */
  place = $derived.by(() => {
    const a = this.ed.st.single;
    return a && inStack(a) && !a.locked ? placeOf(this.ed.st.doc.anns, a.id) : null;
  });
  /** Moves it one place earlier (-1) or later (1), if there is one. */
  shift = (by: -1 | 1) => {
    const { place } = this;
    const to = (place?.at ?? 0) + by;
    if (place && to >= 0 && to < place.of) this.put(this.ed.st.single!.id, to);
  };
  /** Puts one at a place in the order (from 0), and they all slide there: it from `off` where it was. */
  put(id: string, to: number, off = { x: 0, y: 0 }) {
    const { st, s, scene } = this.ed;
    const was = new Map(st.doc.anns.filter(inStack).map((a) => [a.id, a.id === id ? { x: a.x1 + off.x, y: a.y1 + off.y } : { x: a.x1, y: a.y1 }]));
    s.setPlace(id, to);
    scene.glide(st.doc.anns.filter(inStack).map((a) => ({ id: a.id, x: was.get(a.id)!.x - a.x1, y: was.get(a.id)!.y - a.y1 })));
  }

  /** The arrow that starts at the joint at `p`, if it's on one between two of them. */
  jointAt(p: { x: number; y: number }): LineAnn | null {
    const { st } = this.ed;
    const j = jointAt(st.doc.anns, p);
    return j && j.at && j.off * st.zoom <= 14 ? (inOrder(st.doc.anns)[j.at] ?? null) : null;
  }
  /** Draws a dashed line at the joint where that arrow starts, or takes it away. */
  dash = (id: string) =>
    this.ed.s.commit((d) => {
      const a = d.anns.find((x) => x.id === id);
      if (a && inStack(a)) a.joint = a.joint === undefined ? null : undefined;
    });

  /** Shows the tool to someone who found it in 0.4.4: only its button, as they know how it works. */
  welcome() {
    localStorage.setItem(SHOWN, "yes");
    this.ed.own.waiting = false;
    // Said as it lands: before that, the card is where the words go.
    const say = () => this.ed.st.flash("Tolerance Stack is a tool of its own now. Press G to use it", 5000);
    this.#enter({ look: { ...defaultStyles().arrow, color: colorOf(1) }, tile: null, skips: false }, say);
  }

  /** An arrow look was just given the name: the tool is made from it and comes to hand, with the
   *  how-to unless it has been seen. What's drawn stays as it is. */
  async take(look: Styles["arrow"], tile: Element | null) {
    const { own, pickTool } = this.ed;
    const pick = () => pickTool("stack");
    const teach = () => {
      if (localStorage.getItem(SEEN)) return;
      localStorage.setItem(SEEN, "yes");
      this.teaching = "found";
    };
    if (own.unlocked) return pick(), teach();
    // Picked as it lands: until then the panel keeps the look it's coming from.
    this.#enter({ look, tile, skips: true }, () => own.unlocked && pick(), () => own.unlocked && teach());
    try {
      await own.unlock();
      emit("styles:changed").catch(() => {}); // for the Library, if it was switched off (dev.ts)
    } catch (e) {
      this.entrance = null;
      this.landed = true;
      throw e;
    }
  }
}
