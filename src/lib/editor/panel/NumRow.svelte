<script lang="ts">
  import { rangeFill } from "$lib/range";
  // Snagit-style number row: label, slider and a box you can type into. `onstart`/`onend`
  // bracket a drag so it's one undo step.
  let {
    label,
    value,
    min,
    max,
    step = 1,
    unit = "",
    onstart,
    oninput,
    onend,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    onstart: () => void;
    oninput: (v: number) => void;
    onend: () => void;
  } = $props();

  const shown = $derived(Math.round(value * 10) / 10);
  let text = $state("");
  $effect(() => {
    text = String(shown);
  });

  function commit() {
    const n = parseFloat(text);
    if (!Number.isFinite(n)) {
      text = String(shown);
      return;
    }
    // Leaving the box (or Return) without typing a different number changes nothing.
    if (text === String(shown)) return;
    const v = Math.min(max, Math.max(min, n));
    onstart();
    oninput(v);
    onend();
    text = String(Math.round(v * 10) / 10);
  }
</script>

<div class="nr">
  <span class="lbl">{label}</span>
  <input
    class="range"
    type="range"
    {min}
    {max}
    {step}
    {value}
    {@attach rangeFill(value)}
    aria-label={label}
    onpointerdown={onstart}
    onkeydown={onstart}
    oninput={(e) => oninput(+e.currentTarget.value)}
    onchange={onend}
  />
  <label class="box">
    <input
      bind:value={text}
      inputmode="decimal"
      aria-label="{label} value"
      onkeydown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          text = String(Math.min(max, Math.max(min, shown + (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1))));
          commit();
        }
      }}
      onblur={commit}
    />{#if unit}<span class="u">{unit}</span>{/if}
  </label>
</div>

<style>
  .nr {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
  }
  .lbl {
    width: 70px;
    flex-shrink: 0;
    color: var(--text-3);
  }
  .range {
    flex: 1;
    min-width: 0;
  }
  .box {
    display: flex;
    align-items: center;
    width: 54px;
    height: 24px;
    padding: 0 6px;
    border-radius: 6px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.3));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    flex-shrink: 0;
  }
  .box:focus-within {
    border-color: var(--azure);
  }
  .box input {
    flex: 1;
    min-width: 0;
    width: 100%;
    background: none;
    border: none;
    outline: none;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 12px -apple-system, sans-serif;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .u {
    margin-left: 2px;
    color: var(--text-5);
    font-size: 11px;
  }
</style>
