<script lang="ts">
  // The frame around the area a timed (PRD IC-9) or scrolling capture takes. The window is
  // click-through, and is hidden before the capture, so it never appears in the image. A scrolling
  // capture and a whole screen get a border along the window's edges. For a timed region or window
  // it covers the display, and everything outside the area stays as dark as on the capture screen,
  // which it takes over from: keep it like `.sel.held` while folding in Overlay.svelte.
  import { onMount } from "svelte";
  import { sayDrawn } from "./drawn";
  import { onEvent } from "./events";

  type Draw = { kind: "nothing" | "edge" } | { kind: "dim"; x: number; y: number; w: number; h: number; fade: boolean };
  let draw = $state.raw<Draw>({ kind: "nothing" });
  onMount(() =>
    onEvent<Draw>("frame:draw", (d) => {
      draw = d;
      if (d.kind !== "nothing") sayDrawn();
    }, true),
  );
</script>

{#if draw.kind === "edge"}
  <div class="edge" aria-hidden="true"></div>
{:else if draw.kind === "dim"}
  <div class={["area", { fade: draw.fade }]} aria-hidden="true" style="left:{draw.x}px;top:{draw.y}px;width:{draw.w}px;height:{draw.h}px"></div>
{/if}

<style>
  :global(html[data-view="frame"]),
  :global(html[data-view="frame"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .edge {
    position: fixed;
    inset: 0;
    border: 2px solid var(--azure);
    border-radius: 3px;
    /* A dark hairline on both sides keeps the blue visible on any background. */
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.35),
      inset 0 0 0 1px rgba(0, 0, 0, 0.35);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      border-color: #64b5ff;
    }
  }
  .area {
    position: fixed;
    outline: 2px solid var(--azure);
    outline-offset: 2px;
    box-shadow: 0 0 0 100000px rgba(0, 0, 0, 0.4);
    animation: glow 1s ease-in-out infinite alternate;
  }
  @keyframes glow {
    to {
      outline-color: #64b5ff;
    }
  }
  .area.fade {
    animation:
      show 0.25s both,
      glow 1s ease-in-out infinite alternate;
  }
  @keyframes show {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .area.fade {
      animation: none;
    }
  }
</style>
