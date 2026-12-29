<script lang="ts">
  // Annotation editor (PRD ED-1…ED-19), laid out like Snagit: labelled tools along the top,
  // Quick Styles and properties on the right, recent captures along the bottom.
  // Konva draws (./editor/scene.svelte.ts, ./editor/render.ts); the document (./editor/doc.ts)
  // is the source of truth, and every change to it goes through the session
  // (./editor/session.svelte.ts), so it's a snapshot for undo/redo and can be saved as a
  // `.grabthat` project. This file puts the parts together and lays out the window.
  import { DRAG_OVER } from "./dragOut";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, setContext, tick, untrack } from "svelte";
  import { watchShortcuts } from "$lib/shortcuts.svelte";
  import { keys, os } from "./platform";
  import { ws } from "./viewState.svelte";
  import BarButton from "./BarButton.svelte";
  import BarStart from "./BarStart.svelte";
  import Glyph from "./Glyph.svelte";
  import SortToggle from "./SortToggle.svelte";
  import TitleStrip from "./TitleStrip.svelte";
  import WindowButtons from "./WindowButtons.svelte";
  import { createEditor } from "./editor/ed.svelte";
  import { onKey, onKeyUp } from "./editor/keymap";
  import { CORNERS_HINT, DROP_HINT, GAP_HINT, HINTS, PAN_HINT, stackHint } from "./editor/tools";
  import OutputMenu from "./editor/OutputMenu.svelte";
  import RecentTray from "./editor/RecentTray.svelte";
  import TagButton from "./editor/TagButton.svelte";
  import SidePanel from "./editor/SidePanel.svelte";
  import { editorTips } from "./tips";
  import TallMap from "./editor/TallMap.svelte";
  import ColorMixer from "./editor/ColorMixer.svelte";
  import Dropper from "./editor/Dropper.svelte";
  import CanvasEdge from "./editor/CanvasEdge.svelte";
  import { levels } from "./editor/stack";
  import StackEntrance from "./editor/StackEntrance.svelte";
  import StackHowTo from "./editor/StackHowTo.svelte";
  import TextOverlay from "./editor/TextOverlay.svelte";
  import ZoomMenu from "./editor/ZoomMenu.svelte";
  import Toolbar from "./editor/Toolbar.svelte";

  const ed = createEditor();
  const { st, s, view, scene, io, recent } = ed;
  setContext("colors", ed.colors);
  io.watch();
  recent.watch();

  /** The tool tips under the picture, until they're closed. Settings brings them back. */
  let showHints = $state(editorTips.saved());
  onMount(() => editorTips.watch((on) => (showHints = on)));
  $effect(() => {
    const on = showHints;
    untrack(() => view.showTips(on));
  });
  function hideHints() {
    editorTips.set(false);
    showHints = false;
    st.flash("Tips hidden. Settings can bring them back", 4000);
  }

  /** Zoomed in past the edges, and whether Space-dragging has been used since. */
  const past = $derived(st.viewTick >= 0 && view.isPast());
  let panned = $state(false);
  $effect(() => {
    if (!past) panned = false;
  });
  const hint = $derived(ed.colors.dropping ? DROP_HINT : past && !panned ? PAN_HINT : st.tool !== "shape" && st.corners ? CORNERS_HINT : ed.stack.drawing ? (ed.stack.gap ? GAP_HINT : stackHint(levels(st.doc.anns))) : HINTS[st.tool]);

  $effect(() => {
    ws.hasElement = !!st.selected;
  });
  // The words are read again for each capture, however it came to be open.
  $effect(() => {
    if ((st.tool === "words" || st.follows) && st.info) untrack(() => ed.words.read());
  });
  $effect(() => scene.rest(ws.view === "library" || !st.info));

  // Someone who found Stack before it was a tool sees its button come in, once there's a window to see.
  let seen = $state(!document.hidden);
  $effect(() => {
    if (!ed.own.waiting || !seen || ws.view !== "editor") return;
    const soon = setTimeout(() => ed.stack.welcome(), 900);
    return () => clearTimeout(soon);
  });

  // ---- Top bar -------------------------------------------------------------------------------------
  // Fits the top bar to the window, a step at a time: narrower tools (density 1), icon-only
  // buttons at the sides (2), icon-only tools (3), then tools from the end of the bar wait under
  // More, down to KEEP of them. In a very small window Undo and Redo go under More and Share
  // under Copy (4), then the last tools go, then Copy's name (5). Capture, the tool in use,
  // More and Copy are always there.

  const KEEP = 3;
  const undoing = $derived([
    { label: "Undo", d: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3", act: () => s.undo(), tip: "Undo  ⌘Z", off: !s.canUndo },
    { label: "Redo", d: "M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3", act: () => s.redo(), tip: "Redo  ⇧⌘Z", off: !s.canRedo },
  ]);

  let density = $state(0);
  /** The bar's buttons drop their names (the tools keep theirs). */
  const iconsOnly = $derived(density > 1);
  $effect(() => {
    ws.iconsOnly = iconsOnly;
  });
  /** A file is being held over the empty editor. */
  let dropping = $state(false);
  let toolLimit = $state(Infinity);
  let wantedTools = 0;
  let fitting = false;
  let refit = false;
  async function fitBar() {
    const bar = view.bar;
    if (!bar) return;
    if (fitting) {
      refit = true;
      return;
    }
    fitting = true;
    try {
      do {
        refit = false;
        density = 0;
        toolLimit = Infinity;
        await tick();
        // scrollWidth over-reports here (WebKit counts the max-content minimums), so compare
        // the last group's right edge with the bar's inner edge instead.
        const overflows = () => {
          const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
          return (bar.lastElementChild as HTMLElement).getBoundingClientRect().right > end + 0.5;
        };
        let n = wantedTools;
        const tighten = async (upTo: number) => {
          while (overflows() && density < upTo) {
            density++;
            await tick();
          }
        };
        const spill = async (downTo: number) => {
          while (overflows() && n > downTo) {
            toolLimit = --n;
            await tick();
          }
        };
        await tighten(3);
        await spill(KEEP);
        await tighten(4);
        await spill(0);
        await tighten(5);
      } while (refit);
    } finally {
      fitting = false;
    }
  }

  // ---- Setup ---------------------------------------------------------------------------------------

  onMount(() => view.watchWidth());
  onMount(() => {
    const host = view.host!;
    scene.mount(host);
    const stage = scene.stage;
    stage.on("mousedown", ed.ptr.onDown);
    stage.on("mousedown", ed.ptr.outside);
    stage.on("mousemove", ed.ptr.onMove);
    stage.on("mousemove", ed.cursor.moved);
    stage.on("mouseup", ed.ptr.onUp);
    stage.on("mouseup", ed.cursor.update);
    stage.on("contextmenu", ed.ptr.onContext);
    stage.on("mouseleave", () => {
      ed.ptr.ghost(null);
      ed.cutTool.rest();
      if (!ed.ptr.drawing) ed.scene.guides([]);
    });
    stage.on("mouseleave", ed.cursor.left);
    const unCursor = ed.cursor.watch();
    stage.on("dblclick", () => {
      // Two quick clicks in different places are two corners, not a double-click.
      const [x1, y1, x2, y2] = st.polyPts?.slice(-4) ?? [];
      if (y2 !== undefined && Math.hypot(x2 - x1, y2 - y1) < 10 / st.zoom) ed.ptr.finishPoly();
    });
    stage.on("dragmove", (e) => {
      if (e.target !== stage) return;
      panned = true;
      view.noteAt();
      st.viewTick++;
    });
    // Scrolling up and down (and pinching) zooms about the middle of the window; scrolling
    // sideways, or ⇧-scrolling with a mouse wheel, pans left and right when zoomed in, and
    // ⌥-scrolling pans up and down. A pinch arrives as a wheel with ctrlKey and much bigger
    // steps per event than a wheel's lines.
    stage.on("wheel", (e) => {
      e.evt.preventDefault();
      const lines = e.evt.deltaMode === 1 ? 16 : 1;
      const dx = e.evt.deltaX * lines;
      const dy = e.evt.deltaY * lines;
      if (e.evt.ctrlKey) return view.zoomBy(Math.exp(-dy * 0.01));
      if (e.evt.shiftKey) return view.panBy(dx || dy, 0);
      if (e.evt.altKey) return view.panBy(dx, dy);
      if (Math.abs(dx) > Math.abs(dy)) return view.panBy(dx, 0);
      view.zoomBy(Math.exp(-dy * 0.003));
    });
    // Space-drag panning (only possible when zoomed in) stays within the picture.
    stage.dragBoundFunc((p) => view.bound(p));

    st.stageH = host.clientHeight - view.viewTop(); // before the first capture loads, so it opens the right way
    const ro = new ResizeObserver(() => {
      scene.resize(host.clientWidth, host.clientHeight);
      st.stageH = view.viewH();
      view.fit();
    });
    ro.observe(host);
    // With nothing open, a file dropped on the window opens.
    const unDrop = getCurrentWebview().onDragDropEvent((e) => {
      const t = e.payload.type;
      if (ws.view !== "editor" || st.info || t === "leave") dropping = false;
      else if (t !== "drop") dropping = true;
      else {
        dropping = false;
        // Dragged from our own tray: not a new image.
        const file = e.payload.paths.find((p) => !p.includes("/GrabThat-drag/"));
        if (file) io.openFile(file);
      }
    });
    // The top bar compacts in steps until everything fits (owner: nothing may be cut off).
    const barRo = new ResizeObserver(() => fitBar());
    barRo.observe(view.bar!);
    // The first observation can come before styles and fonts settle; check again once they have.
    // (A timer, not requestAnimationFrame, which WebKit pauses in hidden windows.)
    document.fonts.ready.then(() => setTimeout(fitBar, 0));

    const unLoad = listen("editor:load", () => io.queueLoad());
    // Closing the window: save before it goes, or stay open if the user would rather.
    const unClose = getCurrentWindow().onCloseRequested(async (e) => {
      if (!(await io.readyToClose())) e.preventDefault();
    });
    // Quitting with unsaved work: the app waits for this.
    const unQuit = listen("editor:quit", async () => {
      if (await io.readyToClose()) await invoke("quit_ready");
    });
    watchShortcuts();
    const unCapture = listen("capture:done", () => setTimeout(recent.refresh, 50));
    let libTimer: ReturnType<typeof setTimeout> | undefined;
    const unLibrary = listen("library:changed", () => {
      clearTimeout(libTimer);
      libTimer = setTimeout(recent.refresh, 400);
    });
    const up = () => (st.pointerHeld = false);
    const down = () => (st.pointerHeld = true);
    const key = (e: KeyboardEvent) => onKey(ed, e);
    const keyUp = (e: KeyboardEvent) => onKeyUp(ed, e);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("pointerup", up);
    window.addEventListener(DRAG_OVER, up);
    io.queueLoad();

    return () => {
      ro.disconnect();
      barRo.disconnect();
      unCursor();
      unDrop.then((f) => f());
      unLoad.then((f) => f());
      unClose.then((f) => f());
      unQuit.then((f) => f());
      unCapture.then((f) => f());
      unLibrary.then((f) => f());
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("pointerup", up);
      window.removeEventListener(DRAG_OVER, up);
      window.removeEventListener("pointerdown", down, true);
      stage.destroy();
    };
  });

  const count = $derived(s.doc.anns.length);
  const info = $derived(st.info);

  const shows = (which: "tool" | "image") => st.panelTab === which;
  /** Shows the image's settings or the tool's in the side panel, or in the small menu it shrinks to. */
  const showSettings = (which: "tool" | "image") => (st.panelTab = which);
</script>

{#snippet settings(which: "tool" | "image", label: string, tip: string, d: string)}
  <button class={["flat", { on: shows(which) }]} aria-pressed={shows(which)} aria-label={label} title={tip} onclick={() => showSettings(which)}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
    <span class="word">{label}</span>
  </button>
{/snippet}

<svelte:document onvisibilitychange={() => (seen = !document.hidden)} />

<div class={["editor", { behind: ws.view === "library" }]}>
  <TitleStrip sub={info ? (info.project?.split("/").pop() ?? (info.app || "Capture")) + (info.taken ? `, ${info.taken}` : "") : ""} />
  <header data-tauri-drag-region bind:this={view.bar} class={os}>
    <BarStart here="editor" bare={iconsOnly} />

    <Toolbar
      tools={ed.stack.tools}
      fresh={ed.stack.entrance ? "stack" : null}
      landed={ed.stack.landed}
      tool={st.tool}
      pick={ed.pickTool}
      limit={toolLimit}
      tight={density > 0}
      bare={density > 2}
      extra={density > 3 ? undoing : []}
      onlayout={(n) => {
        wantedTools = n;
        untrack(fitBar);
      }}
    />

    <div class="right" data-tauri-drag-region>
      {#if density < 4}
        {#each undoing as b (b.label)}<BarButton bare={iconsOnly} {...b} />{/each}
      {/if}
      <OutputMenu {ed} tucked={density > 3} bare={density > 4} />
      <WindowButtons />
    </div>
  </header>

  <div class="body" style:--side="{view.sideW(st.panelOpen && !view.narrow)}px">
    <div class="canvas" style:bottom="-{st.footH}px">
      <CanvasEdge {ed} />
      <!-- A layer of its own only while there's a picture to see: 20 MB either way (CanvasEdge.svelte). -->
      <div class="stage" id="stage" style:will-change={info && ws.view !== "library" ? "transform" : null} bind:this={view.host}></div>
      {#if !info}
        <div class="nothing" style:bottom="{st.footH}px">
          <div class={["start", { dropping }]}>
            <span class="spot"><Glyph size={72} /></span>
            <h2>Nothing open yet</h2>
            <p>Grab something from your screen, or open, paste or drop an image. GrabThat projects open with their edits.</p>
            <div>
              <button class="copy" onclick={() => io.openFile()} title={keys("Open  ⌘O")}>Open…</button>
              <button class="plain" onclick={ed.areaTool.paste} title={keys("Paste  ⌘V")}>Paste</button>
              <button class="plain" onclick={() => (ws.view = "library")}>Library</button>
            </div>
          </div>
        </div>
      {/if}

      <TextOverlay {ed} />
      {#if ed.colors.dropping}<Dropper {ed} />{/if}

      {#if info && hint && showHints}
        <div class="hint" style:bottom="{st.footH + 12}px">
          <span>{keys(hint)}</span>
          <button class="hint-x" onclick={hideHints} title="Hide these tips" aria-label="Hide these tips">
            <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
          </button>
        </div>
      {/if}
      {#if st.toast}<div class="toast" role="status">{st.toast}{#if st.toastUndo}<button onclick={st.takeBack} title={keys("Undo  ⌘Z")}>Undo</button>{/if}</div>{/if}
    </div>

    {#if st.tall}<TallMap {ed} />{/if}

    <SidePanel {ed} />
    {#if ed.stack.entrance}<StackEntrance {...ed.stack.entrance} onland={ed.stack.land} onend={ed.stack.end} />{/if}
    {#if ed.stack.teaching}<StackHowTo found={ed.stack.teaching === "found"} onclose={ed.stack.done} onstart={ed.stack.start} />{/if}
    {#if ed.colors.mixing && ed.colors.target}<ColorMixer {ed} />{/if}
  </div>

  <footer bind:offsetHeight={st.footH}>
    <div class="status">
      <div class="part">
        <button class="flat" onclick={recent.toggle} aria-expanded={recent.shown} aria-label={recent.shown ? "Hide recent" : "Show recent"}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
          <span class="word">{recent.shown ? "Hide recent" : "Show recent"}</span>
        </button>
        {#if recent.shown}<SortToggle bind:value={recent.sort} key="grabthat.recentSort" compact />{/if}
        <!-- Ids from 2^40 up are captures that aren't in the library (pasted, opened projects). -->
        {#if info && info.id < 2 ** 40}<TagButton id={info.id} />{/if}
      </div>
      <div class="part">
        <span class="meta">{count} {count === 1 ? "annotation" : "annotations"}</span>
        <div class="zoom">
          <button aria-label="Zoom out" onclick={() => view.zoomBy(0.8)}>−</button>
          <ZoomMenu {ed} />
          <button aria-label="Zoom in" onclick={() => view.zoomBy(1.25)}>+</button>
        </div>
        <button class="flat" onclick={() => showSettings("image")} title="Image size and canvas">{st.outW} × {st.outH} px</button>
      </div>
      <div class="part end">
        {#if info}
          <button class={["flat", { on: st.tool === "words" }]} aria-pressed={st.tool === "words"} aria-label="Grab Text" title="Select and copy the words in the picture" onclick={ed.words.toggle}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9h8M12 9v7" /></svg>
            <span class="word">Grab Text</span>
          </button>
          <span class="rule"></span>
        {/if}
        <!-- What the side panel shows. -->
        <div class="shows" role="group" aria-label="Side panel">
          {@render settings("image", "Image", "Image effects and size", "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6")}
          {@render settings("tool", "Tool", "Settings for the tool or what's selected", "M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M8 14.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5")}
        </div>
      </div>
    </div>
    {#if recent.shown}<RecentTray {ed} />{/if}
  </footer>
</div>

<style>
  :global(html[data-view="editor"]),
  :global(html[data-view="editor"] body) {
    margin: 0;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
  }
  .editor {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
    user-select: none;
    -webkit-user-select: none;
    /* One background from the title strip down to the recent bar, so the panels float on it. */
    background: var(--backdrop);
  }
  /* The Library covers it: not drawn, which takes over 100 MB, but still laid out, so its size
     and zoom are as they were when it's back. */
  .behind {
    visibility: hidden;
  }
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

  .nothing {
    position: absolute;
    inset: 56px var(--side) 0 0; /* clear of the top bar, side panel and recent bar over the canvas */
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--text-4);
  }
  .start {
    width: 520px;
    max-width: 86%;
    box-sizing: border-box;
    padding: 38px 32px;
    border: 1.5px dashed light-dark(rgba(0, 0, 0, 0.168), rgba(255, 255, 255, 0.24));
    border-radius: 14px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }
  .start.dropping {
    border-color: var(--azure);
    background: rgba(30, 140, 255, 0.1);
  }
  /* The dashed spot waiting for a capture: gray, azure while something is dragged over. */
  .start .spot {
    display: flex;
    color: light-dark(#aeaeb2, #636366);
  }
  .start.dropping .spot {
    color: var(--azure);
  }
  .start h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    letter-spacing: 0;
    text-transform: none;
    color: light-dark(#1d1d1f, #f2f2f7);
  }
  .start p {
    margin: 0;
    max-width: 380px;
    line-height: 1.5;
  }
  .start div {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .copy {
    height: 34px;
    padding: 0 13px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 7px;
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .copy:hover {
    background: var(--soft-hover);
  }
  .plain {
    height: 34px;
    padding: 0 14px;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    color: var(--text-2);
    font-weight: 500;
  }
  .plain:hover {
    background: light-dark(rgba(0, 0, 0, 0.112), rgba(255, 255, 255, 0.16));
  }

  /* ---- Top bar: a rounded panel under the title strip, every button alike ---- */
  header {
    position: relative;
    z-index: 3; /* over the canvas, which runs on beneath it */
    height: 56px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 20px; /* the Mac's usual 20 px window margin */
    box-shadow: 0 4px 14px light-dark(rgba(0, 0, 0, 0.06), rgba(0, 0, 0, 0.3));
  }
  /* Frosted glass over the canvas. The blur sits on a layer behind the bar's contents, not on
     the bar itself: backdrop-filter on the bar would make it the frame for its fixed-position
     menus and dropdowns, and they'd open in the wrong place. (The side panel does the same.) */
  header::before,
  footer::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    /* Light glass is near-white, so a dark picture under it reads as a soft color wash, not
       gray; the blur is heavy enough that nothing behind is half-legible. */
    background: var(--glass);
    backdrop-filter: var(--glass-blur);
    -webkit-backdrop-filter: var(--glass-blur);
    pointer-events: none;
  }
  /* Transparency off (Settings): solid, no blur. */
  :global(html[data-solid]) header::before,
  :global(html[data-solid]) footer::before {
    background: var(--glass-solid);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .right {
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 1px;
    flex: 1 1 0;
    min-width: max-content;
    justify-content: flex-end;
  }

  /* ---- Canvas ---- */
  /* The canvas fills the body and runs up under the top bar (56 px);
     the map and panel sit over it on the right. */
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    justify-content: flex-end;
    padding-right: 20px; /* beside the side panel; the canvas goes on under it */
  }
  .canvas {
    flex: 1;
    min-width: 0;
    position: absolute; /* no background: the editor's shows through */
    inset: -56px 0 0 0; /* up under the top bar */
    /* The picture fades in just under the title strip instead of stopping in a hard line. */
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 22px);
    mask-image: linear-gradient(to bottom, transparent, #000 22px);
  }
  .stage {
    position: absolute;
    inset: 0;
  }
  .stage :global(.konvajs-content) {
    cursor: var(--cursor, default) !important; /* editor/cursor.ts; Konva sets its own on handles */
  }
  .hint {
    position: absolute;
    left: calc((100% - var(--side)) / 2); /* the middle of the part the side panel leaves */
    bottom: 12px;
    transform: translateX(-50%);
    padding: 6px 12px;
    border-radius: 999px;
    background: light-dark(rgba(250, 250, 252, 0.92), rgba(28, 28, 30, 0.92));
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    color: var(--text);
    font-size: 11.5px;
    width: max-content;
    max-width: calc(100% - var(--side) - 24px);
    box-sizing: border-box;
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .hint-x {
    flex: none;
    pointer-events: auto;
    width: 18px;
    height: 18px;
    margin-right: -6px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--text);
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.1));
  }
  .hint-x:hover {
    background: var(--soft);
  }
  .toast {
    position: absolute;
    top: 70px; /* under the top bar, which covers the canvas's first 56 px */
    left: calc((100% - var(--side)) / 2);
    transform: translateX(-50%);
    padding: 7px 14px;
    border-radius: 999px;
    background: light-dark(rgba(250, 250, 252, 0.94), rgba(44, 44, 46, 0.94));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    font-weight: 600;
  }
  .toast button {
    margin-left: 10px;
    padding: 2px 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    font: inherit;
    color: light-dark(var(--azure-deep), #6db5ff);
  }
  .toast button:hover {
    background: light-dark(rgba(30, 140, 255, 0.14), rgba(30, 140, 255, 0.28));
  }

  /* ---- Bottom: status and recent captures ---- */
  /* Frosted glass like the top bar, over the canvas that runs on beneath it. */
  footer {
    position: relative;
    z-index: 3;
    flex-shrink: 0;
    box-shadow: 0 -4px 14px light-dark(rgba(0, 0, 0, 0.06), rgba(0, 0, 0, 0.3));
  }
  .status {
    height: 36px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 0 12px;
    color: var(--text-4);
    font-size: 12px;
  }
  /* Three groups: the middle one sits in the middle of the window while there's room. */
  .part {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .part.end {
    justify-content: flex-end;
    gap: 4px;
  }
  .shows {
    display: flex;
    gap: 4px;
  }
  .rule {
    width: 1px;
    height: 16px;
    margin: 0 6px;
    background: light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.18));
  }
  .part .flat.on {
    background: var(--soft);
    color: var(--text);
  }
  .meta {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .flat {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .flat:hover {
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .zoom {
    display: flex;
    align-items: center;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    border-radius: 999px;
    padding: 2px;
  }
  .zoom > button {
    min-width: 26px;
    height: 24px;
    border-radius: 999px;
    color: light-dark(#1d1d1f, #f2f2f7);
    font-size: 14px;
  }
  .part > .flat {
    white-space: nowrap;
    flex: none;
  }
  /* A small window keeps the zoom, the size and the tags; the rest waits for more room. */
  @media (max-width: 940px) {
    .status,
    .part {
      gap: 6px;
    }
    .part .meta,
    .part:not(.end) .word {
      display: none;
    }
  }
  @media (max-width: 760px) {
    .part .word {
      display: none;
    }
  }
  @media (max-width: 860px) {
    .part :global(.sort) {
      display: none;
    }
  }
</style>
