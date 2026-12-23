<script lang="ts">
  // After-capture card (PRD IC-7, §9.1): the capture is already on the clipboard.
  // Fades after 5 s; hovering pauses the countdown, and leaving carries it on.
  import { invoke } from "@tauri-apps/api/core";
  import Glyph from "./Glyph.svelte";
  import { onMount } from "svelte";
  import { dragOut } from "./dragOut";
  import { onEvent } from "./events";
  import { pngUrl } from "./blobUrl";
  import CloseX from "./CloseX.svelte";

  type Done = { width: number; height: number; app: string; kind: string; text: string | null; lines: number; problem: string | null };

  const LIFETIME = 5000;
  /** How long "Saved" shows before the card goes. */
  const SAVED_FOR = 2500;

  let info = $state<Done | null>(null);
  let thumb = $state<string | null>(null);
  let hovering = $state(false);
  /** The picture is being dragged out: the card stays until that's over. */
  let dragging = $state(false);
  /** What went wrong dragging the picture out, or with one of the buttons; shown in the hint. */
  let dragProblem = $state<string | null>(null);
  /** An action is under way, such as the Save dialog: the card waits for it. */
  let busy = $state(false);
  /** The name of the file just saved, shown for a moment. */
  let savedAs = $state<string | null>(null);
  let run = 0; // which capture the card is showing
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What's left of the countdown, and when it last started running: hovering pauses it, and
      leaving carries on from there rather than starting again (the bar pauses with it). */
  let left = LIFETIME;
  let since = 0;

  /** The countdown bar: a new object restarts it, so it always matches the time left. */
  let bar = $state.raw({ ms: LIFETIME });

  /** Starts the countdown over. */
  function restart(ms = LIFETIME) {
    left = ms;
    bar = { ms };
    arm();
  }

  function arm() {
    clearTimeout(timer);
    timer = undefined;
    // A problem stays until it's dismissed.
    if (hovering || dragging || busy || (info?.problem && !savedAs)) return;
    since = Date.now();
    timer = setTimeout(() => act("dismiss"), left);
  }

  /** The pointer came onto the card or left it: hovering holds the countdown. Told both by the
   *  page's own mouse events and by the app (`card:hover`), which sees the pointer even while
   *  another app is active and the page gets no mouse events at all. */
  function setHover(on: boolean) {
    if (on === hovering) return;
    hovering = on;
    if (on) pause();
    else arm();
  }

  function pause() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    left = Math.max(0, left - (Date.now() - since));
  }

  async function show(d: Done) {
    info = d;
    dragProblem = null;
    // The card is reused, and a hidden window gets no mouseleave: after a click on one of its
    // buttons it still thought the pointer was over it, so the next card never faded.
    hovering = false;
    dragging = false;
    busy = false;
    savedAs = null;
    // Not the last capture's picture while this one's loads.
    if (thumb) URL.revokeObjectURL(thumb);
    thumb = null;
    const mine = ++run;
    restart(); // also stops the last capture's countdown, which would close this one early
    if (d.kind === "text" || d.kind === "error") return; // Grab Text shows the text, not a thumbnail
    try {
      const buf = await invoke<ArrayBuffer>("last_thumbnail");
      if (run !== mine) return; // a newer capture took over meanwhile
      if (thumb) URL.revokeObjectURL(thumb);
      thumb = pngUrl(buf);
    } catch (e) {
      console.error("thumbnail failed", e);
    }
  }

  /** Drag the picture into another app or a folder. Once it's taken, the card is done. */
  function onDrag(e: PointerEvent) {
    if (e.button !== 0) return;
    const of = info;
    pause();
    dragging = true;
    dragProblem = null;
    dragOut(e, {
      prepare: async () => [await invoke<string>("card_drag")],
      failed: (p) => (dragProblem = `Couldn't drag it out: ${p}`),
      ended: (taken) => {
        dragging = false;
        // A newer capture may have taken over the card meanwhile.
        if (taken && info === of) return void act("dismiss");
        // The web view doesn't see the mouse during a drag, so where it was is out of date.
        hovering = false;
        arm();
      },
    });
  }

  const DID = { edit: "open the editor", save: "save it", pin: "pin it", copy_image: "copy the image", dismiss: "close the card" };

  async function act(action: keyof typeof DID) {
    if (busy && action !== "dismiss") return;
    pause();
    dragProblem = null;
    savedAs = null;
    const mine = run;
    busy = true;
    try {
      const saved = await invoke<string | null>("card_action", { action });
      if (run !== mine) return; // a newer capture took over the card meanwhile
      busy = false;
      if (action !== "save") return;
      // Saved: say so before going. Cancelled: it's still here to edit, save or pin.
      if (saved) savedAs = saved.split(/[\\/]/).pop() ?? saved;
      restart(saved ? SAVED_FOR : LIFETIME);
    } catch (e) {
      console.error("card action failed", action, e);
      if (run !== mine) return;
      // The card is still up: say so, and let the countdown carry on.
      busy = false;
      dragProblem = `Couldn't ${DID[action]}: ${e}`;
      restart();
    }
  }

  onMount(() => {
    const un = onEvent<Done>("card:show", show);
    const unHover = onEvent<boolean>("card:hover", setHover);
    return () => {
      un();
      unHover();
      clearTimeout(timer);
    };
  });
</script>

<div
  class="card"
  role="status"
  aria-label={info?.problem ? "Capture problem" : info?.kind === "text" ? "Text copied" : "Capture copied"}
  onmouseenter={() => setHover(true)}
  onmouseleave={() => setHover(false)}
>
  <div class="top">
    {#if info?.kind === "error"}
      <!-- No picture: nothing was captured. -->
    {:else if info?.kind === "text"}
      <div class="thumb snippet">{info.text || "—"}</div>
    {:else}
    <!-- svelte-ignore a11y_no_static_element_interactions: a mouse gesture; Save does the same by button -->
      <div class={["thumb", "grab", { dragging }]} title="Drag into another app or a folder" onpointerdown={onDrag}>
        {#if thumb}<img src={thumb} alt="Capture preview" draggable="false" />{/if}
      </div>
    {/if}
    <div class="text">
      <span class="title">
        {#if info?.problem && !savedAs}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FF9F0A" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3zM12 10v4M12 17v.01" /></svg>
        {:else if savedAs || info?.kind === "text" || info?.kind === "error"}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#30D158" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        {:else}
          <span class="mark"><Glyph size={15} /></span>
        {/if}
        {savedAs ? "Saved" : info?.kind === "error" ? "Capture failed" : info?.problem ? "Grabbed, with a problem" : info?.kind === "text" ? (info.text ? "Text copied" : "No text found") : "Grabbed"}
      </span>
      {#if savedAs}
        <span class="meta file" title={savedAs}>{savedAs}</span>
      {:else if info?.problem}
        <span class="problem">{dragProblem ?? info.problem}</span>
      {:else if info?.kind === "text" && dragProblem}
        <span class="problem">{dragProblem}</span>
      {:else if info?.kind === "text"}
        <span class="meta">{info.lines} {info.lines === 1 ? "line" : "lines"}{info.app ? ` · ${info.app}` : ""}</span>
      {:else if info}
        <span class="meta">{info.width} × {info.height} px{info.app ? ` · ${info.app}` : ""}</span>
        <span class={["hint", { problem: dragProblem }]}>{dragProblem ?? "Drag picture to any app"}</span>
      {/if}
    </div>
    <button class="close" aria-label="Dismiss" onclick={() => act("dismiss")}>
      <CloseX />
    </button>
  </div>
  {#if info?.kind === "error"}
  <div class="actions"><button onclick={() => act("dismiss")}>OK</button></div>
  {:else if info?.kind === "text"}
  <div class="actions">
    <button disabled={busy} onclick={() => act("copy_image")}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 6" /></svg>Copy image instead
    </button>
  </div>
  {:else}
  <div class="actions">
    <button class="primary" disabled={busy} onclick={() => act("edit")}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z" /></svg>Edit
    </button>
    <button disabled={busy} onclick={() => act("save")}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Save
    </button>
    <button disabled={busy} onclick={() => act("pin")}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" /></svg>Pin
    </button>
  </div>
  {/if}
  {#key bar}
    <div class="bar" hidden={!!info?.problem && !savedAs} aria-hidden="true"><div class={["fill", { paused: hovering || dragging || busy }]} style:animation-duration="{bar.ms}ms"></div></div>
  {/key}
</div>

<style>
  :global(html[data-view="card"]),
  :global(html[data-view="card"] body) {
    margin: 0;
    background: transparent;
    overflow: hidden;
  }
  .card {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    padding: 10px;
    border-radius: 16px;
    /* The window behind is macOS's own blur (the popover material, in lib.rs, which follows
       light and dark), so what's on screen behind the card shows through, frosted. */
    background: light-dark(rgba(248, 248, 250, 0.72), rgba(40, 40, 42, 0.45));
    /* A crisp edge on a light screen: a faint dark outline with a rim of white light inside
       it, like the edge of a pane of glass. */
    border: 0.5px solid light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: inset 0 0 0 1px light-dark(rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.04));
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 13px/1.3 -apple-system, BlinkMacSystemFont, sans-serif;
    display: flex;
    flex-direction: column;
    gap: 10px;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .top {
    display: flex;
    gap: 10px;
    align-items: flex-start;
  }
  .thumb {
    width: 112px;
    height: 66px;
    flex-shrink: 0;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.04), rgba(255, 255, 255, 0.06));
    box-shadow: 0 0 0 1px light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12));
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .snippet {
    display: block;
    box-sizing: border-box;
    padding: 5px 7px;
    font-size: 9.5px;
    line-height: 1.25;
    color: light-dark(#3a3a3c, #d1d1d6);
    white-space: pre-wrap;
    tab-size: 2;
    word-break: break-word;
    text-align: left;
  }
  .thumb img {
    max-width: 100%;
    max-height: 100%;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-top: 2px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
  }
  /* GrabThat's mark in tangerine: this is the grab. */
  .mark {
    display: flex;
    color: var(--tangerine);
  }
  :global(html[data-solid]) .card {
    background: light-dark(rgb(246, 246, 248), rgb(40, 40, 42));
  }
  .meta {
    color: var(--text-4);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .grab {
    cursor: grab;
    transition: opacity 0.15s;
  }
  .grab:hover {
    box-shadow: 0 0 0 1.5px var(--azure);
  }
  .grab.dragging {
    cursor: grabbing;
    opacity: 0.55;
  }
  .hint {
    color: var(--text-4);
    font-size: 11.5px;
  }
  .meta.file {
    white-space: normal;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .problem {
    color: light-dark(#a35400, #ffd8a0);
    font-size: 11.5px;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  button {
    font: inherit;
    color: inherit;
    border: 0;
    cursor: default;
  }
  .close {
    width: 24px;
    height: 24px;
    border-radius: 12px;
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.08));
    color: var(--text-4);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .actions {
    display: flex;
    gap: 6px;
  }
  .actions button {
    flex: 1;
    height: 32px;
    border-radius: 999px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .actions button:hover {
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.16));
  }
  .actions .primary {
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .actions .primary:hover {
    background: var(--soft-hover);
  }
  .bar {
    height: 3px;
    border-radius: 2px;
    background: light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.1));
    overflow: hidden;
  }
  .fill {
    height: 3px;
    background: light-dark(rgba(0, 0, 0, 0.35), rgba(255, 255, 255, 0.45));
    transform-origin: left;
    animation: countdown linear forwards;
  }
  .fill.paused {
    animation-play-state: paused;
  }
  @keyframes countdown {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill {
      animation: none;
    }
  }
</style>
