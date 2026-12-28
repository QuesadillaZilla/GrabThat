<script lang="ts">
  import Bar from "./Bar.svelte";
  import Opacity from "./Opacity.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { SEQS, STEP_SHAPES } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const colors = $derived([colorOf(ed, "color", "Fill"), colorOf(ed, "textColor", "Number", { allowNone: true, auto: true })]);
  const shape = $derived({ label: "Shape", value: ed.st.vals.shape as string, options: STEP_SHAPES, mixed: ed.st.mixed("shape"), pick: (id: string) => ed.s.setProp("shape", id) });
</script>

{#if !part || part === "colors"}<Tiles {ed} items={colors} pics={part ? [] : [shape]} shadow />{/if}
{#if part === "number"}<Seg {ed} named label="Shape" key="shape" options={STEP_SHAPES} />{/if}
{#if !part || part === "number"}
  <Seg {ed} named big label="Count in" key="seq" options={SEQS} />
  <div class="pair">
    <Bar {ed} label="Size" key="size" min={8} max={60} step={1} unit="pt" />
    <Opacity {ed} />
  </div>
{/if}
