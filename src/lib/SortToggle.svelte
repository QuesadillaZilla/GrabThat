<script lang="ts" module>
  import type { Sort } from "./library";

  const ALL: Sort[] = ["taken", "modified", "name", "pixels", "bytes"];

  /** The saved choice for one list (the Library or the editor's recent bar). */
  export const savedSort = (key: string): Sort => ALL.find((s) => s === localStorage.getItem(key)) ?? "taken";
  /** Oldest, smallest or A first. */
  export const savedUp = (key: string) => localStorage.getItem(`${key}.up`) === "yes";
</script>

<script lang="ts">
  // What captures are sorted by, saved per list: a menu in the Library, and in the editor's
  // recent bar (`compact`) two buttons, for when they were taken or last edited.
  import SizeSlider from "./SizeSlider.svelte";

  type Props = { value: Sort; up?: boolean; key: string; compact?: boolean; /** The card size, when there's no room for it outside. */ size?: { stops: number; at: number; set: (i: number) => void } };
  let { value = $bindable(), up = $bindable(false), key, compact = false, size }: Props = $props();

  const CHOICES: { id: Sort; label: string; short?: string; down: string; up: string }[] = [
    { id: "taken", label: "Date captured", short: "Captured", down: "Newest first", up: "Oldest first" },
    { id: "modified", label: "Recently modified", short: "Modified", down: "Newest first", up: "Oldest first" },
    { id: "name", label: "Name", down: "Z to A", up: "A to Z" },
    { id: "pixels", label: "Picture size", down: "Largest first", up: "Smallest first" },
    { id: "bytes", label: "File size", down: "Largest first", up: "Smallest first" },
  ];
  const now = $derived(CHOICES.find((c) => c.id === value)!);
  const says = $derived(`Sort: ${now.label}, ${(up ? now.up : now.down).toLowerCase()}`);

  let open = $state(false);
  let wrap = $state<HTMLElement>();
  let button = $state<HTMLButtonElement>();

  function way(u: boolean) {
    up = u;
    localStorage.setItem(`${key}.up`, u ? "yes" : "no");
  }
  function pick(s: Sort) {
    if (s === value) return;
    value = s;
    localStorage.setItem(key, s);
    way(s === "name"); // names start at A; everything else with the newest or largest
  }
  function close() {
    open = false;
    button?.focus();
  }
  function keydown(e: KeyboardEvent) {
    if (!open) return;
    e.stopPropagation(); // the captures behind don't hear it
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if ((e.target as Element).matches("input")) return;
      const all = [...wrap!.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
      const on = all.indexOf(document.activeElement as HTMLElement);
      all[e.key === "ArrowDown" ? (on + 1) % all.length : (on <= 0 ? all.length : on) - 1].focus();
    } else return;
    e.preventDefault();
  }
</script>

<svelte:window onpointerdown={(e) => { if (open && !wrap?.contains(e.target as Node)) open = false; }} />

{#snippet choice(label: string, on: boolean, act: () => void)}
  <button role="menuitemradio" aria-checked={on} onclick={() => { act(); close(); }}>
    <svg class="tick" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{#if on}<path d="M5 12.5l4.5 4.5L19 7" />{/if}</svg>{label}
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (keys for the menu inside) -->
<div class={["sort", { compact }]} role="group" aria-label="Sort by" bind:this={wrap} onkeydown={keydown}>
  <span class="label">Sort</span>
  {#if compact}
    {#each CHOICES.filter((c) => c.short) as c (c.id)}
      <button aria-pressed={value === c.id} class={{ on: value === c.id }} title={c.id === "taken" ? "Newest captures first" : "Most recently edited first"} onclick={() => pick(c.id)}>{c.short}</button>
    {/each}
  {:else}
    <button class="pop on" bind:this={button} aria-haspopup="menu" aria-expanded={open} aria-label={says} title={says} onclick={() => (open = !open)}>
      {now.label}
      <svg class={{ up }} width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v16M5 13l7 7 7-7" /></svg>
      <svg class="caret" width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
    </button>
    {#if open}
      <div class="menu" role="menu" aria-label="Sort by">
        {#each CHOICES as c (c.id)}{@render choice(c.label, value === c.id, () => pick(c.id))}{/each}
        <hr />
        {#each now.id === "name" ? [true, false] : [false, true] as u (u)}{@render choice(u ? now.up : now.down, up === u, () => way(u))}{/each}
        {#if size}<hr /><div class="cardsize"><span>Card size</span><SizeSlider {...size} /></div>{/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .sort {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    font-size: 12px;
  }
  .label {
    color: var(--text-5);
    margin-right: 6px;
  }
  button {
    font: inherit;
    color: var(--text-3);
    border: 0;
    background: none;
    cursor: default;
    height: 26px;
    padding: 0 10px;
    border-radius: 7px;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .compact button {
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
  }
  button:hover {
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  button.on {
    background: light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    color: var(--text);
    font-weight: 500;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  /* As wide as its longest name, so the slider beside it never moves. */
  .pop {
    width: 156px;
  }
  .caret {
    margin-left: auto;
  }
  svg {
    flex: none;
  }
  svg.up {
    transform: rotate(180deg);
  }
  .menu {
    position: absolute;
    z-index: 60;
    top: 32px;
    right: 0;
    min-width: 178px;
    padding: 5px;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.8), rgba(41, 41, 44, 0.78));
    -webkit-backdrop-filter: blur(64px) saturate(2.2);
    backdrop-filter: blur(64px) saturate(2.2);
    box-shadow: var(--glass-rim), 0 14px 36px light-dark(rgba(0, 0, 0, 0.18), rgba(0, 0, 0, 0.5));
  }
  .menu > button {
    width: 100%;
    height: 30px;
    padding: 0 10px 0 8px;
    gap: 8px;
    color: var(--text);
    font-size: 13px;
  }
  .menu > button:hover,
  .menu > button:focus-visible {
    background: var(--soft);
    outline: none;
  }
  .cardsize {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 3px 4px 3px 28px;
    font-size: 13px;
    color: var(--text);
    white-space: nowrap;
  }
  .cardsize span {
    margin-right: auto;
  }
  .tick {
    color: var(--azure);
  }
  hr {
    margin: 5px 10px;
    border: 0;
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.12));
  }
</style>
