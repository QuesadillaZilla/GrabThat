<script lang="ts">
  // The menu button beside Settings and Report a Bug, where there's no menu bar (Windows and Linux):
  // the few things of the Mac's that no other button in the window does. The arrow keys move
  // through it, and a click anywhere else, or Escape, closes it.
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { choose } from "./menu";
  import { still } from "./motion";
  import { keys } from "./platform";
  import type { Side } from "./titleSide";

  let { side, open = $bindable(false) }: { side: Side; open?: boolean } = $props();
  let el = $state<HTMLElement>();
  let button = $state<HTMLElement>();
  let menu = $state<HTMLElement>();

  const ask = (cmd: string, args?: Record<string, unknown>) => () => void invoke(cmd, args).catch((e) => console.error(`${cmd} failed`, e));
  const ITEMS: ([string, string, () => void] | null)[] = [
    ["Import to Library…", "⇧⌘I", () => choose("import")],
    ["Show Captures Folder", "", ask("reveal_library_folder")],
    null,
    ["Keyboard Shortcuts", "", ask("open_settings_page", { page: "shortcuts" })],
    ["About GrabThat", "", ask("open_about")],
    null,
    ["Quit GrabThat", "", ask("quit_app")],
  ];

  const rows = () => [...(menu?.querySelectorAll<HTMLElement>("button") ?? [])];
  async function show(at?: number) {
    open = true;
    await tick();
    (at === undefined ? menu : rows().at(at))?.focus();
  }
  function shut(back = false) {
    open = false;
    if (back) button?.focus();
  }
  function onKey(e: KeyboardEvent) {
    if (!open) {
      const at = { ArrowDown: 0, ArrowUp: -1 }[e.key];
      if (at === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      void show(at);
      return;
    }
    e.stopPropagation(); // the page would take letters and Delete for its own
    if (e.key === "Tab") return shut();
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? list.length - 1 : at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined && e.key !== "Escape") return;
    e.preventDefault();
    if (to === undefined) shut(true);
    else list[(to + list.length) % list.length].focus();
  }

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!el?.contains(e.target as Node)) shut();
    };
    const away = () => shut();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("blur", away);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions: the keys are for the button and its menu -->
<div class={["spot", side, { still: still() }]} bind:this={el} onkeydown={onKey}>
  <button class="opener" bind:this={button} aria-label="Menu" title={open ? undefined : "Menu"} aria-haspopup="menu" aria-expanded={open} onclick={(e) => (open ? shut() : show(e.detail ? undefined : 0))}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
  </button>
  {#if open}
    <div class="menu" role="menu" aria-label="Menu" tabindex="-1" bind:this={menu}>
      {#each ITEMS as item, i (i)}
        {#if item}
          <button
            role="menuitem"
            tabindex="-1"
            onpointermove={(e) => e.currentTarget.focus()}
            onpointerleave={() => menu?.focus()}
            onclick={() => {
              shut();
              item[2]();
            }}><span>{item[0]}</span>{#if item[1]}<kbd>{keys(item[1])}</kbd>{/if}</button
          >
        {:else}<hr />{/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .spot {
    position: relative;
  }
  button {
    display: flex;
    align-items: center;
    border: 0;
    font: inherit;
    background: none;
    cursor: default;
  }
  .opener {
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 12px;
    color: var(--text-4);
  }
  .opener:is(:hover, [aria-expanded="true"]) {
    background: light-dark(#d5d5da, #37373b); /* as Settings and Report a Bug, pointed at */
  }
  .opener:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .menu {
    position: absolute;
    top: 29px;
    left: 0;
    box-sizing: border-box;
    min-width: 226px;
    padding: 5px;
    border-radius: 8px;
    background: light-dark(#f9fafc, #2a2a2d);
    color: var(--text);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.2)),
      0 8px 20px light-dark(rgba(20, 35, 60, 0.28), rgba(0, 0, 0, 0.5));
    animation: down 0.14s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  .right .menu {
    left: auto;
    right: 0;
  }
  .still .menu {
    animation: none;
  }
  @keyframes down {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }
  .menu:focus {
    outline: none;
  }
  .menu button {
    width: 100%;
    height: 28px;
    justify-content: space-between;
    gap: 18px;
    padding: 0 10px;
    border-radius: 5px;
    font-size: 13px;
    font-weight: 400;
    color: inherit;
    white-space: nowrap;
  }
  .menu button:focus {
    outline: none;
    background: light-dark(#e6ebf2, #3d3d42);
  }
  .menu button:active {
    background: light-dark(#dbe2ec, #47474d);
  }
  kbd {
    font: inherit;
    font-size: 11.5px;
    color: var(--text-4);
  }
  hr {
    height: 1px;
    margin: 4px 0;
    border: 0;
    background: light-dark(#dde1e7, #434348);
  }
</style>
