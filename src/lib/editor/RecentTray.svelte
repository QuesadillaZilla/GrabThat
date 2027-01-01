<script lang="ts">
  // The recent captures along the bottom: the latest few (the backend sends at most 20), then a
  // card that opens the Library for the rest.
  import { names } from "../names";
  import { quintOut } from "svelte/easing";
  import { fade } from "svelte/transition";
  import { still } from "$lib/motion";
  import { pillScrollX } from "$lib/pillScroll";
  import { ws } from "../viewState.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const recent = $derived(ed.recent);

  /** The way in, backwards, for one that was moved to the Trash. Others just go. */
  function leave(_: Element, id: number) {
    if (id !== recent.trashed || still()) return { duration: 0 };
    return { duration: 360, easing: quintOut, css: (t: number, u: number) => `margin-right: ${u * -160}px; opacity: ${t}; transform: scale(${1 - u * 0.14})` };
  }
</script>

<div class="tray" aria-label="Recent captures" {@attach pillScrollX}>
  {#each recent.items as r (r.id)}
    <div out:leave={r.id} class={["cell", { fresh: recent.fresh.includes(r.id) }]} onanimationend={(e) => e.target === e.currentTarget && (recent.fresh = recent.fresh.filter((id) => id !== r.id))}>
      <button
        class={["thumb", { on: ed.st.info?.id === r.id }]}
        onclick={() => ed.io.openRecent(r.id)}
        onpointerdown={(e) => recent.drag(e, r.id)}
        oncontextmenu={(e) => recent.menu(e, r)}
        title="{r.given ? `${r.given}\n` : ''}{r.title ? `${r.title}\n` : ''}{r.app || 'Capture'} · {r.taken} · {r.width} × {r.height} px. Click to open, or drag into another app"
      >
        {#if recent.thumbs[r.id]}<img src={recent.thumbs[r.id]} alt="" draggable="false" in:fade={{ duration: still() ? 0 : 180 }} />{/if}
        {#if recent.naming !== r.id}<span>{r.given || `${r.app || "Capture"} · ${r.taken}`}</span>{/if}
      </button>
      {#if recent.naming === r.id}
        <input
          class="naming"
          bind:value={recent.nameText}
          placeholder={r.title || r.app}
          spellcheck="false"
          autocomplete="off"
          aria-label="Name"
          {@attach (el: HTMLInputElement) => { el.focus(); el.select(); }}
          onkeydown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") recent.endName(r, true);
            else if (e.key === "Escape") recent.endName(r, false);
          }}
          onblur={() => recent.endName(r, true)}
        />
      {/if}
      {#if r.id < 2 ** 40}
        <button class="thumb-x" onclick={() => recent.trash(r)} title="Move to the {names.trash}" aria-label="Move to the {names.trash}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        </button>
      {/if}
    </div>
  {:else}
    <p class="empty">Your captures appear here.</p>
  {/each}
  {#if recent.items.length}
    <!-- The bar holds the latest few; the rest are a click away. -->
    <button class="thumb to-library" onclick={() => (ws.view = "library")} title="See all your captures in the Library">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z" /></svg>
      <b>Open Library</b>
      <small>All your captures</small>
    </button>
  {/if}
</div>

<style>
  button {
    font: inherit;
    color: inherit;
    border: 0;
    background: none;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .tray {
    height: 112px;
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 4px 12px 12px;
    overflow-x: auto;
    overflow-y: hidden; /* a strip: it never scrolls up and down */
  }
  .cell {
    position: relative;
    flex-shrink: 0;
  }
  /* A new capture grows into its place while the others move along. */
  .fresh {
    animation: make-room 0.36s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  .fresh .thumb {
    animation: arrive 0.36s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  @keyframes make-room {
    from {
      margin-right: -160px; /* its width and the gap */
    }
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: scale(0.86);
    }
  }
  .naming {
    position: absolute;
    left: 4px;
    right: 4px;
    bottom: 4px;
    box-sizing: border-box;
    height: 20px;
    padding: 0 4px;
    border: 0;
    border-radius: 5px;
    outline: 2px solid var(--azure);
    background: var(--bg-sunk);
    color: var(--text);
    font: inherit;
    font-size: 11px;
    font-weight: 500;
  }
  /* A quick way out of the recent bar: shows on hover, top right. */
  .thumb-x {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 20px;
    height: 20px;
    padding: 0; /* the built-in side padding pushes the icon off center */
    border-radius: 50%;
    display: grid;
    place-items: center;
    /* A chip of the panels' glass; the soft azure tint under the pointer. */
    color: var(--text);
    background: light-dark(rgba(250, 250, 252, 0.82), rgba(41, 41, 44, 0.8));
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    box-shadow:
      var(--glass-rim),
      0 1px 3px light-dark(rgba(0, 0, 0, 0.18), rgba(0, 0, 0, 0.4));
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .cell:hover .thumb-x {
    opacity: 1;
  }
  .thumb-x:hover {
    background: var(--soft);
  }
  .thumb {
    flex-shrink: 0;
    width: 150px;
    height: 96px;
    border-radius: 10px;
    background: light-dark(#ebebef, #1a1a1c);
    border: 1.5px solid light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    position: relative;
    overflow: hidden;
    padding: 0;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .thumb span {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 10px 7px 4px;
    font-size: 10.5px;
    font-weight: 500;
    text-align: left;
    /* White on a dark fade in both modes: the label sits on the picture, not the bar. */
    color: #fff;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.72) 55%);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .thumb:hover {
    border-color: light-dark(rgba(0, 0, 0, 0.175), rgba(255, 255, 255, 0.25));
  }
  .thumb.on {
    border-color: var(--azure);
    box-shadow: 0 0 0 2px rgba(30, 140, 255, 0.35);
  }
  /* The end of the bar: a way on to the library, in the shape of a capture. */
  .to-library {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    color: var(--text-3);
    background: light-dark(rgba(0, 0, 0, 0.03), rgba(255, 255, 255, 0.04));
    border-style: dashed;
  }
  .to-library b {
    margin-top: 3px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  .to-library small {
    font-size: 10.5px;
    color: var(--text-4);
  }
  .to-library:hover {
    color: var(--azure);
    background: light-dark(rgba(30, 140, 255, 0.06), rgba(30, 140, 255, 0.1));
  }
  .empty {
    margin: auto;
    color: var(--text-5);
    font-size: 12px;
  }
</style>
