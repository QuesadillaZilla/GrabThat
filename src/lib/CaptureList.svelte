<script lang="ts">
  // The capture menu beside the side tab, when Settings has a click open that: the same list as the top
  // bar's Capture button. The arrow keys move between its rows, and Esc closes it.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { CAPTURE_KINDS } from "./captureKinds";
  import { keys } from "./platform";
  import { shortcutText, watchShortcuts } from "./shortcuts.svelte";

  let { side, failed }: { side: "right" | "left"; failed: (e: unknown) => void } = $props();
  let el = $state<HTMLElement>();

  onMount(() => {
    watchShortcuts();
    el?.focus();
  });

  const take = (kind: string) => invoke("panel_capture", { kind, delay: 0 }).catch(failed);

  function onKey(e: KeyboardEvent) {
    const rows = [...(el?.querySelectorAll("button") ?? [])];
    const at = rows.indexOf(e.target as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    rows[(to + rows.length) % rows.length].focus();
  }
</script>

<div class={["list", side]} role="menu" aria-label="Capture" tabindex="-1" bind:this={el} onkeydown={onKey}>
  {#each CAPTURE_KINDS as k (k.id)}
    <button role="menuitem" tabindex="-1" onclick={() => take(k.id)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={k.d} /></svg>
      <span>{k.label}</span>
      <kbd>{keys(shortcutText(k.id))}</kbd>
    </button>
  {/each}
</div>

<style>
  .list {
    box-sizing: border-box;
    width: 232px;
    height: 214px;
    padding: 5px;
    border-radius: 12px;
    background: light-dark(#fbfbfd, #2a2a2d);
    color: var(--text);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.24)),
      0 8px 20px light-dark(rgba(20, 35, 60, 0.28), rgba(0, 0, 0, 0.5));
    transform-origin: right center;
    animation: out 0.2s cubic-bezier(0.2, 0.9, 0.3, 1.15) backwards;
  }
  .list.left {
    transform-origin: left center;
  }
  @keyframes out {
    from {
      opacity: 0;
      transform: scale(0.92);
    }
  }
  .list:focus {
    outline: none;
  }
  button {
    font: 13px/18px system-ui, sans-serif;
    width: 100%;
    height: 34px;
    margin: 0;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    background: none;
    color: inherit;
    cursor: default;
    text-align: left;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--soft);
  }
  svg {
    flex: none;
    color: var(--tangerine);
  }
  span {
    flex: 1;
  }
  kbd {
    font: inherit;
    font-size: 11.5px;
    color: var(--text-5);
  }
</style>
