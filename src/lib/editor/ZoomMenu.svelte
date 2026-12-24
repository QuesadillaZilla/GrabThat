<script lang="ts">
  // The zoom percentage in the bottom bar. Pressing it raises a pill with the choices side by
  // side: fit the picture, or show it at its actual size.
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { keys } from "../platform";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const view = $derived(ed.view);

  let open = $state(false);
  let box = $state<HTMLElement>();
  let button = $state<HTMLElement>();
  /** Up out of the zoom control, and back down into it. */
  const rise = (_: Element, { duration }: { duration: number }) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; transform: translateX(-50%) translateY(${u * 22}px) scale(${0.86 + 0.14 * t})`,
  });
  const at = (zoom: number) => Math.abs(st.zoom - zoom) < 1e-6;
  /** Closes the menu. Focus goes back to the button only if it was in here (keyboard use):
   *  otherwise Space would press the button instead of panning. */
  function close() {
    if (box?.contains(document.activeElement)) button?.focus();
    open = false;
  }
  function pick(act: () => void) {
    close();
    act();
  }

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!box?.contains(e.target as Node)) open = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });
</script>

{#snippet choice(label: string, on: boolean, tip: string, act: () => void)}
  <button class={{ on }} aria-pressed={on} title={keys(tip)} onclick={() => pick(act)}>{label}</button>
{/snippet}

<div class="zm" bind:this={box}>
  <button class={["pct", { open }]} bind:this={button} disabled={!st.info} aria-label="Zoom, {st.zoomPct}%" title="Zoom" aria-expanded={open} onclick={() => (open = !open)}>
    {st.zoomPct}%
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 5.5L4 2.5L7 5.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
  {#if open}
    <div class="menu" role="group" aria-label="Zoom" in:rise={{ duration: 220 }} out:rise={{ duration: 130 }}>
      {@render choice("Fit to screen", at(view.fitZoom(true)), "Show the whole picture  ⌘0", () => view.fitTo(true))}
      {#if st.tall && !st.bare()}
        {@render choice("Fit width", at(view.fitZoom(false)), "Fill the width and scroll down it", () => view.fitTo(false))}
      {/if}
      {@render choice("Actual size", at(1 / st.px), "One to one  ⌘1", view.actualSize)}
    </div>
  {/if}
</div>

<style>
  button {
    font: inherit;
    color: inherit;
    border: 0;
    background: none;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .zm {
    position: relative;
  }
  .pct {
    min-width: 62px;
    height: 24px;
    padding: 0 8px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    color: light-dark(#1d1d1f, #f2f2f7);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .pct:disabled {
    opacity: 0.45;
  }
  .pct:hover:not(:disabled),
  .pct.open {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .pct svg {
    flex: none;
    color: var(--text-4);
  }
  .menu {
    position: absolute;
    z-index: 50;
    bottom: calc(100% + 12px);
    left: 50%;
    transform: translateX(-50%);
    transform-origin: bottom center;
    display: flex;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    background: light-dark(#ffffff, #333337);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    box-shadow: 0 8px 24px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.5));
  }
  .menu button {
    height: 28px;
    padding: 0 13px;
    border-radius: 999px;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--text-2);
  }
  .menu button:hover {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .menu button.on {
    background: var(--soft);
    color: var(--text);
  }
</style>
