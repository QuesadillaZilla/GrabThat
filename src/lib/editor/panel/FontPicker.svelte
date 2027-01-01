<script lang="ts">
  // The font menu: GrabThat's own eight, the ones used lately, then every font on the Mac, each
  // in its own look. Only the rows in sight are made, so it opens at once however many there are.
  import { names } from "../../names";
  import { FONTS, fontCss, fontName } from "../doc";
  import { fonts } from "../fonts.svelte";
  import { untrack } from "svelte";
  import Dropdown from "./Dropdown.svelte";

  let { value, mixed = false, onpick }: { value: string; mixed?: boolean; onpick: (font: string) => void } = $props();

  const ROW = 30;
  const TALL = 300;
  let find = $state("");
  let top = $state(0);
  /** The font the arrow keys are on. */
  let at = $state(-1);
  let list = $state<HTMLDivElement>();

  type Row = { head: string } | { font: string; name: string };
  const rows = $derived.by<Row[]>(() => {
    const q = find.trim().toLowerCase();
    const group = (head: string, all: string[]): Row[] => {
      const some = all.map((font) => ({ font, name: fontName(font) })).filter((f) => f.name.toLowerCase().includes(q));
      return some.length ? [{ head }, ...some] : [];
    };
    return [...group("Favorites", FONTS.map((f) => f.id)), ...(q ? [] : group("Used lately", fonts.recent)), ...group("All fonts", fonts.all ?? [])];
  });
  const from = $derived(Math.max(0, Math.floor(top / ROW) - 3));
  const seen = $derived(rows.slice(from, from + Math.ceil(TALL / ROW) + 6));
  const isFont = (i: number) => !!rows[i] && "font" in rows[i];

  /** Picture fonts would spell their own names in pictures. */
  const look = (font: string) => (/dingbats|wingdings|webdings|symbol|braille|emoji/i.test(font) ? "" : fontCss(font));

  function go(by: number) {
    let i = at + by;
    while (rows[i] && !isFont(i)) i += by;
    if (!rows[i]) return;
    at = i;
    if (!list) return;
    if (i * ROW < list.scrollTop + ROW) list.scrollTop = (i - 1) * ROW;
    else if ((i + 1) * ROW > list.scrollTop + TALL) list.scrollTop = (i + 1) * ROW - TALL;
  }

  function pick(font: string, close: () => void) {
    fonts.used(font);
    onpick(font);
    close();
  }

  /** Each time it opens: an empty search, with the font in use in sight. */
  function opened(input: HTMLInputElement) {
    fonts.load();
    find = "";
    at = rows.findLastIndex((r) => "font" in r && r.font === value);
    top = 0;
    // Once it's in its place, or the page would scroll to it.
    requestAnimationFrame(() => {
      input.focus({ preventScroll: true });
      if (list && at * ROW > TALL - ROW) list.scrollTop = at * ROW - TALL / 2;
    });
  }
</script>

<Dropdown label="Font: {mixed ? 'mixed' : fontName(value)}" cls="bbtn" width={264} updown>
  {#snippet face()}
    <span class="now" style:font-family={mixed ? "" : look(value)}>{mixed ? "Mixed" : fontName(value)}</span>
  {/snippet}
  {#snippet menu(close)}
    <input
      {@attach (el) => untrack(() => opened(el))}
      class="find"
      type="text"
      placeholder="Search {FONTS.length + (fonts.all?.length ?? 0)} fonts"
      aria-label="Search fonts"
      autocomplete="off"
      spellcheck="false"
      bind:value={find}
      oninput={() => {
        if (list) list.scrollTop = 0;
        at = rows.findIndex((r) => "font" in r);
      }}
      onkeydown={(e) => {
        const r = rows[at];
        if (e.key === "ArrowDown") go(1);
        else if (e.key === "ArrowUp") go(-1);
        else if (e.key === "Enter" && r && "font" in r) pick(r.font, close);
        else return;
        e.preventDefault();
      }}
    />
    <div class="list" bind:this={list} style:height="{Math.min(TALL, Math.max(1, rows.length) * ROW)}px" onscroll={(e) => (top = e.currentTarget.scrollTop)}>
      {#if rows.length}
        <div style:height="{rows.length * ROW}px" style:padding-top="{from * ROW}px" class="all">
          {#each seen as r, i (from + i)}
            {#if "head" in r}
              <div class="head">{r.head}</div>
            {:else}
              <button class={["font", { on: !mixed && r.font === value, at: from + i === at }]} role="menuitemradio" aria-checked={!mixed && r.font === value} title={r.name} onclick={() => pick(r.font, close)}>
                <span style:font-family={look(r.font)}>{r.name}</span>
                {#if !mixed && r.font === value}<i>✓</i>{/if}
              </button>
            {/if}
          {/each}
        </div>
      {:else}
        <p class="none">No font by that name on this {names.computer}.</p>
      {/if}
    </div>
  {/snippet}
</Dropdown>

<style>
  .now {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    line-height: 1.3;
  }
  .find {
    width: 100%;
    height: 28px;
    box-sizing: border-box;
    margin-bottom: 6px;
    padding: 0 9px;
    border: 0;
    border-radius: 7px;
    outline: none;
    font: inherit;
    color: var(--text);
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.1));
  }
  .find:focus-visible {
    box-shadow: 0 0 0 2px rgba(30, 140, 255, 0.6);
  }
  .list {
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .all {
    box-sizing: border-box;
  }
  .head,
  .font {
    height: 30px;
    box-sizing: border-box;
    padding: 0 8px;
  }
  .head {
    padding-top: 11px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-4);
  }
  .font {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--text);
    text-align: left;
    cursor: default;
  }
  .font span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    line-height: 30px;
  }
  .font i {
    font-style: normal;
    color: var(--azure);
  }
  .font:hover,
  .font.at {
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.09));
  }
  .font.on {
    background: rgba(30, 140, 255, 0.18);
  }
  .none {
    margin: 0;
    line-height: 30px;
    text-align: center;
    color: var(--text-4);
  }
</style>
