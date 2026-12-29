<script lang="ts">
  // The Stamp tool: search, groups, the ones used last, your own, and their color and size.
  import CloseX from "../../CloseX.svelte";
  import { faint } from "../preview";
  import { findStamps, STAMP_COLOR, STAMP_GROUPS, stampOf, STAMPS, takesColor, type StampGroup } from "../stamps";
  import Bar from "./Bar.svelte";
  import Opacity from "./Opacity.svelte";
  import StampFace from "./StampFace.svelte";
  import Tiles from "./Tiles.svelte";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const value = $derived(ed.st.vals.value);

  const color = $derived((ed.st.vals.color as string) ?? STAMP_COLOR);
  /** A near-white or near-black drawing would vanish on the panel. */
  const tone = $derived(faint("pen", { ...ed.st.styles.pen, color }));

  /** The kinds, each with its drawing. "Custom" are the ones you've added yourself. */
  const KINDS: Record<"All" | StampGroup | "Custom", string> = {
    All: "M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z",
    Marks: "M4.5 12.5l5 5L19.5 7",
    Arrows: "M4 12h15M13 6l6 6-6 6",
    Pointers: "M6 3.5l12 7.5-5.5 1.5L10 18z",
    People: "M12 4a4 4 0 1 0 .01 0zM4.5 20.5c.5-4.5 3.5-6.5 7.5-6.5s7 2 7.5 6.5",
    Things: "M4 8l8-4.5L20 8v8.5L12 21l-8-4.5zM4 8l8 4.5L20 8M12 12.5V21",
    Badges: "M4 7.5h16v9H4zM8 12h8",
    Emoji: "M12 3.5a8.5 8.5 0 1 0 .01 0zM9 10v.01M15 10v.01M8.5 14c1.8 2.5 5.2 2.5 7 0",
    Custom: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9v.01",
  };

  let find = $state("");
  let kind = $state("All");
  let list = $state<HTMLDivElement>();
  const asked = $derived(find.trim() !== "");
  const found = $derived(findStamps(find));
  const recent = $derived(ed.ownStamps.recent.filter((s) => (s.startsWith("own:") ? ed.ownStamps.ids.includes(s.slice(4)) : stampOf(s))));

  function show(k: string) {
    kind = k;
    find = "";
    list!.scrollTop = 0;
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && found.length) ed.s.setProp("value", found[0].id);
    else if (e.key === "ArrowDown") list!.querySelector<HTMLElement>(".stamp")?.focus();
    else if (e.key === "Escape" && find) find = "";
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  /** The arrow keys go from one stamp to the next. */
  function move(e: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -6, ArrowDown: 6 }[e.key];
    if (!by) return;
    const all = [...list!.querySelectorAll<HTMLElement>(".stamp")];
    const i = all.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    all[Math.max(0, Math.min(all.length - 1, i + by))].focus();
  }

  const own = $derived(ed.ownStamps.ids.map((id) => ({ id, s: `own:${id}` })));
  let adding = $state(false);

  /** Adds stamps from image files, and picks the last one to place next. */
  async function add() {
    const { st } = ed;
    adding = true;
    try {
      const got = await ed.ownStamps.add(false);
      if (!got.length) return;
      if (st.tool === "stamp") {
        st.selectedId = null; // or the panel would still show the stamp that's selected
        st.styles.stamp.value = `own:${got.at(-1)}`;
        ed.scene.render();
      }
      st.flash(got.length > 1 ? `Added ${got.length} stamps` : "Stamp added", 3000);
    } catch (e) {
      st.flash(String(e), 4000);
    } finally {
      adding = false;
    }
  }

  async function forget(id: string) {
    const { st } = ed;
    const failed = (e: unknown) => st.flash(`Couldn't save your stamps: ${e}`, 5000);
    const at = ed.ownStamps.ids.indexOf(id);
    try {
      await ed.ownStamps.remove(id);
      if (st.styles.stamp.value === `own:${id}`) st.styles.stamp.value = STAMPS[0].id;
      st.flash("Stamp removed", 8000, () => {
        ed.ownStamps.putBack(id, at).then(() => st.flash("Put back"), failed);
      });
    } catch (e) {
      failed(e);
    }
  }
</script>

{#snippet tile(s: string, name: string)}
  <button class={["stamp", takesColor(s) && tone, { on: value === s, long: s.startsWith("badge:") }]} title={name} aria-label={name} aria-pressed={value === s} onclick={() => ed.s.setProp("value", s)}><StampFace value={s} {color} /></button>
{/snippet}

{#snippet yours(withAdd: boolean)}
  <div class="stamps">
    {#each own as { id, s }, i (id)}
      <div class="own">
        {@render tile(s, `Your stamp ${i + 1}`)}
        <button class="x" title="Remove this stamp" aria-label="Remove your stamp {i + 1}" onclick={() => forget(id)}><CloseX /></button>
      </div>
    {/each}
    {#if withAdd}
      <button class="stamp add" disabled={adding} title="Add your own stamp from an image" aria-label="Add your own stamp" onclick={add}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
      </button>
    {/if}
  </div>
{/snippet}

{#if !part || part === "stamp"}
  <div class="find">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 .01 0zM15.5 15.5L20 20" /></svg>
    <input type="text" placeholder="Search stamps, such as tick" aria-label="Search stamps" autocomplete="off" spellcheck="false" bind:value={find} oninput={() => (list!.scrollTop = 0)} {onkeydown} />
  </div>
  <div class="kinds" role="group" aria-label="Which stamps">
    {#each Object.entries(KINDS) as [k, d] (k)}
      <button class={{ on: !asked && kind === k }} aria-pressed={!asked && kind === k} onclick={() => show(k)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{k}
      </button>
    {/each}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class={["list", { short: part }]} role="group" aria-label="Stamps" bind:this={list} onkeydown={move}>
    {#if asked}
      {#if found.length}
        <div class="stamps">{#each found as s (s.id)}{@render tile(s.id, s.name)}{/each}</div>
      {:else}
        <p class="note">Nothing by that name. Try a plainer word.</p>
      {/if}
    {:else if kind === "Custom"}
      {@render yours(true)}
      <p class="note">Click + to turn an image into a stamp.</p>
    {:else}
      {#if kind === "All" && recent.length}
        <h3>Recent</h3>
        <div class="stamps">{#each recent as s (s)}{@render tile(s, stampOf(s)?.name ?? "Your stamp")}{/each}</div>
      {/if}
      {#each STAMP_GROUPS as g (g)}
        {#if kind === "All" || kind === g}
          {#if kind === "All"}<h3>{g}</h3>{/if}
          <div class="stamps">{#each STAMPS.filter((s) => s.group === g) as s (s.id)}{@render tile(s.id, s.name)}{/each}</div>
        {/if}
      {/each}
      {#if kind === "All" && own.length}
        <h3>Custom</h3>
        {@render yours(false)}
      {/if}
    {/if}
  </div>
{/if}
{#if !part || part === "colors"}
  <!-- An emoji and a picture of your own have their own colors. -->
  <Tiles {ed} items={takesColor(value) ? [colorOf(ed, "color", "Color")] : []} shadow />
{/if}
{#if !part || part === "size"}
  <div class="pair">
    <Bar {ed} label="Size" key="size" min={16} max={160} step={1} unit="pt" />
    <Opacity {ed} />
  </div>
{/if}

<style>
  .find {
    flex: none;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 28px;
    padding: 0 9px;
    border-radius: 8px;
    color: var(--text-4);
    background: var(--tile);
  }
  .find:focus-within {
    box-shadow: 0 0 0 2px rgba(30, 140, 255, 0.6);
  }
  .find input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    font: inherit;
    color: var(--text);
    background: none;
  }
  .kinds {
    flex: none;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
  }
  .kinds button {
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 7px;
    font: inherit;
    font-weight: 500;
    color: var(--text-2);
    background: none;
    cursor: default;
  }
  .kinds svg {
    flex: none;
    color: var(--text-4);
  }
  .kinds button:hover {
    background: var(--tile);
  }
  .kinds button.on {
    background: var(--picked);
    color: var(--text);
  }
  .kinds .on svg {
    color: inherit;
  }
  .kinds button:focus-visible {
    outline: 2px solid var(--azure);
  }
  /* It scrolls by itself, so the color and size below stay in reach. */
  .list {
    flex: 1;
    min-height: 130px;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-block: 1px solid var(--hair);
  }
  .list.short {
    height: 230px;
    flex: 0 1 auto;
    border-bottom: 0;
  }
  h3 {
    margin: 0;
    padding: 8px 2px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-4);
  }
  .stamps {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 4px;
    padding: 4px 9px 4px 0; /* the scroll bar comes over the right */
  }
  .stamp.long {
    grid-column: span 2;
    aspect-ratio: auto;
    min-height: 32px;
  }
  .stamp.pale {
    background: light-dark(#8e8e93, transparent);
  }
  .stamp.dark {
    background: light-dark(transparent, #aeaeb2);
  }
  .stamp:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -1px;
  }
  .stamp {
    min-width: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    border: 0;
    cursor: default;
    aspect-ratio: 1;
    border-radius: 8px;
    background: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
  }
  .x:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .own {
    position: relative;
    display: grid;
  }
  .x {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #55555a);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    color: var(--text-3);
    opacity: 0;
  }
  .x :global(svg) {
    width: 8px;
    height: 8px;
  }
  .own:hover .x,
  .x:focus-visible {
    opacity: 1;
  }
  .stamp.add {
    background: none;
    border: 1px dashed var(--text-5);
    color: var(--text-3);
  }
  .stamp:hover {
    background: var(--tile);
  }
  .stamp.on {
    background: var(--chosen);
  }
</style>
