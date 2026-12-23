<script lang="ts">
  // Snagit-style colour tile: a label over a big swatch; the palette opens in a dropdown.
  import Dropdown from "./Dropdown.svelte";
  import { PALETTE } from "./icons";

  let {
    label,
    value,
    allowNone = false,
    compact = false,
    onpick,
  }: { label: string; value: string | null; allowNone?: boolean; compact?: boolean; onpick: (c: string | null) => void } = $props();

  const norm = (c: string | null) => c?.slice(0, 7).toUpperCase() ?? null;
  let hex = $state("");
  $effect(() => {
    hex = (norm(value) ?? "").replace("#", "");
  });

  function typed(close: () => void) {
    const h = hex.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(h)) {
      onpick("#" + h.toUpperCase());
      close();
    } else if (/^[0-9a-fA-F]{3}$/.test(h)) {
      onpick("#" + [...h].map((c) => c + c).join("").toUpperCase());
      close();
    }
  }
</script>

<div class={["tile", { compact }]}>
  {#if !compact}<span class="tl">{label}</span>{/if}
  <Dropdown label="{label}: {value ? norm(value) : 'none'}" cls={compact ? "cbtn" : "tbtn"} width={236}>
    {#snippet face()}
      <span class={["sw", { none: value == null }]} style:background={value ?? undefined}></span>
    {/snippet}
    {#snippet menu(close)}
      <div class="grid" role="group" aria-label="{label} colors">
        {#each PALETTE as c (c)}
          <button
            class={["c", { on: norm(value) === c, light: ["#FFFFFF", "#E5E5EA"].includes(c) }]}
            style:background={c}
            aria-label={c}
            title={c}
            onclick={() => {
              onpick(c);
              close();
            }}
          ></button>
        {/each}
      </div>
      <div class="row">
        {#if allowNone}
          <button
            class={["none-btn", { on: value == null }]}
            onclick={() => {
              onpick(null);
              close();
            }}><span class="sw none small"></span>None</button
          >
        {/if}
        <label class="hex">
          #<input
            bind:value={hex}
            maxlength="7"
            spellcheck="false"
            aria-label="{label} hex color"
            onkeydown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") typed(close);
            }}
          />
        </label>
        <label class="more" title="More colors">
          <input type="color" value={norm(value) ?? "#000000"} onchange={(e) => onpick(e.currentTarget.value.toUpperCase())} aria-label="{label}: more colors" />
        </label>
      </div>
    {/snippet}
  </Dropdown>
</div>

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
    min-width: 0;
  }
  .tl {
    font-size: 11px;
    color: var(--text-4);
    white-space: nowrap;
  }
  .tile :global(.tbtn) {
    width: 54px;
    height: 44px;
    flex-direction: column;
    gap: 2px;
    padding-top: 4px;
  }
  .tile :global(.cbtn) {
    height: 30px;
    padding: 0 6px;
  }
  .compact .sw {
    width: 20px;
    height: 18px;
    border-radius: 4px;
  }
  .sw {
    width: 28px;
    height: 24px;
    border-radius: 5px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.175), rgba(255, 255, 255, 0.25));
  }
  .sw.none {
    background:
      linear-gradient(to top right, transparent calc(50% - 1px), #ff453a calc(50% - 1px), #ff453a calc(50% + 1px), transparent calc(50% + 1px)),
      #f2f2f7;
  }
  .sw.small {
    width: 16px;
    height: 16px;
    border-radius: 4px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 5px;
  }
  .c {
    aspect-ratio: 1;
    border-radius: 5px;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.2);
  }
  .c.light {
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }
  .c:hover {
    transform: scale(1.12);
  }
  .c.on {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
  }
  .none-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    font-size: 12px;
  }
  .none-btn.on {
    box-shadow: inset 0 0 0 1.5px var(--azure);
  }
  .hex {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 26px;
    padding: 0 6px;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.3));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    color: var(--text-5);
    font-size: 12px;
  }
  .hex input {
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    outline: none;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 12px ui-monospace, Menlo, monospace;
    text-transform: uppercase;
  }
  .more {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: conic-gradient(#ff3b30, #ffd60a, #30d158, #64d2ff, #0a84ff, #bf5af2, #ff3b30);
    position: relative;
    flex-shrink: 0;
  }
  .more input {
    position: absolute;
    inset: 0;
    opacity: 0;
    width: 100%;
    height: 100%;
  }
</style>
