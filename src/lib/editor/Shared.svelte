<script lang="ts">
  // What several items of different kinds have in common.
  import Bar from "./props/Bar.svelte";
  import Opacity from "./props/Opacity.svelte";
  import Swatches from "./props/Swatches.svelte";
  import Tiles from "./props/Tiles.svelte";
  import { colorOf } from "./props/colors";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  /** Whether any of them has a setting. */
  const has = (key: string) => ed.st.shared(key).length > 0;
  const [color, width, opacity] = $derived([has("color"), has("width"), has("opacity")]);
</script>

{#snippet swatches()}<Swatches {ed} key="color" />{/snippet}

{#if color || has("shadow")}<Tiles {ed} items={color ? [colorOf(ed, "color", "Color")] : []} middle={color ? swatches : undefined} shadow={has("shadow")} />{/if}
<div class="pair">
  {#if width}<div class={{ all: !opacity }}><Bar {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" /></div>{/if}
  {#if opacity}<div class={{ all: !width }}><Opacity {ed} /></div>{/if}
</div>
