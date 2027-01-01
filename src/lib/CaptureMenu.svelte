<script lang="ts">
  // The top bar's Capture button. A click opens the capture screen; hovering opens a menu of
  // every kind of capture, each going straight to it, which unfolds one row after another. From the keyboard, ↓, Return or Space on the
  // button opens it, the arrows move between its rows, and Esc closes it.
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { CAPTURE_KINDS } from "./captureKinds";
  import { keys } from "./platform";
  import { shortcutText, withShortcut, type Shortcut } from "./shortcuts.svelte";
  import BarButton from "./BarButton.svelte";

  let { bare = false }: { bare?: boolean } = $props();

  let open = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wrap = $state<HTMLElement>();
  let menu = $state<HTMLElement>();
  const button = () => wrap?.querySelector<HTMLButtonElement>(":scope > button");
  const rows = () => [...(menu?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
  /** The keyboard is in the menu: the pointer wandering off mustn't close it under the focus. */
  const focusInside = () => !!menu?.contains(document.activeElement);
  /** Opens after a second of hovering, so passing over the button, or clicking it, doesn't
      bring it up; moving between the button and the menu keeps it open. */
  function enter() {
    clearTimeout(timer);
    timer = setTimeout(() => (open = true), open ? 0 : 1000);
  }
  function leave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!focusInside()) open = false;
    }, 220);
  }
  /** GrabThat's window steps aside for the capture and comes back after (capture_in_app). */
  function take(kind: Shortcut["id"] | "capture") {
    clearTimeout(timer);
    const back = focusInside();
    open = false;
    if (back) button()?.focus();
    invoke("capture_in_app", { kind }).catch((e) => console.error("capture failed", kind, e));
  }

  /** Opens at once (no hover wait) and puts the focus on a row: the first, or the last for ↑. */
  async function openWith(row: "first" | "last") {
    clearTimeout(timer);
    open = true;
    await tick();
    const all = rows();
    (row === "first" ? all[0] : all.at(-1))?.focus();
  }

  function close() {
    clearTimeout(timer);
    open = false;
    button()?.focus();
  }

  function onKey(e: KeyboardEvent) {
    const onButton = e.target === button();
    if (onButton) {
      // The button's own Return and Space would open the capture screen; the menu offers a region first.
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        openWith("first");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        openWith("last");
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
      return;
    }
    const all = rows();
    const at = all.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();
    // Moving about the menu is the menu's: the page mustn't act on these keys too.
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") {
      // Tab leaves the menu, which closes behind it.
      open = false;
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** The focus went somewhere else on the page: a menu left open would sit over it. */
  function onFocusOut(e: FocusEvent) {
    if (open && !wrap?.contains(e.relatedTarget as Node | null) && !wrap?.matches(":hover")) open = false;
  }
</script>

<div class="wrap" role="presentation" bind:this={wrap} onmouseenter={enter} onmouseleave={leave} onkeydown={onKey} onfocusout={onFocusOut}>
  <BarButton {bare} label="Capture" act={() => take("capture")} tip={withShortcut("Capture", "region")} menu={open} />
  <div class={["menu", { open }]} role="menu" aria-label="Capture" aria-hidden={!open} bind:this={menu}>
    {#each CAPTURE_KINDS as k, i (k.id)}
      <button role="menuitem" tabindex={open ? 0 : -1} style:--i={i} onclick={() => take(k.id)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={k.d} /></svg>
        <span class="lbl">{k.label}</span>
        <kbd>{keys(shortcutText(k.id))}</kbd>
      </button>
    {/each}
  </div>
</div>

<style>
  .wrap {
    position: relative;
    display: flex;
    align-self: stretch;
    align-items: center;
  }
  /* The app's glass, unfolding from the button: it grows down and fades in, then each row
     slides in a beat after the one above. */
  .menu {
    position: absolute;
    z-index: 60;
    top: calc(50% + 28px);
    left: -6px;
    width: 232px;
    padding: 5px;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.8), rgba(41, 41, 44, 0.78));
    -webkit-backdrop-filter: blur(64px) saturate(2.2);
    backdrop-filter: blur(64px) saturate(2.2);
    box-shadow:
      var(--glass-rim),
      0 14px 36px light-dark(rgba(0, 0, 0, 0.18), rgba(0, 0, 0, 0.5));
    transform-origin: 26px 0;
    opacity: 0;
    transform: translateY(-6px) scale(0.92);
    pointer-events: none;
    transition:
      opacity 0.14s ease,
      transform 0.18s ease;
  }
  .menu.open {
    opacity: 1;
    transform: none;
    pointer-events: auto;
    transition:
      opacity 0.18s ease-out,
      transform 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.15);
  }
  /* The gap between the button and the menu still counts as over it. */
  .menu::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -12px;
    height: 12px;
  }
  button {
    font: inherit;
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    background: none;
    color: var(--text);
    font-size: 13px;
    cursor: default;
    opacity: 0;
    transform: translateY(-4px);
    transition:
      opacity 0.1s ease,
      transform 0.1s ease;
  }
  .open button {
    opacity: 1;
    transform: none;
    transition:
      opacity 0.2s ease-out calc(40ms + var(--i) * 30ms),
      transform 0.24s ease-out calc(40ms + var(--i) * 30ms),
      background 0.1s ease;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--soft);
  }
  svg {
    flex: none;
    color: var(--tangerine); /* the capture colour, like the Capture button's dot */
  }
  .lbl {
    flex: 1;
    text-align: left;
  }
  kbd {
    font: inherit;
    font-size: 11.5px;
    color: var(--text-5);
    letter-spacing: 0.04em;
  }
</style>
