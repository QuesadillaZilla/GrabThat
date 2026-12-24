<script lang="ts">
  // The capture screen's bar (PRD IC-15): the capture button, with the pointer, delay and exact
  // size on its left and every kind of capture on its right, in the menu panel's round buttons.
  // Orange only ever means "capture"; what's chosen or on is blue. A label above says what's
  // chosen and what to do, and names a button under the mouse. Size (PRD IC-12) and delay (IC-9)
  // open a pill of choices in its place. The bar slides away during a drag, so it's never in the
  // way of what's being captured. After one, `at` puts the capture button and settings on the
  // selection, to take it once it's right. When a menu already said what to capture, only the label shows.
  // Keys: Overlay.svelte.
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { MODES, type Mode } from "./captureModes";
  import { MAX_DELAY, SIZES, fits, whole, type Size } from "./selection";

  type Menu = "size" | "delay" | null;
  let {
    bare,
    mode,
    choose,
    capture,
    how,
    at,
    restart,
    now,
    ready,
    away,
    sizable,
    timable,
    max,
    last,
    size = $bindable(),
    delay = $bindable(),
    pointer = $bindable(),
    open = $bindable(),
    over = $bindable(),
    aiming = $bindable(),
  }: {
    /** Only the label. */
    bare: boolean;
    mode: Mode;
    choose: (m: Mode) => void;
    /** The capture button. */
    capture: () => void;
    /** What to do on the screen now, for the label. */
    how: string;
    /** Where the controls go on a selection being adjusted (selection.ts), or null for the bar. */
    at: { x: number; y: number; place: "below" | "above" | "inside" } | null;
    /** Lets go of that selection. */
    restart: () => void;
    /** Its size, to start from when typing one. */
    now: Size | null;
    /** The capture button has something to take: a selection, a window or the screen. */
    ready: boolean;
    /** Something is being dragged. */
    away: boolean;
    /** The mode takes an exact size; it takes a delay and the pointer. */
    sizable: boolean;
    timable: boolean;
    /** The largest size this screen can give. */
    max: Size;
    /** What was typed last time, offered again. */
    last: { size: Size | null; delay: number | null };
    size: Size | null;
    delay: number | null;
    pointer: boolean;
    open: Menu;
    /** The mouse is on the bar, so it isn't pointing at anything on the screen. */
    over: boolean;
    /** The mouse is on the capture button. */
    aiming: boolean;
  } = $props();

  const ICONS = {
    pointer: "M6 3.5 18.5 12.5 12.7 13.4 9.8 18.8z",
    clock: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2",
    size: "M4 4h16v16H4zM8 12V8h4M16 12v4h-4",
    close: "M7 7l10 10M17 7 7 17",
  };
  /** The button under the mouse, for the label. */
  let tip = $state<Mode | "capture" | "pointer" | "delay" | "size" | "close" | null>(null);
  // The buttons change places with a selection, so the one under the mouse is gone.
  const placed = $derived(!!at);
  $effect(() => {
    void placed;
    tip = null;
  });
  /** Keeps the label and the choices on the screen when the selection is near its side. */
  let wide = $state(0);
  const aside = $derived(at ? Math.min(Math.max(at.x, wide / 2 + 10), window.innerWidth - wide / 2 - 10) - at.x : 0);
  /** Counts presses of the capture button with nothing to take; each shakes the label. */
  let shakes = $state(0);

  const DELAYS = [3, 5, 10];
  let width = $state<number | null>(null);
  let height = $state<number | null>(null);
  let secs = $state<number | null>(null);
  let first = $state<HTMLInputElement>();

  const typed = $derived(whole(width) && whole(height) ? { w: width!, h: height! } : null);
  const sizeOk = $derived(!!typed && fits(typed, max));
  const delayOk = $derived(whole(secs) && secs! <= MAX_DELAY);
  const text = (s: Size) => `${s.w} × ${s.h}`;
  const same = (a: Size | null, b: Size | null) => a?.w === b?.w && a?.h === b?.h;

  const rise = (_: Element, { duration }: { duration: number }) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; transform: translateX(-50%) translateY(${u * 14}px) scale(${0.9 + 0.1 * t})`,
  });

  // Each time a pill opens it offers what's set, or what was typed last time, ready to change.
  $effect(() => {
    if (open === "size") ({ w: width, h: height } = size ?? now ?? last.size ?? { w: 1280, h: 720 });
    if (open === "delay") secs = delay ?? last.delay ?? 15;
    if (open) tick().then(() => first?.select());
  });

  export function toggle(what: "size" | "delay") {
    if (what === "size" ? sizable : timable) open = open === what ? null : what;
  }
  export function togglePointer() {
    if (!timable) return;
    pointer = !pointer;
    invoke("settings_pointer", { on: pointer }).catch((e) => console.error("the pointer setting wasn't saved", e));
  }
  function setSize(s: Size | null, keep = false) {
    size = s;
    open = null;
    if (s && keep) {
      last.size = s;
      invoke("settings_last_used", { size: [s.w, s.h], delay: null }).catch((e) => console.error("size not remembered", e));
    }
  }
  function setDelay(s: number | null, keep = false) {
    delay = s;
    open = null;
    if (s && keep) {
      last.delay = s;
      invoke("settings_last_used", { size: null, delay: s }).catch((e) => console.error("delay not remembered", e));
    }
  }
  function use(e: SubmitEvent) {
    e.preventDefault();
    if (open === "size" && sizeOk) setSize(typed, true);
    if (open === "delay" && delayOk) setDelay(secs, true);
  }

  const chosen = $derived(MODES.find((m) => m.id === mode)!);
  const off = $derived(`Not for ${chosen.label.toLowerCase()}`);
  const label = $derived.by((): { name: string; key: string; how: string } => {
    if (tip === "pointer") return { name: "Mouse pointer", key: "P", how: !timable ? off : pointer ? "In the capture" : "Left out" };
    if (tip === "delay") return { name: "Delay", key: "D", how: !timable ? off : delay ? `${delay} s after you choose` : "Off" };
    if (tip === "size") return { name: "Exact size", key: "Z", how: !sizable ? off : size ? text(size) : "Any size" };
    if (tip === "close") return { name: "Start over", key: "esc", how: "" };
    if (tip === "capture" && at) return { name: mode === "text" ? "Copy this text" : mode === "scroll" ? "Start scrolling" : "Capture this region", key: "↩", how: "" };
    if (tip === "capture" && ready) return { name: mode === "window" ? "Capture the front window" : "Capture this screen", key: "↩", how: "" };
    const other = tip && tip !== "capture" ? MODES.find((m) => m.id === tip && m.id !== mode) : null;
    if (other) return { name: other.label, key: other.key, how: "" };
    return { name: chosen.label, key: chosen.key, how };
  });

  function press() {
    if (!ready) shakes++;
    capture();
  }
  export const shake = () => shakes++;
</script>

{#snippet icon(d: string, size: number)}
  <svg class="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>
{/snippet}

{#snippet waits()}
  <button
    class={["round", { on: timable && pointer, na: !timable }]}
    role="switch"
    aria-checked={pointer}
    aria-disabled={!timable}
    aria-label="Mouse pointer in captures"
    onclick={togglePointer}
    onpointerenter={() => (tip = "pointer")}
    onpointerleave={() => (tip = null)}>{@render icon(ICONS.pointer, 16)}</button
  >
  <button
    class={["round", { on: timable && delay, open: open === "delay", na: !timable }]}
    aria-expanded={open === "delay"}
    aria-disabled={!timable}
    aria-label="Delay: {delay ? `${delay} seconds` : 'off'}"
    onclick={() => toggle("delay")}
    onpointerenter={() => (tip = "delay")}
    onpointerleave={() => (tip = null)}
  >
    {#key delay}<span class="pop">{#if timable && delay}{delay}s{:else}{@render icon(ICONS.clock, 16)}{/if}</span>{/key}
  </button>
{/snippet}
{#snippet exact()}
  <button
    class={["round", { on: sizable && size, open: open === "size", na: !sizable }]}
    aria-expanded={open === "size"}
    aria-disabled={!sizable}
    aria-label="Exact size: {size ? text(size) : 'any'}"
    onclick={() => toggle("size")}
    onpointerenter={() => (tip = "size")}
    onpointerleave={() => (tip = null)}>{@render icon(ICONS.size, 16)}</button
  >
{/snippet}
{#snippet shutter()}
  <div class="hub">
    <button
      class="shutter"
      aria-label="Capture: {chosen.label}"
      onclick={press}
      onpointerenter={() => ((tip = "capture"), (aiming = true))}
      onpointerleave={() => ((tip = null), (aiming = false))}
    >
      <span class="disc">{#key mode}<span class="pop">{@render icon(chosen.d, 26)}</span>{/key}</span>
    </button>
  </div>
{/snippet}

{#key placed}
<div class={["dock", at?.place, { away, on: at }]} style={at ? `left:${at.x}px;top:${at.y}px;--aside:${aside}px` : ""}>
  {#if !open}
    {#key shakes}
      <div class={["label", { shake: shakes }]} role="status" bind:offsetWidth={wide}>
        {#if at && !tip}
          <b>{chosen.label}</b><span>Pull the edges to adjust</span><kbd>↩</kbd><span>to capture</span><kbd>esc</kbd><span>to start over</span>
        {:else}
          <b>{label.name}</b><kbd>{label.key}</kbd>
          {#if label.how}<span>{label.how}</span>{/if}
          {#if !tip}<kbd>esc</kbd><span>to close</span>{/if}
        {/if}
      </div>
    {/key}
  {/if}

  {#if !bare}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="hit" onmousedown={(e) => e.stopPropagation()} onpointerenter={() => (over = true)} onpointermove={() => (over = true)} onpointerleave={() => (over = false)}>
      {#if open}
        {#key open}
          <form class="pill" aria-label={open === "size" ? "Exact size" : "Delay"} novalidate bind:offsetWidth={wide} onsubmit={use} in:rise={{ duration: 200 }} out:rise={{ duration: 110 }}>
            {#if open === "size"}
              <button type="button" class={{ on: !size }} onclick={() => setSize(null)}>Any</button>
              {#each SIZES as s (text(s))}
                <button type="button" class={{ on: same(size, s) }} disabled={!fits(s, max)} title={fits(s, max) ? s.name : "Bigger than this screen"} onclick={() => setSize(s)}>{text(s)}</button>
              {/each}
              <span class="split"></span>
              <input bind:this={first} type="number" min="1" max={max.w} bind:value={width} class={{ bad: !whole(width) || width! > max.w }} aria-label="Width in pixels" />
              <span class="by">×</span>
              <input type="number" min="1" max={max.h} bind:value={height} class={{ bad: !whole(height) || height! > max.h }} aria-label="Height in pixels" />
              <button class="use" disabled={!sizeOk} title={sizeOk ? "" : `From 1 × 1 to ${text(max)} on this screen`}>Use</button>
            {:else}
              <button type="button" class={{ on: !delay }} onclick={() => setDelay(null)}>Off</button>
              {#each DELAYS as d (d)}
                <button type="button" class={{ on: delay === d }} onclick={() => setDelay(d)}>{d} s</button>
              {/each}
              <span class="split"></span>
              <input bind:this={first} type="number" min="1" max={MAX_DELAY} bind:value={secs} class={{ bad: !delayOk }} aria-label="Delay in seconds" />
              <span class="by">s</span>
              <button class="use" disabled={!delayOk} title={delayOk ? "" : `From 1 to ${MAX_DELAY} seconds`}>Use</button>
            {/if}
          </form>
        {/key}
      {/if}
      <div class="bar" role="toolbar" aria-label="Capture">
        {@render waits()}
        {#if !at}{@render exact()}{/if}
        {@render shutter()}
        {#if at}
          {@render exact()}
          <button class="round" aria-label="Start over" onclick={restart} onpointerenter={() => (tip = "close")} onpointerleave={() => (tip = null)}>{@render icon(ICONS.close, 16)}</button>
        {:else}
          {#each MODES as m (m.id)}
            <button
              class={["round", { on: m.id === mode }]}
              aria-pressed={m.id === mode}
              aria-label={m.label}
              onclick={() => choose(m.id)}
              onpointerenter={() => (tip = m.id)}
              onpointerleave={() => (tip = null)}>{@render icon(m.d, 16)}</button
            >
          {/each}
        {/if}
      </div>
    </div>
  {/if}
</div>
{/key}

<style>
  .dock {
    --panel: light-dark(#fbfbfd, #2a2a2d);
    --well: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.07));
    --line: light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.12));
    --petal: light-dark(#e6e6ea, #434347);
    --lift: light-dark(#d2d2d9, #5c5c62);
    --moon: light-dark(#b5daff, #255a94);
    --muted: light-dark(#55555a, #c0c0c6);
    --shade: 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)), 0 10px 28px rgba(0, 0, 0, 0.32);
    position: absolute;
    left: 0;
    right: 0;
    bottom: 44px;
    display: flex;
    justify-content: center;
    /* Only the bar itself takes the mouse: a drag can start beside it, or on the label. */
    pointer-events: none;
    color: var(--text);
    font: 12px/18px -apple-system, BlinkMacSystemFont, sans-serif;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: default;
    animation: arrive 0.36s cubic-bezier(0.3, 1.25, 0.4, 1);
    transition:
      transform 0.3s cubic-bezier(0.3, 0.9, 0.3, 1),
      opacity 0.2s;
  }
  @keyframes arrive {
    from {
      transform: translateY(110px);
      opacity: 0;
    }
  }
  .dock.away {
    transform: translateY(140px);
    opacity: 0;
  }
  /* On a selection: around the middle of the capture button. */
  .dock.on {
    right: auto;
    bottom: auto;
    width: 0;
    height: 0;
    align-items: center;
    animation: grow 0.32s cubic-bezier(0.3, 1.4, 0.5, 1);
    transition-duration: 0.15s;
  }
  @keyframes grow {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
  }
  .dock.on.away {
    transform: scale(0.9);
  }
  .on .label,
  .on .pill {
    left: calc(50% + var(--aside));
  }
  .on .label {
    translate: -50%;
    bottom: 48px;
  }
  .on.below .label {
    bottom: auto;
    top: 48px;
  }
  .on.below .pill {
    bottom: auto;
    top: calc(100% + 24px);
    transform-origin: top center;
  }
  .hit {
    position: relative;
    pointer-events: auto;
  }
  .away .hit {
    pointer-events: none;
  }
  .label {
    position: absolute;
    bottom: calc(100% + 24px);
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 13px;
    border-radius: 16px;
    background: var(--panel);
    box-shadow: var(--shade);
  }
  .label b {
    font-weight: 600;
  }
  .label span {
    color: var(--muted);
  }
  .label.shake {
    animation: shake 0.36s;
  }
  @keyframes shake {
    30% {
      transform: translateX(-6px);
    }
    65% {
      transform: translateX(5px);
    }
  }
  kbd {
    display: inline-block;
    box-sizing: border-box;
    min-width: 18px;
    padding: 0 5px;
    border-radius: 5px;
    text-align: center;
    font: 600 11px/18px -apple-system, BlinkMacSystemFont, sans-serif;
    color: var(--muted);
    background: var(--well);
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 48px;
    box-sizing: border-box;
    padding: 0 14px;
    border-radius: 24px;
    background: var(--panel);
    box-shadow: var(--shade);
  }
  button {
    font: inherit;
    color: inherit;
    border: 0;
    margin: 0;
    padding: 0;
    background: transparent;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .ic {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .round {
    position: relative;
    z-index: 1; /* over the shadow of the disc in the middle */
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    background: var(--petal);
    transition:
      background 0.18s,
      transform 0.3s cubic-bezier(0.3, 1.7, 0.5, 1);
  }
  .round:hover {
    transform: scale(1.13);
    background: var(--lift);
  }
  .round.open {
    background: var(--lift);
  }
  .round.on {
    background: var(--moon);
  }
  .round:active {
    transform: scale(0.92);
  }
  .round.na {
    background: var(--petal);
    color: light-dark(#a3a3aa, #7c7c82);
  }
  .pop {
    display: flex;
    animation: pop 0.3s cubic-bezier(0.3, 1.6, 0.5, 1) both;
  }
  @keyframes pop {
    from {
      transform: scale(0.5);
    }
  }

  /* The capture button stands out of the bar, on a disc of the bar's own color. */
  .hub {
    position: relative;
    flex: none;
    width: 88px;
    height: 88px;
    margin: 0 6px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--panel);
    box-shadow: var(--shade);
  }
  /* Hides the disc's edge and shadow where it crosses the bar. */
  .hub::before {
    content: "";
    position: absolute;
    left: -11px;
    right: -11px;
    top: 21px;
    bottom: 21px;
    background: var(--panel);
  }
  .shutter {
    position: relative;
    width: 76px;
    height: 76px;
    box-sizing: border-box;
    border: 3px solid var(--tangerine);
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .disc {
    flex: none;
    width: 61px;
    height: 61px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--tangerine);
    color: var(--ink);
    transition:
      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),
      background 0.2s;
  }
  .shutter:hover .disc {
    transform: scale(1.07);
    background: #f56a24;
  }
  .shutter:active .disc {
    transform: scale(0.86);
    transition-duration: 0.08s;
  }

  /* The choices for size and delay, where the label is. */
  .pill {
    position: absolute;
    bottom: calc(100% + 24px);
    left: 50%;
    transform: translateX(-50%);
    transform-origin: bottom center;
    display: flex;
    align-items: stretch;
    gap: 2px;
    margin: 0;
    padding: 4px;
    border-radius: 999px;
    background: var(--panel);
    box-shadow: var(--shade);
  }
  .pill button {
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    color: var(--muted);
    transition: background 0.15s;
  }
  .pill button:hover:not(.on, :disabled) {
    background: var(--well);
  }
  .pill button.on {
    background: var(--moon);
    color: var(--text);
    font-weight: 600;
  }
  .pill button:disabled {
    opacity: 0.35;
  }
  .split {
    flex: none;
    width: 1px;
    margin: 6px 5px;
    background: var(--line);
  }
  input {
    font: inherit;
    width: 58px;
    box-sizing: border-box;
    padding: 0 8px;
    border: 0;
    border-radius: 999px;
    text-align: center;
    color: var(--text);
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.1));
    appearance: textfield;
    -webkit-appearance: textfield;
    user-select: text;
    -webkit-user-select: text;
  }
  input::-webkit-inner-spin-button {
    display: none;
  }
  input.bad {
    box-shadow: inset 0 0 0 1.5px #ff453a;
  }
  .by {
    align-self: center;
    padding: 0 3px;
    color: var(--muted);
  }
  .pill .use:not(:disabled) {
    color: light-dark(#0066cc, #6cb6ff);
    font-weight: 600;
  }
  @media (prefers-reduced-motion: reduce) {
    .dock,
    .pop,
    .label.shake {
      animation: none;
    }
    .dock,
    .round,
    .disc {
      transition-duration: 0.01s;
    }
  }
</style>
