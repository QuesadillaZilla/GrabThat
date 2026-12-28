<script lang="ts">
  // The Select tool, and what it makes: lifted pieces and pasted images.
  import { keys } from "../../platform";
  import Opacity from "./Opacity.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { AREA_FILLS, AREA_SHAPES } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const st = $derived(ed.st);
  const sel = $derived(st.selected);
  const style = $derived(st.styles.area);
  /** Its size as it was, before any resizing. */
  const first = $derived(sel?.type === "piece" ? { w: sel.src.w, h: sel.src.h } : sel?.type === "picture" ? { w: sel.iw, h: sel.ih } : null);
  const color = $derived(style.fill === "color" ? [colorOf(ed, "color", "Color")] : []);
  const pics = $derived([
    { label: "Shape", value: style.shape, options: AREA_SHAPES, pick: (id: string) => ed.s.setProp("shape", id) },
    { label: "Hole", value: style.fill, options: AREA_FILLS, pick: (id: string) => ed.s.setProp("fill", id) },
  ]);
</script>

{#if first && sel}
  {#if !part || part === "shadow"}<Tiles {ed} shadow />{/if}
  {#if !part || part === "shape"}
    <Opacity {ed} />
    <button class="btn" disabled={"w" in sel && sel.w === first.w && sel.h === first.h} onclick={() => ed.s.update(sel.id, first)}>Original size</button>
    <p class="note">{sel.type === "piece" ? "A piece lifted from the image. Delete it to leave the hole." : keys("A pasted image. ⌘[ and ⌘] move it behind or in front of other things.")}</p>
  {/if}
{:else}
  {#if !part}<Tiles {ed} items={color} {pics} shadow />{/if}
  {#if part === "shadow"}<Tiles {ed} shadow />{/if}
  {#if part === "shape"}<Seg {ed} named label="Shape" key="shape" options={AREA_SHAPES} />{/if}
  {#if part === "hole"}
    <Seg {ed} named label="Hole" key="fill" options={AREA_FILLS} />
    {#if color.length}<Tiles {ed} items={color} />{/if}
    <p class="note">What shows where a piece was moved or deleted.</p>
  {/if}
  {#if st.area && (!part || part === "shape")}
    <div class="line">Selection<b>{st.area.w} × {st.area.h} px</b></div>
    <div class="pair">
      <button class="btn" onclick={ed.areaTool.copyArea}>Copy</button>
      <button class="btn" onclick={ed.areaTool.deleteArea}>Delete</button>
      <button class="btn" onclick={ed.areaTool.cropToArea}>Crop to Selection</button>
      <button class="btn" onclick={ed.areaTool.deselect}>Deselect</button>
    </div>
  {:else if !part}
    <p class="note">Drag over the image to select part of it. Hole is what shows where a piece was moved or deleted.</p>
  {/if}
{/if}
