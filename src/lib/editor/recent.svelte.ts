// The recent captures along the bottom of the editor (RecentTray.svelte shows them).

import { names } from "../names";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { Menu, PredefinedMenuItem } from "@tauri-apps/api/menu";
import { untrack } from "svelte";
import { dragOut } from "../dragOut";
import { givenName, nameOf, type Sort } from "../library";
import { savedSort } from "../SortToggle.svelte";
import { still } from "../motion";
import { ws } from "../viewState.svelte";
import { rgbaCanvas } from "./rgba";
import type { Ed } from "./ed.svelte";

export type Recent = { id: number; width: number; height: number; app: string; title: string; given: string; taken: string; thumb: string | null; thumb_rev: number };

/** About how many fit in the bar without scrolling. */
const IN_SIGHT = 8;

/** A preview at the size the bar shows it, on a Retina screen. At its full size (960 × 600) each
    takes ten times the memory, for as long as the editor is open. */
async function smaller(src: string): Promise<string> {
  const from = await createImageBitmap(await (await fetch(src)).blob());
  const k = Math.min(1, 300 / from.width, 192 / from.height);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(from.width * k));
  c.height = Math.max(1, Math.round(from.height * k));
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(from, 0, 0, c.width, c.height);
  from.close();
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done));
  c.width = 0; // gives its memory back
  if (!blob) throw new Error("no picture");
  return URL.createObjectURL(blob);
}

export class RecentList {
  ed: Ed;
  items = $state<Recent[]>([]);
  thumbs = $state<Record<number, string>>({});
  /** The file each preview was made from. */
  #from: Record<number, string> = {};
  /** Just added: these slide in, then leave this list. */
  fresh = $state<number[]>([]);
  /** The one just moved to the Trash: it slides out. */
  trashed = 0;
  /** The sort the list was last read with; null before the first time. */
  #read: Sort | null = null;
  sort = $state<Sort>(savedSort("grabthat.recentSort"));
  /** Open at first; then as it was left. */
  shown = $state(localStorage.getItem("grabthat.recentShown") !== "off");

  constructor(ed: Ed) {
    this.ed = ed;
  }

  toggle = () => {
    this.shown = !this.shown;
    localStorage.setItem("grabthat.recentShown", this.shown ? "on" : "off");
  };

  /** Picking a different sort reloads the list, and previews are made once in sight; call while the editor is being set up. */
  watch() {
    let seen: Sort | null = null;
    $effect(() => {
      const s = this.sort;
      if (seen !== null && s !== seen) untrack(this.refresh);
      seen = s;
    });
    $effect(() => {
      void this.items;
      if (ws.view === "editor" && this.shown) untrack(() => this.#draw());
    });
  }

  refresh = async () => {
    const { sort } = this;
    const items = await invoke<Recent[]>("editor_recent", { sort });
    // Opening the editor or sorting differently adds nothing.
    if (this.#read === sort && this.shown && !still()) {
      const had = new Set(this.items.map((r) => r.id));
      this.fresh = [...this.fresh, ...items.map((r) => r.id).filter((id) => !had.has(id))];
    }
    this.#read = sort;
    this.items = items;
    // Those that left the bar, but for one that may still be sliding out.
    const here = new Set([this.trashed, ...items.map((r) => r.id)]);
    for (const id of Object.keys(this.thumbs).map(Number)) {
      if (here.has(id)) continue;
      this.#show(id, null);
      delete this.#from[id];
    }
  };

  #drawing = false;
  /** Makes the previews that are missing or old: at once for those in sight, then one at a time,
      newest first. None while the bar is out of sight. */
  async #draw() {
    if (this.#drawing) return;
    this.#drawing = true;
    const tried = new Set<string>();
    while (ws.view === "editor" && this.shown) {
      const todo = this.items.filter((r) => !tried.has(this.#key(r)) && this.#from[r.id] !== this.#key(r));
      if (!todo.length) break;
      const now = todo.slice(0, tried.size ? 1 : IN_SIGHT);
      now.forEach((r) => tried.add(this.#key(r)));
      await Promise.all(now.map((r) => this.#make(r)));
    }
    this.#drawing = false;
  }

  async #make(r: Recent) {
    const key = this.#key(r);
    let url: string | null;
    if (r.thumb) {
      // The Library's preview, with edits, once saved.
      url = await smaller(key).catch((e) => (console.warn("recent preview not made smaller", e), key));
    } else {
      const buf = await invoke<ArrayBuffer>("editor_recent_thumb", { id: r.id }).catch(() => null);
      url = buf && rgbaCanvas(buf).toDataURL(); // null: not made yet; library:changed will bring it
    }
    if (url && this.items.some((x) => x.id === r.id)) {
      this.#from[r.id] = key;
      this.#show(r.id, url);
    } else if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
  }

  /** What a preview is made from; it changes when the preview does. */
  #key = (r: Recent) => (r.thumb ? `${convertFileSrc(r.thumb)}?v=${r.thumb_rev}` : String(r.id));

  #show(id: number, url: string | null) {
    const was = this.thumbs[id];
    if (url) this.thumbs[id] = url;
    else delete this.thumbs[id];
    if (was?.startsWith("blob:")) URL.revokeObjectURL(was);
  }

  /** Moves a capture from the recent bar to the Trash. If it's the one open, the next one opens. */
  async trash(r: Recent) {
    const { st, io } = this.ed;
    const i = this.items.findIndex((x) => x.id === r.id);
    const wasOpen = st.info?.id === r.id;
    let token: number | null;
    try {
      if (wasOpen) await io.autosave(true); // so Undo brings back the latest edits
      token = await invoke<number | null>("library_trash", { ids: [r.id] });
    } catch (e) {
      return st.flash(String(e));
    }
    this.trashed = r.id;
    const rest = this.items.filter((x) => x.id !== r.id);
    this.items = rest;
    if (st.info?.id === r.id) {
      const next = rest[Math.min(i, rest.length - 1)];
      if (next) io.openRecent(next.id);
    }
    if (token === null) return st.flash(`Moved to the ${names.trash}`);
    st.flash(`Moved to the ${names.trash}`, 8000, async () => {
      try {
        await invoke("library_untrash", { token });
        await this.refresh();
        if (wasOpen) await io.openRecent(r.id);
        st.flash("Put back");
      } catch (e) {
        st.flash(`Couldn't put it back: ${e}`, 5000);
      }
    });
  }

  // Renaming one, in its own label.
  naming = $state<number | null>(null);
  nameText = $state("");
  startName(r: Recent) {
    this.nameText = nameOf(r);
    this.naming = r.id;
  }
  async endName(r: Recent, save: boolean) {
    if (this.naming !== r.id) return;
    this.naming = null;
    const given = givenName(this.nameText, r);
    if (!save || given === r.given) return;
    try {
      await invoke("library_rename", { id: r.id, given });
      await this.refresh();
    } catch (e) {
      this.ed.st.flash(String(e), 4000);
    }
  }

  /** Right-click on a tray thumbnail. */
  async menu(e: MouseEvent, r: Recent) {
    const { st, io } = this.ed;
    e.preventDefault();
    const inLibrary = r.id < 2 ** 40;
    const fail = (err: unknown) => st.flash(String(err));
    const menu = await Menu.new({
      items: [
        { id: "open", text: "Open", enabled: st.info?.id !== r.id, action: () => io.openRecent(r.id) },
        await PredefinedMenuItem.new({ item: "Separator" }),
        {
          id: "copy",
          text: "Copy Image",
          enabled: inLibrary,
          action: () => io.copyCapture(r.id).then(() => st.flash("Copied to the clipboard"), fail),
        },
        { id: "reveal", text: names.reveal, action: () => invoke("reveal_capture", { id: r.id }).then(() => io.originalNote(r.id), fail) },
        { id: "path", text: "Copy File Path", action: () => invoke("copy_capture_path", { id: r.id }).then(() => io.originalNote(r.id, "File path copied"), fail) },
        { id: "library", text: "Show in Library", action: () => (ws.view = "library") },
        await PredefinedMenuItem.new({ item: "Separator" }),
        { id: "info", text: "Get Info", enabled: inLibrary, action: () => (ws.info = r.id) },
        { id: "rename", text: "Rename", enabled: inLibrary, action: () => this.startName(r) },
      ],
    });
    await menu.popup();
  }

  /** Dragging a thumbnail out gives other apps the finished image. */
  drag(e: PointerEvent, id: number) {
    dragOut(e, {
      lazy: true,
      prepare: async () => [await this.ed.io.dragFile(id)],
      failed: (p) => this.ed.st.flash(`Couldn't drag the image out: ${p}`, 5000),
    });
  }
}
