<script lang="ts">
  // The capture button with the delay on it as a phase of the moon: the longer the wait, the more
  // of it a deeper orange disc covers. While it counts down the disc slides off again, so it's a
  // full moon when it grabs; the number is in the middle and the ring around it empties.
  // In the menu (MenuPanel.svelte), and where a selection's capture button was (Countdown.svelte).
  import { moonPhase } from "./pile";

  let {
    d,
    delay = 0,
    counting = null,
    size,
    label,
    title,
    onclick,
    el = $bindable(),
  }: {
    /** The icon of what it captures. */
    d: string;
    /** The delay that's set, in seconds. */
    delay?: number;
    /** Seconds left out of how many, and when this one began (ms since 1970). A new object on
     *  every tick. */
    counting?: { left: number; total: number; at?: number } | null;
    size: { ring: number; disc: number; icon: number };
    label: string;
    title?: string;
    onclick: () => void;
    el?: HTMLElement;
  } = $props();

  const r = $derived(size.ring / 2 - 1.5);
  /** Joins a second already under way, so two windows drawing it look the same. */
  const late = $derived(counting?.at ? `animation-delay:${Math.min(0, Math.max(-999, counting.at - Date.now()))}ms;` : "");
</script>

<button class="shut" bind:this={el} aria-label={label} {title} {onclick} style="width:{size.ring}px;height:{size.ring}px">
  <svg class="ring" width={size.ring} height={size.ring} aria-hidden="true">
    <circle class="track" cx="50%" cy="50%" {r} />
    {#key counting}
      <circle
        class={["run", { counting }]}
        cx="50%"
        cy="50%"
        {r}
        pathLength="100"
        style={counting ? `${late}--from:${100 - (counting.left / counting.total) * 100};--to:${100 - ((counting.left - 1) / counting.total) * 100}` : "--from:0"}
      />
    {/key}
  </svg>
  <span class="disc" style="width:{size.disc}px;height:{size.disc}px">
    {#key counting}
      <span class={["shade", { counting }]} style={counting ? `${late}--from:${moonPhase(counting.left)}%;--to:${moonPhase(counting.left - 1)}%` : `--from:${moonPhase(delay)}%`}></span>
    {/key}
    {#key counting ? counting.left : d}
      <span class={["in", { pop: counting }]} style={late}>
        {#if counting}{counting.left}{:else}<svg class="ic" width={size.icon} height={size.icon} viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>{/if}
      </span>
    {/key}
  </span>
</button>

<style>
  .shut {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    cursor: default;
  }
  .shut:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .ring {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
  }
  .ring circle {
    fill: none;
    stroke: var(--tangerine);
    stroke-width: 3;
  }
  .ring .track {
    stroke-opacity: 0.3;
  }
  .ring .run {
    stroke-dasharray: 100;
    stroke-dashoffset: var(--from);
  }
  .ring .counting {
    animation: empty 1s linear forwards;
  }
  @keyframes empty {
    to {
      stroke-dashoffset: var(--to);
    }
  }
  .disc {
    position: relative;
    flex: none;
    overflow: hidden;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--tangerine);
    color: var(--ink);
    font: 700 27px/1 -apple-system, BlinkMacSystemFont, sans-serif;
    font-variant-numeric: tabular-nums;
    transition:
      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),
      background 0.2s;
  }
  .shut:hover .disc {
    transform: scale(1.07);
    background: #f56a24;
  }
  .shut:active .disc {
    transform: scale(0.86);
    transition-duration: 0.08s;
  }
  .shade {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: #d15210;
    transform: translateX(var(--from));
    transition: transform 0.5s cubic-bezier(0.3, 0.9, 0.3, 1);
  }
  .shade.counting {
    animation: slide 1s linear both;
  }
  /* Without "from", WebKit draws the first frame with the shadow all over the button. */
  @keyframes slide {
    from {
      transform: translateX(var(--from));
    }
    to {
      transform: translateX(var(--to));
    }
  }
  .in {
    position: relative;
    display: flex;
  }
  /* The numbers bounce in; a new icon is just there. */
  .pop {
    animation: pop 0.3s cubic-bezier(0.3, 1.6, 0.5, 1) both;
  }
  @keyframes pop {
    from {
      transform: scale(0.5);
    }
  }
  .ic {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  @media (prefers-reduced-motion: reduce) {
    .ring .counting,
    .shade.counting,
    .pop {
      animation: none;
    }
    .disc,
    .shade {
      transition: none;
    }
  }
</style>
