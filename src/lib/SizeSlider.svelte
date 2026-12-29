<script lang="ts">
  // How big the Library's cards are. Each stop is one more or one fewer card in a row.
  import { keys } from "./platform";
  import { rangeFill } from "./range";
  let { stops, at, set }: { stops: number; at: number; set: (i: number) => void } = $props();
</script>

<div class="size" role="group" aria-label="Card size">
  <button aria-label="Smaller cards" title={keys("Smaller cards  ⌘−")} disabled={at <= 0} onclick={() => set(at - 1)}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="5" height="5" rx="1.2" /><rect x="9.5" y="3" width="5" height="5" rx="1.2" /><rect x="16" y="3" width="5" height="5" rx="1.2" /><rect x="3" y="9.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1.2" /><rect x="16" y="9.5" width="5" height="5" rx="1.2" /><rect x="3" y="16" width="5" height="5" rx="1.2" /><rect x="9.5" y="16" width="5" height="5" rx="1.2" /><rect x="16" y="16" width="5" height="5" rx="1.2" /></svg>
  </button>
  <input type="range" min="0" max={stops - 1} step="1" value={at} aria-label="Card size" {@attach rangeFill(`${at} ${stops}`)} oninput={(e) => set(+e.currentTarget.value)} />
  <button aria-label="Larger cards" title={keys("Larger cards  ⌘+")} disabled={at >= stops - 1} onclick={() => set(at + 1)}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /></svg>
  </button>
</div>

<style>
  .size { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  input { width: 92px; }
  button { width: 24px; height: 24px; padding: 0; border: 0; border-radius: 7px; display: grid; place-items: center; background: none; color: var(--text-4); cursor: default; }
  button:hover:not(:disabled) { background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07)); }
  button:disabled { opacity: 0.4; }
  button:focus-visible { outline: 2px solid var(--azure); outline-offset: 1px; }
</style>
