<script lang="ts">
  // The big color picker beside the side panel (PRD ED-53): a field for how strong and bright,
  // sliders for the hue and opacity, and the color's codes. It's a popover like
  // the menu bar panel: its arrow points at the button that opens it, and it grows out of there.
  import { onMount, tick, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { menuScale } from "../menuSize";
  import { still } from "../motion";
  import { cmd } from "../platform";
  import { ARROW, arrowAt, popoverPath } from "../popover";
  import PopoverSkin from "../PopoverSkin.svelte";
  import { clamp, parseColor, solid, toHex, toHsva, toRgba, type Hsva } from "./color";
  import { colorName } from "./styleNames";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const colors = $derived(ed.colors);
  const target = $derived(ed.colors.target);
  const title = $derived(!target ? "" : /colou?r$/i.test(target.label) ? target.label : `${target.label} color`);

  let hsv = $state.raw<Hsva>({ h: 4, s: 0.81, v: 1, a: 1 });
  const rgb = $derived(toRgba(hsv));
  const hex = $derived(toHex(rgb));
  const plain = $derived(solid(hex));
  const pure = $derived(toHex(toRgba({ h: hsv.h, s: 1, v: 1, a: 1 })));
  // Follows changes made elsewhere: a swatch, undo, another item. Black and gray have no hue of
  // their own, so the one you were at stays.
  $effect.pre(() => {
    const p = parseColor(colors.now ?? "");
    untrack(() => {
      if (!p || toHex(p) === hex) return;
      const to = toHsva(p);
      hsv = { ...to, h: to.s ? to.h : hsv.h, s: to.v ? to.s : hsv.s };
    });
  });

  /** The color before: when this opened, or when another item or tile was picked. Undefined when
   *  the items had different ones. */
  let was = $state.raw<string | null | undefined>();
  $effect.pre(() => {
    void [target?.id, ed.st.selectedIds.join()];
    untrack(() => (was = !target || target.mixed ? undefined : target.value));
  });

  // ---- Changing it -------------------------------------------------------------------------------

  /** Set while a drag is under way: the color it began with. */
  let held: { from: string | null | undefined } | null = null;
  /** The drag was called off: what's left of it does nothing. */
  let off = false;
  function hold() {
    held = { from: !target || target.mixed ? undefined : target.value };
    off = false;
  }
  function put(to: Partial<Hsva>, live = true) {
    if (off) return;
    hsv = { ...hsv, ...to, ...(target?.opaque ? { a: 1 } : {}) };
    colors.set(hex, live);
  }

  let field = $state<HTMLDivElement>();
  function at(e: PointerEvent) {
    const r = field!.getBoundingClientRect();
    put({ s: clamp((e.clientX - r.left) / r.width, 0, 1), v: 1 - clamp((e.clientY - r.top) / r.height, 0, 1) });
  }
  function down(e: PointerEvent) {
    if (e.button) return;
    hold();
    field!.setPointerCapture(e.pointerId);
    field!.focus({ preventScroll: true });
    at(e);
  }
  function step(e: KeyboardEvent) {
    const n = e.shiftKey ? 0.1 : 0.01;
    const [ds, dv] = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, n], ArrowDown: [0, -n] }[e.key] ?? [0, 0];
    if ((!ds && !dv) || cmd(e)) return;
    e.preventDefault();
    e.stopPropagation();
    put({ s: clamp(hsv.s + ds, 0, 1), v: clamp(hsv.v + dv, 0, 1) });
  }

  // The fields show what's set, and what's typed counts on Return or leaving them.
  function typedHex(e: Event & { currentTarget: HTMLInputElement }) {
    const p = parseColor(e.currentTarget.value);
    // A plain code leaves the opacity alone.
    if (p) colors.set(toHex(p.a === 1 ? { ...p, a: hsv.a } : p));
    e.currentTarget.value = plain.slice(1);
  }
  const PARTS = [
    ["r", "Red"],
    ["g", "Green"],
    ["b", "Blue"],
  ] as const;
  const setPart = (k: "r" | "g" | "b", n: number, live = false) => colors.set(toHex({ ...rgb, [k]: clamp(Math.round(n), 0, 255) }), live);
  const setClear = (n: number, live = false) => put({ a: clamp(n / 100, 0, 1) }, live);
  function typed(e: Event & { currentTarget: HTMLInputElement }, set: (n: number) => void, now: () => number) {
    const n = parseFloat(e.currentTarget.value);
    if (Number.isFinite(n)) set(n);
    e.currentTarget.value = String(now());
  }
  /** Up and down in a number field. */
  function nudge(e: KeyboardEvent, set: (n: number, live: boolean) => void, now: number) {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    set(now + by * (e.shiftKey ? 10 : 1), true);
  }

  function goBack() {
    if (was !== undefined && was !== target?.value) target?.set(was, false);
  }

  /** Escape calls off a drag, or puts the old color back and closes this. */
  function esc(e: KeyboardEvent) {
    if (e.key !== "Escape" || !colors.mixing || colors.dropping || ed.st.textEdit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    colors.unused();
    if (held) {
      off = true;
      if (held.from !== undefined) target?.set(held.from, true);
      ed.s.cancelLive();
      held = null;
      return;
    }
    goBack();
    colors.mixing = false;
  }

  // ---- Where it is -------------------------------------------------------------------------------

  const W = 292;
  let el = $state<HTMLDivElement>();
  /** `h` is its height, and `at` how far down it the arrow is. */
  let pos = $state.raw({ x: 0, y: 0, h: 400, at: 200 });
  const outline = $derived(popoverPath(W, pos.h, pos.at, "right"));

  /** Its arrow points at the rainbow button that opened it, clear of the button's ring. */
  function place() {
    const panel = ed.view.panelEl;
    if (!el || !panel) return;
    // It's drawn at the panel's scale from the arrow's tip, so that's what is put in place.
    const k = menuScale();
    const h = el.offsetHeight;
    const room = el.parentElement!.getBoundingClientRect();
    const b = (panel.querySelector(".pick .more") ?? panel).getBoundingClientRect();
    const mid = b.top + b.height / 2;
    const y = clamp(mid - (h * k) / 2, room.top + 8, Math.max(room.top + 8, room.bottom - 8 - h * k));
    const at = arrowAt((mid - y) / k, h);
    const tip = Math.max(8 + (W + ARROW) * k, b.left - 6 * k);
    pos = { x: tip - W - ARROW, y: y + at * (k - 1), h, at };
  }
  /** It goes along when the panel scrolls, and closes once the button is out of view or past
   *  where the arrow can point. */
  function scrolled(e: Event) {
    const box = e.target as Element;
    const b = ed.view.panelEl?.querySelector(".pick .more");
    if (!colors.mixing || !b || !box.contains(b)) return;
    place();
    const { top, height } = b.getBoundingClientRect();
    const mid = top + height / 2;
    const view = box.getBoundingClientRect();
    if (mid < view.top || mid > view.bottom || Math.abs(pos.y + pos.at - mid) > 6) colors.mixing = false;
  }
  $effect(() => {
    // A saved color can add a row above the button.
    void [target?.id, ed.st.selectedIds.join(), ed.st.panelOpen, colors.tab, colors.kept.saved.length];
    untrack(place);
    tick().then(place); // once the panel has settled
  });

  /** Opens and closes: a small growth out of the arrow. */
  const grow = (_: Element) => ({ duration: still() ? 0 : 170, easing: cubicOut, css: (t: number) => `opacity: ${t}; transform: scale(${(0.8 + 0.2 * t) * menuScale()})` });

  /** Any click outside closes it. The rainbow button does that itself, and the dropper picks for it. */
  function away(e: PointerEvent) {
    const t = e.target as Element;
    if (colors.dropping || el?.contains(t) || t.closest?.(".pick .more")) return;
    colors.mixing = false;
  }

  onMount(() => {
    // Opened from the keyboard: carry on in here, and go back after.
    const from = document.activeElement as HTMLElement | null;
    const keyed = !!from?.matches(":focus-visible");
    if (keyed) field?.focus();
    const up = () => {
      held = null;
      off = false;
    };
    window.addEventListener("keydown", esc, true);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("keydown", esc, true);
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", place);
      if (keyed && from?.isConnected && (document.activeElement === document.body || el?.contains(document.activeElement))) from.focus();
    };
  });
</script>

<div
  bind:this={el}
  class="mixer"
  role="dialog"
  aria-label={title}
  style:left="{pos.x}px"
  style:top="{pos.y}px"
  style:transform-origin="{W + ARROW}px {pos.at}px"
  style:--c={plain}
  style:--pure={pure}
  transition:grow|global
>
  <PopoverSkin d={outline} w={W} h={pos.h} />
  <div class="top">
    <b>{title}</b>
  </div>

  <div
    bind:this={field}
    class="field"
    role="slider"
    tabindex="0"
    aria-label="Strength and brightness"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={Math.round(hsv.s * 100)}
    aria-valuetext="{colorName(plain)}, strength {Math.round(hsv.s * 100)}%, brightness {Math.round(hsv.v * 100)}%"
    onpointerdown={down}
    onpointermove={(e) => held && field?.hasPointerCapture(e.pointerId) && at(e)}
    onkeydown={step}
  >
    <span class="knob" style:left="{hsv.s * 100}%" style:top="{(1 - hsv.v) * 100}%"></span>
  </div>

  <div class="mid">
    <div class="pair" role="group" aria-label="Before and now">
      <button disabled={was === undefined} aria-label="Go back to the color before" title="Before. Click to go back" style:background={was ?? "transparent"} onclick={goBack}></button>
      <span title="Now" style:background={target?.value == null || target.mixed ? "transparent" : hex}></span>
    </div>
    <div class="sliders">
      <input class="hue" type="range" aria-label="Hue" title="Hue" min="0" max="360" step="1" value={hsv.h} onpointerdown={hold} oninput={(e) => put({ h: +e.currentTarget.value })} onchange={ed.s.endLive} />
      {#if !target?.opaque}
        <input class="clear" type="range" aria-label="Opacity" title="Opacity" min="0" max="100" step="1" value={hsv.a * 100} onpointerdown={hold} oninput={(e) => setClear(+e.currentTarget.value, true)} onchange={ed.s.endLive} />
      {/if}
    </div>
  </div>

  <div class="codes">
    <label class="long"><span class="box">#<input value={plain.slice(1)} spellcheck="false" autocomplete="off" aria-label="Hex code" onchange={typedHex} /></span>Hex</label>
    {#each PARTS as [k, name] (k)}
      <label><span class="box"><input class="n" value={rgb[k]} inputmode="numeric" aria-label={name} onchange={(e) => typed(e, (n) => setPart(k, n), () => rgb[k])} onkeydown={(e) => nudge(e, (n, live) => setPart(k, n, live), rgb[k])} /></span>{k.toUpperCase()}</label>
    {/each}
    {#if !target?.opaque}
      <label class="wide"><span class="box"><input class="n" value={Math.round(hsv.a * 100)} inputmode="numeric" aria-label="Opacity percent" onchange={(e) => typed(e, setClear, () => Math.round(hsv.a * 100))} onkeydown={(e) => nudge(e, setClear, Math.round(hsv.a * 100))} /></span>Opacity</label>
    {/if}
  </div>

  <button class="save" disabled={!colors.now} onclick={() => colors.save(colors.now)}>
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    Save this color
  </button>
</div>

<style>
  button {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  button:focus-visible,
  .field:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .mixer {
    --check: repeating-conic-gradient(#d8d8dc 0 25%, #fff 0 50%) 0 0 / 10px 10px;
    transform: scale(var(--menu)); /* as the panel it opens from */
    position: fixed;
    z-index: 45;
    width: 292px;
    box-sizing: border-box;
    padding: 0 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    isolation: isolate; /* keeps PopoverSkin behind the rest */
    border-radius: 20px;
    color: var(--text-2);
  }
  .top {
    margin-bottom: -2px;
    padding: 13px 2px 0;
  }
  .top b {
    font-weight: 600;
    color: var(--text);
  }
  .field {
    position: relative;
    height: 190px;
    border-radius: 10px;
    background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), var(--pure);
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    touch-action: none;
  }
  .knob {
    position: absolute;
    width: 22px;
    height: 22px;
    margin: -11px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 3px solid #fff;
    background: var(--c);
    box-shadow:
      0 0 0 0.5px rgba(0, 0, 0, 0.35),
      0 1px 4px rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }
  .mid {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .pair {
    display: flex;
    flex: none;
    position: relative;
    width: 52px;
    height: 44px;
    border-radius: 9px;
    overflow: hidden;
    background: var(--check);
  }
  .pair::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.2));
    pointer-events: none;
  }
  .pair > * {
    flex: 1;
  }
  .pair button:focus-visible {
    outline-offset: -2px;
  }
  .sliders {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .sliders input {
    width: 100%;
  }
  .sliders input::-webkit-slider-runnable-track {
    height: 12px;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
  }
  .sliders input::-webkit-slider-thumb {
    width: 18px;
    height: 18px;
    margin-top: -3px;
  }
  .hue::-webkit-slider-runnable-track {
    background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  }
  .clear::-webkit-slider-runnable-track {
    background: linear-gradient(to right, transparent, var(--c)), var(--check);
  }
  .codes {
    display: flex;
    gap: 6px;
  }
  .codes label {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--text-4);
  }
  .codes .long {
    flex: 1.9;
  }
  .codes .wide {
    flex: 1.15;
  }
  .box {
    width: 100%;
    height: 28px;
    box-sizing: border-box;
    padding: 0 6px;
    display: flex;
    align-items: center;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.3));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    color: var(--text-5);
    font-size: 12px;
  }
  .box:focus-within {
    border-color: var(--azure);
  }
  .box input {
    flex: 1;
    min-width: 0;
    width: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 12px ui-monospace, Menlo, monospace;
    text-transform: uppercase;
  }
  .box .n {
    text-align: center;
  }
  .save {
    height: 30px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .save:hover:enabled {
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.14));
  }
  .save:disabled {
    opacity: 0.4;
  }
</style>
