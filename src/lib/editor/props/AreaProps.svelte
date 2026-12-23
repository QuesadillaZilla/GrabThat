<script lang="ts">
  // The Select tool, and what it makes: lifted pieces and pasted images.
  import ColorTile from "../panel/ColorTile.svelte";
  import PictureSelect from "../panel/PictureSelect.svelte";
  import ShadowTile from "../panel/ShadowTile.svelte";
  import { keys } from "../../platform";
  import Opacity from "./Opacity.svelte";
  import Shadow from "./Shadow.svelte";
  import { AREA_FILLS, AREA_SHAPES } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const sel = $derived(ed.st.selected);
  const style = $derived(ed.st.styles.area);
  const set = (k: string, v: unknown) => ed.s.setProp(k, v);
</script>

{#if sel?.type === "piece"}
  <div class="tiles"><Shadow {ed} /></div>
  <Opacity {ed} />
  <div class="checks">
    <button class="btn" disabled={sel.w === sel.src.w && sel.h === sel.src.h} onclick={() => ed.s.update(sel.id, { w: sel.src.w, h: sel.src.h })}>Original size</button>
  </div>
  <p class="note">A piece lifted from the image. Delete it to leave the hole.</p>
{:else if sel?.type === "picture"}
  <div class="tiles"><Shadow {ed} /></div>
  <Opacity {ed} />
  <div class="checks">
    <button class="btn" disabled={sel.w === sel.iw && sel.h === sel.ih} onclick={() => ed.s.update(sel.id, { w: sel.iw, h: sel.ih })}>Original size</button>
  </div>
  <p class="note">{keys("A pasted image. ⌘[ and ⌘] move it behind or in front of other things.")}</p>
{:else}
  <div class="tiles">
    <PictureSelect variant="tile" label="Shape" value={style.shape} options={AREA_SHAPES} onpick={(id) => set("shape", id)} width={170} />
    <PictureSelect variant="tile" label="Fill hole" value={style.fill} options={AREA_FILLS} onpick={(id) => set("fill", id)} width={190} />
    {#if style.fill === "color"}<ColorTile label="Color" value={style.color} onpick={(c) => c && set("color", c)} />{/if}
    <ShadowTile label="Piece shadow" value={style.shadow} onpick={(sh) => set("shadow", sh)} />
  </div>
  {#if ed.st.area}
    <div class="prop"><span class="lbl">Selection</span><span class="num wide">{ed.st.area.w} × {ed.st.area.h} px</span></div>
    <div class="grid2">
      <button class="btn" onclick={ed.areaTool.copyArea}>Copy</button>
      <button class="btn" onclick={ed.areaTool.deleteArea}>Delete</button>
      <button class="btn" onclick={ed.areaTool.cropToArea}>Crop to selection</button>
      <button class="btn" onclick={ed.areaTool.deselect}>Deselect</button>
    </div>
  {:else}
    <p class="note">{keys("Drag over the image to select part of it. Drag inside the selection to move it, or press ⌫ to delete it. ⌘A selects everything.")}</p>
  {/if}
{/if}
