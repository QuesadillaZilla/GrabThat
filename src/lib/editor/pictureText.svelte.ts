// Selecting and copying the words in the picture (PRD OC-3), as in Preview. The original is read
// once; the words are then followed through any turn and cuts, without the ones that are hidden.

import { painted } from "./pictures";
import { coverage } from "./painted";
import { invoke } from "@tauri-apps/api/core";
import Konva from "konva";
import type { Rect } from "./doc";
import { around } from "./lineup";
import { onPage } from "./redactScan.svelte";
import { lineBox } from "./render";
import { arrange, between, dragged, hider, strips, textOf, wordAt, type Page, type RawLine } from "./words";
import type { Ed } from "./ed.svelte";

type P = { x: number; y: number };
type Spot = Rect & { url: string };

export class PictureText {
  ed: Ed;
  #read = $state.raw<{ id: number; page: Page } | null>(null);
  busy = $state(false);
  error = $state<string | null>(null);
  /** The words the selection was started and ended at. */
  #ends = $state.raw<[number, number] | null>(null);
  #drag: { p: P; word: number; moved: boolean; link: Spot | null } | null = null;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  #page = $derived.by(() => (this.#read && this.#read.id === this.ed.st.info?.id ? this.#read.page : null));

  /** Where each word is on the page, or null for one that can't be seen. */
  #boxes = $derived.by<(Rect | null)[]>(() => {
    const { st } = this.ed;
    if (!this.#page || st.tool !== "words") return [];
    const place = onPage(this.ed);
    const hidden = hider(st.doc, (a) => lineBox(a, st.px), (p) => {
      const part = painted(p.painted!);
      return part ? coverage(st.doc, p, part) : null;
    });
    return this.#page.words.map((w) => {
      const r = place(w);
      // Smaller than it was: a cut went through it, and took some of its letters.
      return r && Math.abs(r.w + r.h - w.w - w.h) < 2 && !hidden(r) ? r : null;
    });
  });

  /** The words selected, by number. */
  #picked = $derived.by(() => (this.#page && this.#ends ? between(this.#page, ...this.#ends).filter((i) => this.#boxes[i]) : []));

  /** What can be clicked: links with nothing of them hidden. */
  #links = $derived.by<Spot[]>(() => {
    const page = this.#page;
    if (!page) return [];
    return page.lines.flatMap((l, n) =>
      l.links.flatMap((k) => {
        const boxes = page.words.flatMap((w, i) => (w.line === n && w.at >= k.from && w.at <= k.to ? [this.#boxes[i]] : []));
        return boxes.length && boxes.every((b) => b) ? [{ ...around(boxes as Rect[]), url: k.url }] : [];
      }),
    );
  });

  selected = $derived(this.#page ? textOf(this.#page, this.#picked) : "");
  /** Whether there's anything to copy. */
  any = $derived(this.#boxes.some((b) => b));
  done = $derived(!!this.#page);

  /** Starts selecting, or stops. */
  toggle = () => this.ed.pickTool(this.ed.st.tool === "words" ? "select" : "words");

  // ---- Following the text (./region.ts) ----------------------------------------------------------

  /** Where every word is, hidden or not. */
  #everywhere(): (Rect | null)[] {
    if (!this.#page) return [];
    const place = onPage(this.ed);
    return this.#page.words.map((w) => place(w));
  }

  /** What tells the strips over the words a drag goes over, a bit larger than them; null where
   *  there are none. Good while the picture stays as it is. */
  follower(room: number) {
    const page = this.#page;
    if (!page) return null;
    const boxes = this.#everywhere();
    const side = this.ed.st.doc.turn.q % 2 === 1;
    const over = (picked: number[]) => (picked.length ? strips(page, boxes, picked, side, room) : null);
    return {
      drag: (p: P, q: P) => over(dragged(page, boxes, p, q, side)),
      /** Over the words whose middles are in a box. */
      within: (r: Rect) =>
        over(boxes.flatMap((b, i) => (b && b.x + b.w / 2 > r.x && b.x + b.w / 2 < r.x + r.w && b.y + b.h / 2 > r.y && b.y + b.h / 2 < r.y + r.h ? [i] : []))),
    };
  }

  #reading: { id: number; done: Promise<void> } | null = null;

  /** Reads the open capture, unless it has been. */
  read(): Promise<void> {
    const id = this.ed.st.info?.id;
    if (id === undefined || this.#read?.id === id) return Promise.resolve();
    if (this.#reading?.id !== id) {
      const now = { id, done: this.#readNow(id).finally(() => this.#reading === now && (this.#reading = null)) };
      this.#reading = now;
    }
    return this.#reading!.done;
  }

  async #readNow(id: number) {
    this.#ends = null;
    this.error = null;
    this.busy = true;
    const open = () => this.ed.st.info?.id === id;
    try {
      const raw = await invoke<RawLine[]>("editor_words");
      if (open()) this.#read = { id, page: arrange(raw) };
    } catch (e) {
      if (open()) this.error = String(e);
    }
    if (open()) this.busy = false;
    this.ed.scene.renderUi();
  }

  // ---- The pointer ------------------------------------------------------------------------------

  #linkAt = (p: P) => this.#links.find((l) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h) ?? null;

  #wordAt = (p: P) => (this.#page ? wordAt(this.#page, this.#boxes, p, this.ed.st.doc.turn.q % 2 === 1) : -1);

  down(p: P, e: MouseEvent) {
    const word = this.#wordAt(p);
    if (word < 0) return;
    if (e.shiftKey && this.#ends) this.#select(this.#ends[0], word);
    else if (e.detail === 2) this.#select(word, word);
    else if (e.detail > 2) {
      const { words } = this.#page!;
      const same = words.flatMap((w, i) => (w.line === words[word].line ? [i] : []));
      this.#select(same[0], same.at(-1)!);
    } else {
      this.#ends = null;
      this.#drag = { p, word, moved: false, link: this.#linkAt(p) };
      this.ed.scene.renderUi();
    }
  }

  move(p: P, e: MouseEvent) {
    const d = this.#drag;
    if (!d) return;
    if (!(e.buttons & 1)) return void (this.#drag = null); // let go outside the window
    if (!d.moved && Math.hypot(p.x - d.p.x, p.y - d.p.y) * this.ed.st.zoom < 4) return;
    d.moved = true;
    this.#select(d.word, this.#wordAt(p));
  }

  /** The Mac's own pointers, which mean words and links everywhere. */
  cursor = (p: P) => (this.#drag ? "text" : this.#linkAt(p) ? "pointer" : this.any ? "text" : "");

  up() {
    const d = this.#drag;
    this.#drag = null;
    if (d?.link && !d.moved) this.#open(d.link.url);
  }

  /** GrabThat asks first, and says where it goes. */
  #open(url: string) {
    invoke("open_picture_link", { url }).catch((e) => this.ed.st.flash(String(e)));
  }

  #select(a: number, b: number) {
    this.#ends = [a, b];
    this.ed.scene.renderUi();
  }

  selectAll = () => {
    if (this.any) this.#select(0, this.#page!.words.length - 1);
  };

  /** Esc: lets go of the selection, then stops. */
  back = () => {
    if (!this.#ends) return this.ed.pickTool("select");
    this.#ends = null;
    this.ed.scene.renderUi();
  };

  // ---- Copying ----------------------------------------------------------------------------------

  copy = () => this.#copy(this.selected);

  copyAll = () => {
    if (this.#page) this.#copy(textOf(this.#page, this.#boxes.flatMap((b, i) => (b ? [i] : []))));
  };

  async #copy(text: string) {
    const { st } = this.ed;
    if (!text) return;
    const n = text.split(/\s+/).length;
    try {
      await invoke("copy_picture_text", { text });
      st.flash(`Copied ${n} ${n === 1 ? "word" : "words"}`);
    } catch (e) {
      st.flash(`Couldn't copy: ${e}`);
    }
  }

  // ---- On the picture ---------------------------------------------------------------------------

  /** The selection, and a dashed line under what can be clicked. */
  draw(layer: Konva.Layer) {
    const page = this.#page;
    if (!page) return;
    const k = 1 / this.ed.st.zoom;
    const byLine = new Map<number, Rect[]>();
    for (const i of this.#picked) {
      const { line } = page.words[i];
      byLine.set(line, [...(byLine.get(line) ?? []), this.#boxes[i]!]);
    }
    for (const boxes of byLine.values()) {
      const b = around(boxes);
      layer.add(new Konva.Rect({ name: "ui", x: b.x - k, y: b.y - k, width: b.w + k * 2, height: b.h + k * 2, cornerRadius: 2 * k, fill: "rgba(30,140,255,0.32)", listening: false }));
    }
    for (const l of this.#links)
      layer.add(new Konva.Line({ name: "ui", points: [l.x, l.y + l.h + k, l.x + l.w, l.y + l.h + k], stroke: "#1E8CFF", strokeWidth: 1.5 * k, dash: [4 * k, 3 * k], listening: false }));
  }
}
