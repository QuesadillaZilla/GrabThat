<script lang="ts">
  // A number as a wide bar that fills up: click or drag anywhere on it, its number included, or use
  // the arrow keys. A double-click puts back the usual value, or on the number lets you type one.
  // `onstart`/`onend` bracket a drag so it's one undo step.
  import { tick } from "svelte";

  let {
    label,
    value,
    min,
    max,
    step = 1,
    unit = "",
    mixed = false,
    usual,
    icon,
    middle = false,
    onstart,
    oninput,
    onend,
    onback,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    /** The selected items differ in it. */
    mixed?: boolean;
    /** What a double-click puts it back to. While it's that, the bar is gray. */
    usual?: number;
    /** A drawing before the label (24 by 24): lines, and what's filled in. */
    icon?: { line: string; fill?: string };
    /** Fills from the middle. */
    middle?: boolean;
    onstart: () => void;
    oninput: (v: number) => void;
    onend: () => void;
    /** Takes back the drag or click that just ended, with no trace in the undo history. */
    onback: () => void;
  } = $props();

  /** Tenths, or hundredths for steps finer than that. */
  const fine = $derived(step < 0.1 ? 100 : 10);
  const tidy = (v: number) => Math.round(v * fine) / fine;
  const says = $derived(mixed ? "Mixed" : String(tidy(value)));
  const full = $derived(mixed ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min))));
  const from = $derived(middle && !mixed ? 0.5 : 0);
  const plain = $derived(!mixed && usual !== undefined && Math.abs(value - usual) < 0.005);
  let text = $state("");
  $effect(() => {
    text = says;
  });

  function put(v: number) {
    onstart();
    oninput(v);
    onend();
  }
  function commit() {
    const n = parseFloat(text);
    // Leaving the box (or Return) without typing a different number changes nothing.
    if (Number.isFinite(n) && text !== says) put(Math.min(max, Math.max(min, n)));
    text = says;
  }

  let number: HTMLElement;
  let box: HTMLInputElement;
  /** The pointer is over the number, which a double-click opens. */
  let near = $state(false);
  const overNumber = (e: MouseEvent) => {
    const r = number.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right;
  };
  /** How it was before the last press, and whether that press changed it. */
  let before = { value: 0, mixed: false };
  let moved = false;
  function down(e: MouseEvent) {
    if (e.button) return;
    if (e.detail === 2 && overNumber(e)) {
      e.preventDefault();
      type();
    } else if (e.detail === 2 && usual !== undefined) {
      e.preventDefault(); // or the slider would move to the pointer again
      put(usual);
    } else {
      before = { value, mixed };
      moved = false;
      onstart();
    }
  }
  /** The first click of the two moved the slider: it goes back, and the number opens. */
  async function type() {
    onend();
    if (moved) {
      moved = false;
      onback();
      // Nothing is selected, so there was no step to take back.
      if (!before.mixed && value !== before.value) put(before.value);
    }
    near = false;
    await tick();
    box.focus();
    box.select();
  }
</script>

<div class={["bar", { plain }]}>
  <i style:left="{Math.min(full, from) * 100}%" style:width="{Math.abs(full - from) * 100}%"></i>
  <input class="slide" type="range" {min} {max} {step} {value} aria-label={label} aria-valuetext={mixed ? "Mixed" : `${says}${unit}`} title={near ? "Double-click to type" : undefined} onmousedown={down} onmousemove={(e) => (near = overNumber(e))} onmouseleave={() => (near = false)} onkeydown={onstart} oninput={(e) => ((moved = true), oninput(+e.currentTarget.value))} onchange={onend} />
  <span class="lbl">
    {#if icon}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={icon.line} />{#if icon.fill}<path d={icon.fill} fill="currentColor" stroke="none" />{/if}</svg>{/if}{label}
  </span>
  <label class={["value", { near }]} bind:this={number}>
    <input
      bind:this={box}
      bind:value={text}
      style:width="{Math.max(1, text.length)}ch"
      inputmode="decimal"
      aria-label="{label} value"
      onfocus={(e) => e.currentTarget.select()}
      onkeydown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") text = says;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          text = String(Math.min(max, Math.max(min, tidy(value) + (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1))));
          commit();
        }
      }}
      onblur={commit}
    />{#if unit && !mixed}<span class={{ apart: unit === "pt" }}>{unit}</span>{/if}
  </label>
</div>

<style>
  .bar {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 28px;
    border-radius: 8px;
    background: var(--tile);
    overflow: hidden;
  }
  .bar:has(.slide:focus-visible) {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  i {
    position: absolute;
    inset-block: 0;
    background: var(--soft);
  }
  .bar:hover i {
    background: var(--soft-hover);
  }
  .plain i {
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.09));
  }
  .plain:hover i {
    background: light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.14));
  }
  /* The slider itself is there for the mouse, the keys and VoiceOver; the bar is what shows. */
  .slide {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
  }
  .slide::-webkit-slider-runnable-track {
    height: 100%;
  }
  .slide::-webkit-slider-thumb {
    width: 2px;
    height: 100%;
    margin: 0;
  }
  .lbl {
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    white-space: nowrap;
    padding-left: 9px;
    font-weight: 500;
    color: var(--text-2);
    pointer-events: none;
  }
  .value {
    position: relative;
    display: flex;
    align-items: center;
    height: 20px;
    margin-right: 4px;
    padding: 0 5px;
    border-radius: 5px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--text);
    pointer-events: none; /* the slider below has the mouse until the number is open */
  }
  .near {
    background: var(--tile-hover);
  }
  /* Open: a window in the bar, onto the panel's own color. */
  .value:focus-within {
    background: light-dark(#f5f5f7, #29292c);
    box-shadow: 0 0 0 1.5px var(--text-5);
    pointer-events: auto;
  }
  .value input {
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: inherit;
    font: inherit;
    font-variant-numeric: inherit;
    text-align: right;
    border-radius: 2px;
  }
  .bar .value input:focus-visible {
    outline: none; /* the box around it shows it's open */
  }
  .value input::selection {
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.11));
  }
  .apart {
    margin-left: 3px;
  }
</style>
