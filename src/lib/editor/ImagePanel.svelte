<script lang="ts">
  // The side panel's Image settings: one-click looks, the effects they're made of, the picture's
  // colors, and the size it's saved at.
  import { noAdjust } from "./adjust";
  import ImageColors, { changedColors } from "./ImageColors.svelte";
  import ImageEffects, { effectOf, NO_EFFECT } from "./ImageEffects.svelte";
  import ImageRows from "./ImageRows.svelte";
  import ImageSize, { sizeSays } from "./ImageSize.svelte";
  import Section from "./panel/Section.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const plain = $derived(effectOf(ed) === NO_EFFECT);
  const changed = $derived(changedColors(ed));
</script>

{#snippet remove()}
  {#if !plain}<button class="link" title="Take every effect off" onclick={() => ed.s.applyEffect(NO_EFFECT)}>Remove</button>{/if}
{/snippet}
{#snippet reset()}
  {#if changed}<button class="link" onclick={() => ed.s.setAdjust(noAdjust())}>Reset all</button>{/if}
{/snippet}

<Section id="effects" icon="effects" title="Quick Effects" action={remove}><ImageEffects {ed} /></Section>
<Section icon="shared" title="Image"><ImageRows {ed} /></Section>
<Section id="colors" closed icon="colors" title="Colors" says={changed ? `${changed} changed` : undefined} action={reset}><ImageColors {ed} /></Section>
<Section id="size" closed icon="size" title="Size" says={sizeSays(ed)}><ImageSize {ed} /></Section>
