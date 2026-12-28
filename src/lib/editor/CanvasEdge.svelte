<script lang="ts">
  // A thin line around the canvas, so a picture's edge can be told from the window when they're
  // about as light or dark. It's part of the page, not of the picture, so nothing copied or saved has it.
  // Four strips, each a small layer: as one box, WebKit kept another picture of the whole canvas
  // for it, 20 MB. That also takes the `will-change` on the stage, above it (Editor.svelte).
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  // svelte-ignore state_referenced_locally
  const { st, scene, view } = ed;

  const at = $derived.by(() => {
    void st.viewTick; // moved or zoomed
    if (!st.info || !scene.stage) return null;
    const o = st.viewed();
    const x = scene.stage.x() + o.x * st.zoom;
    const y = scene.stage.y() + o.y * st.zoom;
    const w = o.w * st.zoom;
    const h = o.h * st.zoom;
    return [
      { x: x - 1, y: y - 1, w: w + 2, h: 1 },
      { x: x - 1, y: y + h, w: w + 2, h: 1 },
      { x: x - 1, y, w: 1, h },
      { x: x + w, y, w: 1, h },
    ];
  });
</script>

<div class="edge" bind:this={view.edgeEl}>
  {#each at ?? [] as side}
    <div style:left="{side.x}px" style:top="{side.y}px" style:width="{side.w}px" style:height="{side.h}px"></div>
  {/each}
</div>

<style>
  .edge {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
  }
  .edge div {
    position: absolute;
    will-change: transform;
    background: light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.26));
  }
</style>
