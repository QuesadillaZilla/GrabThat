<script lang="ts">
  // The side panel while words in the picture are being selected.
  import { keys } from "../platform";
  import type { Ed } from "./ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const w = $derived(ed.words);
</script>

{#if w.busy}
  <p class="note" role="status">Reading the picture…</p>
{:else if w.error}
  <p class="note" role="alert">Couldn't read the picture: {w.error}</p>
{:else if w.selected}
  <p class="picked">{w.selected}</p>
{:else if w.any}
  <p class="note">Drag over words to select them. Underlined links, emails and phone numbers can be clicked.</p>
{:else if w.done}
  <p class="note">There are no words to select in this picture.</p>
{/if}
{#if !part}
  <div class="pair">
    <button class="btn" disabled={!w.selected} onclick={w.copy} title={keys("Copy  ⌘C")}>Copy</button>
    <button class="btn" disabled={!w.any} onclick={w.copyAll}>Copy all text</button>
    <button class="btn all" onclick={w.toggle}>Done</button>
  </div>
{/if}
<p class="note">Blurred, covered or cropped words can't be copied.</p>

<style>
  .picked {
    margin: 0;
    padding: 7px 9px;
    max-height: 220px;
    overflow-y: auto;
    border-radius: 8px;
    background: var(--tile);
    line-height: 16px;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    color: var(--text);
  }
</style>
