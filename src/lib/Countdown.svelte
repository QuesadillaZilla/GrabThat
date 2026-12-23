<script lang="ts">
  // Timed capture countdown (PRD IC-9): a ring that empties each second around the seconds
  // left. Clicking it cancels. The capture starts when it reaches zero.
  import { invoke } from "@tauri-apps/api/core";
  import Glyph from "./Glyph.svelte";
  import { onMount } from "svelte";
  import { onEvent } from "./events";

  type Tick = { left: number; total: number; what: "region" | "window" | "screen" };
  const WHAT = { region: "Region", window: "Window", screen: "Full screen" };
  const R = 62;
  const C = 2 * Math.PI * R;

  let tick = $state<Tick | null>(null);
  // Restarts the ring's one-second sweep on every tick.
  let beat = $state(0);

  onMount(() => {
    return onEvent<Tick>("countdown:tick", (p) => {
      tick = p;
      beat++;
    });
  });
</script>

{#if tick}
  <button class="countdown" onclick={() => invoke("cancel_timed").catch((e) => console.error("cancel timed capture failed", e))} title="Click to cancel" aria-label="Cancel the timed capture">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle cx="75" cy="75" r={R} class="track" />
      {#key beat}
        <circle cx="75" cy="75" r={R} class="sweep" style="--c:{C}" stroke-dasharray={C} />
      {/key}
    </svg>
    <span class="mark"><Glyph size={18} /></span>
    <span class="num">{tick.left}</span>
    <span class="what">{WHAT[tick.what]}</span>
    <span class="cancel">Click to cancel</span>
  </button>
{/if}

<style>
  :global(html[data-view="countdown"]),
  :global(html[data-view="countdown"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .countdown {
    /* 150 pt circle centred in the 200 pt window: 25 pt of room on every side for the shadow. */
    position: fixed;
    inset: 25px;
    border: 0;
    padding: 0;
    border-radius: 50%;
    background: rgba(28, 28, 30, 0.82);
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    box-shadow:
      0 0 0 1px rgba(255, 255, 255, 0.12),
      0 6px 16px rgba(0, 0, 0, 0.35);
    color: #fff;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  svg {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
  }
  circle {
    fill: none;
    stroke-width: 5;
  }
  .track {
    stroke: rgba(255, 255, 255, 0.12);
  }
  .sweep {
    stroke: var(--tangerine);
    stroke-linecap: round;
    animation: sweep 1s linear forwards;
  }
  @keyframes sweep {
    from {
      stroke-dashoffset: 0;
    }
    to {
      stroke-dashoffset: var(--c);
    }
  }
  .mark {
    position: relative;
    display: flex;
    margin-bottom: 4px;
    color: rgba(255, 255, 255, 0.85);
  }
  .num {
    position: relative;
    font-size: 48px;
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .what {
    margin-top: 6px;
    font-size: 12px;
    color: #d1d1d6;
  }
  .cancel {
    margin-top: 2px;
    font-size: 10px;
    color: #8e8e93;
  }
  .countdown:hover .cancel {
    color: #ff6961;
  }
</style>
