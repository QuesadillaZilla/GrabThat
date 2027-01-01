<script lang="ts">
  // One end of the title strip (TitleStrip places it): Settings, Report a Bug, the version and,
  // only when a newer one is out, the update button. Settings and Report a Bug are icons whose
  // words slide out to the left when pointed at, and stay out over the whole pill. Settings slides
  // aside for the other's. In a narrow window (TitleStrip is the container) the version and the
  // new version's number go. At the left end the order is the version, the update button,
  // Settings, then Report a Bug, and the words slide out to the right. Where there's no menu bar, the
  // menu button comes last (TitleMenu), and steps aside for the words too.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { stayUnder } from "./pillStay";
  import { keys, os } from "./platform";
  import TitleMenu from "./TitleMenu.svelte";
  import type { Side } from "./titleSide";
  import { updates, watchUpdates } from "./updates.svelte";

  let { side }: { side: Side } = $props();
  const atLeft = $derived(side === "left");
  /** How far "Report a Bug" reaches past its icon: Settings steps that far aside for it. */
  let bugWords = $state<HTMLElement>();
  let reach = $state(0);
  /** The same for "Settings": at the left end, Report a Bug steps aside for it. */
  let firstWords = $state<HTMLElement>();
  let first = $state(0);
  /** How far aside a button stays while it's pointed at, so it's under the pointer. */
  let held = $state(0);
  onMount(() => {
    reach = bugWords?.scrollWidth ?? 0;
    first = firstWords?.scrollWidth ?? 0;
    return watchUpdates();
  });
  const stays = (most: () => number) => ({
    onpointerenter: (e: PointerEvent) => (held = stayUnder(e, most(), atLeft)),
    onpointerleave: () => (held = 0),
  });
  /** The menu is open. Its button goes back beside the others then, and the menu with it. */
  let menu = $state(false);
  $effect(() => {
    if (menu) held = 0;
  });
  const ask = (cmd: string) => invoke(cmd).catch((e) => console.error(`${cmd} failed`, e));
  const next = $derived(updates.skipped ? null : updates.release);
</script>

<div class={["actions", { atLeft, menu }]} style:--reach="{reach}px" style:--first="{first}px" style:--held="{held}px">
  <button class="opens" {...atLeft ? {} : stays(() => reach)} onclick={() => ask("open_settings")} title={keys("Settings  ⌘,")} aria-label="Settings">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6.6" /><circle cx="12" cy="12" r="2.4" /><path stroke-width="3" d="M19.0 12.0L21.6 12.0M16.9 16.9L18.8 18.8M12.0 19.0L12.0 21.6M7.1 16.9L5.2 18.8M5.0 12.0L2.4 12.0M7.1 7.1L5.2 5.2M12.0 5.0L12.0 2.4M16.9 7.1L18.8 5.2" /></svg>
    <span class="words"><span bind:this={firstWords}>Settings</span></span>
  </button>
  <button class="opens" {...atLeft ? stays(() => first) : {}} onclick={() => ask("report_bug")} title="Report a bug on GitHub, in your browser" aria-label="Report a Bug">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 7.5a3.5 3.5 0 0 1 7 0M7 11a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v4a5 5 0 0 1-10 0zM12 12v8M3.5 13.5H7M17 13.5h3.5M4.5 6.5L7.6 9M19.5 6.5L16.4 9M4.5 20l3.2-2.6M19.5 20l-3.2-2.6" /></svg>
    <span class="words"><span bind:this={bugWords}>Report a Bug</span></span>
  </button>
  {#if updates.current}
    <button class="version" onclick={() => ask("open_release_notes")} title="What's in this version, on GitHub">v{updates.current}</button>
  {/if}
  {#if next}
    <button class="update" onclick={() => ask("update_window")} title="See what's new in GrabThat {next.version}" aria-label="Update to {next.version}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10M7.5 10L12 14.5 16.5 10M5 19.5h14" /></svg>
      Update<span>&nbsp;to v{next.version}</span>
    </button>
  {/if}
  {#if os !== "mac"}
    <!-- svelte-ignore a11y_no_static_element_interactions: only keeps it under the pointer -->
    <div
      class="last"
      onpointerenter={(e) => {
        // Wherever it has stepped to, it waits there.
        if (!menu) held = new DOMMatrix(getComputedStyle(e.currentTarget).transform).m41;
      }}
      onpointerleave={() => (held = 0)}
    >
      <TitleMenu {side} bind:open={menu} />
    </div>
  {/if}
</div>

<style>
  .actions {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    padding: 0 10px;
    border: 0;
    border-radius: 12px;
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-4);
    background: none;
    cursor: default;
  }
  button:hover {
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  svg {
    flex: none;
  }
  /* The words slide out to the left, so the pointer stays on the icon, and are part of the button
     while they're out. Settings moves over by as much, at the same pace, and comes back with them. */
  .opens {
    position: relative;
    width: 24px;
    padding: 0;
    transition:
      z-index 0s 0.22s,
      transform 0.22s ease;
  }
  .opens:hover {
    background: none;
  }
  .opens svg {
    position: relative;
    z-index: 1;
  }
  .words {
    position: absolute;
    top: 0;
    right: 0;
    width: max-content; /* not held to the icon's width */
    height: 100%;
    padding-right: 24px;
    border-radius: 12px;
    background: light-dark(#d5d5da, #37373b); /* solid, to cover what's under it */
    display: grid;
    grid-template-columns: 0fr;
    align-items: center;
    opacity: 0;
    pointer-events: none;
    transition: grid-template-columns 0.22s ease, opacity 0.15s ease;
  }
  .words span {
    min-width: 0;
    overflow: hidden;
    text-indent: 11px; /* the space before the words, folded away with them */
  }
  .opens:is(:hover, :focus-visible) {
    z-index: 1;
    transition-delay: 0s;
  }
  .actions:not(.atLeft) .opens:has(+ .opens:is(:hover, :focus-visible)) {
    transform: translateX(calc(-1 * var(--reach)));
  }
  .actions:not(.atLeft) .opens:first-child:hover {
    transform: translateX(calc(-1 * var(--held)));
  }
  .opens:is(:hover, :focus-visible) .words {
    grid-template-columns: 1fr;
    opacity: 1;
    pointer-events: auto;
  }
  /* The gap up to the icon that stepped aside, so the pointer goes straight from one to the other. */
  .opens + .opens .words::before {
    content: "";
    position: absolute;
    inset: 0 100% 0 -6px;
  }
  .version {
    padding: 0 7px;
    font-weight: 400;
    color: var(--text-5);
    font-variant-numeric: tabular-nums;
  }
  .update {
    font-weight: 600;
    color: var(--text);
    background: var(--tangerine-soft);
  }
  .update svg {
    margin-right: 5px;
  }
  .update:hover {
    background: color-mix(in srgb, var(--tangerine-soft) 88%, var(--tangerine));
  }
  /* At the left end: the words slide out to the right, and Report a Bug steps aside for Settings'. */
  .atLeft .version {
    order: -2;
  }
  .atLeft .update {
    order: -1;
  }
  .atLeft .words {
    left: 0;
    right: auto;
    padding: 0 0 0 24px;
  }
  .atLeft .words span {
    text-indent: 0;
  }
  .atLeft .words span::after {
    content: "";
    display: inline-block;
    width: 11px;
  }
  .atLeft .opens:first-child .words::before {
    content: "";
    position: absolute;
    inset: 0 -6px 0 100%;
  }
  .atLeft .opens:first-child:is(:hover, :focus-visible) + .opens {
    transform: translateX(var(--first));
  }
  .atLeft .opens + .opens:hover {
    transform: translateX(var(--held));
  }
  /* The menu button is past them both, and moves by all that's out. */
  .last {
    transition: transform 0.22s ease;
  }
  .atLeft .opens:first-child:is(:hover, :focus-visible) ~ .last {
    transform: translateX(var(--first));
  }
  .atLeft .opens + .opens:is(:hover, :focus-visible) ~ .last {
    transform: translateX(calc(var(--held) + var(--reach)));
  }
  .atLeft .last:hover,
  .atLeft.menu .last {
    transform: translateX(var(--held));
  }
  .atLeft .opens + .opens .words::after {
    content: "";
    position: absolute;
    inset: 0 -6px 0 100%;
  }
  /* Nothing slides under an open menu. */
  .menu .opens {
    pointer-events: none;
  }
  @container strip (max-width: 700px) {
    .version,
    .update span {
      display: none;
    }
  }
</style>
