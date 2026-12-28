<script lang="ts">
  import Bar from "./Bar.svelte";
  import Seg from "./Seg.svelte";
  import SwitchLine from "./SwitchLine.svelte";
  import Tiles from "./Tiles.svelte";
  import { LENSES } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const on = $derived(!!ed.st.vals.connect);
  const shape = $derived({ label: "Shape", value: ed.st.vals.shape as string, options: LENSES, mixed: ed.st.mixed("shape"), pick: (id: string) => ed.s.setProp("shape", id) });
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[colorOf(ed, "color", "Outline")]} pics={part ? [] : [shape]} shadow />{/if}
{#if part === "zoom"}<Seg {ed} named label="Shape" key="shape" options={LENSES} />{/if}
{#if !part || part === "zoom"}
  <Bar {ed} label="Zoom" key="zoom" min={1.25} max={6} step={0.25} unit="×" />
  <Bar {ed} label="Outline width" key="width" min={0} max={12} step={0.5} unit="pt" />
  <SwitchLine label="Connecting lines" {on} onflip={() => ed.s.setProp("connect", !on)} />
{/if}
