<script lang="ts">
  // The dropper over the canvas (PRD ED-38): a round magnifier with the pixels around the pointer,
  // as they'll be in the saved picture, and the middle one's code. A click takes that color;
  // ⌥-click copies the code.
  import { onMount, untrack } from "svelte";
  import { pixelHex } from "./colors.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);

  /** Pixels across the magnifier (odd, so one is in the middle), and how big each is drawn. */
  const N = 13;
  const CELL = 10;
  let box = $state<HTMLDivElement>();
  let lens = $state<HTMLCanvasElement>();
  /** Where the magnifier is over the canvas, and the pixel in its middle. */
  let at = $state.raw<{ x: number; y: number; px: { x: number; y: number } } | null>(null);
  let hex = $state<string | null>(null);
  const inside = $derived(!!at && at.px.x >= 0 && at.px.y >= 0 && at.px.x < st.outW && at.px.y < st.outH);

  function to(x: number, y: number) {
    const o = ed.scene.stage.position();
    at = { x, y, px: ed.colors.pixelAt({ x: (x - o.x) / st.zoom, y: (y - o.y) / st.zoom }) };
  }
  function move(e: PointerEvent) {
    const r = box!.getBoundingClientRect();
    to(e.clientX - r.left, e.clientY - r.top);
  }

  // Again after an undo or any other change.
  let rev = untrack(() => ed.s.rev);
  $effect(() => {
    if (ed.s.rev !== rev) {
      rev = ed.s.rev;
      ed.colors.redrawSheet();
    }
    draw();
  });
  function draw() {
    if (!at || !lens) return;
    const around = ed.colors.around(at.px, N);
    if (!around) return;
    const c = lens.getContext("2d")!;
    const k = lens.width / N;
    c.clearRect(0, 0, lens.width, lens.height);
    const d = around.data;
    for (let i = 0; i < N * N; i++) {
      if (!d[i * 4 + 3]) continue;
      c.fillStyle = `rgba(${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]},${d[i * 4 + 3] / 255})`;
      c.fillRect((i % N) * k, Math.floor(i / N) * k, k, k);
    }
    hex = inside ? pixelHex(d, ((N * N - 1) / 2) * 4) : null;
  }

  function take(copy: boolean) {
    if (!hex) return;
    if (copy) ed.colors.copy(hex);
    else ed.colors.drop(hex);
  }

  function key(e: KeyboardEvent) {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (by && at) {
      // A pixel at a time, from the middle of the one it's on.
      const step = (e.shiftKey ? 10 : 1) * ed.colors.step * st.zoom;
      to(at.x + by[0] * step, at.y + by[1] * step);
    } else if (e.key === "Enter") take(e.altKey);
    else if (e.key === "Escape" || (e.key.toLowerCase() === "i" && !e.metaKey && !e.ctrlKey)) ed.colors.endDrop();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  onMount(() => {
    // From the keyboard it starts in the middle of the picture.
    const o = ed.scene.stage.position();
    const v = st.outer;
    to(o.x + (v.x + v.w / 2) * st.zoom, o.y + (v.y + v.h / 2) * st.zoom);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", ed.colors.endDrop);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", ed.colors.endDrop);
    };
  });
  // Another capture, or the Library: it's put away.
  const id = untrack(() => ed.st.info?.id);
  $effect(() => {
    if (st.info?.id !== id || st.bare()) ed.colors.endDrop();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={box}
  class="dropper"
  onpointermove={move}
  onpointerdown={(e) => {
    e.preventDefault();
    move(e);
  }}
  onclick={(e) => {
    draw();
    take(e.altKey);
  }}
  onkeydown={null}
  oncontextmenu={(e) => {
    e.preventDefault();
    ed.colors.endDrop();
  }}
  onwheel={(e) => {
    // Zooming and moving around still work.
    ed.scene.stage.content.dispatchEvent(new WheelEvent("wheel", e));
    move(e as unknown as PointerEvent);
  }}
>
  {#if at}
    <div class="loupe" style:left="{at.x}px" style:top="{at.y}px">
      <canvas bind:this={lens} width={N * CELL * 2} height={N * CELL * 2} style:width="{N * CELL}px" style:height="{N * CELL}px" aria-hidden="true"></canvas>
      <i style:width="{CELL}px" style:height="{CELL}px"></i>
      <span role="status">{#if hex}<b style:background={hex}></b>{hex}{:else}Nothing here{/if}</span>
    </div>
  {/if}
</div>

<style>
  .dropper {
    position: absolute;
    inset: 0;
    z-index: 6;
    overflow: hidden;
    cursor: none;
    touch-action: none;
  }
  .loupe {
    position: absolute;
    width: 0;
    height: 0;
    pointer-events: none;
  }
  canvas {
    position: absolute;
    left: -65px;
    top: -65px;
    border-radius: 50%;
    background: repeating-conic-gradient(#d8d8dc 0 25%, #fff 0 50%) 0 0 / 20px 20px;
    box-shadow:
      0 0 0 3px #fff,
      0 0 0 4px rgba(0, 0, 0, 0.3),
      0 6px 18px rgba(0, 0, 0, 0.45);
  }
  /* The pixel that's picked. */
  i {
    position: absolute;
    left: -5px;
    top: -5px;
    border-radius: 1px;
    box-shadow:
      0 0 0 1.5px #fff,
      0 0 0 2.5px rgba(0, 0, 0, 0.6);
  }
  span {
    position: absolute;
    top: 76px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 9px 0 7px;
    border-radius: 7px;
    background: rgba(28, 28, 30, 0.92);
    color: #fff;
    font: 12px ui-monospace, Menlo, monospace;
    white-space: nowrap;
  }
  b {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }
</style>
