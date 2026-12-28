<script module lang="ts">
  import type { Ed } from "./ed.svelte";

  /** A capture's own density: the size it had on screen. */
  const ownPpi = (ed: Ed) => Math.round(72 * Math.max(1, ed.st.px));
  export const sizeSays = (ed: Ed) => `${ed.st.outW} × ${ed.st.outH}, ${ed.st.doc.canvas.ppi ?? ownPpi(ed)} ppi`;
</script>

<script lang="ts">
  // The finished picture's size in pixels, and its pixel density (PRD ED-33).
  import PxField from "../PxField.svelte";
  import { MAX_SIDE, PPI, printNote, sizeNote, typeSize } from "./size";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const c = $derived(st.doc.canvas);

  let locked = $state(true);

  function type(side: "w" | "h", v: number) {
    const next = typeSize(st.outer, c, side, v, locked);
    ed.s.commit((d) => Object.assign(d.canvas, next, { exact: true }));
  }

  const SIZES = $derived([
    { label: "100%", scale: 1 },
    { label: "50%", scale: 0.5 },
    { label: "1280 wide", scale: 1280 / st.outer.w },
  ]);
  const sizeNow = $derived(c.stretch === 1 ? SIZES.find((z) => Math.abs(z.scale - c.scale) < 1e-9) : undefined);
  const pick = (scale: number) => ed.s.commit((d) => Object.assign(d.canvas, { scale, stretch: 1, exact: scale !== 1 }));

  const ppi = $derived(c.ppi ?? ownPpi(ed));
  /** "Own" was picked, though the number may be one of the two. */
  let typing = $state(false);
  const custom = $derived(typing || (ppi !== 72 && ppi !== 144));
  const density = (v: number) => {
    if (v !== ppi) ed.s.setCanvas("ppi", v);
  };
</script>


<div class="row">
  <PxField label="W" name="Width in pixels" value={st.outW} max={MAX_SIDE} onset={(v) => type("w", v)} />
  <button class={["btn lock", { on: locked }]} aria-label="Keep proportions" aria-pressed={locked} title={locked ? "Proportions are kept" : "Width and height change separately"} onclick={() => (locked = !locked)}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11h14v9H5z" /><path d={locked ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"} /></svg>
  </button>
  <PxField label="H" name="Height in pixels" value={st.outH} max={MAX_SIDE} onset={(v) => type("h", v)} />
</div>
<div class="segs words" role="group" aria-label="Common sizes">
  {#each SIZES as z (z.label)}
    <button class={{ on: z === sizeNow }} aria-pressed={z === sizeNow} onclick={() => pick(z.scale)}>{z.label}</button>
  {/each}
</div>
<p class="note" role="status">{sizeNote(st.outer, c)}</p>
<div class="row">
  <span>Pixel density</span>
  <div class="segs words" role="group" aria-label="Pixel density">
    {#each [72, 144] as v (v)}
      <button
        class={{ on: !custom && ppi === v }}
        aria-pressed={!custom && ppi === v}
        onclick={() => {
          typing = false;
          density(v);
        }}>{v}</button
      >
    {/each}
    <button class={{ on: custom }} aria-pressed={custom} onclick={() => (typing = true)}>Own</button>
  </div>
</div>
{#if custom}<div class="row"><PxField label="" name="Pixels per inch" value={ppi} min={PPI.min} max={PPI.max} unit="ppi" onset={density} /></div>{/if}
<p class="note">{printNote({ w: st.outW, h: st.outH }, ppi)}</p>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .row > span {
    padding-left: 2px;
    font-weight: 500;
    white-space: nowrap;
  }
  .row .segs {
    flex: 1;
  }
  .lock {
    width: 28px;
    padding: 0;
    flex: none;
    display: grid;
    place-items: center;
  }
  .lock.on {
    background: var(--chosen);
    color: var(--text);
  }
</style>
