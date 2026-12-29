<script lang="ts">
  // Arrow and line, and the label in the middle of one.
  import PictureMenu from "../panel/PictureMenu.svelte";
  import Bar from "./Bar.svelte";
  import Drop from "./Drop.svelte";
  import FontRow from "./FontRow.svelte";
  import Opacity from "./Opacity.svelte";
  import StackProps from "./StackProps.svelte";
  import Tiles from "./Tiles.svelte";
  import { DASHES, ENDS, LABELS, STARTS } from "./choices";
  import { colorOf } from "./colors";
  import { onDestroy } from "svelte";
  import type { LabelShape } from "../doc";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  /** An end without a head has no size to set. */
  const bare = (key: string) => ed.st.vals[key] === "none" && !ed.st.mixed(key) && "There's no head at this end";
  const v = $derived(ed.st.vals);
  const label = $derived((v.label as LabelShape | undefined) ?? "none");
  const some = $derived(label !== "none" || ed.st.mixed("label"));
  const colors = $derived([
    colorOf(ed, "color", "Color"),
    ...(some && label !== "words" ? [colorOf(ed, "fill", "Label", { auto: true })] : []),
    ...(some ? [colorOf(ed, "textColor", "Text", { auto: true })] : []),
  ]);

  /** How it was before its words were typed, for Escape; null while they aren't. */
  let before: { label: LabelShape; text: string } | null = null;
  function start() {
    before = { label, text: (v.text as string | undefined) ?? "" };
    ed.s.beginLive(true);
  }
  /** Leaving it is one undo step. Without words there's no label. */
  function done() {
    if (!before) return;
    before = null;
    if (label !== "none" && !(v.text as string).trim()) ed.s.setLabel({ label: "none", text: "" }, true);
    ed.s.endLive();
  }
  onDestroy(done);
</script>

{#if ed.stack.shows && part === "label"}<StackProps {ed} alone />{/if}
{#if !part || part === "colors"}<Tiles {ed} items={colors} shadow />{/if}
{#if !part || part === "line"}
  <div class="drops">
    <Drop {ed} label="Start" key="start" options={STARTS} />
    <Drop {ed} label="Line" key="dash" options={DASHES} />
    <Drop {ed} label="End" key="end" options={ENDS} />
  </div>
  <Bar {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
  <div class="pair">
    <Bar {ed} label="Start size" key="startSize" min={0.5} max={2.5} step={0.1} unit="×" off={bare("start")} />
    <Bar {ed} label="End size" key="headSize" min={0.5} max={2.5} step={0.1} unit="×" off={bare("end")} />
  </div>
  <Opacity {ed} />
{/if}
{#if !part}<div class="gap"></div>{/if}
{#if !part || part === "label"}
  <div class="drops label">
    <input
      value={some && !ed.st.mixed("text") ? (v.text ?? "") : ""}
      placeholder={ed.st.mixed("text") ? "Mixed" : "Label"}
      aria-label="Label"
      spellcheck="false"
      autocomplete="off"
      onfocus={start}
      oninput={(e) => ed.s.setLabel({ text: e.currentTarget.value }, true)}
      onkeydown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && before && !ed.st.many) ed.s.setLabel(before, true);
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      onblur={done}
    />
    <PictureMenu label="Label shape" value={label} mixed={ed.st.mixed("label")} options={LABELS} onpick={(id) => ed.s.setLabel({ label: id as LabelShape })} />
  </div>
  {#if some}<FontRow {ed} brief />{/if}
{/if}

<style>
  .label {
    grid-template-columns: minmax(0, 1fr) 78px;
  }
  input {
    box-sizing: border-box;
    min-width: 0;
    height: 28px;
    padding: 0 9px;
    border: 0;
    border-radius: 8px;
    background: var(--tile);
    color: var(--text);
    font: inherit;
    outline: none;
  }
  input::placeholder {
    color: var(--text-4);
  }
  input:hover {
    background: var(--tile-hover);
  }
  input:focus {
    background: light-dark(#f5f5f7, #29292c);
    box-shadow: 0 0 0 1.5px var(--text-5);
  }
</style>
