<script lang="ts">
  // A choice of pictures behind a button that shows the one in use: a slim one, or a square tile
  // with its name under it. The menu is as wide as the row the button is in.
  import Caret from "./Caret.svelte";
  import Dropdown from "./Dropdown.svelte";
  import type { Choice } from "./icons";
  import Segments from "./Segments.svelte";

  let {
    label,
    value,
    options,
    other,
    mixed = false,
    tile = false,
    onpick,
  }: {
    label: string;
    value: string;
    options: Choice[];
    /** What the button shows when the one in use can't be picked anymore. */
    other?: Choice;
    /** The selected items differ in it. */
    mixed?: boolean;
    tile?: boolean;
    onpick: (id: string) => void;
  } = $props();
  const cur = $derived(options.find((o) => o.id === value) ?? other ?? options[0]);
</script>

<Dropdown label="{label}: {mixed ? 'mixed' : cur?.label}" cls={tile ? "tile" : "drop"} within={tile ? ".tl" : ".drops"} role="dialog">
  {#snippet face()}
    {#if tile}
      <span class="box">{#if mixed}<span class="mixed">Mixed</span>{:else}{@html cur?.svg ?? ""}{/if}</span>
      <span class="name">{label}<Caret /></span>
    {:else}
      {#if mixed}<span class="mixed">Mixed</span>{:else}{@html cur?.svg ?? ""}{/if}
      <Caret />
    {/if}
  {/snippet}
  {#snippet menu(close)}
    <small>{label}</small>
    <Segments
      named
      {label}
      {value}
      {mixed}
      {options}
      cols={options.length % 4 === 0 ? 4 : options.length < 3 ? options.length : 3}
      onpick={(id) => {
        onpick(id);
        close();
      }}
    />
  {/snippet}
</Dropdown>

<style>
  .mixed {
    font-size: 11px;
    color: var(--text-4);
  }
  small {
    display: block;
    padding: 0 4px 2px;
    font-size: 11px;
    color: var(--text-5);
  }
</style>
