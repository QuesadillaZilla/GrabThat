<script lang="ts">
  // The left of the top bar, the same in both views: Capture and Open stay put, and the last
  // button goes to the other view.
  import BarButton from "./BarButton.svelte";
  import CaptureMenu from "./CaptureMenu.svelte";
  import { ws } from "./viewState.svelte";

  let { here, bare = false }: { here: "editor" | "library"; bare?: boolean } = $props();
</script>

<div class="start" data-tauri-drag-region>
  <CaptureMenu {bare} />
  <BarButton {bare} label="Open" d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" act={() => ws.openFile?.()} tip="Open an image or a GrabThat project  ⌘O" />
  {#if here === "editor"}
    <BarButton {bare} label="Library" d="M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z" act={() => (ws.view = "library")} tip="All your captures, searchable" />
  {:else}
    <BarButton {bare} label="Editor" d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" act={() => (ws.view = "editor")} tip="Back to the editor" />
  {/if}
  <span class={["vsep", { edge: here === "library" }]} aria-hidden="true"></span>
</div>

<style>
  .start {
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 1px;
    flex: 1 1 0;
    min-width: max-content;
  }
  .vsep {
    flex: none;
    width: 1px;
    height: 28px;
    margin: 0 6px;
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  /* In the library it sits over the sidebar's edge, whatever is to its left (the panel is
     at the window's 20 px margin). */
  .edge {
    position: absolute;
    left: 271px;
    margin: 0;
  }
  /* The library's sidebar is put away in a small window (Library.svelte). */
  @media (max-width: 760px) {
    .edge {
      display: none;
    }
  }
</style>
