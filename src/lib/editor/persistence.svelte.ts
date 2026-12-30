// Opening, saving and getting pictures out. Library captures save their annotations as you go
// (autosave), with a small rendered preview for the library grid and the tray; opened projects
// are saved with ⌘S and asked about before closing. Captures open one at a time, through a
// queue, so two loads can't mix one capture's info with another's picture.

import { invoke } from "@tauri-apps/api/core";
import { untrack } from "svelte";
import { free, freeBuffer } from "./canvasStore";
import { emptyDoc, upgradeDoc, type CanvasStyle, type Doc } from "./doc";
import { forgetOthers, loadById, loadPictures } from "./pictures";
import { rgbaCanvas } from "./rgba";
import type { Info } from "./state.svelte";
import { ws } from "../viewState.svelte";
import type { Ed } from "./ed.svelte";

const BLANK = JSON.stringify(emptyDoc());
/** Captures that aren't in the library (opened projects): saved with ⌘S, not as you go. */
export const isSession = (id: number) => id >= 2 ** 40;

/** What was set about the finished size, for the file. */
type Sized = Pick<CanvasStyle, "ppi" | "exact">;

export class Persistence {
  ed: Ed;
  /** Each capture's annotations, so switching between recent captures keeps them. */
  docs = new Map<number, string>();
  /** Each open project's annotations as last saved, and its file name. */
  #projectSaved = new Map<number, string>();
  #projectNames = new Map<number, string>();
  /** Library captures whose edits couldn't be written, to try again. */
  #unsavedLib = new Map<number, string>();
  #savedSnap = "";
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Saves run one after another, so closing can wait for the one in progress. */
  #saving: Promise<unknown> = Promise.resolve();
  #toldUnsaved = false;
  #closing = false;
  // One at a time, since an older capture takes a moment to read: a second click mid-way would
  // otherwise mix up two captures. Of several clicks, only the last is opened.
  #opening: Promise<void> = Promise.resolve();
  #wanted = 0;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  /** The effects that save as you go; call while the editor is being set up. */
  watch() {
    const { st, s } = this.ed;
    $effect(() => {
      void s.histTick;
      if (!st.info) return;
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(this.autosave, 500);
    });
    $effect(() => {
      void s.histTick;
      void st.textEdit;
      untrack(() => this.noteUnsaved());
    });
    // Going to the library: save first, so its previews are current.
    $effect(() => {
      if (ws.view === "library") untrack(() => this.autosave(true));
    });
    ws.copyCapture = (id) => this.copyCapture(id);
    ws.remakeThumb = (id) => this.remakeThumb(id);
    ws.finished = async (id) => (await this.finished(id))?.img ?? null;
    ws.openFile = (say) => this.openFile(null, say);
    ws.revealOpen = () => {
      const id = st.info?.id;
      if (id !== undefined) invoke("reveal_capture", { id }).then(() => this.originalNote(id), (e) => st.flash(String(e), 5000));
    };
    ws.dragFile = this.dragFile;
  }

  fetchPicture = (id: string) => invoke<ArrayBuffer>("picture_image", { id });

  /** Pixels made here that are still being written: what uses them is saved after. */
  #keeping = new Set<Promise<unknown>>();

  /** Has the app keep pixels made here, as raw RGBA. */
  keep(id: string, w: number, h: number, pixels: () => Uint8Array) {
    let bytes: Uint8Array;
    // Written out once what it's for is on screen.
    const done = new Promise((r) => setTimeout(r, 30))
      .then(() => invoke("picture_keep", (bytes = pixels()), { headers: { "x-id": id, "x-width": String(w), "x-height": String(h) } }))
      .catch((e) => {
        this.ed.st.flash(`That couldn't be saved: ${e}`, 6000);
      })
      .finally(() => (this.#keeping.delete(done), bytes && freeBuffer(bytes.buffer)));
    this.#keeping.add(done);
  }

  // ---- Opening -------------------------------------------------------------------------------

  queueLoad = () => {
    return (this.#opening = this.#opening.then(() => this.#load()).catch((e) => this.ed.st.flash(String(e), 4000)));
  };

  openRecent = (id: number) => {
    this.#wanted = id;
    return (this.#opening = this.#opening.then(() => (this.#wanted === id ? this.#openNow(id) : undefined)));
  };

  async #openNow(id: number) {
    const { st, text } = this.ed;
    if (st.info?.id === id) return;
    if (st.textEdit) text.finish(true);
    try {
      await invoke("editor_select", { id });
      await this.#load();
    } catch (e) {
      st.flash(String(e), 4000);
    }
  }

  /** Loads whatever the backend has open. Only ever run through `#opening` (see `queueLoad`). */
  async #load() {
    const { st, s, scene, view, text } = this.ed;
    if (st.textEdit) text.finish(true);
    s.endLive();
    await this.autosave(true);
    if (st.info) this.docs.set(st.info.id, s.snap());
    this.noteUnsaved();
    let next: Info;
    try {
      next = await invoke<Info>("editor_info");
    } catch {
      this.ed.recent.refresh(); // nothing open yet (the window was opened on the library)
      return;
    }
    ws.hasCapture = true;
    const canvas = rgbaCanvas(await invoke<ArrayBuffer>("editor_image"));
    // The info and picture come from two calls; if a new capture took over in between, the
    // load it queued will open that one instead.
    if ((await invoke<Info>("editor_info")).id !== next.id) return free(canvas);
    const kept = this.docs.get(next.id);
    // An opened project wins; then this session's edits; then what was autosaved.
    const nextDoc = next.doc ? upgradeDoc(next.doc) : kept ? upgradeDoc(JSON.parse(kept)) : next.saved ? upgradeDoc(next.saved) : emptyDoc();
    const missing = await loadPictures(nextDoc, this.fetchPicture);
    if (missing) st.flash(missing === 1 ? "A picture used in it is missing" : `${missing} pictures used in it are missing`, 5000);
    forgetOthers(nextDoc);
    this.ed.cutTool.leave();
    scene.setPicture(canvas);
    if (st.info) s.parkHistory(st.info.id);
    st.info = next;
    st.redact = { busy: false, items: null, error: null };
    s.replace(nextDoc);
    // Edits the library couldn't take earlier are tried again.
    this.#savedSnap = this.#unsavedLib.has(next.id) ? "" : s.snap();
    if (isSession(next.id)) {
      if (next.project) this.#projectNames.set(next.id, next.project);
      if (next.doc || !this.#projectSaved.has(next.id)) this.#projectSaved.set(next.id, next.doc ? s.snap() : BLANK);
    }
    st.cropStart = $state.snapshot(st.doc.crop);
    st.croppedStart = [...st.doc.cropped];
    const undoPictures = s.resumeHistory(next.id);
    st.selectedId = null;
    st.textEdit = null;
    st.polyPts = null;
    view.whole = false;
    view.at = 0;
    view.fit(); // draws it too
    if (undoPictures.length) await loadById(undoPictures, this.fetchPicture);
    this.noteUnsaved();
    this.ed.recent.refresh();
  }

  /** Opens a project or any image, asking for one unless given its path. */
  openFile = async (path: string | null = null, say: (msg: string, ms?: number) => void = this.ed.st.flash) => {
    const { st, s } = this.ed;
    if (st.info) this.docs.set(st.info.id, s.snap());
    try {
      await invoke("editor_open", { path });
    } catch (e) {
      say(String(e), 5000);
    }
  };

  // ---- Autosave (library captures) --------------------------------------------------------------

  autosave = (force = false): Promise<unknown> => {
    clearTimeout(this.#saveTimer);
    return (this.#saving = this.#saving.then(() => this.#autosaveNow(force === true)));
  };

  async #autosaveNow(force: boolean) {
    const { st, s } = this.ed;
    if (!st.info || st.textEdit || s.isLive || isSession(st.info.id)) return;
    if (st.pointerHeld && !force) {
      // Mid-drag: rendering the preview now would disturb it. Try again shortly.
      this.#saveTimer = setTimeout(this.autosave, 500);
      return;
    }
    const open = st.info.id;
    while (this.#keeping.size) await Promise.all(this.#keeping);
    if (st.info?.id !== open || st.textEdit || s.isLive) return;
    const snap = s.snap();
    if (snap === this.#savedSnap) return;
    this.#savedSnap = snap;
    const id = st.info.id;
    if (await this.#saveDoc(id, snap)) {
      try {
        if (snap !== BLANK && st.info?.id === id && s.snap() === snap) await this.#saveThumb(id);
      } catch (e) {
        console.error("preview not saved", e);
        this.#savedSnap = ""; // the old preview may lack a redaction: make it again
      }
    } else this.#savedSnap = ""; // try again on the next change
    this.noteUnsaved();
  }

  async #saveDoc(id: number, snap: string): Promise<boolean> {
    try {
      await invoke("editor_autosave", { id, doc: snap === BLANK ? null : JSON.parse(snap) });
      this.#unsavedLib.delete(id);
      return true;
    } catch (e) {
      console.error("autosave failed", e);
      this.#unsavedLib.set(id, snap);
      this.ed.st.flash(`Your edits couldn't be saved: ${e}`, 6000);
      return false;
    }
  }

  async #saveThumb(id: number) {
    const { st, scene } = this.ed;
    const o = st.outer;
    // As large as the plain ones (THUMB_W and THUMB_H in library.rs).
    await this.#sendThumb(id, scene.renderOut(Math.min(960 / o.w, 600 / o.h, 1)));
  }

  /** Makes a capture's preview again, from before they were this large. */
  async remakeThumb(id: number) {
    const { st } = this.ed;
    if (st.info?.id === id) return; // the open one's is made as it's edited
    const done = await this.finished(id);
    if (!done) return;
    const { img } = done;
    const k = Math.min(960 / img.width, 600 / img.height, 1);
    const full = new OffscreenCanvas(img.width, img.height);
    full.getContext("2d")!.putImageData(img, 0, 0);
    freeBuffer(img.data.buffer);
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round(full.width * k));
    small.height = Math.max(1, Math.round(full.height * k));
    const g = small.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(full, 0, 0, small.width, small.height);
    full.width = full.height = 0;
    await this.#sendThumb(id, small);
  }

  async #sendThumb(id: number, canvas: HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    free(canvas);
    if (!blob) return;
    await invoke("editor_thumb", new Uint8Array(await blob.arrayBuffer()), { headers: { "x-id": String(id) } });
  }

  // ---- Unsaved work --------------------------------------------------------------------------

  /** Open projects with changes since they were last saved, as [id, annotations]. */
  #unsavedProjects(): [number, string][] {
    const { st, s } = this.ed;
    if (st.info) this.docs.set(st.info.id, s.snap());
    return [...this.docs].filter(([id, snap]) => isSession(id) && snap !== (this.#projectSaved.get(id) ?? BLANK));
  }

  /** Tells the app whether quitting now would lose anything, so it can ask first. */
  noteUnsaved() {
    const { st, s } = this.ed;
    const pending = !!st.info && !isSession(st.info.id) && s.snap() !== this.#savedSnap;
    const now = !!st.textEdit || pending || this.#unsavedLib.size > 0 || this.#unsavedProjects().length > 0;
    if (now === this.#toldUnsaved) return;
    this.#toldUnsaved = now;
    invoke("editor_unsaved", { unsaved: now }).catch(() => {});
  }

  /** Saves everything, asking about projects. False if the window should stay open. */
  async readyToClose(): Promise<boolean> {
    const { st, s, text } = this.ed;
    if (this.#closing) return false; // already asking
    this.#closing = true;
    try {
      if (st.textEdit) text.finish(true);
      s.endLive();
      await this.autosave(true);
      for (const [id, snap] of [...this.#unsavedLib]) await this.#saveDoc(id, snap);
      if (this.#unsavedLib.size && !(await invoke<boolean>("confirm_lose_edits"))) return false;
      for (const [id, snap] of this.#unsavedProjects()) {
        const choice = await invoke<string>("confirm_save_project", { name: this.#projectNames.get(id) ?? "this project" });
        if (choice === "cancel") return false;
        if (choice === "save" && !(await this.#writeProject(id, snap, false))) return false;
      }
      return true;
    } catch (e) {
      st.flash(String(e), 6000);
      return false;
    } finally {
      this.#closing = false;
    }
  }

  // ---- Projects ------------------------------------------------------------------------------

  saveProject = async (ask: boolean) => {
    const { st, s, text } = this.ed;
    if (st.textEdit) text.finish(true);
    if (!st.info) return;
    const id = st.info.id;
    try {
      const name = await this.#writeProject(id, s.snap(), ask);
      if (!name) return;
      if (st.info?.id === id) st.info.project = name;
      const hides = [...st.doc.anns, ...st.doc.patches.flatMap((p) => p.items ?? [])].some((a) => a.type === "blur" || (a.type === "piece" && a.redact?.length));
      if (hides) st.flash(`Saved ${name}. Projects keep the original image, so what you hid can be uncovered. Share an exported image instead.`, 7000);
      else st.flash(`Saved ${name}`);
    } catch (e) {
      st.flash(`Couldn't save the project: ${e}`, 6000);
    }
  };

  /** Saves annotations as a project. Returns its file name, or null if cancelled. */
  async #writeProject(id: number, snap: string, ask: boolean): Promise<string | null> {
    while (this.#keeping.size) await Promise.all(this.#keeping);
    const name = await invoke<string | null>("editor_save_project", { id, doc: JSON.parse(snap), ask });
    if (name) {
      this.#projectSaved.set(id, snap);
      this.#projectNames.set(id, name);
      this.noteUnsaved();
    }
    return name;
  }

  // ---- Getting the picture out -------------------------------------------------------------------

  exportAs = async (action: "copy" | "save"): Promise<void> => {
    const { st, scene, text } = this.ed;
    if (!st.info) return;
    if (st.textEdit) text.finish(true);
    try {
      const path = await this.#exportImage(scene.flatten(), action, st.px, st.doc.canvas);
      if (action === "copy") st.flash("Copied to the clipboard");
      else if (path) st.flash("Image saved");
    } catch (e) {
      st.flash(`Couldn't ${action}: ${e}`, 5000);
    }
  };

  /** `id` says which capture it is when it isn't the open one. Uses up `img`. */
  #exportImage = async (img: ImageData, action: string, scale: number, { ppi, exact }: Sized, id = this.ed.st.info?.id ?? 0) => {
    const sized = { ...(ppi && { "x-ppi": String(ppi) }), ...(exact && { "x-exact": "1" }) };
    try {
      return await invoke<string | null>("editor_export", new Uint8Array(img.data.buffer), {
        headers: { "x-width": String(img.width), "x-height": String(img.height), "x-action": action, "x-scale": String(scale), "x-id": String(id), ...sized },
      });
    } finally {
      freeBuffer(img.data.buffer);
    }
  };

  // Files on disk are the untouched originals. Anything that shows or copies an edited capture
  // draws its annotations first, so what was redacted stays redacted.

  /** A capture's annotations, or null if it has none. */
  async #docFor(id: number): Promise<string | null> {
    const { st, s } = this.ed;
    const snap = st.info?.id === id ? s.snap() : (this.docs.get(id) ?? null);
    if (snap) return snap === BLANK ? null : snap;
    const saved = isSession(id) ? null : await invoke<Partial<Doc> | null>("library_doc", { id });
    return saved ? JSON.stringify(upgradeDoc(saved)) : null;
  }

  /** The finished image of any library capture, or null if it has no edits. */
  async finished(id: number): Promise<{ img: ImageData; scale: number; sized: Sized } | null> {
    const { st, s, scene, text } = this.ed;
    if (st.info?.id === id && st.textEdit) text.finish(true);
    const snap = await this.#docFor(id);
    if (!snap) return null;
    if (st.info?.id === id) return { img: scene.flatten(), scale: st.px, sized: st.doc.canvas };
    const [buf, scale] = await Promise.all([invoke<ArrayBuffer>("library_image", { id }), invoke<number>("library_scale", { id })]);
    const orig = rgbaCanvas(buf);
    await loadPictures(JSON.parse(snap), this.fetchPicture);
    if (st.textEdit) text.finish(true);
    // Draw it with this editor, then put everything back before the browser paints. The
    // finished image is drawn off screen, so the canvas needn't be drawn again after.
    const was = { info: st.info, doc: s.doc, imgW: st.imgW, imgH: st.imgH };
    const pic = { origCanvas: scene.origCanvas, origTurn: scene.origTurn, cutCanvas: scene.cutCanvas, baseCanvas: scene.baseCanvas, baseKey: scene.baseKey };
    try {
      st.info = { id, width: orig.width, height: orig.height, scale, app: "", taken: "", project: null, doc: null, saved: null };
      s.doc = JSON.parse(snap);
      scene.origCanvas = orig;
      scene.origTurn = { q: 0, flip: false };
      scene.cutCanvas = scene.baseCanvas = null;
      scene.baseKey = "";
      scene.syncBase();
      return { img: scene.flatten(), scale, sized: s.doc.canvas };
    } finally {
      ({ info: st.info, doc: s.doc, imgW: st.imgW, imgH: st.imgH } = was);
      const made = new Set([orig, scene.origCanvas, scene.cutCanvas, scene.baseCanvas]);
      Object.assign(scene, pic);
      for (const c of made) if (c && c !== pic.origCanvas && c !== pic.baseCanvas && c !== pic.cutCanvas) free(c);
    }
  }

  async copyCapture(id: number) {
    const done = await this.finished(id);
    if (done) await this.#exportImage(done.img, "copy", done.scale, done.sized);
    else await invoke("library_copy", { id });
  }

  async pinCapture(id: number) {
    const done = await this.finished(id);
    if (done) await this.#exportImage(done.img, "pin", done.scale, done.sized, id);
    else await invoke("library_pin", { id });
  }

  /** Writes any capture to a file to drag, or to print (every pixel, whatever Export says): the
   *  finished image, so what was redacted stays so. */
  dragFile = async (id: number, print = false): Promise<string> => {
    const done = await this.finished(id);
    return done ? (await this.#exportImage(done.img, print ? "print" : "drag", done.scale, done.sized, id))! : invoke<string>("capture_drag", { id, print });
  };

  /** Files on disk are the untouched captures: say so when this one has edits. */
  async originalNote(id: number, done = "") {
    const edited = await this.#docFor(id).catch(() => null);
    const flash = this.ed.st.flash;
    if (edited) flash(`${done ? done + ". " : ""}This file is the original, without your edits`, 4000);
    else if (done) flash(done);
  }
}
