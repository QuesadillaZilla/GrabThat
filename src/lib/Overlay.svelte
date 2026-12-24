<script lang="ts">
  // Capture overlay over a frozen screenshot of one display, with a mode switcher (PRD IC-15).
  // Region: release = capture (PRD §9.1). While dragging: hold Space to move the selection,
  // hold ⇧ for a square, arrow keys nudge by one point.
  // Window: hover highlights the window under the pointer, click captures it; a drag still
  // selects a region. Screen: click anywhere for the whole display. Text: Grab Text.
  // Scroll: pick the area (or click a window) that scrolling capture films (PRD IC-10).
  // Size (Z): a box of an exact size follows the pointer, and a click captures it (PRD IC-12).
  // Delay (D) counts down before the capture, Pointer (P) shows the mouse pointer in it.
  // R / W / S / T / L switch modes. Esc or right-click cancels.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, tick } from "svelte";
  import { onEvent } from "./events";
  import { pngUrl } from "./blobUrl";
  import CaptureOptions from "./CaptureOptions.svelte";
  import { moved, nudged, selectionRect, sizedRect, windowAt, type Rect, type Size, type Win } from "./selection";

  const LOUPE = 128; // loupe size in CSS px
  const ZOOM = 8; // magnification

  let frozen: HTMLCanvasElement | undefined = $state();
  let loupe: HTMLCanvasElement | undefined = $state();
  let ready = $state(false);
  type Mode = "image" | "window" | "screen" | "text" | "scroll";
  const MODES: { id: Mode; label: string; key: string }[] = [
    { id: "image", label: "Region", key: "R" },
    { id: "window", label: "Window", key: "W" },
    { id: "screen", label: "Screen", key: "S" },
    { id: "text", label: "Text", key: "T" },
    { id: "scroll", label: "Scrolling", key: "L" },
  ];
  type Start = {
    mode: Mode;
    delay: number | null;
    chooseDelay: boolean;
    /** Where the pointer was: x, y, width and height in points. */
    pointer: [number, number, number, number] | null;
    showPointer: boolean;
    oneX: boolean;
    lastSize: [number, number] | null;
    lastDelay: number | null;
  };
  // "text" for Grab Text (⌃⇧4): the selection's text is copied instead of the image.
  let mode = $state<Mode>("image");
  // Timed capture: seconds to count down after the selection, before the live capture.
  let delay = $state<number | null>(null);
  /** An exact size for the region, in pixels of the finished picture. */
  let size = $state<Size | null>(null);
  /** The mouse pointer shows in captures, and its picture as it was when the screen froze. */
  let showPointer = $state(false);
  let pointer = $state<(Rect & { src: string }) | null>(null);
  let last = $state<{ size: Size | null; delay: number | null }>({ size: null, delay: null });
  /** Copies and exports are halved to 1x. */
  let oneX = $state(false);
  let menu = $state<"size" | "delay" | null>(null);
  let options = $state<CaptureOptions>();
  // Windows on this display, front to back (window mode).
  let windows = $state<Win[]>([]);
  let mouse = $state({ x: -1, y: -1 });
  let anchor = $state<{ x: number; y: number } | null>(null);
  let nudge = $state({ x: 0, y: 0 });
  let dragging = $state(false);
  let spaceHeld = $state(false);
  let shiftHeld = $state(false);
  // Device pixels per CSS pixel of the frozen image.
  let scale = $state(1);

  const sel = $derived(anchor ? selectionRect(anchor, mouse, nudge, shiftHeld, window.innerWidth, window.innerHeight) : null);

  /** Pixels of the finished picture in a point of the screen. */
  const perPoint = $derived(oneX ? 1 : scale);
  /** The box of an exact size, around the pointer. */
  const box = $derived(size && mode === "image" ? sizedRect(size, mouse, perPoint, scale, window.innerWidth, window.innerHeight) : null);
  /** Captures of a region, window or screen take a delay and the pointer. */
  const timable = $derived(mode !== "text" && mode !== "scroll");

  // Modes where a click picks a window.
  const picks = $derived(mode === "window" || mode === "scroll");
  // The frontmost window under the pointer, in those modes before a drag starts.
  const hovered = $derived(picks && !(sel && sel.w > 2 && sel.h > 2) ? windowAt(windows, mouse.x, mouse.y) : null);
  // The magnifier helps with exact regions; window and screen modes don't need it until a drag.
  const showLoupe = $derived((mode === "image" && !size) || mode === "text" || (picks && dragging && !!sel && sel.w > 2));

  function reset() {
    anchor = null;
    nudge = { x: 0, y: 0 };
    dragging = false;
    spaceHeld = false;
    shiftHeld = false;
  }

  // Set once a finish or cancel is sent, so a double-click or a held key sends only one.
  let busy = false;
  /** Counts loads: a second `overlay:frozen` (another display) can arrive before the first
      load's answers do, and those mustn't land on the new picture. */
  let loads = 0;

  async function load(at: [number, number, number, number] | null) {
    const mine = ++loads;
    reset();
    busy = false;
    ready = false;
    windows = [];
    if (pointer) URL.revokeObjectURL(pointer.src);
    pointer = null;
    if (at)
      invoke<ArrayBuffer>("overlay_pointer").then(
        (png) => {
          if (mine === loads) pointer = { x: at[0], y: at[1], w: at[2], h: at[3], src: pngUrl(png) };
        },
        (e) => console.error("overlay pointer failed", e),
      );
    invoke<Win[]>("overlay_windows").then(
      (w) => {
        if (mine === loads) windows = w;
      },
      (e) => console.error("overlay windows failed", e),
    );
    try {
      const buf = await invoke<ArrayBuffer>("get_frozen");
      if (mine !== loads) return; // a newer load is drawing its own picture
      const head = new DataView(buf, 0, 8);
      const w = head.getUint32(0, true);
      const h = head.getUint32(4, true);
      await tick();
      if (frozen) {
        frozen.width = w;
        frozen.height = h;
        const ctx = frozen.getContext("2d")!;
        ctx.putImageData(new ImageData(new Uint8ClampedArray(buf, 8, w * h * 4), w, h), 0, 0);
        scale = w / window.innerWidth;
      }
      ready = true;
      await tick();
    } catch (e) {
      console.error("overlay load failed", e);
    }
    if (mine !== loads) return;
    // Don't wait on requestAnimationFrame: WebKit pauses it while the window is hidden.
    await invoke("overlay_ready").catch((e) => console.error("overlay ready failed", e));
  }

  /** Sends the finish or cancel. Should it fail, the overlay is still up: show the picture
      again and let it take another try (or Esc), rather than sit there ignoring everything. */
  async function send(cmd: string, args?: Record<string, unknown>) {
    busy = true;
    ready = false;
    reset();
    try {
      await invoke(cmd, args);
    } catch (e) {
      console.error(`${cmd} failed`, e);
      busy = false;
      ready = true;
    }
  }

  function onDown(e: MouseEvent) {
    if (e.button !== 0 || busy) return;
    if (menu) {
      menu = null; // a click away from the choices only closes them
      return;
    }
    if (mode === "screen") {
      finishScreen();
      return;
    }
    if (box) {
      mouse = { x: e.clientX, y: e.clientY };
      placing = true;
      return;
    }
    anchor = { x: e.clientX, y: e.clientY };
    mouse = { x: e.clientX, y: e.clientY };
    nudge = { x: 0, y: 0 };
    shiftHeld = e.shiftKey;
    dragging = true;
  }

  /** The mouse is down on a box of an exact size; letting go captures it. */
  let placing = false;

  function onMove(e: MouseEvent) {
    if (dragging && spaceHeld && anchor) {
      // Space held: move the whole selection with the mouse.
      anchor = moved(anchor, mouse, { x: e.clientX, y: e.clientY });
    }
    shiftHeld = e.shiftKey;
    mouse = { x: e.clientX, y: e.clientY };
  }

  async function onUp(e: MouseEvent) {
    if (e.button === 0 && placing) {
      placing = false;
      await finishBox();
      return;
    }
    if (e.button !== 0 || !dragging || !sel || busy) return;
    dragging = false;
    const s = sel;
    if (s.w < 3 || s.h < 3) {
      // A click, not a drag: in window and scrolling modes that picks the window; otherwise keep selecting.
      const w = picks ? windowAt(windows, e.clientX, e.clientY) : null;
      anchor = null;
      if (w) {
        if (mode === "scroll") await send("finish_region", { x: w.x, y: w.y, width: w.w, height: w.h, mode });
        else await send("finish_window", { id: w.id, delay });
      }
      return;
    }
    await send("finish_region", { x: s.x, y: s.y, width: s.w, height: s.h, mode: mode === "text" || mode === "scroll" ? mode : "image", delay: timable ? delay : null });
  }

  async function finishBox() {
    if (busy || !box) return;
    await send("finish_region", { x: box.x, y: box.y, width: box.w, height: box.h, mode, delay });
  }

  async function finishScreen() {
    if (busy) return;
    await send("finish_screen", { delay });
  }

  function setMode(m: Mode) {
    if (dragging) return;
    mode = m;
    menu = null;
  }

  async function cancel() {
    if (busy) return;
    await send("cancel_region");
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (menu) menu = null;
      else if (!e.repeat) cancel();
      return;
    }
    const typing = e.target instanceof HTMLInputElement;
    if (!dragging && !e.metaKey && !e.ctrlKey && !e.repeat) {
      const key = e.key.toUpperCase();
      if (key === "Z" || key === "D" || key === "P") {
        e.preventDefault();
        if (key === "P") options?.togglePointer();
        else options?.toggle(key === "Z" ? "size" : "delay");
        return;
      }
    }
    // While choosing, the other keys are for the choices: digits, Tab, Return, the arrows.
    if (menu && (typing || !/^[a-z]$/i.test(e.key))) return;
    shiftHeld = e.shiftKey;
    if (e.key === " ") {
      e.preventDefault();
      spaceHeld = true;
      return;
    }
    const m = !e.metaKey && !e.ctrlKey && MODES.find((m) => m.key === e.key.toUpperCase());
    if (m) {
      e.preventDefault();
      setMode(m.id);
      return;
    }
    if (e.key === "Enter" && (mode === "screen" || box)) {
      e.preventDefault();
      if (!e.repeat) mode === "screen" ? finishScreen() : finishBox();
      return;
    }
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const d = step[e.key];
    if (d) {
      e.preventDefault();
      if (dragging && anchor) {
        // Nudge the whole selection by one point.
        const n = nudged(anchor, nudge, { x: d[0], y: d[1] });
        anchor = n.anchor;
        nudge = n.nudge;
      } else {
        // An exact size moves by a pixel of the screen, starting from where its box really is.
        const from = box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : mouse;
        const by = box ? 1 / scale : 1;
        mouse = { x: from.x + d[0] * by, y: from.y + d[1] * by };
      }
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    shiftHeld = e.shiftKey;
    if (e.key === " ") spaceHeld = false;
  }

  // Redraw the magnifier around the selection corner (or the cursor before a drag).
  const focus = $derived(sel && dragging ? { x: mouse.x + nudge.x, y: mouse.y + nudge.y } : mouse);
  $effect(() => {
    if (!loupe || !frozen || !ready || focus.x < 0 || !showLoupe) return;
    const ctx = loupe.getContext("2d")!;
    const dpr = window.devicePixelRatio;
    loupe.width = LOUPE * dpr;
    loupe.height = LOUPE * dpr;
    const srcSize = (LOUPE / ZOOM) * scale; // image pixels shown across the loupe
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, loupe.width, loupe.height);
    ctx.drawImage(
      frozen,
      focus.x * scale - srcSize / 2,
      focus.y * scale - srcSize / 2,
      srcSize,
      srcSize,
      0,
      0,
      loupe.width,
      loupe.height,
    );
    const cell = loupe.width / srcSize;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = dpr;
    ctx.strokeRect(loupe.width / 2 - cell / 2, loupe.height / 2 - cell / 2, cell, cell);
  });

  // Keep the loupe on screen: flip to the other side near edges.
  const loupePos = $derived.by(() => {
    const off = 24;
    let x = focus.x + off;
    let y = focus.y + off;
    if (x + LOUPE + 10 > window.innerWidth) x = focus.x - off - LOUPE;
    if (y + LOUPE + 52 > window.innerHeight) y = focus.y - off - LOUPE - 40;
    return { x, y };
  });

  onMount(() => {
    const un = onEvent<Start | null>("overlay:frozen", (p) => {
      mode = p?.mode ?? "image";
      delay = p?.delay ?? null;
      size = null;
      showPointer = p?.showPointer ?? false;
      oneX = p?.oneX ?? false;
      last = { size: p?.lastSize ? { w: p.lastSize[0], h: p.lastSize[1] } : null, delay: p?.lastDelay ?? null };
      menu = p?.chooseDelay ? "delay" : null;
      load(p?.pointer ?? null);
    });
    // The overlay waits hidden between captures: don't hold a full-screen picture meanwhile.
    const unHidden = onEvent("overlay:hidden", () => {
      ready = false;
      menu = null;
      if (frozen) frozen.width = frozen.height = 0;
    });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      un();
      unHidden();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={["overlay", { moving: spaceHeld && dragging }]}
  onmousedown={onDown}
  onmousemove={onMove}
  onmouseup={onUp}
  oncontextmenu={(e) => {
    e.preventDefault();
    cancel();
  }}
>
  <canvas bind:this={frozen} class={["frozen", { hidden: !ready }]}></canvas>

  {#if ready}
    {#if pointer && showPointer && timable}
      <img class="pointer" src={pointer.src} alt="" style="left:{pointer.x}px;top:{pointer.y}px;width:{pointer.w}px;height:{pointer.h}px" />
    {/if}
    {#if box && size}
      <div class="sel" style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px">
        <span class="size-label">{size.w} × {size.h}</span>
      </div>
    {:else if mode === "screen"}
      <div class="screen-pick"></div>
    {:else if sel && sel.w > 0 && sel.h > 0}
      <div class={["sel", { text: mode === "text" }]} style="left:{sel.x}px;top:{sel.y}px;width:{sel.w}px;height:{sel.h}px"></div>
    {:else if hovered}
      <div class="win" style="left:{hovered.x}px;top:{hovered.y}px;width:{hovered.w}px;height:{hovered.h}px">
        <span class="win-label">
          <b>{hovered.app}</b>{#if hovered.title}<span class="win-title">{hovered.title}</span>{/if}
          <span class="win-size">{Math.round(hovered.w * scale)} × {Math.round(hovered.h * scale)}</span>
        </span>
      </div>
    {:else if picks}
      <div class="dim"></div>
    {:else}
      <div class="dim"></div>
      {#if mouse.x >= 0}
        <div class="hline" style="top:{mouse.y}px"></div>
        <div class="vline" style="left:{mouse.x}px"></div>
      {/if}
    {/if}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="modes" onmousedown={(e) => e.stopPropagation()}>
      {#each MODES as m (m.id)}
        <button class={{ on: mode === m.id }} onclick={() => setMode(m.id)} title="{m.label} ({m.key})">
          {m.label}<kbd>{m.key}</kbd>
        </button>
      {/each}
      <CaptureOptions
        bind:this={options}
        sizable={mode === "image"}
        {timable}
        max={{ w: Math.floor(window.innerWidth * perPoint), h: Math.floor(window.innerHeight * perPoint) }}
        {last}
        bind:size
        bind:delay
        bind:pointer={showPointer}
        bind:open={menu}
      />
    </div>

    <div class={["hint", { away: menu }]}>
      {#if delay && timable}<span class="timer">Captures {delay} s after you choose</span>{/if}
      {#if dragging}
        {mode === "scroll" ? "Release to start, then scroll" : delay && timable ? "Release to start the countdown" : `Release to copy ${mode === "text" ? "the text" : ""}`} · hold Space to move · ⇧ square · arrows nudge · esc cancel
      {:else if mode === "text"}
        Drag over the text to copy · esc cancel
      {:else if mode === "window"}
        Click a window to capture it · drag for a region · esc cancel
      {:else if mode === "scroll"}
        Click a window or drag over the part that scrolls · start at the top · esc cancel
      {:else if mode === "screen"}
        Click anywhere to capture this screen · esc cancel
      {:else if box}
        Click to capture this size · arrows nudge · esc cancel
      {:else}
        Drag to select · esc cancel
      {/if}
    </div>

    {#if focus.x >= 0 && showLoupe}
      <div class="loupe" style="left:{loupePos.x}px;top:{loupePos.y}px">
        <canvas bind:this={loupe} style="width:{LOUPE}px;height:{LOUPE}px"></canvas>
        <div class="readout">
          {#if sel && sel.w > 0}
            <b>{Math.round(sel.w * scale)} × {Math.round(sel.h * scale)}</b>
            {#if shiftHeld}<span class="tag">square</span>{/if}
            {#if spaceHeld}<span class="tag">moving</span>{/if}
          {:else}
            <span>{Math.round(focus.x * scale)}, {Math.round(focus.y * scale)}</span>
          {/if}
        </div>
      </div>
    {/if}
  {/if}
</div>

<style>
  :global(html[data-view="overlay"]),
  :global(html[data-view="overlay"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .overlay {
    position: fixed;
    inset: 0;
    cursor: crosshair;
    user-select: none;
    -webkit-user-select: none;
  }
  .overlay.moving {
    cursor: move;
  }
  .frozen {
    position: absolute;
    inset: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
  }
  .hidden {
    visibility: hidden;
  }
  .dim {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.18);
  }
  .sel {
    position: absolute;
    outline: 1px solid rgba(255, 255, 255, 0.95);
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.5),
      0 0 0 100000px rgba(0, 0, 0, 0.4);
  }
  .hline,
  .vline {
    position: absolute;
    background: rgba(255, 255, 255, 0.55);
    pointer-events: none;
  }
  .hline {
    left: 0;
    right: 0;
    height: 1px;
  }
  .vline {
    top: 0;
    bottom: 0;
    width: 1px;
  }
  .hint,
  .readout {
    font:
      500 12px/1.2 -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    /* The app's glass, light or dark with the Appearance setting. */
    color: var(--text);
    background: var(--glass);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 0.5px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    box-shadow: var(--glass-rim), 0 4px 14px rgba(0, 0, 0, 0.25);
    border-radius: 999px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .hint {
    position: absolute;
    left: 50%;
    top: 48px;
    transform: translateX(-50%);
    padding: 8px 14px;
    color: var(--text-3);
  }
  .pointer {
    position: absolute;
    pointer-events: none;
  }
  .size-label {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    padding: 5px 10px;
    font:
      600 12px/1.2 -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    font-variant-numeric: tabular-nums;
    color: #fff;
    background: rgba(20, 20, 22, 0.85);
    border-radius: 8px;
    white-space: nowrap;
  }
  /* The choices drop down where the hint is. */
  .hint.away {
    visibility: hidden;
  }
  .sel.text {
    outline-color: var(--azure);
  }
  .hint {
    top: 96px;
  }
  .timer {
    font-weight: 600;
    color: var(--ink);
    background: var(--tangerine);
    border-radius: 999px;
    padding: 2px 8px;
    margin: -2px 8px -2px -6px;
  }
  .modes {
    position: absolute;
    left: 50%;
    top: 44px;
    transform: translateX(-50%);
    display: flex;
    gap: 2px;
    padding: 3px;
    background: var(--glass);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 0.5px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    border-radius: 10px;
    box-shadow: var(--glass-rim), 0 8px 24px rgba(0, 0, 0, 0.3);
    cursor: default;
  }
  .modes button {
    font:
      500 12px/1 -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    color: var(--text-3);
    background: none;
    border: 0;
    border-radius: 7px;
    padding: 7px 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }
  .modes button:hover:not(.on) {
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08));
  }
  /* The chosen mode wears the app's soft azure tint, like the editor's chosen tool. */
  .modes button.on {
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .modes kbd {
    font: inherit;
    font-size: 10px;
    opacity: 0.55;
  }
  .modes button.on kbd {
    opacity: 0.75;
  }
  .win {
    position: absolute;
    background: rgba(30, 140, 255, 0.22);
    outline: 2px solid var(--azure);
    outline-offset: -2px;
    box-shadow: 0 0 0 100000px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .win-label {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 24px);
    padding: 7px 12px;
    font:
      500 12px/1.2 -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    color: #fff;
    background: rgba(20, 20, 22, 0.85);
    border-radius: 8px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .win-title {
    overflow: hidden;
    text-overflow: ellipsis;
    color: #d1d1d6;
    min-width: 0;
  }
  .win-size {
    color: #8e8e93;
  }
  .screen-pick {
    position: absolute;
    inset: 0;
    background: rgba(30, 140, 255, 0.16);
    outline: 3px solid var(--azure);
    outline-offset: -3px;
    pointer-events: none;
  }
  .loupe {
    position: absolute;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .loupe canvas {
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.95);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
    background: #000;
  }
  .readout {
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 5px 10px;
  }
  .tag {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 999px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.14));
    color: var(--text-3);
  }
</style>
