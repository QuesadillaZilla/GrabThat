<script lang="ts">
  // Rotating and flipping the whole picture.
  import type { TurnOp } from "./turn";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();

  const TURNS: { op: TurnOp; name: string; title: string; d: string }[] = [
    { op: "left", name: "Left", title: "Rotate left", d: "M4 9h9a6 6 0 0 1 0 12H9M4 9l4-4M4 9l4 4" },
    { op: "right", name: "Right", title: "Rotate right", d: "M20 9h-9a6 6 0 0 0 0 12h4M20 9l-4-4M20 9l-4 4" },
    { op: "side", name: "Horizontal", title: "Flip horizontal", d: "M12 3v18M9 7v10H3zM15 7v10h6z" },
    { op: "down", name: "Vertical", title: "Flip vertical", d: "M3 12h18M7 9h10V3zM7 15h10v6z" },
  ];
</script>

<div class="turns">
  {#each TURNS as t (t.op)}
    <button title={t.title} aria-label={t.title} onclick={() => ed.s.turn(t.op)}>
      <i><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={t.d} /></svg></i>
      {t.name}
    </button>
  {/each}
</div>

<style>
  .turns {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
  }
  button {
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: none;
    font: inherit;
    line-height: 16px;
    white-space: nowrap;
    color: var(--text-2);
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  i {
    width: 100%;
    height: 46px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    background: var(--tile);
    color: var(--text);
  }
  button:hover i {
    background: var(--tile-hover);
  }
  button:active i {
    background: var(--chosen);
  }
</style>
