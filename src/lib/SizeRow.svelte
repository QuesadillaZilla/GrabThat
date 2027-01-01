<script lang="ts">
  // A size in Settings, from Compact to Large: a few stops with a dot under each, and the usual one in
  // the middle. The editor's side menus and the Windows sidebar both have it.
  import { rangeFill } from "./range";

  let { id, label, note, size, usual, step, put }: { id: string; label: string; note?: string; size: number; usual: number; step: number; put: (size: number) => void } = $props();
  const stops = $derived([-2, -1, 0, 1, 2].map((i) => usual + i * step));
  const words = $derived.by(() => {
    const by = Math.round((size / usual - 1) * 100);
    return by ? `${Math.abs(by)}% ${by < 0 ? "smaller" : "bigger"}` : "Default";
  });
  const change = (v: number) => v !== size && put(v);
</script>

<div class="row">
  <div class="label"><label for={id}>{label}</label>{#if note}<p>{note}</p>{/if}</div>
  <span class="end" aria-hidden="true">Compact</span>
  <div class="track">
    <input {id} type="range" min={stops[0]} max={stops[4]} {step} value={size} aria-valuetext={words} title="Double-click for the default size" oninput={(e) => change(+e.currentTarget.value)} ondblclick={() => change(usual)} {@attach rangeFill(size)} />
    <div class="stops" aria-hidden="true">{#each stops as s (s)}<i class={{ on: s === size, usual: s === usual }}></i>{/each}</div>
  </div>
  <span class="end" aria-hidden="true">Large</span>
</div>

<style>
  .row {
    padding: 12px 14px 13px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  /* The lines between Settings' rows, as Settings.svelte draws them between its own. */
  :global(.row) + .row,
  .row + :global(.row) {
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .label {
    flex: 1;
    min-width: 0;
  }
  label {
    white-space: nowrap;
  }
  p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--text-5);
  }
  .end {
    font-size: 12px;
    color: var(--text-5);
  }
  .track {
    position: relative;
    width: 190px;
  }
  input {
    display: block;
    width: 100%;
    margin: 0;
  }
  /* A dot under each size it stops at, in line with the middle of the knob there. */
  .stops {
    position: absolute;
    left: 7px;
    right: 7px;
    top: calc(100% + 1px);
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }
  .stops i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--text-5);
    opacity: 0.55;
  }
  /* The default, in the middle. */
  .stops .usual {
    width: 5px;
    height: 5px;
    margin: -1px;
  }
  .stops .on {
    background: var(--azure);
    opacity: 1;
  }
</style>
