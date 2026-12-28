<script lang="ts">
  // A stamp's picture: a drawing or a badge in its color, an emoji, or a picture of your own.
  import Konva from "konva";
  import { inkOn } from "../doc";
  import { stampNode } from "../render";
  import { ART_LINE, stampOf } from "../stamps";

  let { value, color }: { value: string; color: string } = $props();
  const known = $derived(stampOf(value));

  /** Draws it as it is on the picture. */
  function draw(c: HTMLCanvasElement) {
    const st = new Konva.Stage({ container: document.createElement("div"), width: 64, height: 64 });
    const l = new Konva.Layer();
    st.add(l);
    l.add(stampNode({ x: 32, y: 32, size: 46, value, shadow: false }, { base: null, px: 1, draggable: false, frame: { x: 0, y: 0, w: 64, h: 64 } }));
    l.draw();
    const cx = c.getContext("2d")!;
    cx.clearRect(0, 0, 64, 64);
    cx.drawImage(l.getCanvas()._canvas, 0, 0, 64, 64);
    st.destroy();
  }
</script>

{#if known?.art}
  <svg style:color width="24" height="24" viewBox="-1 -1 26 26" fill={known.art.look === "line" ? "none" : "currentColor"} stroke="currentColor" stroke-width={known.art.look === "line" ? ART_LINE : 1.2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={known.art.d} /></svg>
{:else if known?.badge}
  <span class="badge" style:background={color} style:color={inkOn(color)} style:font-size="{Math.min(10, 84 / known.badge.length)}px">{known.badge}</span>
{:else if value.startsWith("icon:") || value.startsWith("own:")}
  <canvas width="64" height="64" {@attach draw}></canvas>
{:else}<span class="emoji">{value}</span>{/if}

<style>
  canvas {
    width: 30px;
    height: 30px;
  }
  .badge {
    max-width: 100%;
    box-sizing: border-box;
    overflow: hidden;
    padding: 2px 5px;
    border-radius: 4px;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
  }
  .emoji {
    font-size: 21px;
    line-height: 1.2;
  }
</style>
