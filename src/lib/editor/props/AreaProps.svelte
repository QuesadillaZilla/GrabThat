<script lang="ts">
  // The Select tool, and what it makes: lifted pieces and pasted images.
  import { keys } from "../../platform";
  import Opacity from "./Opacity.svelte";
  import { untrack } from "svelte";
  import Segments from "../panel/Segments.svelte";
  import Bar from "./Bar.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import WordPick from "./WordPick.svelte";
  import { AREA_FILLS, AREA_SHAPES, MODES, WHERE } from "./choices";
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
    { label: "Hole", value: style.fill, options: AREA_FILLS, pick: (id: string) => ed.s.setProp("fill", id) },
  ]);

  // What the wand selected last goes by its new settings.
  let wanted = "";
  $effect(() => {
    const now = `${style.tol} ${style.where}`;
    untrack(() => {
      if (wanted && wanted !== now) ed.paint.again();
      wanted = now;
    });
  });
</script>

{#if first && sel}
  {#if !part || part === "shadow"}<Tiles {ed} shadow />{/if}
  {#if !part || part === "shape"}
    <Opacity {ed} />
    <button class="btn" disabled={"w" in sel && sel.w === first.w && sel.h === first.h} onclick={() => ed.s.update(sel.id, first)}>Original size</button>
    <p class="note">{sel.type === "piece" ? "A piece lifted from the image. Delete it to leave the hole." : keys("A picture of its own. ⌘[ and ⌘] move it behind or in front of other things.")}</p>
  {/if}
{:else}
  {#if !part || part === "shape"}
    <Segments named big cols={3} label="Select with" value={style.shape} options={AREA_SHAPES} onpick={(id) => ed.s.setProp("shape", id)} />
    {#if style.shape === "wand"}
      <div class="gap"></div>
      <WordPick label="A click selects" value={style.where} options={WHERE} onpick={(id) => ed.s.setProp("where", id)} />
      <Bar {ed} label="Tolerance" key="tol" min={0} max={100} step={1} />
    {/if}
    <div class="apart"><WordPick label="Next selection" value={style.mode} options={MODES} icons onpick={(id) => ed.s.setProp("mode", id)} /></div>
  {/if}
  {#if !part}<Tiles {ed} items={color} {pics} shadow />{/if}
  {#if part === "shadow"}<Tiles {ed} shadow />{/if}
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
      <button class="btn" onclick={ed.paint.invert}>Invert</button>
      <button class="btn" onclick={ed.areaTool.deselect}>Deselect</button>
      <button class="btn" onclick={() => ed.pickTool("fill")}>Fill…</button>
      <button class="btn" onclick={ed.areaTool.cropToArea}>Crop to It</button>
    </div>
  {:else if !part}
    <p class="note">Hole is what shows where a piece was moved or deleted.</p>
  {/if}
{/if}

<style>
  /* What the next selection does is about any of the shapes above, so it's set apart from them. */
  .apart {
    margin: 12px 0;
    padding: 8px 0;
    border: solid var(--hair);
    border-width: 1px 0;
  }
</style>
