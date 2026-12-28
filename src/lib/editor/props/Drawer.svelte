<script lang="ts">
  // The choices of an open color, folded open under it.
  import { getContext, untrack } from "svelte";
  import { slide } from "svelte/transition";
  import { still } from "../../motion";
  import type { Colors } from "../colors.svelte";
  import ColorChoices from "../panel/ColorChoices.svelte";
  import type { ColorOf } from "./colors";

  let { item, back }: { item: ColorOf | undefined; back: () => void } = $props();
  // While it folds away there's no open color any more, so it goes on showing the last one.
  let shown = $state.raw(untrack(() => item!));
  $effect.pre(() => {
    if (item) shown = item;
  });
  const colors = getContext<Colors>("colors");
</script>

<div class="drawer" transition:slide={{ duration: still() ? 0 : 160 }} onintroend={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}>
  {#key shown.id}<ColorChoices {colors} target={shown} {back} />{/key}
</div>
