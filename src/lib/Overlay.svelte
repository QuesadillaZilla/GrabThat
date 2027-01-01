<script lang="ts">
  // Capture overlay over a frozen screenshot of one display. One shortcut opens it, and its bar
  // (CaptureBar.svelte, PRD IC-15) reaches every kind of capture.
  // Region: while dragging, hold Space to move the selection, hold ⇧ for a square, arrow keys
  // nudge by one point. With the bar showing, letting go keeps the selection (PRD IC-3): pull its
  // edges and corners, drag it or nudge it, then take it with the button beside it, Return or a
  // double-click. A drag outside it starts another. When a menu already said what to capture, or
  // with "Adjust before capturing" off in Settings, release = capture.
  // Window: hover highlights the window under the pointer, click captures it; a drag still
  // selects a region. Screen: click anywhere for the whole display. Text: Grab Text.
  // Scroll: pick the area (or click a window) that scrolling capture films (PRD IC-10).
  // Size (Z): a box of an exact size follows the pointer, and a click captures it (PRD IC-12).
  // Delay (D) counts down before the capture, Pointer (P) shows the mouse pointer in it.
  // R / W / S / L / T switch modes. Return, like the bar's button, takes the selection, the
  // front window, the screen or the exact size. Esc or right-click lets go of the selection, then
  // cancels.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, tick } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { answerPings, onEvent } from "./events";
  import { pngUrl } from "./blobUrl";
  import CaptureBar from "./CaptureBar.svelte";
  import { captureTips } from "./tips";
  import { howTo, modeFor, type Mode } from "./captureModes";
  import { HANDLES, controlsAt, moved, nudged, resized, selectionRect, shifted, sizedRect, windowAt, type Handle, type Point, type Rect, type Size, type Win } from "./selection";

  const LOUPE = 128; // loupe size in CSS px
  const ZOOM = 8; // magnification

  let frozen: HTMLCanvasElement | undefined = $state();
  let loupe: HTMLCanvasElement | undefined = $state();
  let ready = $state(false);
  type Start = {
    mode: Mode;
    delay: number | null;
    /** Show the bar: not when a menu already said what to capture. */
    bar: boolean;
    /** Where the pointer was: x, y, width and height in points. */
    pointer: [number, number, number, number] | null;
    showPointer: boolean;
    /** A selection stays to be adjusted, while the bar shows. */
    adjust: boolean;
    oneX: boolean;
    lastSize: [number, number] | null;
  };
  // "text" for Grab Text: the selection's text is copied instead of the image.
  let mode = $state<Mode>("image");
  // Timed capture: seconds to count down after the selection, before the live capture.
  let delay = $state<number | null>(null);
  /** An exact size for the region, in pixels of the finished picture. */
  let size = $state<Size | null>(null);
  /** The mouse pointer shows in captures, and its picture as it was when the screen froze. */
  let showPointer = $state(false);
  let pointer = $state<(Rect & { src: string }) | null>(null);
  let last = $state<{ size: Size | null }>({ size: null });
  /** Copies and exports are halved to 1x. */
  let oneX = $state(false);
  let menu = $state<"size" | null>(null);
  let bar = $state<CaptureBar>();
  let showBar = $state(true);
  /** The bar's buttons are named when pointed at (Settings). */
  let tips = $state(captureTips.saved());
  /** The mouse is on the bar, or on its capture button. */
  let onBar = $state(false);
  let aiming = $state(false);
  // Windows on this display, front to back (window mode).
  let windows = $state<Win[]>([]);
  let mouse = $state({ x: -1, y: -1 });
  let anchor = $state<{ x: number; y: number } | null>(null);
  let nudge = $state({ x: 0, y: 0 });
  let dragging = $state(false);
  let spaceHeld = $state(false);
  let shiftHeld = $state(false);
  let adjust = $state(true);
  /** The selection after letting go, until it's captured. */
  let held = $state<Rect | null>(null);
  /** What the mouse has hold of on it, with the pointer and the selection as they were. */
  let grip = $state<{ on: Handle | "move"; at: Point; from: Rect } | null>(null);
  // Device pixels per CSS pixel of the frozen image.
  let scale = $state(1);

  const sel = $derived(anchor ? selectionRect(anchor, mouse, nudge, shiftHeld, window.innerWidth, window.innerHeight) : null);

  /** Pixels of the finished picture in a point of the screen. */
  const perPoint = $derived(oneX ? 1 : scale);
  /** The box of an exact size, around the pointer. */
  const box = $derived(size && mode === "image" && !held ? sizedRect(size, mouse, perPoint, scale, window.innerWidth, window.innerHeight) : null);
  /** Captures of a region, window or screen take a delay and the pointer. */
  const timable = $derived(mode !== "text" && mode !== "scroll");

  // Modes where a click picks a window.
  const picks = $derived(mode === "window" || mode === "scroll");
  // The frontmost window under the pointer, in those modes before a drag starts.
  const hovered = $derived.by(() => {
    if (!picks || (sel && sel.w > 2 && sel.h > 2)) return null;
    // On the bar the mouse points at no window, but the capture button would take the front one.
    if (onBar) return aiming && mode === "window" ? (windows[0] ?? null) : null;
    return windowAt(windows, mouse.x, mouse.y);
  });
  /** A drag has begun: the bar gets out of its way. */
  const pulling = $derived(dragging && !!sel && (sel.w > 2 || sel.h > 2));
  /** The controls on the selection. */
  const controls = $derived(held ? controlsAt(held, window.innerWidth, window.innerHeight) : null);
  const resizing = $derived(!!grip && grip.on !== "move");
  // Each window's own corners, so its highlight fits. macOS doesn't tell them, so they're measured
  // (window_corners): the one under the pointer first, then the others from the front, one at a
  // time. A window keeps them until it changes size.
  type Corners = [number, number, number, number];
  /** Until a window's corners are known, and if they can't be measured. */
  const USUAL: Corners = [16, 16, 16, 16];
  const corners = new SvelteMap<string, Corners>();
  const cornersKey = (w: Win) => `${w.id} ${w.w}x${w.h}`;
  let measuring = $state(false);
  $effect(() => {
    if (!picks || !ready || measuring) return;
    const next = [...(hovered ? [hovered] : []), ...windows].find((w) => !corners.has(cornersKey(w)));
    if (!next) return;
    const key = cornersKey(next);
    measuring = true;
    invoke<Corners>("window_corners", { id: next.id })
      .catch((e) => (console.error("a window's corners weren't measured", e), USUAL))
      .then((c) => {
        corners.set(key, c);
        measuring = false;
      });
  });
  const round = (w: Win) => (corners.get(cornersKey(w)) ?? USUAL).map((r) => `${r}px`).join(" ");

  // The magnifier helps with exact regions; window and screen modes don't need it until a drag.
  const showLoupe = $derived(held ? resizing || pulling : !onBar && ((mode === "image" && !size) || mode === "text" || (picks && dragging && !!sel && sel.w > 2)));

  function reset() {
    anchor = null;
    nudge = { x: 0, y: 0 };
    dragging = false;
    spaceHeld = false;
    shiftHeld = false;
    onBar = aiming = false;
    held = grip = null;
  }

  /** A countdown is starting on the selection: the controls fold into the capture button, and it
      counts, until the countdown's own window is over it and this one hides (timed.rs). */
  let folding = $state(false);
  let counting = $state.raw<{ left: number; total: number; at: number } | null>(null);

  // Set once a finish or cancel is sent, so a double-click or a held key sends only one.
  let busy = false;
  let sentAt = 0;
  /** Counts loads: a second `overlay:frozen` (another display) can arrive before the first
      load's answers do, and those mustn't land on the new picture. */
  let loads = 0;

  async function load(at: [number, number, number, number] | null) {
    const mine = ++loads;
    folding = false;
    counting = null;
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
    sentAt = performance.now();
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
    if (e.button !== 0) return;
    if (busy) {
      cancel();
      return;
    }
    if (menu) {
      menu = null; // a click away from the choices only closes them
      return;
    }
    if (mode === "screen") {
      finishScreen();
      return;
    }
    if (box && !held) {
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

  // ---- The selection after letting go ----

  /** The mouse takes hold of an edge, a corner or the whole selection. */
  function take(e: MouseEvent, on: Handle | "move") {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (busy || !held) return;
    if (menu) {
      menu = null;
      return;
    }
    mouse = { x: e.clientX, y: e.clientY };
    shiftHeld = e.shiftKey;
    grip = { on, at: mouse, from: held };
  }

  /** Follows the mouse, or ⇧ going up or down. */
  function pull() {
    if (!grip) return;
    const by = { x: mouse.x - grip.at.x, y: mouse.y - grip.at.y };
    if (grip.on === "move") held = shifted(grip.from, by, window.innerWidth, window.innerHeight);
    else {
      held = resized(grip.from, grip.on, by, shiftHeld, window.innerWidth, window.innerHeight);
      if (by.x || by.y) size = null; // not that exact size any more
    }
  }

  /** Choosing an exact size makes the selection that size, around its middle. */
  function setSize(s: Size | null) {
    size = s;
    if (s && held) held = sizedRect(s, { x: held.x + held.w / 2, y: held.y + held.h / 2 }, perPoint, scale, window.innerWidth, window.innerHeight);
  }

  /** Lets go of the selection, for another. */
  function startOver() {
    held = grip = null;
    menu = null;
    onBar = aiming = false;
  }

  async function finish(r: Rect) {
    const args = { x: r.x, y: r.y, width: r.w, height: r.h, mode: timable ? "image" : mode, delay: timable ? delay : null };
    if (!held || !args.delay) return send("finish_region", args);
    busy = folding = true;
    sentAt = performance.now();
    menu = null;
    try {
      await invoke("finish_region", { ...args, fold: true });
    } catch (e) {
      console.error("finish_region failed", e);
      busy = folding = false;
    }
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
    pull();
  }

  async function onUp(e: MouseEvent) {
    if (e.button === 0 && grip) {
      grip = null;
      return;
    }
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
      const w = picks && !held ? windowAt(windows, e.clientX, e.clientY) : null;
      anchor = null;
      if (w) {
        if (mode === "scroll") await send("finish_region", { x: w.x, y: w.y, width: w.w, height: w.h, mode });
        else await send("finish_window", { id: w.id, delay });
      }
      return;
    }
    if (!adjust || !showBar) return finish(s);
    anchor = null;
    spaceHeld = false;
    if (mode === "window") mode = "image"; // a dragged area is a region
    size = null;
    held = s;
  }

  async function finishBox() {
    if (busy || !box) return;
    await send("finish_region", { x: box.x, y: box.y, width: box.w, height: box.h, mode, delay });
  }

  async function finishScreen() {
    if (busy) return;
    await send("finish_screen", { delay });
  }

  /** The bar's capture button, and Return: takes what needs no pointing at. Otherwise the bar says
      what to do first. */
  async function shoot() {
    if (busy || dragging || grip) return;
    if (held) await finish(held);
    else if (mode === "screen") await finishScreen();
    else if (mode === "window" && windows.length) await send("finish_window", { id: windows[0].id, delay });
  }

  function setMode(m: Mode) {
    if (dragging || grip) return;
    if (m === "window" || m === "screen") startOver(); // these take no selection
    mode = m;
    menu = null;
  }

  async function cancel() {
    // Sent a moment ago: it's on its way out. Still here after a second, it's stuck, and a
    // blank screen over everything has to go.
    if (busy && performance.now() - sentAt < 1000) return;
    await send("cancel_region");
  }

  function onKeyDown(e: KeyboardEvent) {
    if (folding) {
      e.preventDefault();
      if (e.key === "Escape") invoke("cancel_timed").catch((e) => console.error("cancel timed capture failed", e));
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (menu) menu = null;
      else if (e.repeat) return;
      else if (held) startOver();
      else cancel();
      return;
    }
    const typing = e.target instanceof HTMLInputElement;
    if (!dragging && !grip && !e.metaKey && !e.ctrlKey && !e.repeat) {
      const key = e.key.toUpperCase();
      if (key === "Z" || key === "D" || key === "P") {
        e.preventDefault();
        showBar = true;
        if (key === "P") bar?.togglePointer();
        else if (key === "D") bar?.cycleDelay();
        else bar?.toggleSize();
        return;
      }
    }
    // While choosing, the other keys are for the choices: digits, Tab, Return, the arrows.
    if (menu && (typing || !/^[a-z]$/i.test(e.key))) return;
    // Return and Space on a button reached with Tab press that button.
    if ((e.key === "Enter" || e.key === " ") && !dragging && e.target instanceof HTMLButtonElement && e.target.matches(":focus-visible")) return;
    shiftHeld = e.shiftKey;
    if (e.key === "Shift") pull();
    if (e.key === " ") {
      e.preventDefault();
      spaceHeld = true;
      return;
    }
    const m = !e.metaKey && !e.ctrlKey ? modeFor(e.key) : null;
    if (m) {
      e.preventDefault();
      showBar = true; // changing your mind brings the choices back
      setMode(m);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.repeat || dragging) return;
      if (box && !onBar) finishBox();
      else {
        if (!held && mode !== "screen" && !(mode === "window" && windows.length)) bar?.tell();
        shoot();
      }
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
      onBar = false;
      if (dragging && anchor) {
        // Nudge the whole selection by one point.
        const n = nudged(anchor, nudge, { x: d[0], y: d[1] });
        anchor = n.anchor;
        nudge = n.nudge;
      } else if (held) {
        const far = e.shiftKey ? 10 : 1;
        if (!grip) held = shifted(held, { x: d[0] * far, y: d[1] * far }, window.innerWidth, window.innerHeight);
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
    if (e.key === "Shift") pull();
    if (e.key === " ") spaceHeld = false;
  }

  // Redraw the magnifier around the selection corner (or the cursor before a drag).
  const focus = $derived.by(() => {
    if (sel && dragging) return { x: mouse.x + nudge.x, y: mouse.y + nudge.y };
    if (!held || !grip) return mouse;
    // On the edge being pulled, wherever on its handle the mouse took hold.
    const on = grip.on;
    return {
      x: on.includes("w") ? held.x : on.includes("e") ? held.x + held.w : mouse.x,
      y: on.includes("n") ? held.y : on.includes("s") ? held.y + held.h : mouse.y,
    };
  });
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

  // What a delay, scrolling or text needs is made while the area is being chosen.
  const timed = $derived(!!delay && timable);
  const needs = $derived(mode === "scroll" || mode === "text" || timed);
  $effect(() => {
    if (needs) invoke("overlay_prepare", { mode, timed }).catch((e) => console.error("not prepared", e));
  });

  onMount(() => {
    const un = onEvent<Start | null>("overlay:frozen", (p) => {
      mode = p?.mode ?? "image";
      delay = p?.delay ?? null;
      showBar = p?.bar ?? true;
      size = null;
      showPointer = p?.showPointer ?? false;
      oneX = p?.oneX ?? false;
      adjust = p?.adjust ?? true;
      last = { size: p?.lastSize ? { w: p.lastSize[0], h: p.lastSize[1] } : null };
      menu = null;
      load(p?.pointer ?? null);
    }, true);
    // The overlay waits hidden between captures: don't hold a full-screen picture meanwhile.
    const unHidden = onEvent("overlay:hidden", () => {
      ready = folding = false;
      counting = null;
      menu = null;
      if (frozen) frozen.width = frozen.height = 0;
    });
    const unFold = onEvent<{ left: number; total: number; at: number }>("countdown:fold", (t) => {
      if (folding) counting = t;
    });
    const unPings = answerPings();
    const unTips = captureTips.watch((on) => (tips = on));
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      un();
      unHidden();
      unFold();
      unTips();
      unPings();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={["overlay", { moving: spaceHeld && dragging, folding }]}
  onmousedown={onDown}
  onmousemove={onMove}
  onmouseup={onUp}
  oncontextmenu={(e) => {
    e.preventDefault();
    if (held) startOver();
    else cancel();
  }}
>
  <canvas bind:this={frozen} class={["frozen", { hidden: !ready }]}></canvas>

  {#if ready}
    {#if pointer && showPointer && timable}
      <img class="pointer" src={pointer.src} alt="" style="left:{pointer.x}px;top:{pointer.y}px;width:{pointer.w}px;height:{pointer.h}px" />
    {/if}
    {#if box && size && !onBar}
      <div class="sel" style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px">
        <span class="size-label">{size.w} × {size.h}</span>
      </div>
    {:else if mode === "screen"}
      <div class="screen-pick"></div>
    {:else if sel && (held ? pulling : sel.w > 0 && sel.h > 0)}
      <div class={["sel", { text: mode === "text" }]} style="left:{sel.x}px;top:{sel.y}px;width:{sel.w}px;height:{sel.h}px"></div>
    {:else if held}
      <div class={["sel", "held", { text: mode === "text", tiny: held.w < 48 || held.h < 48 }]} style="left:{held.x}px;top:{held.y}px;width:{held.w}px;height:{held.h}px" onmousedown={(e) => take(e, "move")} ondblclick={shoot}>
        <span class={["dims", { in: held.y < 34 || controls?.place === "above", right: held.x > window.innerWidth - 110 }]}>{Math.round(held.w * perPoint)} × {Math.round(held.h * perPoint)}</span>
        {#each HANDLES as h (h)}
          <i class="grip {h}" onmousedown={(e) => take(e, h)}></i>
        {/each}
      </div>
    {:else if hovered}
      <div class="win" style="left:{hovered.x}px;top:{hovered.y}px;width:{hovered.w}px;height:{hovered.h}px;border-radius:{round(hovered)}">
        <span class="win-label">
          <b>{hovered.app}</b>{#if hovered.title}<span class="win-title">{hovered.title}</span>{/if}
          <span class="win-size">{Math.round(hovered.w * scale)} × {Math.round(hovered.h * scale)}</span>
        </span>
      </div>
    {:else if picks}
      <div class="dim"></div>
    {:else}
      <div class="dim"></div>
      {#if mouse.x >= 0 && !onBar}
        <div class="hline" style="top:{mouse.y}px"></div>
        <div class="vline" style="left:{mouse.x}px"></div>
      {/if}
    {/if}

    <CaptureBar
      bind:this={bar}
      bare={!showBar}
      {mode}
      choose={setMode}
      capture={shoot}
      at={controls}
      restart={startOver}
      now={held ? { w: Math.round(held.w * perPoint), h: Math.round(held.h * perPoint) } : null}
      how={howTo(mode, !!size)}
      {tips}
      ready={!!held || mode === "screen" || (mode === "window" && windows.length > 0)}
      away={pulling || !!grip}
      sizable={mode === "image"}
      {timable}
      {folding}
      {counting}
      max={{ w: Math.floor(window.innerWidth * perPoint), h: Math.floor(window.innerHeight * perPoint) }}
      {last}
      bind:size={() => size, setSize}
      bind:delay
      bind:pointer={showPointer}
      bind:open={menu}
      bind:over={onBar}
      bind:aiming
    />
    {#if focus.x >= 0 && showLoupe}
      <div class="loupe" style="left:{loupePos.x}px;top:{loupePos.y}px">
        <canvas bind:this={loupe} style="width:{LOUPE}px;height:{LOUPE}px"></canvas>
        <div class="readout">
          {#if sel && sel.w > 0}
            <b>{Math.round(sel.w * perPoint)} × {Math.round(sel.h * perPoint)}</b>
            {#if shiftHeld}<span class="tag">square</span>{/if}
            {#if spaceHeld}<span class="tag">moving</span>{/if}
          {:else if held}
            <b>{Math.round(held.w * perPoint)} × {Math.round(held.h * perPoint)}</b>
            {#if shiftHeld && grip?.on.length === 2}<span class="tag">square</span>{/if}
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
  /* As a countdown starts, the selection turns into the frame that stays around it, and the rest
     stays as dark (Frame.svelte takes over from this: keep them alike). */
  .folding {
    cursor: default;
  }
  .sel.held {
    outline-offset: 0;
    transition:
      outline 0.25s,
      outline-offset 0.25s,
      box-shadow 0.25s;
  }
  .folding .sel.held {
    pointer-events: none;
    outline: 2px solid var(--azure);
    outline-offset: 2px;
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0),
      0 0 0 100000px rgba(0, 0, 0, 0.4);
  }
  .dims,
  .grip::after,
  .pointer {
    transition:
      opacity 0.15s,
      transform 0.15s;
  }
  .folding .dims,
  .folding .grip::after,
  .folding .pointer {
    opacity: 0;
  }
  /* Kept after the drag: drag it to move it, its edges and corners to resize it. */
  .sel.held {
    cursor: move;
  }
  .dims {
    position: absolute;
    left: 0;
    top: -30px;
    padding: 3px 8px;
    border-radius: 7px;
    font:
      600 11px/16px -apple-system,
      BlinkMacSystemFont,
      system-ui,
      sans-serif;
    font-variant-numeric: tabular-nums;
    color: #fff;
    background: rgba(20, 20, 22, 0.85);
    white-space: nowrap;
    pointer-events: none;
  }
  .dims.in {
    left: 10px;
    top: 10px;
  }
  .tiny .dims.in {
    left: calc(100% + 12px);
    top: 0;
  }
  /* By the screen's right side: runs to the left instead. */
  .dims.right {
    left: auto;
    right: 0;
  }
  .tiny .dims.in.right {
    left: auto;
    right: calc(100% + 12px);
  }
  /* The whole edge can be pulled; the dot in its middle only shows that. */
  .grip {
    position: absolute;
  }
  .n,
  .s {
    left: 0;
    right: 0;
    height: 14px;
    cursor: ns-resize;
  }
  .e,
  .w {
    top: 0;
    bottom: 0;
    width: 14px;
    cursor: ew-resize;
  }
  .n {
    top: -9px;
  }
  .s {
    bottom: -9px;
  }
  .w {
    left: -9px;
  }
  .e {
    right: -9px;
  }
  .nw,
  .ne,
  .sw,
  .se {
    width: 22px;
    height: 22px;
  }
  .nw,
  .se {
    cursor: nwse-resize;
  }
  .ne,
  .sw {
    cursor: nesw-resize;
  }
  .nw,
  .ne {
    top: -11px;
  }
  .sw,
  .se {
    bottom: -11px;
  }
  .nw,
  .sw {
    left: -11px;
  }
  .ne,
  .se {
    right: -11px;
  }
  .grip::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 50%;
    width: 10px;
    height: 10px;
    box-sizing: border-box;
    transform: translate(-50%, -50%);
    border: 2px solid var(--azure);
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  }
  .n::after {
    top: 9px;
  }
  .s::after {
    top: 5px;
  }
  .w::after {
    left: 9px;
  }
  .e::after {
    left: 5px;
  }
  .grip:hover::after {
    transform: translate(-50%, -50%) scale(1.3);
  }
  /* Too small for a dot on every side: the corners are enough. */
  .tiny .n::after,
  .tiny .s::after,
  .tiny .e::after,
  .tiny .w::after {
    display: none;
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
  .readout {
    font:
      500 12px/1.2 -apple-system,
      BlinkMacSystemFont,
      system-ui,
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
      system-ui,
      sans-serif;
    font-variant-numeric: tabular-nums;
    color: #fff;
    background: rgba(20, 20, 22, 0.85);
    border-radius: 8px;
    white-space: nowrap;
  }
  .sel.text {
    outline-color: var(--azure);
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
      system-ui,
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
