<script lang="ts">
  // A row of pictures to pick one from, all in sight. `named` writes each one's name under it.
  import type { Choice } from "./icons";

  let {
    label,
    value,
    options,
    mixed = false,
    named = false,
    big = false,
    cols,
    onpick,
  }: { label: string; value: string; options: Choice[]; /** The selected items differ in it. */ mixed?: boolean; named?: boolean; /** Larger, each on a tile. */ big?: boolean; /** In rows of this many. */ cols?: number; onpick: (id: string) => void } = $props();
</script>

<div class={["segs", { named, big, wraps: cols }]} style:--n={cols ?? options.length} role="group" aria-label={mixed ? `${label}: mixed` : label}>
  {#each options as o (o.id)}
    <button class={{ on: !mixed && o.id === value }} aria-label={o.label} aria-pressed={!mixed && o.id === value} title={o.label} onclick={() => onpick(o.id)}>
      {@html o.svg}
      {#if named}<span>{o.name ?? o.label}</span>{/if}
    </button>
  {/each}
</div>
