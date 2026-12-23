<script lang="ts">
  // A top-bar button: an icon over its name. Without `d` it shows the capture dot, in GrabThat tangerine.
  import { keys } from "./platform";

  let {
    label,
    d,
    act,
    tip,
    off = false,
    bare = false,
    menu,
  }: {
    label: string;
    d?: string;
    act: () => unknown;
    tip: string;
    off?: boolean;
    /** Icon only, when room is short. */
    bare?: boolean;
    /** It also opens a menu: whether that's open now, for screen readers. */
    menu?: boolean;
  } = $props();
</script>

<button class={{ bare }} onclick={act} disabled={off} title={keys(tip)} aria-label={label} aria-haspopup={menu === undefined ? undefined : "menu"} aria-expanded={menu}>
  {#if d}
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
  {:else}
    <span class="rec" aria-hidden="true"></span>
  {/if}
  {#if !bare}<span class="word">{label}</span>{/if}
</button>

<style>
  button {
    font: inherit;
    border: 0;
    background: none;
    cursor: default;
    flex: none;
    width: 52px;
    height: 48px;
    padding: 0;
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    color: var(--text-2);
  }
  .bare {
    width: 38px;
  }
  button:hover:not(:disabled) {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  button:disabled {
    opacity: 0.35;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .word {
    font-size: 11px;
    line-height: 1;
    white-space: nowrap;
  }
  .rec {
    width: 12px;
    height: 12px;
    margin: 3px;
    border-radius: 50%;
    background: var(--tangerine);
    box-shadow:
      0 0 0 1.5px var(--bg-bar),
      0 0 0 3px var(--tangerine);
  }
</style>
