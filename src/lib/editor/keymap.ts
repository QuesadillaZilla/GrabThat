// Keyboard shortcuts. One table, read top to bottom: the first entry that matches a key press
// handles it (so an entry for ⌘X with something selected comes before ⌘X with a marquee).

import { cmd, os } from "../platform";
import { ws } from "../viewState.svelte";
import { scanRedact } from "./redactScan.svelte";
import type { Ed } from "./ed.svelte";

type Rule = {
  /** The key (lowercased letters, or `KeyboardEvent.key` names), or a test of the event. */
  key: string | string[] | ((e: KeyboardEvent) => boolean);
  /** ⌘ (or Ctrl) must be down (true) or up (false); either when left out. */
  mod?: boolean;
  shift?: boolean;
  /** Only when this holds. */
  when?: (ed: Ed) => boolean;
  run: (ed: Ed, e: KeyboardEvent) => void;
  /** Leave the key's default action (and let `run` decide). */
  keepDefault?: boolean;
};

const isArrow = (e: KeyboardEvent) => e.key.startsWith("Arrow");
/** Arrow keys as a step: 1 point, or 10 with ⇧. */
const arrowStep = (ed: Ed, e: KeyboardEvent) => {
  const d = (e.shiftKey ? 10 : 1) * ed.st.px;
  return [e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0];
};
/** Sliders and checkboxes have nothing of their own to undo. */
const isTyping = (t: EventTarget | null) => t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["range", "checkbox", "radio", "button"].includes(t.type));
const DELETE = ["Backspace", "Delete"];
const hasArea = (ed: Ed) => ed.st.tool === "area" && !!ed.st.area;

const RULES: Rule[] = [
  { key: () => true, when: (ed) => !!ed.cutTool.drag, run: (ed, e) => e.key === "Escape" && ed.cutTool.cancel() },
  { key: DELETE, when: (ed) => ed.st.tool === "cut" && ed.st.cutOpts.pick >= 0, run: (ed) => ed.cutTool.remove(ed.st.cutOpts.pick) },
  { key: "Escape", when: (ed) => ed.st.tool === "cut" && ed.st.cutOpts.pick >= 0, run: (ed) => ed.cutTool.pick(-1) },
  { key: "z", mod: true, run: (ed, e) => (e.shiftKey ? ed.s.redo() : ed.s.undo()) },
  ...(os === "mac" ? [] : [{ key: "y", mod: true, run: (ed: Ed) => ed.s.redo() }]),
  { key: "r", mod: true, shift: true, run: (ed) => scanRedact(ed) },
  { key: "c", mod: true, when: (ed) => ed.st.tool === "words" && !!ed.words.selected, run: (ed) => ed.words.copy() },
  { key: "c", mod: true, run: (ed) => ed.areaTool.copy() },
  { key: "x", mod: true, when: (ed) => !!ed.st.selected || hasArea(ed), run: (ed) => ed.areaTool.cut() },
  { key: "v", mod: true, shift: true, run: (ed) => ed.areaTool.pasteInPlace() },
  { key: "v", mod: true, run: (ed) => ed.areaTool.paste() },
  { key: "a", mod: true, when: (ed) => ed.st.tool === "words", run: (ed) => ed.words.selectAll() },
  { key: "a", mod: true, when: (ed) => ed.st.tool === "area", run: (ed) => ed.areaTool.selectAll() },
  { key: "a", mod: true, when: (ed) => !ed.st.bare(), run: (ed) => ed.s.selectAll() },
  { key: "s", mod: true, run: (ed, e) => ed.io.saveProject(e.shiftKey) },
  { key: "e", mod: true, run: (ed) => ed.io.exportAs("save") },
  { key: "o", mod: true, run: (ed) => ed.io.openFile() },
  { key: "g", mod: true, shift: true, run: (ed) => ed.s.ungroup() },
  { key: "g", mod: true, run: (ed) => ed.s.group() },
  { key: "l", mod: true, run: (ed) => ed.s.toggleLock() },
  { key: "d", mod: true, run: (ed) => ed.s.duplicateSelected() },
  { key: ["=", "+"], mod: true, run: (ed) => ed.view.zoomBy(1.25) },
  { key: "-", mod: true, run: (ed) => ed.view.zoomBy(0.8) },
  { key: "0", mod: true, run: (ed) => ed.view.fitOrWidth() },
  { key: "1", mod: true, run: (ed) => ed.view.actualSize() },
  { key: "]", mod: true, run: (ed) => ed.s.reorder(1) },
  { key: "[", mod: true, run: (ed) => ed.s.reorder(-1) },
  { key: (e) => e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight"), mod: false, shift: false, when: (ed) => !!ed.stack.place, run: (ed, e) => ed.stack.shift(e.key === "ArrowLeft" ? -1 : 1) },
  {
    key: isArrow,
    when: (ed) => !!ed.st.selected,
    run: (ed, e) => {
      const [dx, dy] = arrowStep(ed, e);
      ed.s.nudge(dx, dy);
    },
  },
  { key: "i", mod: true, shift: true, when: hasArea, run: (ed) => ed.paint.invert() },
  { key: DELETE, when: hasArea, run: (ed) => ed.areaTool.deleteArea() },
  {
    // Nudging a marquee lifts it, like dragging.
    key: isArrow,
    when: hasArea,
    run: (ed, e) => {
      const area = ed.st.area!;
      const [dx, dy] = arrowStep(ed, e);
      ed.areaTool.liftArea(area, area.x + dx, area.y + dy);
    },
  },
  {
    // Nothing to nudge: these move around the picture.
    key: (e) => isArrow(e) || ["PageUp", "PageDown", "Home", "End"].includes(e.key),
    mod: false,
    run: (ed, e) => {
      const page = ed.scene.stage.height() * 0.9;
      const by = ({ ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60], PageUp: [0, -page], PageDown: [0, page], Home: [0, -1e7], End: [0, 1e7] } as Record<string, number[]>)[e.key];
      if (by) ed.view.panBy(by[0], by[1]);
    },
  },
  {
    key: DELETE,
    keepDefault: true,
    run: (ed, e) => {
      const { st, s } = ed;
      if (st.selectedId) {
        e.preventDefault();
        s.removeSelected();
      } else if (st.tool === "crop" && st.doc.crop) s.commit((d) => st.setCrop(d, null));
    },
  },
  { key: "Enter", when: (ed) => ed.st.tool === "crop", run: (ed) => ed.pickTool("select") },
  { key: "Escape", when: (ed) => ed.st.tool === "words", run: (ed) => ed.words.back() },
  { key: "Escape", when: (ed) => ed.st.tool === "crop", run: (ed) => ed.cancelCrop() },
  {
    key: "Escape",
    keepDefault: true,
    run: (ed) => {
      ed.st.selectedId = null;
      ed.st.area = null;
      ed.scene.renderUi();
    },
  },
  { key: "Enter", when: (ed) => !!ed.stack.gap, run: (ed) => ed.stack.keep() },
  {
    key: "Enter",
    when: (ed) => ed.st.single?.type === "text" || ed.st.single?.type === "callout" || ed.st.single?.type === "line",
    run: (ed) => {
      const a = ed.st.single;
      if (a?.type === "text" || a?.type === "callout") ed.text.start(a.type, a.x, a.y, a.id, a.text);
      else if (a?.type === "line") ed.text.start("label", 0, 0, a.id, a.text ?? "");
    },
  },
  { key: "i", mod: false, when: (ed) => !ed.st.bare(), run: (ed) => ed.colors.startDrop() },
  {
    // Tool letters.
    key: (e) => !e.altKey && e.key.length === 1,
    mod: false,
    keepDefault: true,
    run: (ed, e) => {
      const tool = ed.stack.tools.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (tool) ed.pickTool(tool.id);
    },
  },
];

function matches(r: Rule, ed: Ed, e: KeyboardEvent, mod: boolean): boolean {
  if (r.mod !== undefined && r.mod !== mod) return false;
  if (r.shift && !e.shiftKey) return false;
  const k = e.key.toLowerCase();
  const key = r.key;
  const hit = typeof key === "function" ? key(e) : Array.isArray(key) ? key.includes(e.key) || key.includes(k) : key === e.key || (key.length === 1 && key === k);
  return hit && (!r.when || r.when(ed));
}

export function onKey(ed: Ed, e: KeyboardEvent) {
  const { st } = ed;
  if (ws.view !== "editor") return;
  // ⌘Z is the Undo in a message while there is one, but typing keeps its own.
  if (cmd(e) && !e.shiftKey && e.key.toLowerCase() === "z" && st.offersUndo && !st.textEdit && !isTyping(e.target)) {
    e.preventDefault();
    return st.takeBack();
  }
  if (!st.info) {
    // With nothing open, only opening and pasting make sense.
    const k = cmd(e) && e.key.toLowerCase();
    if (k === "v" || k === "o") {
      e.preventDefault();
      if (k === "v") ed.areaTool.paste(); // in place too: there's no place yet
      else ed.io.openFile();
    }
    return;
  }
  if (st.textEdit) return; // the textarea handles its own keys
  const target = e.target as HTMLElement;
  if (target.tagName === "INPUT" || target.tagName === "SELECT") return;
  if (st.polyPts && (e.key === "Enter" || e.key === "Escape")) {
    e.preventDefault();
    if (e.key === "Enter") ed.ptr.finishPoly();
    else ed.ptr.cancelPoly();
    return;
  }
  // A button reached with Tab is pressed by these.
  if ((e.key === " " || e.key === "Enter") && target instanceof HTMLButtonElement && target.matches(":focus-visible")) return;
  if (e.key === " " && !st.spaceHeld) {
    // Space-drag pans.
    st.spaceHeld = true;
    ed.scene.stage.draggable(true);
    ed.cursor.update();
    e.preventDefault();
    return;
  }
  const mod = e.metaKey || e.ctrlKey;
  const rule = RULES.find((r) => matches(r, ed, e, mod));
  if (!rule) return;
  if (!rule.keepDefault) e.preventDefault();
  rule.run(ed, e);
}

export function onKeyUp(ed: Ed, e: KeyboardEvent) {
  if (e.key === " " && ed.st.spaceHeld) {
    ed.st.spaceHeld = false;
    ed.scene.stage.draggable(false);
    ed.cursor.update();
  }
}
