<script lang="ts">
  // One route; each window shows its own view (+page.ts has loaded it).
  import { untrack } from "svelte";
  import { startAppearance } from "$lib/appearance";
  import { startMenuSize } from "$lib/menuSize";
  import { startPills } from "$lib/pillScroll";
  import { startMotion } from "$lib/motion";

  let { data } = $props();
  const { label, view } = untrack(() => data);
  // Each view's page-level styles key off this.
  document.documentElement.dataset.view = view;
  startAppearance();
  startMotion();
  startMenuSize();
  startPills();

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

<data.View />
