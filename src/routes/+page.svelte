<script lang="ts">
  // One route; each window picks its view by label.
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import About from "$lib/About.svelte";
  import Card from "$lib/Card.svelte";
  import Countdown from "$lib/Countdown.svelte";
  import Frame from "$lib/Frame.svelte";
  import Settings from "$lib/Settings.svelte";
  import Workspace from "$lib/Workspace.svelte";
  import Overlay from "$lib/Overlay.svelte";
  import Scroll from "$lib/Scroll.svelte";
  import MenuPanel from "$lib/MenuPanel.svelte";
  import Pin from "$lib/Pin.svelte";
  import Update from "$lib/Update.svelte";
  import { startAppearance } from "$lib/appearance";

  const label = getCurrentWindow().label;
  const view = ["overlay", "card", "countdown", "frame", "scroll", "menu", "editor", "about", "update"].includes(label) ? label : label.startsWith("pin-") ? "pin" : "settings";
  // Each view's page-level styles key off this, since every view's CSS loads in every window.
  document.documentElement.dataset.view = view;
  startAppearance();

  // Anything the content security policy (tauri.conf.json) blocks, so a missing source shows
  // up in the dev terminal rather than as a silently blank picture.
  document.addEventListener("securitypolicyviolation", (e) =>
    console.error(`[csp] ${label}: blocked ${e.effectiveDirective} ${e.blockedURI || "(inline)"}`),
  );

  // No web-view right-click menu (Reload, Inspect Element) anywhere: right-click shows only
  // GrabThat's own menus. Text fields keep the standard Cut/Copy/Paste menu.
  window.addEventListener("contextmenu", (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest("input, textarea, [contenteditable='true'], [contenteditable='']")) return;
    e.preventDefault();
  });
</script>

{#if label === "overlay"}
  <Overlay />
{:else if label === "card"}
  <Card />
{:else if label === "countdown"}
  <Countdown />
{:else if label === "frame"}
  <Frame />
{:else if label === "scroll"}
  <Scroll />
{:else if label === "menu"}
  <MenuPanel />
{:else if label === "editor"}
  <Workspace />
{:else if label === "about"}
  <About />
{:else if label === "update"}
  <Update />
{:else if label.startsWith("pin-")}
  <Pin />
{:else}
  <Settings />
{/if}
