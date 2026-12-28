<script lang="ts">
  // The main colors, a click away.
  import { sameForm } from "../color";
  import { MAIN } from "../colors.svelte";
  import { colorName } from "../styleNames";
  import type { Ed } from "../ed.svelte";

  let { ed, key }: { ed: Ed; key: string } = $props();
  const now = $derived(ed.st.mixed(key) ? null : sameForm(ed.st.vals[key] as string | null));
</script>

<div class="row" role="group" aria-label="Colors">
  {#each MAIN as c (c)}
    <button class={{ on: now === c }} style:background={c} title={colorName(c)} aria-label={colorName(c)} aria-pressed={now === c} onclick={() => ed.s.setProp(key, c)}></button>
  {/each}
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: repeat(4, 24px);
    justify-content: space-evenly;
    gap: 8px 0;
    padding: 4px 0;
  }
  button {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.17), rgba(255, 255, 255, 0.25));
    cursor: default;
  }
  button:hover {
    transform: scale(1.1);
  }
  button.on,
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
</style>
