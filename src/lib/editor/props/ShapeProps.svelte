<script lang="ts">
  import { keys } from "../../platform";
  import Bar from "./Bar.svelte";
  import Opacity from "./Opacity.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { DASHES, SHAPES } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const colors = $derived([colorOf(ed, "fill", "Fill", { allowNone: true }), colorOf(ed, "color", "Outline")]);
  const shape = $derived({ label: "Shape", value: ed.st.vals.shape as string, options: SHAPES, mixed: ed.st.mixed("shape"), pick: (id: string) => ed.s.setProp("shape", id) });
</script>

{#if !part || part === "colors"}<Tiles {ed} items={colors} pics={part ? [] : [shape]} shadow />{/if}
{#if part === "shape"}<Seg {ed} named label="Shape" key="shape" options={SHAPES} />{/if}
{#if !part || part === "shape"}
  <div class="pair">
    <Bar {ed} label="Outline" key="width" min={0} max={24} step={0.5} unit="pt" />
    <Opacity {ed} />
  </div>
  <Seg {ed} label="Outline style" key="dash" options={DASHES} />
  {#if ed.st.vals.shape === "polygon" && !ed.st.selected}<p class="note">{keys("Click each corner. Double-click, press Return or click the first corner to finish.")}</p>{/if}
{/if}
