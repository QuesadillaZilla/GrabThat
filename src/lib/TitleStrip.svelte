<script lang="ts">
  // The slim strip at the top of the editor window: GrabThat's glyph and name, centred where a
  // Mac puts a window's title, and what's showing. On a Mac the window buttons sit in it
  // (editor.rs), across from Settings and the update button; the toolbar floats below it.
  import Glyph from "./Glyph.svelte";
  import TitleActions from "./TitleActions.svelte";

  let { sub = "" }: { sub?: string } = $props();
</script>

<div class="strip" data-tauri-drag-region>
  <span class="title" data-tauri-drag-region>
    <Glyph size={15} />
    <b>GrabThat</b>
    {#if sub}<span class="sub">— {sub}</span>{/if}
  </span>
  <TitleActions />
</div>

<style>
  .strip {
    height: 38px;
    flex-shrink: 0;
    container: strip / inline-size;
    display: grid;
    /* The title is centred while there's room, and never under the window buttons. */
    grid-template-columns: minmax(78px, 1fr) minmax(0, auto) minmax(max-content, 1fr);
    align-items: center;
    column-gap: 12px;
    padding: 0 12px;
    color: var(--text-5);
    font-size: 13px;
  }
  .title {
    grid-column: 2;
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
  .strip > :global(.actions) {
    justify-self: end;
  }
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.75;
    pointer-events: none;
  }
</style>
