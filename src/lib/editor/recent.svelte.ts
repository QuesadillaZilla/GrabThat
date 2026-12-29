// The recent captures along the bottom of the editor (RecentTray.svelte shows them).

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

export class RecentList {
  ed: Ed;
  items = $state<Recent[]>([]);
  thumbs = $state<Record<number, string>>({});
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

  /** Picking a different sort reloads the list; call while the editor is being set up. */
  watch() {
    let seen: Sort | null = null;
    $effect(() => {
      const s = this.sort;
      if (seen !== null && s !== seen) untrack(this.refresh);
      seen = s;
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
    for (const r of this.items) {
      if (r.thumb) {
        // Library thumbnail file, served straight from disk (with edits, once saved).
        this.thumbs[r.id] = `${convertFileSrc(r.thumb)}?v=${r.thumb_rev}`;
        continue;
      }
      if (this.thumbs[r.id]) continue;
      const buf = await invoke<ArrayBuffer>("editor_recent_thumb", { id: r.id }).catch(() => null);
      if (!buf) continue; // not made yet; library:changed will bring it
      this.thumbs[r.id] = rgbaCanvas(buf).toDataURL();
    }
  };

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
    if (token === null) return st.flash("Moved to the Trash");
    st.flash("Moved to the Trash", 8000, async () => {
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
        { id: "reveal", text: "Show in Finder", action: () => invoke("reveal_capture", { id: r.id }).then(() => io.originalNote(r.id), fail) },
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
