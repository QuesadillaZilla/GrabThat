<script lang="ts">
  import Bar from "./Bar.svelte";
  import Follow from "./Follow.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { canBe, SPOTS } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const shape = $derived({ label: "Shape", value: (ed.st.vals.shape as string) ?? "rect", options: canBe(ed, SPOTS), mixed: ed.st.mixed("shape"), pick: ed.s.pickShape });
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[colorOf(ed, "dim", "Surround")]} pics={part ? [] : [shape]} />{/if}
{#if part === "shape"}<Seg {ed} named label="Shape" key="shape" options={canBe(ed, SPOTS)} onpick={ed.s.pickShape} />{/if}
{#if !part || part === "shape"}
  <Bar {ed} label="Darkness" key="dimOpacity" min={0} max={95} step={5} pct />
  <Bar {ed} label="Blur" key="blur" min={0} max={20} step={1} unit="pt" />
  <Follow {ed} />
{/if}
