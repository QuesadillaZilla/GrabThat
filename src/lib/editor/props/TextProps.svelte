<script lang="ts">
  import Bar from "./Bar.svelte";
  import FontRow from "./FontRow.svelte";
  import Opacity from "./Opacity.svelte";
  import Tiles from "./Tiles.svelte";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  // Words in a box are a callout. Text that already has one keeps its Fill.
  const boxed = $derived(!!ed.st.vals.bg || ed.st.mixed("bg"));
  const colors = $derived([...(boxed ? [colorOf(ed, "bg", "Fill", { allowNone: true })] : []), colorOf(ed, "color", "Text"), colorOf(ed, "outline", "Outline", { allowNone: true })]);
</script>

{#if !part || part === "colors"}<Tiles {ed} items={colors} shadow />{/if}
{#if !part || part === "font"}
  <FontRow {ed} />
  <div class="pair">
    <Bar {ed} label="Outline" key="outlineWidth" min={0} max={10} step={0.5} unit="pt" off={!ed.st.vals.outline && "Pick an outline color first"} />
    <Opacity {ed} />
  </div>
{/if}
