// The editor's parts, made together. Each part keeps a reference to the whole and reaches the
// others through it when it needs them, so they can call each other without import cycles.

import { DIM, type Tool } from "./doc";
import { Colors } from "./colors.svelte";
import { Cursor } from "./cursor";
import { Flattening } from "./flat.svelte";
import { CutTool } from "./cutTool";
import { AreaTool } from "./areaTool.svelte";
import { Paint } from "./paint";
import { Persistence } from "./persistence.svelte";
import { PictureText } from "./pictureText.svelte";
import { Pointer } from "./pointer";
import { RecentList } from "./recent.svelte";
import { Scene } from "./scene.svelte";
import { OwnStamps } from "./ownStamps.svelte";
import { OwnStyles } from "./ownStyles.svelte";
import { StackMode } from "./stackMode.svelte";
import type { Session } from "./session.svelte";
import { EditorState, sameRect } from "./state.svelte";
import { TextEditing } from "./text.svelte";
import { Viewport } from "./viewport.svelte";

export type Ed = {
  /** What's open and what the editor is doing. */
  st: EditorState;
  /** The document and its history: every change goes through here. */
  s: Session;
  view: Viewport;
  scene: Scene;
  ptr: Pointer;
  /** Which pointer shows over the picture. */
  cursor: Cursor;
  areaTool: AreaTool;
  cutTool: CutTool;
  /** Making items part of the picture, and taking them out again. */
  flat: Flattening;
  /** Fill, and selections made of pixels. */
  paint: Paint;
  text: TextEditing;
  /** Selecting the words in the picture. */
  words: PictureText;
  io: Persistence;
  recent: RecentList;
  /** Quick Styles saved by the user. */
  own: OwnStyles;
  /** Tolerance Stack mode. */
  stack: StackMode;
  /** The color picker and the dropper. */
  colors: Colors;
  /** Stamps added by the user. */
  ownStamps: OwnStamps;
  pickTool: (t: Tool) => void;
  /** Leaves the Crop tool with the crop it started with. */
  cancelCrop: () => void;
};

export function createEditor(): Ed {
  const st = new EditorState();
  const s = st.session;
  const ed = { s, st } as Ed;
  s.ed = ed;
  ed.view = new Viewport(ed);
  ed.scene = new Scene(ed);
  ed.ptr = new Pointer(ed);
  ed.cursor = new Cursor(ed);
  ed.areaTool = new AreaTool(ed);
  ed.cutTool = new CutTool(ed);
  ed.flat = new Flattening(ed);
  ed.paint = new Paint(ed);
  ed.text = new TextEditing(ed);
  ed.words = new PictureText(ed);
  ed.io = new Persistence(ed);
  ed.recent = new RecentList(ed);
  ed.own = new OwnStyles();
  ed.stack = new StackMode(ed);
  ed.colors = new Colors(ed);
  ed.ownStamps = new OwnStamps(ed.io.fetchPicture);

  ed.pickTool = (t) => {
    const { st } = ed;
    ed.ptr?.ghost(null);
    ed.paint.hide();
    ed.cutTool.leave();
    if (st.polyPts) ed.ptr.finishPoly();
    if (t === "crop" && st.tool !== "crop") {
      st.cropStart = $state.snapshot(st.doc.crop);
      st.croppedStart = [...st.doc.cropped];
    } else if (st.tool === "crop" && t !== "crop" && st.doc.crop && !sameRect(st.doc.crop, st.cropStart))
      st.flash(`Cropped to ${Math.round(st.doc.crop.w)} × ${Math.round(st.doc.crop.h)} px`);
    const back = st.tool === "crop" && t !== "crop" ? ed.view.afterCrop() : null;
    if (t === "crop" && st.tool !== "crop") ed.view.startCrop();
    // Each tool starts from its defaults when you switch to it (owner request).
    if (t !== st.tool) st.resetStyle(t);
    // Another spotlight shares the background that's there.
    const lit = t === "spotlight" && st.doc.anns.findLast((a) => a.type === "spotlight");
    if (lit) for (const k of DIM) (st.styles.spotlight as Record<string, unknown>)[k] = lit[k];
    st.tool = t;
    if (t !== "select") st.selectedId = null;
    // Fill goes on with what's selected.
    if (t !== "area" && t !== "fill") {
      st.area = null;
      ed.paint.done();
    }
    ed.colors.useNext();
    st.panelTab = "tool";
    // Picking a tool never moves the picture (owner's rule). Only a new crop fits it again.
    if (back) back();
    else ed.scene.render();
  };

  ed.cancelCrop = () => {
    const { st } = ed;
    const was = st.cropStart;
    if (!sameRect(st.doc.crop, was)) ed.s.commit((d) => st.setCrop(d, was, st.croppedStart));
    ed.pickTool("select");
  };

  return ed;
}
