<script lang="ts">
  // The editor window: the editor underneath, the library over it when it's the current view.
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { onMount } from "svelte";
  import CaptureInfo from "./CaptureInfo.svelte";
  import Editor from "./Editor.svelte";
  import Library from "./Library.svelte";
  import { choose } from "./menu";
  import { os } from "./platform";
  import { ws } from "./viewState.svelte";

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
</script>

<Editor />
<Library hidden={ws.view !== "library"} />
{#if ws.info !== null}<CaptureInfo id={ws.info} close={() => (ws.info = null)} />{/if}
