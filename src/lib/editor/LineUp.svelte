<script lang="ts">
  // Lines several selected items up, and spaces three or more evenly. 
  import type { AlignTo } from "./lineup";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();

  const ALIGN: [AlignTo, string, string][] = [
    ["left", "Align left", "M4 3v18M8 6h12v4H8zM8 14h7v4H8z"],
    ["center", "Align center", "M12 3v18M5 6h14v4H5zM8 14h8v4H8z"],
    ["right", "Align right", "M20 3v18M4 6h12v4H4zM9 14h7v4H9z"],
    ["top", "Align top", "M3 4h18M6 8h4v12H6zM14 8h4v7h-4z"],
    ["middle", "Align middle", "M3 12h18M6 5h4v14H6zM14 8h4v8h-4z"],
    ["bottom", "Align bottom", "M3 20h18M6 4h4v12H6zM14 9h4v7h-4z"],
  ];
  const SPACE: ["across" | "down", string, string, string][] = [
    ["across", "Space across", "Space evenly across", "M4 3v18M20 3v18M10 7h4v10h-4z"],
    ["down", "Space down", "Space evenly down", "M3 4h18M3 20h18M7 10h10v4H7z"],
  ];
</script>

{#snippet icon(d: string)}
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
{/snippet}

<div class="aligns" role="group" aria-label="Align">
  {#each ALIGN as [to, name, d] (to)}
    <button class="btn" title={name} aria-label={name} onclick={() => ed.s.lineUp(to)}>{@render icon(d)}</button>
  {/each}
</div>
{#if ed.st.picked.length > 2}
  <div class="pair" role="group" aria-label="Space evenly">
    {#each SPACE as [to, label, name, d] (to)}
      <button class="btn" title={name} aria-label={name} onclick={() => ed.s.lineUp(to)}>{@render icon(d)}{label}</button>
    {/each}
  </div>
{/if}

<style>
  .aligns {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }
  .btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0;
  }
</style>
