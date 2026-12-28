<script lang="ts">
  import Bar from "./Bar.svelte";
  import Opacity from "./Opacity.svelte";
  import Seg from "./Seg.svelte";
  import Tiles from "./Tiles.svelte";
  import { DASHES } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[colorOf(ed, "color", "Color")]} shadow />{/if}
{#if !part || part === "line"}
  <Seg {ed} label="Line" key="dash" options={DASHES} />
  <Bar {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
  <Opacity {ed} />
{/if}
