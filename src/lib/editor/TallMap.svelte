<script lang="ts">
  // A map of a tall picture beside the canvas, with the part in view marked. Click, drag or
  // scroll it to travel up and down.
  import { free } from "./canvasStore";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const view = $derived(ed.view);

  let mapCanvas: HTMLCanvasElement | undefined = $state();

  /** Its size on screen. Very long pictures are widened a little, to stay easy to hit. */
  const map = $derived.by(() => {
    const o = st.tool === "crop" || st.tool === "cut" ? { w: st.imgW, h: st.imgH } : st.outer;
    const k = Math.min(Math.max(0, st.stageH - 32) / o.h, 96 / o.w);
    return { w: Math.max(32, Math.round(o.w * k)), h: Math.round(o.h * k) };
  });
  /** The part in view, as fractions of the picture's height. */
  const mapView = $derived.by(() => {
    const stage = ed.scene.stage;
    if (st.viewTick < 0 || !st.tall || !stage) return { top: 0, size: 1 };
    const o = st.viewed();
    const top = Math.max(0, ((view.viewTop() - stage.y()) / st.zoom - o.y) / o.h);
    const end = Math.min(1, ((view.viewTop() + st.stageH - stage.y()) / st.zoom - o.y) / o.h);
    return { top, size: Math.max(0, end - top) };
  });

  function mapDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const box = el.getBoundingClientRect();
    const where = (y: number) => (y - box.top) / box.height;
    const p = where(e.clientY);
    const inside = mapView.size < 1 && p >= mapView.top && p <= mapView.top + mapView.size;
    // Taking hold of the marked part moves it from there; anywhere else jumps to it first.
    const grip = inside ? p - (mapView.top + mapView.size / 2) : 0;
    if (!inside) view.travelTo(p);
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => view.travelTo(where(m.clientY) - grip);
    const done = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", done);
      el.removeEventListener("pointercancel", done);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", done);
    el.addEventListener("pointercancel", done);
  }

  /** Draws the map, annotations included. */
  function drawMap() {
    const { baseCanvas } = ed.scene;
    if (!mapCanvas || !baseCanvas || !st.tall) return;
    const o = st.viewed();
    mapCanvas.width = map.w * 2;
    mapCanvas.height = map.h * 2;
    const from = st.bare() ? baseCanvas : ed.scene.renderOut((map.h * 2) / o.h);
    const ctx = mapCanvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(from, 0, 0, mapCanvas.width, mapCanvas.height);
    if (from !== baseCanvas) free(from);
  }

  let mapTimer: ReturnType<typeof setTimeout> | undefined;
  let mapOf = -1;
  $effect(() => {
    const info = st.info;
    if (!st.tall || !mapCanvas || !info) return;
    // What the map depends on: the document (any change bumps its revision), its size, and
    // whether it's the whole image (Crop and Cut) or the finished picture.
    void [ed.s.rev, map.w, map.h, st.imgW, st.imgH, st.tool];
    const later = () => {
      // Not under the pointer or a text being typed: drawing it renders the picture again.
      if (st.pointerHeld || st.textEdit) mapTimer = setTimeout(later, 300);
      else drawMap();
    };
    clearTimeout(mapTimer);
    mapTimer = setTimeout(later, mapOf === info.id ? 350 : 0);
    mapOf = info.id;
    return () => clearTimeout(mapTimer);
  });
</script>

<div
  class="map"
  bind:this={view.mapEl}
  role="presentation"
  onwheel={(e) => {
    e.preventDefault();
    view.panBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1));
  }}
>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="picture"
    style="width:{map.w}px;height:{map.h}px"
    role="scrollbar"
    aria-label="Place in the capture"
    aria-controls="stage"
    aria-orientation="vertical"
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round((mapView.top + mapView.size / 2) * 100)}
    tabindex="0"
    title="Click, drag or scroll to move up and down"
    onpointerdown={mapDown}
  >
    <canvas bind:this={mapCanvas}></canvas>
    <div class={["here", { all: mapView.size >= 0.999 }]} style="top:{mapView.top * 100}%;height:{mapView.size * 100}%"></div>
  </div>
</div>

<style>
  .map {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
    display: flex;
    justify-content: center;
    padding: 16px 10px;
    background: var(--bg-sunk);
    border-left: 1px solid light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.06));
  }
  .picture {
    position: relative;
    border-radius: 5px;
    overflow: hidden;
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
    box-shadow: 0 0 0 1px light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    touch-action: none;
  }
  .picture:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .picture canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .here {
    position: absolute;
    left: 0;
    right: 0;
    min-height: 8px;
    box-sizing: border-box;
    border: 2px solid var(--azure);
    border-radius: 4px;
    background: rgba(30, 140, 255, 0.12);
    /* Dims the rest. */
    box-shadow: 0 0 0 9999px rgba(20, 20, 22, 0.45);
  }
  .here.all {
    border-color: transparent;
    background: none;
  }
</style>
