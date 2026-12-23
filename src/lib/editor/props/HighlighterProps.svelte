<script lang="ts">
  // Highlight: a pen (the default), a straight line, or a shape you drag out, in a see-through color.
  import PictureSelect from "../panel/PictureSelect.svelte";
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Pick from "./Pick.svelte";
  import { HL_SHAPES, MARKS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const draw = $derived((ed.st.vals.draw as string) ?? "pen");
  /** "Draw with" stays while the Highlight tool is in hand, even with the mark you just drew
      selected, so the panel doesn't change under you. */
  const showMode = $derived(!ed.st.selected || ed.st.tool === "highlighter");
</script>

<div class="tiles">
  <Color {ed} label="Color" key="color" />
  {#if showMode}
    <PictureSelect variant="tile" label="Draw with" value={draw} options={MARKS} onpick={ed.s.pickMark} width={170} />
  {/if}
  {#if draw === "shape"}<Pick {ed} tile label="Shape" key="shape" options={HL_SHAPES} width={170} />{/if}
</div>
{#if draw !== "shape"}<Num {ed} label="Width" key="width" min={4} max={48} step={1} unit="pt" />{/if}
