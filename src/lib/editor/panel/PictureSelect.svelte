<script lang="ts">
  // A dropdown of pictures (line styles, arrowheads, shapes…). As a "tile" it has a label
  // over a square button, like Snagit's Shape tile; as a "bar" it's a slim button for rows
  // such as start ▾ | line ▾ | end ▾; as a "row" it's a label then a wide button that shows the
  // picture and its name.
  import Dropdown from "./Dropdown.svelte";
  import type { Choice } from "./icons";

  let {
    label,
    value,
    options,
    onpick,
    variant = "bar",
    cols = 1,
    width = 180,
    grow = false,
  }: {
    label: string;
    value: string;
    options: Choice[];
    onpick: (id: string) => void;
    variant?: "tile" | "bar" | "row";
    cols?: number;
    width?: number;
    grow?: boolean;
  } = $props();
  const cur = $derived(options.find((o) => o.id === value) ?? options[0]);
</script>

{#snippet dd()}
  <Dropdown label="{label}: {cur?.label}" cls={variant === "tile" ? "tbtn pic" : variant === "row" ? "rbtn" : "bbtn"} {width}>
    {#snippet face()}
      <span class="face">{@html cur?.svg ?? ""}</span>
      {#if variant === "row"}<span class="rl">{cur?.label}</span>{/if}
    {/snippet}
    {#snippet menu(close)}
      <div class="opts" style:grid-template-columns="repeat({cols}, 1fr)" role="group" aria-label={label}>
        {#each options as o (o.id)}
          <button
            class={["o", { on: o.id === value, list: cols === 1 }]}
            role="menuitemradio"
            aria-checked={o.id === value}
            title={o.label}
            onclick={() => {
              onpick(o.id);
              close();
            }}
          >
            <span class="face">{@html o.svg}</span>
            {#if cols === 1}<span class="ol">{o.label}</span>{/if}
          </button>
        {/each}
      </div>
    {/snippet}
  </Dropdown>
{/snippet}

{#if variant === "tile"}
  <div class="tile">
    <span class="tl">{label}</span>
    {@render dd()}
  </div>
{:else if variant === "row"}
  <div class="row">
    <span class="rlbl">{label}</span>
    {@render dd()}
  </div>
{:else}
  <div class={["bar", { grow }]}>{@render dd()}</div>
{/if}

<style>
  /* Plain buttons: these components sit outside the editor's own button reset. */
  button {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
  }
  .tl {
    font-size: 11px;
    color: var(--text-4);
    white-space: nowrap;
  }
  .tile :global(.tbtn.pic) {
    width: 54px;
    height: 44px;
    flex-direction: column;
    gap: 2px;
    padding-top: 4px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
  }
  .rlbl {
    width: 70px;
    flex-shrink: 0;
    color: var(--text-3);
  }
  .row :global(.rbtn) {
    flex: 1;
    min-width: 0;
    height: 36px;
    justify-content: flex-start;
    gap: 10px;
    padding: 0 10px 0 8px;
  }
  .row :global(.rbtn .caret) {
    margin-left: auto;
  }
  .rl {
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar {
    display: flex;
    min-width: 0;
  }
  .bar.grow {
    flex: 1;
  }
  .bar :global(.bbtn) {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 6px;
  }
  .face {
    display: grid;
    place-items: center;
    color: light-dark(#1d1d1f, #f2f2f7);
    line-height: 0;
  }
  .opts {
    display: grid;
    gap: 3px;
  }
  .o {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 34px;
    padding: 4px 8px;
    border-radius: 7px;
  }
  .o.list {
    justify-content: flex-start;
  }
  .o:hover {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .o.on {
    background: rgba(30, 140, 255, 0.28);
    box-shadow: inset 0 0 0 1px rgba(30, 140, 255, 0.7);
  }
  .ol {
    font-size: 12.5px;
  }
</style>
