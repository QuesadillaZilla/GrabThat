<script lang="ts">
  // Highlight: a pen (the default), a straight line, or a shape you drag out, in a see-through color.
  import Bar from "./Bar.svelte";
  import Follow from "./Follow.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { canBe, HL_SHAPES, MARKS } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const draw = $derived((ed.st.vals.draw as string) ?? "pen");
  /** "Draw with" stays while the Highlight tool is in hand, even with the mark you just drew
      selected, so the panel doesn't change under you. */
  const showMode = $derived(!ed.st.selected || ed.st.tool === "highlighter");
  const shaped = $derived(draw === "shape");
  const pics = $derived([
    ...(showMode ? [{ label: "Draw with", value: draw, options: MARKS, pick: ed.s.pickMark }] : []),
    ...(shaped ? [{ label: "Shape", value: (ed.st.vals.shape as string) ?? "rect", options: canBe(ed, HL_SHAPES), mixed: ed.st.mixed("shape"), pick: ed.s.pickShape }] : []),
  ]);
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[colorOf(ed, "color", "Color")]} pics={part ? [] : pics} />{/if}
{#if part === "draw"}
  {#if showMode}<Seg {ed} named label="Draw with" key="draw" options={MARKS} onpick={ed.s.pickMark} />{/if}
  {#if shaped}<Seg {ed} named label="Shape" key="shape" options={canBe(ed, HL_SHAPES)} onpick={ed.s.pickShape} />{/if}
{/if}
{#if !part || part === "draw"}
  {#if !shaped}<Bar {ed} label="Width" key="width" min={4} max={48} step={1} unit="pt" />{/if}
  {#if showMode || shaped}<Follow {ed} />{/if}
{/if}
