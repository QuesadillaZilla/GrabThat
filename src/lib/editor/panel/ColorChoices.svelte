<script lang="ts">
  // The colors of an open tile: rows to pick from, the dropper, the big picker's button and the
  // color's code.
  import { Menu } from "@tauri-apps/api/menu";
  import { onMount, tick } from "svelte";
  import CloseX from "../../CloseX.svelte";
  import Swatch from "./Swatch.svelte";
  import { still } from "../../motion";
  import { colorName } from "../styleNames";
  import { parseColor, toHex } from "../color";
  import { MAIN, type Colors, type ColorTab, type Target } from "../colors.svelte";

  let { colors, target, back }: { colors: Colors; target: Target; /** Escape: focus goes back to the tile. */ back?: () => void } = $props();

  const TABS: ColorTab[] = ["Colors", "Picture", "Recent", "Saved"];
  const list = $derived({ Colors: MAIN, Picture: colors.picture, Recent: colors.kept.recent, Saved: colors.kept.saved }[colors.tab]);
  const now = $derived(colors.now);
  const none = $derived(!target.mixed && target.value == null);

  // Another tool's panel closes them.
  onMount(() => {
    const { id } = target;
    return () => colors.gone(id);
  });

  /** A color just saved pops into its place. */
  let grid = $state<HTMLElement>();
  $effect(() => {
    const c = colors.fresh;
    if (!c) return;
    tick().then(() => {
      colors.fresh = null;
      const el = grid?.children[colors.kept.saved.indexOf(c)];
      el?.scrollIntoView({ block: "nearest" });
      if (!still()) el?.animate([{ transform: "scale(0.3)", opacity: 0 }, { transform: "scale(1.25)", opacity: 1, offset: 0.55 }, { transform: "scale(1)" }], { duration: 380, easing: "ease-out" });
    });
  });

  let hex = $state("");
  const code = $derived(now?.slice(1) ?? "");
  $effect(() => {
    hex = code;
  });
  function typed() {
    const c = parseColor(hex);
    if (c) colors.set(toHex(c));
    hex = code; // as it's written, or as it was
  }

  const say = (c: string) => {
    const name = colorName(c);
    return name ? `${name}, ${c}` : c;
  };

  /** The arrow keys go from one color to the next. */
  function move(e: KeyboardEvent) {
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(".c, .plus")];
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    all[all.indexOf(e.target as HTMLButtonElement) + by]?.focus();
  }
  const saved = $derived(colors.tab === "Saved");
  /** The Delete key. */
  function gone(e: KeyboardEvent, c: string) {
    if (!saved || (e.key !== "Backspace" && e.key !== "Delete")) return;
    e.preventDefault();
    e.stopPropagation();
    colors.forget(c);
  }
  async function menu(e: MouseEvent, c: string) {
    e.preventDefault();
    e.stopPropagation();
    const kept = colors.kept.saved.includes(c);
    const copy = { id: "copy", text: "Copy Code", action: () => colors.copy(c) };
    const m = await Menu.new({
      items: saved
        ? [copy, { id: "remove", text: "Remove", action: () => colors.forget(c) }]
        : [{ id: "save", text: kept ? "Already in Saved" : "Add to Saved", enabled: !kept, action: () => colors.save(c) }, copy],
    });
    await m.popup();
  }
  function esc(e: KeyboardEvent) {
    if (e.key !== "Escape" || colors.mixing || colors.dropping || !back) return;
    e.preventDefault();
    e.stopPropagation();
    colors.close();
    back();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="pick" role="group" aria-label="{target.label} colors" onkeydown={esc}>
  <div class="seg" role="group" aria-label="Which colors">
    {#each TABS as t (t)}
      <button class={{ on: colors.tab === t }} aria-pressed={colors.tab === t} onclick={() => (colors.tab = t)}>{t}</button>
    {/each}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div bind:this={grid} class="grid" role="group" aria-label={colors.tab} onkeydown={move}>
    {#each list as c (c)}
      <div class="cell">
        <button
          class={["c", { on: now === c }]}
          style:--c={c}
          aria-label={say(c)}
          aria-pressed={now === c}
          title={say(c)}
          onclick={() => colors.set(c)}
          oncontextmenu={(e) => menu(e, c)}
          onkeydown={(e) => gone(e, c)}
        ></button>
        {#if saved}<button class="x" tabindex="-1" title="Remove" aria-label="Remove {say(c)}" onclick={() => colors.forget(c)}><CloseX /></button>{/if}
      </div>
    {/each}
    {#if saved}
      <button class="plus" aria-label="Save this color" title="Save this color" disabled={!now} onclick={() => colors.save(now)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    {:else if !list.length}
      <span class="empty">{colors.tab === "Recent" ? "Colors you use show up here" : "No colors found"}</span>
    {/if}
  </div>
  <div class="row">
    <button class={["sq", "more", { on: colors.mixing }]} aria-label="Mix a color" aria-pressed={colors.mixing} title="Mix a color" onclick={() => (colors.mixing = !colors.mixing)}></button>
    <button class={["sq", { on: colors.dropping }]} aria-label="Pick a color from the picture" aria-pressed={colors.dropping} title="Pick a color from the picture  I" onclick={colors.startDrop}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 6.5l4.5 4.5M11 8.5L4.5 15v4.5H9L15.5 13M14.5 8l3-3.2a2.2 2.2 0 0 1 3.2 3.1L17.5 11" /></svg>
    </button>
    <label class="hex">#<input bind:value={hex} spellcheck="false" autocomplete="off" aria-label="{target.label} color code" placeholder={target.mixed ? "Mixed" : ""} onchange={typed} /></label>
    {#if target.allowNone}
      <button class={["none-btn", { on: none }]} aria-pressed={none} onclick={() => colors.set(null)}>{#if target.auto}<Swatch look="dot" auto value={null} open={false} />Auto{:else}<span></span>None{/if}</button>
    {/if}
  </div>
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
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .pick {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .seg {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.07));
  }
  .seg button {
    flex: 1;
    min-width: 0;
    height: 22px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-3);
  }
  .seg button.on {
    background: light-dark(#ffffff, #5a5a5e);
    color: var(--text);
  }
  .grid {
    display: grid;
    /* From the width only: WebKit can let square items push the columns wider. */
    grid-template-columns: repeat(8, minmax(0, 1fr));
    align-items: start;
    gap: 5px;
  }
  .cell {
    position: relative;
    display: grid;
  }
  /* Shows after a moment, so it doesn't flash by as you pass over the colors. */
  .x {
    position: absolute;
    z-index: 1;
    top: -6px;
    right: -6px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #55555a);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    color: var(--text-3);
    /* Hidden, not just clear: a quick click on the corner picks the color. */
    visibility: hidden;
    opacity: 0;
    transition: opacity 0.12s, visibility 0s;
  }
  .x :global(svg) {
    width: 7px;
    height: 7px;
  }
  .cell:hover .x {
    visibility: visible;
    opacity: 1;
    transition-delay: 0.25s;
  }
  .x:hover {
    background: #ff453a;
    color: #ffffff;
  }
  .c,
  .plus {
    width: 100%;
    min-width: 0;
    aspect-ratio: 1;
    border-radius: 5px;
  }
  .c {
    background:
      linear-gradient(var(--c), var(--c)),
      repeating-conic-gradient(#d8d8dc 0 25%, #fff 0 50%) 0 0 / 10px 10px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.2));
  }
  .c:hover {
    transform: scale(1.12);
  }
  .c.on,
  .c:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .plus {
    display: grid;
    place-items: center;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    color: var(--text-4);
  }
  .plus:hover:enabled {
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.14));
  }
  .plus:disabled {
    opacity: 0.4;
  }
  .empty {
    grid-column: 1 / -1;
    height: 26px;
    line-height: 26px;
    font-size: 12px;
    color: var(--text-5);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .sq {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    flex: none;
    display: grid;
    place-items: center;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .sq:hover {
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.14));
  }
  .sq.on {
    background: var(--soft);
  }
  .sq.more {
    background: conic-gradient(#ff3b30, #ffd60a, #30d158, #64d2ff, #0a84ff, #bf5af2, #ff3b30);
  }
  .sq.more.on {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .hex {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 26px;
    box-sizing: border-box;
    padding: 0 6px;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.3));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    color: var(--text-5);
    font-size: 12px;
  }
  .hex:focus-within {
    border-color: var(--azure);
  }
  .hex input {
    flex: 1;
    min-width: 0;
    width: 100%;
    padding: 0;
    background: none;
    border: none;
    outline: none;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 12px ui-monospace, Menlo, monospace;
    text-transform: uppercase;
  }
  .hex input::placeholder {
    text-transform: none;
    color: var(--text-5);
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
  .none-btn > span:empty {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.175), rgba(255, 255, 255, 0.25));
    background:
      linear-gradient(to top right, transparent calc(50% - 1px), #ff453a calc(50% - 1px), #ff453a calc(50% + 1px), transparent calc(50% + 1px)),
      #f2f2f7;
  }
</style>
