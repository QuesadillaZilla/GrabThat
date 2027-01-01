<script lang="ts">
  // The timed capture's countdown (PRD IC-9, IC-26): the capture button, on the spot it has on a
  // selection (timed.rs places the window), as a moon that's full when it grabs. A click or Esc cancels (Esc comes from region.rs: this window never has the keyboard).
  // On a selection the capture screen's own button starts the count while its controls fold into
  // it, and this takes over in the middle of that second: the two have to look the same.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { sayDrawn } from "./drawn";
  import { onEvent } from "./events";
  import MoonButton from "./MoonButton.svelte";

  type Tick = { left: number; total: number; what: "region" | "window" | "screen"; at: number };
  let tick = $state.raw<Tick | null>(null);
  onMount(() =>
    onEvent<Tick | null>("countdown:tick", (p) => {
      tick = p;
      if (p && p.left === p.total) sayDrawn();
    }, true),
  );
  function cancel() {
    tick = null;
    invoke("cancel_timed").catch((e) => console.error("cancel timed capture failed", e));
  }
</script>

{#if tick}
  <div class="hub">
    <MoonButton d="" counting={tick} size={{ ring: 76, disc: 61, icon: 26 }} label="Cancel the countdown" title="Click or press Esc to cancel" onclick={cancel} />
  </div>
  <span class="label">Esc or click to cancel</span>
{/if}

<style>
  :global(html[data-view="countdown"]),
  :global(html[data-view="countdown"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .hub,
  .label {
    --panel: light-dark(#fbfbfd, #2a2a2d);
    --shade: 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)), 0 10px 28px rgba(0, 0, 0, 0.32);
    position: fixed;
    background: var(--panel);
    box-shadow: var(--shade);
    user-select: none;
    -webkit-user-select: none;
  }
  /* As on the capture screen (CaptureBar.svelte), in the middle of the 200 pt window. */
  .hub {
    inset: 56px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .label {
    left: 50%;
    top: 154px;
    translate: -50%;
    padding: 0 11px;
    border-radius: 12px;
    font: 12px/24px -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    color: light-dark(#55555a, #c0c0c6);
    white-space: nowrap;
    box-shadow: 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)), 0 5px 14px rgba(0, 0, 0, 0.3);
    animation: show 0.25s both;
  }
  @keyframes show {
    from {
      opacity: 0;
    }
  }
</style>
