<script lang="ts">
  // A capture pinned on screen as an always-on-top reference.
  // Drag to move · double-click or Esc to close.
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import { pngUrl } from "./blobUrl";
  import CloseX from "./CloseX.svelte";

  const label = getCurrentWindow().label;
  let src = $state<string | null>(null);
  /** The picture couldn't be had: the pin says so instead of sitting there blank. */
  let failed = $state(false);

  function close() {
    invoke("close_pin", { label }).catch((e) => {
      // The app couldn't close it for us: close the window from here.
      console.error("close pin failed", e);
      getCurrentWindow().close().catch(() => {});
    });
  }

  onMount(() => {
    invoke<ArrayBuffer>("pin_image", { label }).then(
      (buf) => (src = pngUrl(buf)),
      (e) => {
        console.error("pin image failed", e);
        failed = true;
      },
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (src) URL.revokeObjectURL(src);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pin" data-tauri-drag-region ondblclick={close}>
  {#if src}<img {src} alt="Pinned capture" draggable="false" data-tauri-drag-region />{/if}
  {#if failed}<p class="oops" data-tauri-drag-region>Couldn't load the pinned capture. Press Esc to close it.</p>{/if}
  <button class={["close", { failed }]} aria-label="Close pinned capture" onclick={close}>
    <CloseX />
  </button>
</div>

<style>
  :global(html[data-view="pin"]),
  :global(html[data-view="pin"] body) {
    margin: 0;
    overflow: hidden;
    background: #000;
  }
  .pin {
    position: fixed;
    inset: 0;
    cursor: grab;
  }
  img {
    width: 100%;
    height: 100%;
    display: block;
    user-select: none;
    -webkit-user-select: none;
  }
  .close {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 22px;
    height: 22px;
    border-radius: 11px;
    border: 0;
    background: rgba(30, 30, 32, 0.75);
    color: #f2f2f7;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.12s;
  }
  .pin:hover .close,
  .close:focus-visible,
  .close.failed {
    opacity: 1;
  }
  .oops {
    margin: 0;
    padding: 34px 14px 0;
    color: #aeaeb2;
    font: 12px/1.35 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    text-align: center;
  }
</style>
