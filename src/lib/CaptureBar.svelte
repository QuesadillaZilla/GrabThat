<script lang="ts">
  // The capture screen's bar (PRD IC-15): the capture button, with the pointer, delay and exact
  // size on its left and every kind of capture on its right, in the menu panel's round buttons.
  // Orange only ever means "capture"; what's chosen or on is blue. Nothing else shows
  // until a button is pointed at, or reached with Tab: then a small tag names it, unless Settings
  // turned that off. The buttons left of the capture button share one place for it, over their
  // middle, and so do those on the right. The capture button is paler until there's something to
  // take, and its tag says what to do first: all the time in Region, pointed at in the others. Pressing it
  // then shows that even with the tags off. The delay (IC-9)
  // steps through its choices as in the menu panel; exact size (IC-12) opens a pill of them over
  // the bar. The bar slides away during a drag, so it's never in the
  // way of what's being captured. After one, `at` puts the capture button and settings on the
  // selection, to take it once it's right. When a menu already said what to capture, there's no bar.
  // Keys: Overlay.svelte.
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { MODES, type Mode } from "./captureModes";
  import { nextDelay } from "./menuPanel";
  import { fades, refuse } from "./fades.svelte";
  import MoonButton from "./MoonButton.svelte";
  import { SIZES, fits, whole, type Size } from "./selection";

  type Menu = "size" | null;
  let {
    bare,
    mode,
    choose,
    capture,
    how,
    tips,
    at,
    restart,
    now,
    ready,
    away,
    sizable,
    timable,
    folding,
    counting,
    max,
    last,
    size = $bindable(),
    delay = $bindable(),
    pointer = $bindable(),
    open = $bindable(),
    over = $bindable(),
    aiming = $bindable(),
  }: {
    /** No bar. */
    bare: boolean;
    mode: Mode;
    choose: (m: Mode) => void;
    /** The capture button. */
    capture: () => void;
    /** What to do on the screen now. */
    how: string;
    /** Buttons are named when pointed at. */
    tips: boolean;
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
    /** A countdown is starting: the controls fold into the capture button, which counts it.
     *  timed.rs waits for this before the countdown's own window takes over. */
    folding: boolean;
    counting: { left: number; total: number; at: number } | null;
    /** The largest size this screen can give. */
    max: Size;
    /** What was typed last time, offered again. */
    last: { size: Size | null };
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
  type Named = Mode | "capture" | "pointer" | "delay" | "size" | "close";
  /** The button being pointed at, and how far its tag's middle is from the left of the bar. */
  let tip = $state<{ on: Named; x: number } | null>(null);
  let hit = $state<HTMLElement>();
  /** The middle of the capture button, which isn't the bar's. */
  function hubX() {
    const hub = hit!.querySelector<HTMLElement>(".hub")!;
    return hub.offsetLeft + hub.offsetWidth / 2;
  }
  function name(on: Named, el: HTMLElement) {
    clearTimeout(tipTimer);
    const middle = hubX();
    if (on !== "capture") told = false;
    if (on === "capture") return void (tip = { on, x: middle });
    const side = [...hit!.querySelectorAll<HTMLElement>(".round")].filter((b) => b.offsetLeft < middle === el.offsetLeft < middle);
    const last = side[side.length - 1];
    tip = { on, x: (side[0].offsetLeft + last.offsetLeft + last.offsetWidth) / 2 };
  }
  /** A moment later, so the tag stays put from one button to the next. */
  let tipTimer: ReturnType<typeof setTimeout>;
  function unname() {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => (tip = null), 90);
  }
  const named = (on: Named) => ({
    onpointerenter: (e: PointerEvent) => name(on, e.currentTarget as HTMLElement),
    onpointerleave: unname,
    onfocusin: (e: FocusEvent) => {
      if ((e.target as HTMLElement).matches(":focus-visible")) name(on, e.currentTarget as HTMLElement);
    },
    onfocusout: unname,
  });
  // The buttons change places with a selection, so the one under the mouse is gone.
  const placed = $derived(!!at);
  $effect(() => {
    void placed;
    tip = null;
  });
  /** Keeps the choices on the screen when the selection is near its side. */
  let wide = $state(0);
  const aside = $derived(at ? Math.min(Math.max(at.x, wide / 2 + 10), window.innerWidth - wide / 2 - 10) - at.x : 0);
  /** The width of a tag's words, for the one on a side and the capture button's own. */
  let sideWide = $state(0);
  let hubWide = $state(0);
  let hitWide = $state(0);
  /** A tag with its middle `x` from the left of the bar, kept on the screen. It starts and ends on
      a whole point: between two pixels, its round ends come out cut off. */
  function lay(x: number, words: number) {
    const w = words + 24;
    const bar = (at ? at.x : window.innerWidth / 2) - hitWide / 2;
    const left = Math.round(Math.max(8, Math.min(bar + x - w / 2, window.innerWidth - w - 8)));
    return `left:${left - bar}px;width:${w}px`;
  }
  /** Counts presses of the capture button with nothing to take: each says what to do, for a moment,
      with a shake. */
  let shakes = $state(0);
  let told = $state(false);
  let tellTimer: ReturnType<typeof setTimeout>;
  export function tell() {
    shakes++;
    told = true;
    clearTimeout(tellTimer);
    tellTimer = setTimeout(() => (told = false), 2000);
  }

  let width = $state<number | null>(null);
  let height = $state<number | null>(null);
  let first = $state<HTMLInputElement>();

  const typed = $derived(whole(width) && whole(height) ? { w: width!, h: height! } : null);
  const sizeOk = $derived(!!typed && fits(typed, max));
  const text = (s: Size) => `${s.w} × ${s.h}`;
  const same = (a: Size | null, b: Size | null) => a?.w === b?.w && a?.h === b?.h;

  const rise = (_: Element, { duration }: { duration: number }) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; transform: translateX(-50%) translateY(${u * 14}px) scale(${0.9 + 0.1 * t})`,
  });

  // Each time the pill opens it offers what's set, or what was typed last time, ready to change.
  $effect(() => {
    if (open === "size") ({ w: width, h: height } = size ?? now ?? last.size ?? { w: 1280, h: 720 });
    if (open) tick().then(() => first?.select());
  });

  /** The buttons that can gray out, to shake when they're clicked then. */
  const rounds: { pointer?: HTMLElement; delay?: HTMLElement; size?: HTMLElement } = $state({});
  export function toggleSize() {
    if (!sizable) return refuse(rounds.size);
    open = open ? null : "size";
  }
  export function cycleDelay() {
    if (!timable) return refuse(rounds.delay);
    open = null;
    delay = nextDelay(delay ?? 0) || null;
  }
  export function togglePointer() {
    if (!timable) return refuse(rounds.pointer);
    pointer = !pointer;
    invoke("settings_pointer", { on: pointer }).catch((e) => console.error("the pointer setting wasn't saved", e));
  }
  function setSize(s: Size | null, keep = false) {
    size = s;
    open = null;
    if (s && keep) {
      last.size = s;
      invoke("settings_last_used", { size: [s.w, s.h] }).catch((e) => console.error("size not remembered", e));
    }
  }
  function use(e: SubmitEvent) {
    e.preventDefault();
    if (sizeOk) setSize(typed, true);
  }

  const chosen = $derived(MODES.find((m) => m.id === mode)!);
  /** Short, to fit over its side of the bar. */
  const tag = $derived.by((): { name: string; key?: string } | null => {
    switch (tip?.on) {
      case undefined:
        return null;
      case "pointer":
        return timable ? { name: "Pointer", key: "P" } : { name: "No pointer here" };
      case "delay":
        return timable ? { name: "Delay", key: "D" } : { name: "No delay here" };
      case "size":
        return sizable ? size ? { name: text(size) } : { name: "Exact size", key: "Z" } : { name: "No size here" };
      case "close":
        return { name: "Start over", key: "esc" };
      case "capture":
        if (!ready) return { name: how };
        return { name: at && mode === "text" ? "Copy the text" : at && mode === "scroll" ? "Start scrolling" : "Capture", key: "↩" };
      default:
        return MODES.map((m) => ({ id: m.id, name: m.label, key: m.key })).find((m) => m.id === tip!.on)!;
    }
  });

  /** The capture button's tag. In Region it stays up until there's a selection. */
  const hubTag = $derived(told ? { name: how, key: undefined } : !tips ? null : tip?.on === "capture" ? tag : mode === "image" && !ready ? { name: how, key: undefined } : null);
  const sideTag = $derived(tips && !told && tip?.on !== "capture" ? tag : null);

  function press() {
    if (!ready) tell();
    capture();
  }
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
    bind:this={rounds.pointer} onclick={togglePointer} {@attach fades(() => timable, () => pointer)} {...named("pointer")}>{@render icon(ICONS.pointer, 16)}</button
  >
  <button
    class={["round", { on: timable && delay, na: !timable }]}
    aria-disabled={!timable}
    aria-label="Delay: {delay ? `${delay} seconds` : 'off'}"
    bind:this={rounds.delay} onclick={cycleDelay} {@attach fades(() => timable, () => delay, true)} {...named("delay")}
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
    bind:this={rounds.size} onclick={toggleSize} {@attach fades(() => sizable, () => size)} {...named("size")}>{@render icon(ICONS.size, 16)}</button
  >
{/snippet}
{#snippet shutter()}
  <div class="hub">
    <!-- svelte-ignore a11y_no_static_element_interactions: only names it -->
    <div class={["shutter", { idle: !ready }]} {...named("capture")} onpointerenter={(e) => (name("capture", e.currentTarget), (aiming = true))} onpointerleave={() => (unname(), (aiming = false))}>
      <MoonButton d={chosen.d} delay={timable ? (delay ?? 0) : 0} {counting} size={{ ring: 76, disc: 61, icon: 26 }} label="Capture: {chosen.label}" onclick={press} />
    </div>
  </div>
{/snippet}

{#key placed}
<div class={["dock", at?.place, { away, folding, on: at }]} style={at ? `left:${at.x}px;top:${at.y}px;--aside:${aside}px` : ""}>
  {#if bare && told}
    {#key shakes}
      <div class={"label shake"} role="status">{how}</div>
    {/key}
  {/if}

  {#if !bare}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="hit" bind:this={hit} bind:offsetWidth={hitWide} onmousedown={(e) => e.stopPropagation()} onpointerenter={() => (over = true)} onpointermove={() => (over = true)} onpointerleave={() => (over = false)}>
      {#if open}
        <form class="pill" aria-label="Exact size" novalidate bind:offsetWidth={wide} onsubmit={use} in:rise={{ duration: 200 }} out:rise={{ duration: 110 }}>
          <button type="button" class={{ on: !size }} onclick={() => setSize(null)}>Any</button>
          {#each SIZES as s (text(s))}
            <button type="button" class={{ on: same(size, s) }} disabled={!fits(s, max)} title={fits(s, max) ? s.name : "Bigger than this screen"} onclick={() => setSize(s)}>{text(s)}</button>
          {/each}
          <span class="split"></span>
          <input bind:this={first} type="number" min="1" max={max.w} bind:value={width} class={{ bad: !whole(width) || width! > max.w }} aria-label="Width in pixels" />
          <span class="by">×</span>
          <input type="number" min="1" max={max.h} bind:value={height} class={{ bad: !whole(height) || height! > max.h }} aria-label="Height in pixels" />
          <button class="use" disabled={!sizeOk} title={sizeOk ? "" : `From 1 × 1 to ${text(max)} on this screen`}>Use</button>
        </form>
      {/if}
      <div class="bar" role="toolbar" aria-label="Capture">
        {@render waits()}
        {#if !at}{@render exact()}{/if}
        {@render shutter()}
        {#if at}
          {@render exact()}
          <button class="round" aria-label="Start over" onclick={restart} {...named("close")}>{@render icon(ICONS.close, 16)}</button>
        {:else}
          {#each MODES as m (m.id)}
            <button
              class={["round", { on: m.id === mode }]}
              aria-pressed={m.id === mode}
              aria-label={m.label}
              onclick={() => choose(m.id)}
              {...named(m.id)}>{@render icon(m.d, 16)}</button
            >
          {/each}
        {/if}
      </div>
      <!-- Screen readers have the buttons' own names. -->
      {#if sideTag && !open}
        <div class="tag" style={lay(tip!.x, sideWide)} aria-hidden="true"><span class="words" bind:offsetWidth={sideWide}>{sideTag.name}{#if sideTag.key}<kbd>{sideTag.key}</kbd>{/if}</span></div>
      {/if}
      {#if hubTag && hit && hitWide && !open}
        {#key shakes}
          <div class={["tag", "far", { shake: told }]} style={lay(hubX(), hubWide)} role={told ? "status" : undefined} aria-hidden={!told}>
            <span class="words" bind:offsetWidth={hubWide}>{hubTag.name}{#if hubTag.key}<kbd>{hubTag.key}</kbd>{/if}</span>
          </div>
        {/key}
      {/if}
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
    --fold: 0.27s cubic-bezier(0.4, 0, 0.2, 1);
    --muted: light-dark(#55555a, #c0c0c6);
    --shade: 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)), 0 10px 28px rgba(0, 0, 0, 0.32);
    position: absolute;
    left: 0;
    right: 0;
    bottom: 44px;
    display: flex;
    justify-content: center;
    /* Only the bar itself takes the mouse: a drag can start beside it, or on the line. */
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
  .on .pill {
    left: calc(50% + var(--aside));
  }
  .on.below .pill {
    bottom: auto;
    top: calc(100% + 24px);
    transform-origin: top center;
  }
  .hit {
    position: relative;
    isolation: isolate; /* the disc's shadow goes behind the bar, not the page */
    pointer-events: auto;
  }
  .away .hit {
    pointer-events: none;
  }
  /* The bar closes up behind the capture button until only that is left. */
  .folding .hit {
    pointer-events: none;
  }
  .folding .label,
  .folding .tag {
    opacity: 0;
  }
  .folding .bar {
    gap: 0;
    padding: 0;
    box-shadow: none;
  }
  .folding .bar .round {
    width: 0;
    opacity: 0;
    transform: scale(0.4);
  }
  .folding .hub {
    margin: 0;
  }
  .label {
    transition: opacity 0.15s;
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
  .label.shake,
  .tag.shake {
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
  /* A button's name, over the middle of its side, in the bar's own color. Under the bar where that's
     below the selection, to keep off what's being captured. */
  .tag {
    position: absolute;
    z-index: 2;
    bottom: calc(100% + 8px);
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    border-radius: 14px;
    font-weight: 500;
    background: var(--panel);
    /* The bar's edge, with a shadow small enough not to fall on the bar. */
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)),
      0 1px 5px rgba(0, 0, 0, 0.22);
    pointer-events: none;
    animation: name 0.12s;
  }
  .words {
    flex: none;
    display: flex;
    align-items: center;
    gap: 7px;
  }
  /* As far from the capture button, which stands 20 out of the bar. */
  .tag.far {
    bottom: calc(100% + 28px);
  }
  .on.below .tag {
    bottom: auto;
    top: calc(100% + 8px);
  }
  .on.below .tag.far {
    top: calc(100% + 28px);
  }
  .tag kbd {
    margin-right: -7px;
    border-radius: 9px;
  }
  @keyframes name {
    from {
      opacity: 0;
    }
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
    transition:
      gap var(--fold),
      padding var(--fold),
      box-shadow var(--fold);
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
      width var(--fold),
      opacity 0.16s,
      background 0.18s,
      color 0.5s ease-in-out,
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
    transition: margin var(--fold);
  }
  /* Its shadow and edge, behind the bar so they don't show on it. */
  .hub::before {
    content: "";
    position: absolute;
    z-index: -1;
    inset: 0;
    border-radius: 50%;
    box-shadow: var(--shade);
  }
  .shutter {
    position: relative;
    border-radius: 50%;
    transition: filter 0.5s ease-in-out;
  }
  /* Nothing to take yet. */
  .shutter.idle {
    filter: saturate(0.65) opacity(0.7);
  }

  /* The choices for size, where the line is. */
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
    .dock {
      --fold: 0.01s;
    }
    .dock,
    .pop,
    .tag,
    .tag.shake,
    .label.shake {
      animation: none;
    }
    .dock,
    .round {
      transition-duration: 0.01s;
    }
  }
</style>
