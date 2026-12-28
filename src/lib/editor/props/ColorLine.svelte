<script lang="ts">
  // One color on a line of its own. Click it and its choices fold open below; again, or Escape,
  // and they fold away.
  import { getContext } from "svelte";
  import { sameForm } from "../color";
  import type { Colors } from "../colors.svelte";
  import Caret from "../panel/Caret.svelte";
  import Swatch from "../panel/Swatch.svelte";
  import Drawer from "./Drawer.svelte";
  import type { ColorOf } from "./colors";

  let { item }: { item: ColorOf } = $props();
  const colors = getContext<Colors>("colors");
  const open = $derived(colors.target?.id === item.id);
  const said = $derived(`${item.label}: ${item.mixes ? "mixed" : (sameForm(item.value) ?? "none")}`);
  let btn = $state<HTMLButtonElement>();
</script>

<button bind:this={btn} class={["line", { on: open }]} aria-label={said} title={said} aria-expanded={open} onclick={() => (open ? colors.close() : colors.open(item))}>
  {item.label}
  <span><Swatch look="dot" value={item.value} mixed={item.mixes} {open} /><Caret to={open ? "up" : "down"} /></span>
</button>
{#if open}<Drawer {item} back={() => btn?.focus()} />{/if}

<style>
  span {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-right: 5px;
  }
</style>
