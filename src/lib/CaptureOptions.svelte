<script lang="ts">
  // The overlay's options, at the end of its mode switcher: an exact size for a region (PRD
  // IC-12), a delay (IC-9) and the mouse pointer (IC-13). Size and delay open a pill of choices
  // under the bar. Z, D and P do the same from the keyboard; Return uses what was typed.
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { MAX_DELAY, SIZES, fits, whole, type Size } from "./selection";

  type Menu = "size" | "delay" | null;
  let {
    sizable,
    timable,
    max,
    last,
    size = $bindable(),
    delay = $bindable(),
    pointer = $bindable(),
    open = $bindable(),
  }: {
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
  } = $props();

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

  const drop = (_: Element, { duration }: { duration: number }) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; transform: translateX(-50%) translateY(${u * -14}px) scale(${0.9 + 0.1 * t})`,
  });

  // Each time a pill opens it offers what's set, or what was typed last time, ready to change.
  $effect(() => {
    if (open === "size") ({ w: width, h: height } = size ?? last.size ?? { w: 1280, h: 720 });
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
</script>

<span class="split"></span>
<button class={["opt", { on: sizable && size, open: open === "size" }]} disabled={!sizable} aria-expanded={open === "size"} title="Capture an exact size (Z)" onclick={() => toggle("size")}>
  {sizable && size ? text(size) : "Size"}<kbd>Z</kbd>
</button>
<button class={["opt", { on: timable && delay, open: open === "delay" }]} disabled={!timable} aria-expanded={open === "delay"} title="Count down before the capture (D)" onclick={() => toggle("delay")}>
  {timable && delay ? `${delay} s` : "Delay"}<kbd>D</kbd>
</button>
<button class={["opt", { on: timable && pointer }]} disabled={!timable} aria-pressed={pointer} title={pointer ? "Leave the mouse pointer out (P)" : "Show the mouse pointer (P)"} onclick={togglePointer}>
  Pointer<kbd>P</kbd>
</button>

{#if open}
  {#key open}
    <form class="pill" aria-label={open === "size" ? "Exact size" : "Delay"} novalidate onsubmit={use} in:drop={{ duration: 200 }} out:drop={{ duration: 110 }}>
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

<style>
  button,
  input,
  .by {
    font:
      500 12px/1 -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .split {
    flex: none;
    width: 1px;
    margin: 4px 5px;
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.16));
  }
  button {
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
  button:hover:not(.on, :disabled),
  .opt.open:not(.on) {
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08));
  }
  button.on {
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 0;
  }
  kbd {
    font: inherit;
    font-size: 10px;
    opacity: 0.55;
  }
  /* Solid rather than glass: a blur inside the bar's own blur doesn't draw in WebKit. */
  .pill {
    position: absolute;
    top: calc(100% + 10px);
    left: 50%;
    transform: translateX(-50%);
    transform-origin: top center;
    display: flex;
    align-items: stretch;
    gap: 2px;
    margin: 0;
    padding: 4px;
    border-radius: 999px;
    background: light-dark(#ffffff, #333337);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    box-shadow: 0 8px 24px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.5));
  }
  .pill button {
    border-radius: 999px;
    padding: 8px 12px;
  }
  input {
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
    color: var(--text-4);
  }
  .use:not(:disabled) {
    color: light-dark(#0066cc, #6cb6ff);
    font-weight: 600;
  }
</style>
