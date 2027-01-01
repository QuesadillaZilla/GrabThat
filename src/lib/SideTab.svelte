<script lang="ts">
  // The side tab (PRD OS-11): a small gray tab with the logo at the edge of the screen. Pointing at it
  // wakes it, a click opens the sidebar or the capture menu, and it can be dragged to either side.
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import { onEvent } from "./events";
  import Glyph from "./Glyph.svelte";
  import { drags, type Edge, type Opened, type SideTab } from "./side";

  let side = $state<Edge>("right");
  /** Pointed at. Kept here rather than as :hover, which stays on when the window goes from under
      the pointer. */
  let near = $state(false);
  /** The capture menu it opened is beside it. */
  let open = $state(false);
  let held = $state(false);
  /** A drag just ended on it, which the page calls a click too. */
  let dropped = false;

  const drag = drags((on) => {
    held = on;
    if (on) return;
    dropped = true;
    setTimeout(() => (dropped = false));
    near = false;
  });

  function click() {
    if (dropped) return;
    invoke("side_open").catch((e) => console.error("not opened", e));
  }

  onMount(() => {
    invoke<{ sideTab: SideTab }>("settings_get").then((s) => (side = s.sideTab.side), (e) => console.error("settings not read", e));
    const off = [
      onEvent<SideTab>("side:changed", (s) => (side = s.side)),
      // Only when it's tried out on a Mac (side.rs, watch_pointer).
      onEvent<string>("side:near", (label) => held || (near = label === getCurrentWindow().label)),
      onEvent<Opened>("menu:open", (how) => (open = how.what === "capture")),
      onEvent("menu:closed", () => ((open = false), (near = false))),
    ];
    return () => off.forEach((f) => f());
  });
</script>

<button
  class={["tab", side, { near: near || open || held, held }]}
  aria-label="Open GrabThat"
  onclick={click}
  onpointerenter={() => (near = true)}
  onpointerleave={() => held || (near = false)}
  {...drag}
>
  <span class="body"><Glyph size={22} /></span>
</button>

<style>
  :global(html[data-view="tab"]),
  :global(html[data-view="tab"] body) {
    margin: 0;
    background: transparent;
    overflow: hidden;
  }
  /* The sizes here match side.rs. */
  .tab {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: default;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .tab.left {
    justify-content: flex-start;
  }
  .tab:focus {
    outline: none;
  }
  /* Pointed at, it grows a little, and then the logo turns orange: it's ready for a click.
     A light tab is seen on dark windows by its color, and on light ones by its edge. */
  .body {
    --round: 10px;
    pointer-events: none;
    box-sizing: border-box;
    width: 20px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--round) 0 0 var(--round);
    background: light-dark(#f3f4f7, #53565f);
    color: light-dark(#6c727d, #d3d6de);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.34)),
      0 1px 4px light-dark(rgba(20, 30, 50, 0.1), rgba(0, 0, 0, 0.4));
    transition:
      width 0.16s ease-out,
      height 0.16s ease-out,
      background 0.16s,
      color 0.16s,
      border-radius 0.16s;
  }
  .body :global(svg) {
    transform: scale(0.64);
    transition: transform 0.16s ease-out;
  }
  .left .body {
    border-radius: 0 var(--round) var(--round) 0;
  }
  .near .body {
    --round: 12px;
    width: 27px;
    height: 50px;
    background: light-dark(#fbfbfd, #2a2a2d);
    color: var(--tangerine);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.34)),
      0 3px 8px light-dark(rgba(20, 30, 50, 0.24), rgba(0, 0, 0, 0.5));
    transition-delay: 0s, 0s, 0.13s, 0.13s, 0s;
  }
  .near .body :global(svg) {
    transform: scale(0.82);
  }
  .held .body {
    border-radius: 14px;
  }
</style>
