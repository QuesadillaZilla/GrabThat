<script lang="ts">
  import type { Ed } from "./ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const crop = $derived(ed.st.doc.crop);
</script>

{#if crop}
  <div class="line">Size<b>{Math.round(crop.w)} × {Math.round(crop.h)} px</b></div>
  {#if !part}
    <div class="pair">
      <button class="btn" onclick={() => ed.pickTool("select")}>Crop  ⏎</button>
      <button class="btn" onclick={ed.cancelCrop}>Cancel</button>
    </div>
  {/if}
  <button class="btn" onclick={() => ed.s.commit((d) => ed.st.setCrop(d, null))}>Remove crop</button>
{/if}
<p class="note">{part && crop ? "The original is kept, so you can come back later." : "Drag over the part to keep. The original is kept, so you can come back later."}</p>
