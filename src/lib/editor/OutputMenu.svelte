<script lang="ts">
  // Copy in the top bar with the menu beside it, then Share: every way to get the picture out.
  import { can } from "../can";
  import { names } from "../names";
  import { keys } from "../platform";
  import { printFiles, shareFiles } from "../share";
  import { ws } from "../viewState.svelte";
  import type { Ed } from "./ed.svelte";

  let {
    ed,
    tucked = false,
    bare = false,
  }: {
    ed: Ed;
    /** Share waits in Copy's menu, when room is short. */
    tucked?: boolean;
    /** Copy is an icon only. */
    bare?: boolean;
  } = $props();
  const info = $derived(ed.st.info);

  const COPY = "M9 9h11v11H9zM15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4";
  const SHARE = "M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2";
  let open = $state(false);
  let split = $state<HTMLElement>();
  function output(act: () => unknown) {
    open = false;
    act();
  }
  let shareButton = $state<HTMLElement>();
  let sharing = false;
  async function share() {
    const id = info?.id;
    if (id === undefined || sharing) return;
    sharing = true;
    try {
      const file = await ed.io.dragFile(id);
      await shareFiles([file], shareButton ?? split);
    } catch (e) {
      ed.st.flash(`Couldn't share it: ${e}`, 5000);
    } finally {
      sharing = false;
    }
  }
  ws.shareOpen = share;
  async function print() {
    const id = info?.id;
    if (id === undefined || sharing) return;
    sharing = true;
    try {
      await printFiles([await ed.io.dragFile(id, true)]);
    } catch (e) {
      ed.st.flash(`Couldn't print it: ${e}`, 5000);
    } finally {
      sharing = false;
    }
  }
  ws.printOpen = print;
  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!split?.contains(e.target as Node)) open = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      open = false;
      split?.querySelector<HTMLElement>(".more")?.focus();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });
</script>

{#snippet out(label: string, note: string, shortcut: string, d: string, act: () => unknown)}
  <button onclick={() => output(act)}>
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
    <span class="what"><b>{label}</b><small>{note}</small></span>
    {#if shortcut}<kbd>{keys(shortcut)}</kbd>{/if}
  </button>
{/snippet}

<div class="split" bind:this={split}>
  <button class="copy" disabled={!info} aria-label="Copy" title={keys("Copy the finished image  ⌘C")} onclick={() => output(() => ed.io.exportAs("copy"))}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={COPY} /></svg>
    {#if !bare}Copy{/if}
  </button>
  <button class="copy more" disabled={!info} aria-label="Export and save" title="Export and save" aria-expanded={open} onclick={() => (open = !open)}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
  </button>
  {#if open}
    <div class="outputs" role="group" aria-label="Copy, export and save">
      {@render out("Copy image", "With everything you drew on it", "⌘C", COPY, () => ed.io.exportAs("copy"))}
      {@render out("Export image…", "PNG, JPEG, WebP or PDF", "⌘E", "M12 4v11M7 10l5 5 5-5M5 20h14", () => ed.io.exportAs("save"))}
      {#if can.share && tucked}
        {@render out("Share…", names.shares, "", SHARE, share)}
      {/if}
      {#if can.print}
        {@render out("Print…", "On paper, or as a PDF", "⌘P", "M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z", print)}
      {/if}
      <hr />
      {@render out(info?.project ? "Save project" : "Save project…", info?.project ?? "A .grabthat file you can edit again", "⌘S", "M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM8 4v5h7V4M8 20v-6h8v6", () => ed.io.saveProject(false))}
      {#if info?.project}
        {@render out("Save project as…", "A copy under another name", "⇧⌘S", "M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM12 9v7M8.5 12.5h7", () => ed.io.saveProject(true))}
      {/if}
    </div>
  {/if}
</div>
{#if can.share && !tucked}
  <button class="share" bind:this={shareButton} disabled={!info} aria-label="Share" title={`Share with ${names.shares}`} onclick={share}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={SHARE} /></svg>
  </button>
{/if}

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
  .split {
    position: relative;
    display: flex;
    flex: none;
    margin-left: 8px;
  }
  /* Copy wears the chosen tool's soft azure tint, not a solid fill. */
  .copy {
    height: 34px;
    padding: 0 13px;
    border-radius: 8px 0 0 8px;
    display: flex;
    align-items: center;
    gap: 7px;
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .copy:hover:not(:disabled) {
    background: var(--soft-hover);
  }
  .copy:disabled {
    opacity: 0.45;
  }
  .copy.more {
    width: 30px;
    padding: 0;
    justify-content: center;
    border-radius: 0 8px 8px 0;
    border-left: 1px solid light-dark(rgba(11, 111, 224, 0.25), rgba(90, 174, 255, 0.3));
  }
  .share {
    flex: none;
    width: 34px;
    height: 34px;
    margin-left: 4px;
    padding: 0;
    border-radius: 8px;
    display: grid;
    place-items: center;
    color: var(--text-2);
  }
  .share:hover:not(:disabled) {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .share:disabled {
    opacity: 0.35;
  }
  .outputs {
    position: absolute;
    z-index: 50;
    top: calc(100% + 8px);
    right: 0;
    width: 316px;
    box-sizing: border-box;
    padding: 6px;
    border-radius: 11px;
    background: light-dark(#ffffff, #333337);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
  }
  .outputs button {
    width: 100%;
    padding: 8px 10px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    gap: 11px;
    text-align: left;
    color: var(--text-2);
  }
  .outputs button:hover {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .outputs svg {
    flex: none;
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .what b {
    font-weight: 500;
  }
  .what small {
    font-size: 11.5px;
    color: var(--text-4);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .outputs kbd {
    font: inherit;
    font-size: 12px;
    color: var(--text-4);
  }
  .outputs hr {
    height: 1px;
    margin: 5px 10px;
    border: 0;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
  }
</style>
