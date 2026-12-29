<script lang="ts">
  // The box text is typed into, over the annotation it's for (which is hidden meanwhile),
  // looking as much like it as a text box can.
  import { fontCss, type CalloutAnn } from "./doc";
  import { HOLDER, typedLabel } from "./text.svelte";
  import { CALLOUT_MAX, labelBox, labelInk, textPad, textSize } from "./render";
  import { wordsOf } from "./callout";
  import { middle, rotate } from "./turn";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);

  /** The text box's border and padding, outside its words. */
  const EDGE_X = 9.5;
  const EDGE_Y = 5.5;
  const lines = (a: { underline: boolean; strike: boolean }) => [a.underline && "underline", a.strike && "line-through"].filter(Boolean).join(" ") || "none";

  /** Where the text box sits on screen, and how it looks. */
  const box = $derived.by(() => {
    void st.viewTick;
    const t = st.textEdit;
    const stage = ed.scene.stage;
    if (!t || !stage) return null;
    const S = (v: number) => v * st.zoom;
    const ox = stage.x();
    const oy = stage.y();
    if (t.kind === "callout") {
      const a = st.draftCallout ?? (st.doc.anns.find((x) => x.id === t.id) as CalloutAnn | undefined);
      if (!a) return null;
      const m = middle(a, textSize);
      // Some shapes keep their words off the middle.
      const room = wordsOf(a);
      const off = rotate({ x: room.x + (room.w - a.w) / 2, y: room.y + (room.h - a.h) / 2 }, a.rotation ?? 0);
      return {
        left: ox + S(m.x + off.x),
        top: oy + S(m.y + off.y),
        center: true,
        // As wide as its words will be, or for a new one, as they can get.
        width: st.draftCallout ? null : S(room.w),
        minW: S(room.w),
        maxW: st.draftCallout ? S(CALLOUT_MAX * st.px) : null,
        wraps: true,
        spacing: a.spacing,
        lines: lines(a),
        font: fontCss(a.font),
        size: S(a.size),
        weight: a.bold ? 700 : 400,
        italic: a.italic,
        color: a.textColor,
        bg: a.fill,
        align: a.align,
      };
    }
    if (t.kind === "label") {
      const a = st.doc.anns.find((x) => x.id === t.id);
      if (a?.type !== "line") return null;
      // Its box is drawn on the picture, and grows with the words.
      const as = typedLabel(a, t.value);
      const b = labelBox(as)!;
      return {
        left: ox + S(b.x + b.w / 2),
        top: oy + S(b.y + b.h / 2),
        center: true,
        width: null,
        minW: Math.max(0, S(b.w) - EDGE_X * 2),
        maxW: null,
        wraps: false,
        spacing: 1.2,
        lines: a.underline ? "underline" : "none",
        font: fontCss(a.font ?? "system"),
        size: S(b.size),
        weight: a.bold ? 700 : 400,
        italic: !!a.italic,
        color: labelInk({ ...as, textColor: a.textColor }),
        bg: "transparent",
        align: "center" as const,
      };
    }
    const a = st.doc.anns.find((x) => x.id === t.id && x.type === "text");
    const s = a?.type === "text" ? { ...a, size: a.size / st.px } : st.styles.text;
    // Turned text is typed level, over its middle.
    const m = a?.type === "text" && a.rotation ? middle(a, textSize) : null;
    const wrap = a?.type === "text" ? a.wrap : undefined;
    // The words go where they'll be: in from the edge of a box behind them.
    const pad = m ? 0 : textPad({ bg: s.bg, size: s.size * st.px });
    return {
      left: ox + S((m?.x ?? t.x) + pad) - (m ? 0 : EDGE_X),
      top: oy + S((m?.y ?? t.y) + pad) - (m ? 0 : EDGE_Y),
      center: !!m,
      width: wrap ? S(wrap) : null,
      minW: wrap ? 0 : 120,
      maxW: null,
      wraps: !!wrap,
      spacing: s.spacing,
      lines: lines(s),
      font: fontCss(s.font),
      size: S(s.size * st.px),
      weight: s.bold ? 700 : 400,
      italic: s.italic,
      color: s.color,
      bg: s.bg ?? "rgba(0,0,0,0.25)",
      align: s.align,
    };
  });
</script>

{#if st.textEdit && box}
  <textarea
    bind:this={ed.text.textArea}
    bind:value={st.textEdit.value}
    class={["text-edit", { center: box.center, waits: ed.text.waits }]}
    style:left="{box.left}px"
    style:top="{box.top}px"
    style:font-family={box.font}
    style:font-size="{box.size}px"
    style:font-weight={box.weight}
    style:font-style={box.italic ? "italic" : "normal"}
    style:color={box.color}
    style:background={box.bg}
    style:line-height={box.spacing}
    style:text-decoration={box.lines}
    style:white-space={box.wraps ? "pre-wrap" : "pre"}
    style:width={box.width == null ? undefined : `${box.width + EDGE_X * 2}px`}
    style:min-width="{box.minW + EDGE_X * 2}px"
    style:max-width={box.maxW == null ? undefined : `${box.maxW + EDGE_X * 2}px`}
    style:text-align={box.align}
    rows="1"
    placeholder={HOLDER}
    oninput={ed.text.typed}
    aria-label="Annotation text"
    onkeydown={(e) => {
      // Keep these keys away from the editor's own shortcuts (Return would reopen the text).
      e.stopPropagation();
      if (e.key === "Enter" && (!e.shiftKey || st.textEdit?.kind === "label")) {
        e.preventDefault();
        ed.text.finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        ed.text.finish(false);
      }
    }}
    onblur={() => {
      if (ed.text.ready) ed.text.finish(true);
    }}
  ></textarea>
{/if}

<style>
  .text-edit {
    position: absolute;
    z-index: 5;
    border: 1.5px dashed rgba(255, 255, 255, 0.85);
    border-radius: 8px;
    padding: 4px 8px;
    outline: none;
    resize: none;
    field-sizing: content;
    box-sizing: border-box;
    overflow-wrap: break-word;
  }
  .text-edit.center {
    transform: translate(-50%, -50%);
  }
  .text-edit.waits {
    opacity: 0;
  }
  .text-edit::placeholder {
    color: currentColor;
    opacity: 0.5;
  }
</style>
