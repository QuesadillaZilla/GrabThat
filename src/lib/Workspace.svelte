<script lang="ts">
  // The editor window: the editor underneath, the library over it when it's the current view.
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import CaptureInfo from "./CaptureInfo.svelte";
  import Editor from "./Editor.svelte";
  import Library from "./Library.svelte";
  import { choose } from "./menu";
  import { barItem } from "./menuKeys";
  import NewPicture from "./NewPicture.svelte";
  import { cmd, os } from "./platform";
  import { ws } from "./viewState.svelte";

  /** The library is made the first time it's opened, and kept: a long one takes over 30 MB. */
  let opened = $state(ws.view === "library");
  $effect.pre(() => {
    if (ws.view === "library") opened = true;
  });

  onMount(() => {
    const un = listen<"editor" | "library">("workspace:view", (e) => (ws.view = e.payload));
    const unMenu = listen<string>("menu", (e) => choose(e.payload));
    return () => {
      un.then((f) => f());
      unMenu.then((f) => f());
    };
  });

  $effect(() => {
    if (os !== "mac") return;
    const editing = ws.view === "editor" && ws.hasCapture;
    invoke("menu_state", { has: { capture: editing, element: editing && ws.hasElement, chosen: ws.view === "library" && ws.hasChosen } });
  });

  /** What the menu bar does on a Mac. */
  function bar(e: KeyboardEvent) {
    const item = os !== "mac" && cmd(e) && !e.altKey && barItem(e.key, e.shiftKey);
    if (!item || (item === "find" && ws.view === "library")) return;
    if (item === "import") {
      // The editor has its own use for it, with an area chosen.
      setTimeout(() => e.defaultPrevented || choose(item));
      return;
    }
    e.preventDefault(); // the web view would search or print the page itself
    if (item === "settings") invoke("open_settings").catch((err) => console.error("open_settings failed", err));
    else if (item === "close") getCurrentWindow().close();
    else choose(item);
  }
</script>

<svelte:window
  onkeydown={(e) => {
    bar(e);
    // On a Mac the menu bar has it as well.
    if (!cmd(e) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "n") return;
    e.preventDefault();
    ws.newPicture = true;
  }}
/>

<Editor />
{#if opened}<Library hidden={ws.view !== "library"} />{/if}
{#if ws.info !== null}<CaptureInfo id={ws.info} close={() => (ws.info = null)} />{/if}
{#if ws.newPicture}<NewPicture close={() => (ws.newPicture = false)} />{/if}
