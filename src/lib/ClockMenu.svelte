<script lang="ts">
  // The menu of the icon by the clock: a right click, where the side tab takes the menu bar's place.
  // Drawn here so it has GrabThat's own icons and sizes. Like any menu, the arrow keys move through it,
  // and Timed Capture opens beside it once it's pointed at for a moment.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, tick } from "svelte";
  import { CAPTURE_KINDS } from "./captureKinds";
  import { still } from "./motion";
  import type { Edge } from "./side";
  import { updates } from "./updates.svelte";

  /** `side`: where Timed Capture has room to open. */
  let { side, failed }: { side: Edge; failed: (e: unknown) => void } = $props();
  let el = $state<HTMLElement>();
  let more = $state<HTMLElement>();
  let timed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    el?.focus();
    return () => clearTimeout(timer);
  });

  const kind = (id: string) => CAPTURE_KINDS.find((k) => k.id === id)!.d;
  const CLOCK = "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2";
  const LIBRARY = "M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z";
  const GEAR = "M12 5.4a6.6 6.6 0 1 0 0 13.2a6.6 6.6 0 1 0 0-13.2M12 9.6a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8";
  const TEETH = "M19 12h2.6M16.9 16.9l1.9 1.9M12 19v2.6M7.1 16.9l-1.9 1.9M5 12H2.4M7.1 7.1 5.2 5.2M12 5V2.4M16.9 7.1l1.9-1.9";
  const POWER = "M12 3v8M7 6a8 8 0 1 0 10 0";
  const DOWN = "M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14";

  const KINDS = [
    ["region", "Capture Region"],
    ["window", "Capture Window"],
    ["full", "Capture Screen"],
    ["scroll", "Scrolling Capture"],
    ["text", "Grab Text"],
  ];
  const TIMED: ([string, number, string] | null)[] = [
    ["region", 3, "Region in 3 Seconds"],
    ["region", 5, "Region in 5 Seconds"],
    ["region", 10, "Region in 10 Seconds"],
    null,
    ["window", 5, "Window in 5 Seconds"],
    ["full", 5, "Screen in 5 Seconds"],
  ];
  const newer = $derived(updates.release && !updates.skipped ? updates.release.version : null);

  const take = (kind: string, delay = 0) => void invoke("panel_capture", { kind, delay }).catch(failed);
  /** Something that opens a window, or quits. */
  async function go(command: string) {
    try {
      await invoke("panel_close", { back: false });
      await invoke(command);
    } catch (e) {
      failed(e);
    }
  }

  /** Opens or closes Timed Capture after a moment, so the pointer can cross other rows on its way there. */
  function soon(on: boolean) {
    clearTimeout(timer);
    if (on !== timed) timer = setTimeout(() => (timed = on), on ? 180 : 300);
  }
  function show(on: boolean) {
    clearTimeout(timer);
    timed = on;
  }

  /** The pointer chooses a row as the keys do, so only one ever looks chosen. */
  const points = (on: boolean) => ({
    onpointerenter: (e: PointerEvent) => {
      (e.currentTarget as HTMLElement).focus();
      soon(on);
    },
    onpointerleave: () => el?.focus(),
  });

  const rows = (of?: HTMLElement) => [...(of?.querySelectorAll<HTMLElement>(":scope > button") ?? [])];
  const opener = () => el?.querySelector<HTMLElement>("[aria-haspopup]");

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    const inside = !!more?.contains(t);
    if (inside ? e.key === "ArrowLeft" || e.key === "Escape" : timed && e.key === "Escape") {
      // The menu itself stays, so its own Esc isn't to hear this one.
      e.preventDefault();
      e.stopPropagation();
      show(false);
      opener()?.focus();
      return;
    }
    if (t === opener() && ["ArrowRight", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show(true);
      tick().then(() => rows(more)[0]?.focus());
      return;
    }
    const list = rows(inside ? more : el);
    const at = list.indexOf(t);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? list.length - 1 : at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (!inside) show(false);
    list[(to + list.length) % list.length].focus();
  }
</script>

{#snippet icon(d: string, teeth?: string)}
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path {d} />{#if teeth}<path stroke-width="2" d={teeth} />{/if}</svg>
{/snippet}
{#snippet row(label: string, d: string, act: () => void, teeth?: string)}
  <button role="menuitem" tabindex="-1" onclick={act} {...points(false)}>{@render icon(d, teeth)}<span>{label}</span></button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions: the keys are for the two menus in it -->
<div class={["both", side, { still: still() }]} onkeydown={onKey}>
  <div class="menu" role="menu" aria-label="GrabThat" tabindex="-1" bind:this={el}>
    {#if newer}
      {@render row(`Update to ${newer}…`, DOWN, () => go("update_window"))}
      <hr />
    {/if}
    {#each KINDS as [id, label] (id)}{@render row(label, kind(id), () => take(id))}{/each}
    <hr />
    {@render row("Repeat Last Region", kind("repeat"), () => take("repeat"))}
    <button role="menuitem" tabindex="-1" class={{ open: timed }} aria-haspopup="menu" aria-expanded={timed} onclick={() => show(true)} {...points(true)}>
      {@render icon(CLOCK)}<span>Timed Capture</span>
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
    </button>
    <hr />
    {@render row("Open Library", LIBRARY, () => go("open_library"))}
    {@render row("Settings", GEAR, () => go("open_settings"), TEETH)}
    <hr />
    {@render row("Quit GrabThat", POWER, () => go("quit_app"))}
  </div>
  {#if timed}
    <div class="menu more" role="menu" aria-label="Timed Capture" tabindex="-1" bind:this={more} onpointerenter={() => show(true)}>
      {#each TIMED as t, i (i)}
        {#if t}
          <button role="menuitem" tabindex="-1" onclick={() => take(t[0], t[1])} {...points(true)}>{@render icon(kind(t[0]))}<span>{t[2]}</span></button>
        {:else}<hr />{/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  /* The sizes here match side.rs (CLOCK, TIMED, LAP). */
  .both {
    position: absolute;
    right: 24px;
    bottom: 48px;
  }
  .both.right {
    right: auto;
    left: 24px;
  }
  .menu {
    box-sizing: border-box;
    width: 260px;
    padding: 6px;
    border-radius: 8px;
    background: light-dark(#f9fafc, #2a2a2d);
    color: var(--text);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.2)),
      0 8px 20px light-dark(rgba(20, 35, 60, 0.28), rgba(0, 0, 0, 0.5));
    animation: up 0.16s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  .more {
    position: absolute;
    right: 256px;
    bottom: 0;
    width: 230px;
    animation-name: out;
  }
  .right .more {
    right: auto;
    left: 256px;
  }
  .still .menu {
    animation: none;
  }
  @keyframes up {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }
  @keyframes out {
    from {
      opacity: 0;
    }
  }
  .menu:focus {
    outline: none;
  }
  button {
    font: 14px/20px system-ui, sans-serif;
    width: 100%;
    height: 34px;
    margin: 0;
    padding: 0 10px;
    border: 0;
    border-radius: 5px;
    display: flex;
    align-items: center;
    gap: 12px;
    background: none;
    color: inherit;
    cursor: default;
    text-align: left;
    white-space: nowrap;
  }
  button:focus,
  button.open {
    outline: none;
    background: light-dark(#e6ebf2, #3d3d42);
  }
  button:active {
    background: light-dark(#dbe2ec, #47474d);
  }
  hr {
    height: 1px;
    margin: 4px 0;
    border: 0;
    background: light-dark(#dde1e7, #434348);
  }
  svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  span {
    flex: 1;
  }
</style>
