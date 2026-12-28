<script lang="ts">
  import Bar from "./Bar.svelte";
  import Drop from "./Drop.svelte";
  import FontRow from "./FontRow.svelte";
  import Opacity from "./Opacity.svelte";
  import Tiles from "./Tiles.svelte";
  import { CALLOUTS, DASHES, ENDS, tails } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const tail = $derived(ed.st.vals.tail);
  const callout = $derived(ed.st.single?.type === "callout" ? ed.st.single : null);
  const colors = $derived([colorOf(ed, "fill", "Fill"), colorOf(ed, "color", "Outline"), colorOf(ed, "textColor", "Text")]);

  function addTail() {
    const a = callout!;
    const last = a.tails.at(-1) ?? { x: a.x, y: a.y + a.h * 2 };
    ed.s.update(a.id, { tails: [...a.tails, { x: last.x + 60 * ed.st.px, y: last.y }] });
  }
</script>

{#if !part || part === "colors"}<Tiles {ed} items={colors} shadow />{/if}
{#if !part || part === "shape"}
  <div class="drops tall">
    <Drop {ed} label="Shape" key="shape" options={CALLOUTS} />
    <Drop {ed} label="Tail" key="tail" options={tails(ed.st.vals.shape as string)} />
    <Drop {ed} label="Outline style" key="dash" options={DASHES} />
  </div>
  <div class="pair">
    {#if tail === "wedge"}<Bar {ed} label="Tail width" key="tailWidth" min={10} max={90} step={5} pct />{/if}
    {#if tail === "line"}
      <div class="line">Tail end<div class="drops one"><Drop {ed} label="Tail end" key="head" options={ENDS} /></div></div>
    {/if}
    <div class={{ all: tail !== "wedge" && tail !== "line" }}><Bar {ed} label="Outline" key="width" min={0} max={10} step={0.5} unit="pt" /></div>
    {#if callout && tail !== "none"}
      <div class="line" title="Drag the yellow handle to aim the tail">
        Tails
        <div class="count" role="group" aria-label="Tails">
          <button aria-label="Remove a tail" disabled={!callout.tails.length} onclick={() => ed.s.update(callout.id, { tails: callout.tails.slice(0, -1) })}>−</button>
          <span aria-live="polite">{callout.tails.length}</span>
          <button aria-label="Add a tail" onclick={addTail}>+</button>
        </div>
      </div>
    {/if}
    <div class={{ all: !callout || tail === "none" }}><Opacity {ed} /></div>
  </div>
{/if}
{#if !part}<div class="gap"></div>{/if}
{#if !part || part === "font"}<FontRow {ed} />{/if}

<style>
  /* Its menu is as wide as this row. */
  .line:has(.one) {
    padding-right: 2px;
  }
  .one {
    width: 58px;
  }
  .count {
    display: flex;
    align-items: center;
  }
  .count button {
    width: 24px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: var(--picked);
    color: var(--text);
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    line-height: 1;
  }
  .count button:hover:not(:disabled) {
    background: var(--tile-hover);
  }
  .count button:focus-visible {
    outline: 2px solid var(--azure);
  }
  .count button:disabled {
    opacity: 0.35;
  }
  .count span {
    min-width: 20px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
</style>
