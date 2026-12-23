<script lang="ts">
  // The box text is typed into, over the annotation it's for (which is hidden meanwhile),
  // looking as much like it as a text box can.
  import { fontCss, type CalloutAnn } from "./doc";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);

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
      return {
        left: ox + S(a.x + a.w / 2),
        top: oy + S(a.y + a.h / 2),
        center: true,
        minW: S(a.w) - 8,
        font: fontCss(a.font),
        size: S(a.size),
        weight: a.bold ? 700 : 400,
        italic: a.italic,
        color: a.textColor,
        bg: a.fill,
        align: a.align,
      };
    }
    const a = st.doc.anns.find((x) => x.id === t.id && x.type === "text");
    const s = a?.type === "text" ? { ...a, size: a.size / st.px } : st.styles.text;
    return {
      left: ox + S(t.x),
      top: oy + S(t.y),
      center: false,
      minW: 140,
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
    class={["text-edit", { center: box.center }]}
    style:left="{box.left}px"
    style:top="{box.top}px"
    style:font-family={box.font}
    style:font-size="{box.size}px"
    style:font-weight={box.weight}
    style:font-style={box.italic ? "italic" : "normal"}
    style:color={box.color}
    style:background={box.bg}
    style:min-width="{box.minW}px"
    style:text-align={box.align}
    rows="1"
    placeholder="Type here"
    aria-label="Annotation text"
    onkeydown={(e) => {
      // Keep these keys away from the editor's own shortcuts (Return would reopen the text).
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey) {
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
    line-height: 1.25;
    outline: none;
    resize: none;
    field-sizing: content;
    white-space: pre;
    max-width: 70%;
  }
  .text-edit.center {
    transform: translate(-50%, -50%);
  }
  .text-edit::placeholder {
    color: currentColor;
    opacity: 0.5;
  }
</style>
