<script lang="ts">
  // Snagit-style shadow tile: a 3×3 grid; tick a square to cast the shadow that way (the
  // middle is a soft glow all round). Clicking the ticked square turns the shadow off.
  import type { Shadow } from "../doc";

  let { value, onpick, label = "Shadow" }: { value: Shadow; onpick: (s: Shadow) => void; label?: string } = $props();
  const NAMES = ["up and left", "up", "up and right", "left", "all round", "right", "down and left", "down", "down and right"];
  const active = $derived(value === true ? 8 : typeof value === "number" ? value : 0);
</script>

<div class="tile">
  <span class="tl">{label}</span>
  <div class="grid" role="group" aria-label="{label} direction">
    {#each NAMES as name, i (i)}
      <button
        class={{ on: active === i + 1 }}
        aria-label="Shadow {name}"
        aria-pressed={active === i + 1}
        title={active === i + 1 ? "No shadow" : `Shadow ${name}`}
        onclick={() => onpick(active === i + 1 ? false : i + 1)}
      >
        {#if active === i + 1}
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5.2L4.2 7.4L8 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        {/if}
      </button>
    {/each}
  </div>
</div>

<style>
  /* Plain buttons: these components sit outside the editor's own button reset. */
  button {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
  }
  .tl {
    font-size: 11px;
    color: var(--text-4);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 15px);
    grid-auto-rows: 12px;
    gap: 2px;
    padding: 4px 5px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    background: var(--bg-raised);
  }
  .grid button {
    display: grid;
    place-items: center;
    border-radius: 3px;
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    color: var(--text);
  }
  .grid button:hover {
    background: light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.2));
  }
  .grid button.on {
    background: var(--azure);
  }
</style>
