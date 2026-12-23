<script lang="ts">
  // Font, text color, bold/italic/underline and alignment, for text and callouts.
  import ColorTile from "../panel/ColorTile.svelte";
  import PictureSelect from "../panel/PictureSelect.svelte";
  import { FONT_CHOICES } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed, colorKey }: { ed: Ed; colorKey?: string } = $props();
  const v = (k: string) => ed.st.vals[k];
  const set = (k: string, x: unknown) => ed.s.setProp(k, x);
  const ALIGN = [
    ["left", "M4 6h16M4 10h10M4 14h16M4 18h10"],
    ["center", "M4 6h16M7 10h10M4 14h16M7 18h10"],
    ["right", "M4 6h16M10 10h10M4 14h16M10 18h10"],
  ];
</script>

<div class="bars">
  <PictureSelect label="Font" value={v("font") as string} options={FONT_CHOICES} onpick={(id) => set("font", id)} width={200} grow />
  {#if colorKey}<ColorTile compact label="Text color" value={v(colorKey) as string} onpick={(c) => c && set(colorKey, c)} />{/if}
</div>
<div class="bars">
  <div class="seg" role="group" aria-label="Text style">
    <button class={["b", { on: v("bold") }]} aria-label="Bold" aria-pressed={!!v("bold")} onclick={() => set("bold", !v("bold"))}>B</button>
    <button class={["i", { on: v("italic") }]} aria-label="Italic" aria-pressed={!!v("italic")} onclick={() => set("italic", !v("italic"))}>I</button>
    <button class={["u", { on: v("underline") }]} aria-label="Underline" aria-pressed={!!v("underline")} onclick={() => set("underline", !v("underline"))}>U</button>
  </div>
  <div class="seg" role="group" aria-label="Alignment">
    {#each ALIGN as [al, d] (al)}
      <button class={{ on: v("align") === al }} aria-label="Align {al}" aria-pressed={v("align") === al} onclick={() => set("align", al)}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path {d} /></svg>
      </button>
    {/each}
  </div>
</div>

<style>
  .seg .b {
    font-weight: 800;
  }
  .seg .i {
    font-style: italic;
    font-family: ui-serif, Georgia, serif;
  }
  .seg .u {
    text-decoration: underline;
  }
</style>
