// Typing text and callouts: a text box over the canvas (TextOverlay.svelte) while the
// annotation underneath is hidden; Return or clicking away keeps the text, Esc drops it.

import Konva from "konva";
import { tick } from "svelte";
import { newId, type CalloutAnn } from "./doc";
import { buildNode, fitCallout } from "./render";
import type { Ed } from "./ed.svelte";

export class TextEditing {
  ed: Ed;
  /** The text box, once it's on screen. */
  textArea: HTMLTextAreaElement | undefined = $state();
  /** It has been focused: losing focus before that is the click that opened it, not leaving. */
  ready = false;

  constructor(ed: Ed) {
    this.ed = ed;
  }

  async start(kind: "text" | "callout", x: number, y: number, id: string | null, value: string, newCallout?: CalloutAnn) {
    const { st, scene } = this.ed;
    st.draftCallout = newCallout ?? null;
    this.ready = false;
    if (!id) st.panelTab = "tool";
    st.textEdit = { id, kind, x, y, value };
    scene.render();
    if (st.draftCallout) {
      const n = buildNode(st.draftCallout, "", scene.rctx(false));
      n.name("draft-callout");
      n.listening(false);
      scene.uiLayer.add(n as Konva.Group);
      scene.uiLayer.batchDraw();
    }
    await tick();
    // Focus after the click has fully finished, so nothing steals it back.
    setTimeout(() => {
      this.textArea?.focus();
      this.textArea?.select();
      this.ready = true;
    }, 0);
  }

  finish = (save: boolean) => {
    const { st, s, scene } = this.ed;
    const t = st.textEdit;
    if (!t) return;
    st.textEdit = null;
    const fresh = st.draftCallout;
    st.draftCallout = null;
    scene.uiLayer.find(".draft-callout").forEach((n) => n.destroy());
    const text = t.value.replace(/\s+$/, "");
    if (!save) return scene.render();
    if (t.id) {
      if (text) s.update(t.id, { text });
      else {
        st.selectedId = null;
        s.removeAnn(t.id);
      }
    } else if (text && t.kind === "callout" && fresh) {
      const size = fitCallout({ ...fresh, text }, st.px);
      const cx = fresh.x + fresh.w / 2;
      const cy = fresh.y + fresh.h / 2;
      s.addAnn({ ...fresh, id: newId(), text, ...size, x: cx - size.w / 2, y: cy - size.h / 2 });
    } else if (text && t.kind === "text") {
      const style = st.styles.text;
      s.addAnn({ id: newId(), type: "text", x: t.x, y: t.y, text, ...style, size: style.size * st.px, outlineWidth: style.outlineWidth * st.px, rotation: 0 });
    } else scene.render();
  };
}
