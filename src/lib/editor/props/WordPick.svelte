<script lang="ts">
  // A small heading, and under it a few words to pick one from, each with its picture if `icons`.
  import type { Choice } from "../panel/icons";

  let { label, value, options, icons = false, onpick }: { label: string; value: string; options: Choice[]; icons?: boolean; onpick: (id: string) => void } = $props();
</script>

<div class="pick">
  <h3>{label}</h3>
  <div class={["segs", "words", { icons }]} role="group" aria-label={label}>
    {#each options as o (o.id)}
      <button class={{ on: value === o.id }} aria-pressed={value === o.id} title={o.label} onclick={() => onpick(o.id)}>{#if icons}{@html o.svg}{/if}{o.name ?? o.label}</button>
    {/each}
  </div>
</div>

<style>
  .pick {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 4px 0;
  }
  h3 {
    margin: 0 2px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-5);
  }
  /* As wide as their words need. */
  .pick .segs.words button {
    flex: 1 1 auto;
    gap: 6px;
  }
  .pick .segs.words.icons button {
    height: 34px;
  }
  .icons :global(svg) {
    width: 22px;
    height: 22px;
  }
</style>
