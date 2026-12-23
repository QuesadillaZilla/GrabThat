<script lang="ts">
  // The slim strip at the top of the editor window: GrabThat's glyph and name, centred where a
  // Mac puts a window's title, and what's showing. On a Mac the window buttons sit in it
  // (editor.rs); the toolbar floats below it as a rounded panel.
  import Glyph from "./Glyph.svelte";

  let { sub = "" }: { sub?: string } = $props();
</script>

<div class="strip" data-tauri-drag-region>
  <span class="title" data-tauri-drag-region>
    <Glyph size={15} />
    <b>GrabThat</b>
    {#if sub}<span class="sub">— {sub}</span>{/if}
  </span>
</div>

<style>
  .strip {
    height: 38px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 90px; /* clear of the window buttons, both sides so it stays centred */
    color: var(--text-5);
    font-size: 13px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    white-space: nowrap;
  }
  b {
    font-weight: 600; /* a label in the system font; the wordmark is too small to read here */
    pointer-events: none;
  }
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.75;
    pointer-events: none;
  }
</style>
