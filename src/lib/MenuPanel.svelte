<script lang="ts">
  // The panel under the menu bar icon (PRD SH-9; its window: src-tauri/src/panel.rs). The capture
  // button takes the kind of capture its icon shows. The kinds wait on an orbit around it as dots
  // and open when the pointer comes near; choosing one only changes what the button takes. The
  // pointer and the delay sit on the orbit's far side, always in view. On the right are the newest captures.
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick } from "svelte";
  import { dragOut } from "./dragOut";
  import { createEditor, type Ed } from "./editor/ed.svelte";
  import { onEvent } from "./events";
  import Glyph from "./Glyph.svelte";
  import { DELAYS, nextDelay, pileOrder, waits, type Kind } from "./menuPanel";
  import { keys } from "./platform";
  import { shortcutText, watchShortcuts } from "./shortcuts.svelte";
  import { updates, watchUpdates } from "./updates.svelte";
  import Wordmark from "./Wordmark.svelte";

  type Capture = { id: number; thumb: string; thumb_rev: number; name: string; app: string; title: string; missing: boolean };

  // The same icons as the capture screen and the Capture button's menu.
  const KINDS: { id: Kind; label: string; d: string }[] = [
    { id: "region", label: "Region", d: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" },
    { id: "window", label: "Window", d: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18" },
    { id: "full", label: "Screen", d: "M3 4h18v13H3zM8 21h8M12 17v4" },
    { id: "scroll", label: "Scrolling", d: "M7 3h10v18H7zM12 8v7M9.5 12.5 12 15l2.5-2.5" },
    { id: "text", label: "Text", d: "M5 7V5h14v2M12 5v14M9 19h6" },
  ];
  const ICONS = {
    pointer: "M6 3.5 18.5 12.5 12.7 13.4 9.8 18.8z",
    clock: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    check: "M5 12.5l4.5 4.5L19 7.5",
    edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
    pin: "M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6",
    library: "M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z",
    power: "M12 3v8M7 6a8 8 0 1 0 10 0",
  };
  /** The panel's width, as in panel.rs, and how much smaller it's drawn than laid out. */
  const W = 360;
  const ZOOM = 0.9;
  /** How many captures the pile holds; the last one is hidden until one in front goes. */
  const PILE = 4;

  let kind = $state<Kind>("region");
  let delay = $state(0);
  let pointer = $state(false);
  let captures = $state<Capture[]>([]);
  let total = $state(0);
  /** The capture brought to the front of the pile, until the panel closes. */
  let front = $state<number | null>(null);
  /** A capture taken since the panel was last open: it flies in from the capture button. */
  let fresh = $state<number | null>(null);
  let seen: number | null = null;
  /** The pointer is over the kinds, or over the pile. Kept here rather than as :hover, which
      stays on when the window goes from under the pointer. */
  let near = $state(false);
  let overPile = $state(false);
  /** The keyboard is on the orbit. */
  let keyed = $state(false);
  let over = $state<Kind | null>(null);
  let copied = $state<number | null>(null);
  let dragging = $state(false);
  let say = $state("");
  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  let panel = $state<HTMLElement>();
  /** Hidden between openings, so the last one never flashes before the next comes in. */
  let ready = $state(false);
  let petals = $state<HTMLElement>();
  let shutter = $state<HTMLElement>();

  const chosen = $derived(KINDS.find((k) => k.id === kind)!);
  const shown = $derived(KINDS.find((k) => k.id === (over ?? kind))!);
  const pile = $derived(pileOrder(captures, front));
  const update = $derived(updates.release && !updates.skipped ? updates.release.version : null);
  const settingsText = $derived(
    waits(shown.id) ? `${pointer ? "Pointer on" : "Pointer off"}, ${delay ? `${delay} s delay` : "no delay"}` : "No pointer or delay here",
  );

  const nameOf = (c: Capture) => c.title || c.app || c.name;
  const moving = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;

  function tell(text: string, ms = 1700) {
    say = text;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      say = "";
      copied = null;
    }, ms);
  }

  // Library captures keep the untouched picture in their file, with edits apart. This draws the
  // edits on, so a copy, a pin or a drag never shows what was hidden. Made when first needed.
  let editor: Ed | undefined;
  const io = () => (editor ??= createEditor()).io;

  async function loadCaptures() {
    try {
      const [items, facets] = await Promise.all([
        invoke<Capture[]>("library_list", { query: { favourites: false, limit: PILE + 4 } }),
        invoke<{ total: number }>("library_facets"),
      ]);
      captures = items.filter((c) => !c.missing).slice(0, PILE);
      total = facets.total;
    } catch (e) {
      console.error("captures not listed", e);
    }
  }

  async function loadSettings() {
    try {
      const s = await invoke<{ menuKind: string | null; menuDelay: number; showPointer: boolean }>("settings_get");
      kind = KINDS.find((k) => k.id === s.menuKind)?.id ?? "region";
      delay = DELAYS.includes(s.menuDelay) ? s.menuDelay : 0;
      pointer = s.showPointer;
    } catch (e) {
      console.error("settings not read", e);
    }
  }

  function rest() {
    clearTimeout(leaving);
    near = overPile = keyed = dragging = false;
    over = front = copied = fresh = null;
    say = "";
  }

  /** The panel drops out of the menu bar icon, then its parts settle: the capture button pops,
      the orbit draws itself and sends its dots out, and the pile is dealt. Everything can be
      clicked from the start. */
  function enter(from: number) {
    if (!panel || !moving()) return;
    const spring = "cubic-bezier(0.3, 1.5, 0.5, 1)";
    const run = (what: string, frames: Keyframe[], duration: number, delay = 0, easing = spring, step = 0) =>
      panel!.querySelectorAll(what).forEach((el, i) => el.animate(frames, { duration, delay: delay + i * step, easing, fill: "backwards" }));
    panel.style.transformOrigin = `${from / ZOOM}px 0`;
    panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, easing: "ease-out" });
    panel.animate([{ transform: "translateY(-10px) scale(0.86, 0.72)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(0.2, 1.25, 0.35, 1)" });
    run(".shutter", [{ transform: "scale(0.4)" }, { transform: "none" }], 420, 70);
    run(".path circle", [{ strokeDasharray: "0 1" }, { strokeDasharray: "1 1" }], 460, 110, "cubic-bezier(0.4, 0, 0.2, 1)");
    run(".petal", [{ transform: "rotate(var(--turn)) translateX(24px) rotate(calc(-1 * var(--turn))) scale(0)" }, {}], 400, 150, spring, 28);
    run(".moon", [{ transform: "scale(0)" }, {}], 360, 190, spring, 50);
    run(".z1, .z2", [{ transform: "none" }, {}], 480, 140);
    // As one, so a card behind never shows through the front one.
    run(".pile", [{ transform: "translateX(24px) scale(0.9)", opacity: 0 }, { transform: "none", opacity: 1 }], 380, 70, "cubic-bezier(0.2, 1.1, 0.35, 1)");
    run(".head, .caption, .foot", [{ transform: "translateY(-5px)", opacity: 0 }, { transform: "none", opacity: 1 }], 240, 70, "ease-out", 45);
  }

  /** `from` is where the menu bar icon's middle is, along the panel's top edge. */
  async function opened(from: number) {
    rest();
    const isNew = () => {
      const newest = captures[0]?.id ?? null;
      if (seen !== null && newest !== null && newest > seen) fresh = newest;
      if (newest !== null) seen = newest;
    };
    isNew();
    ready = true;
    await tick();
    enter(from);
    // The panel itself, so nothing looks chosen until a key is used.
    panel?.focus();
    loadSettings();
    await loadCaptures();
    isNew();
  }

  onMount(() => {
    watchShortcuts();
    watchUpdates();
    loadSettings();
    loadCaptures().then(() => (seen ??= captures[0]?.id ?? 0));
    // Opened before the page was listening, right after launch.
    getCurrentWindow().isVisible().then((on) => void (on && !ready && opened(W / 2)), () => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes come in bursts: a new capture, its thumbnail, then its text.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(loadCaptures, 250);
    };
    const off = [
      onEvent<number>("menu:open", opened),
      onEvent("menu:closed", () => {
        rest();
        ready = false;
      }),
      onEvent("library:changed", soon),
      onEvent("capture:done", soon),
    ];
    return () => {
      off.forEach((f) => f());
      clearTimeout(timer);
      clearTimeout(sayTimer);
    };
  });

  let leaving: ReturnType<typeof setTimeout> | undefined;
  function arrive() {
    clearTimeout(leaving);
    near = true;
  }
  /** After a moment, so cutting a corner from one kind to another doesn't close them. */
  function depart() {
    over = null;
    clearTimeout(leaving);
    leaving = setTimeout(() => (near = false), 140);
  }

  const save = () => invoke("panel_set", { kind, delay }).catch((e) => tell(`Couldn't save that: ${e}`, 4000));

  function choose(k: Kind) {
    if (k === kind) return;
    kind = k;
    save();
  }

  function cycleDelay() {
    delay = nextDelay(delay);
    save();
  }

  function togglePointer() {
    pointer = !pointer;
    invoke("settings_pointer", { on: pointer }).catch((e) => {
      pointer = !pointer;
      tell(`Couldn't save that: ${e}`, 4000);
    });
  }

  /** The app closes the panel, waits for it to leave the screen, then captures. */
  const capture = () => invoke("panel_capture", { kind, delay }).catch((e) => tell(String(e), 4000));

  /** Closes the panel, then does something that brings up a window of GrabThat's. */
  async function leave(command: string, args?: Record<string, unknown>) {
    try {
      await invoke("panel_close", { back: false });
      await invoke(command, args);
    } catch (e) {
      console.error(`${command} failed`, e);
    }
  }

  async function copy(id: number) {
    try {
      await io().copyCapture(id);
      copied = id;
      tell("Copied");
    } catch (e) {
      tell(`Couldn't copy it: ${e}`, 4000);
    }
  }

  async function pin(id: number) {
    try {
      await io().pinCapture(id);
      await invoke("panel_close", { back: false });
    } catch (e) {
      tell(`Couldn't pin it: ${e}`, 4000);
    }
  }

  /** Drag the front capture into another app or a folder. */
  function drag(e: PointerEvent, id: number) {
    if ((e.target as HTMLElement).closest("button")) return;
    dragOut(e, {
      lazy: true,
      prepare: async () => {
        dragging = true;
        return [await io().dragFile(id)];
      },
      failed: (p) => tell(`Couldn't drag it out: ${p}`, 4000),
      ended: (taken) => {
        dragging = false;
        if (taken) invoke("panel_close", { back: false });
      },
    });
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      invoke("panel_close", { back: true });
      return;
    }
    if (e.metaKey && e.key === ",") {
      e.preventDefault();
      leave("open_settings");
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // From the kinds, the capture button, or before anything has the keyboard.
    const t = e.target as HTMLElement;
    const petal = !!petals?.contains(t);
    if (!petal && t !== shutter && t.closest("button")) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const i = (KINDS.indexOf(chosen) + step + KINDS.length) % KINDS.length;
      over = null;
      choose(KINDS[i].id);
      petals?.querySelectorAll("button")[i].focus();
      keyed = true;
    } else if (e.key === "Enter" && t !== shutter) {
      e.preventDefault();
      capture();
    }
  }
</script>

{#snippet icon(d: string, size: number)}
  <svg class="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>
{/snippet}

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events: a click beside the panel, on its shadow, closes it; so does Esc -->
<div class="room" onpointerdown={(e) => e.target === e.currentTarget && invoke("panel_close", { back: true })}>
  <div class={["panel", { ready }]} role="dialog" aria-label="GrabThat" tabindex="-1" style:zoom={ZOOM} bind:this={panel}>
    <div class="head">
      <span class="glyph"><Glyph size={19} /></span>
      <Wordmark width={96} />
    </div>

    <div class={["duo", { out: near || keyed }]}>
      <div class="hub">
        <svg class="path" width="2" height="2" aria-hidden="true"><circle r="66" pathLength="1" stroke-dasharray="1 1" /></svg>
      </div>
      <!-- The kinds open from their own side of the orbit only: going to the capture button
           leaves them as dots. -->
      <div
        role="presentation"
        onpointerenter={arrive}
        onpointermove={arrive}
        onpointerleave={depart}
        onfocusin={(e) => (keyed = (e.target as HTMLElement).matches(":focus-visible"))}
        onfocusout={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) keyed = false;
        }}
      >
        <div class="reach"></div>
        <div class="hub kinds" role="radiogroup" aria-label="What to capture" bind:this={petals}>
          {#each KINDS as k, i (k.id)}
            <button
              class={["petal", { sel: k.id === kind }]}
              style:--i={i}
              style:--rest="{(i - 2) * 26}deg"
              style:--open="{(i - 2) * 38}deg"
              role="radio"
              aria-checked={k.id === kind}
              aria-label={k.label}
              tabindex={k.id === kind ? 0 : -1}
              onclick={() => choose(k.id)}
              onpointerenter={() => (over = k.id)}
              onpointerleave={() => (over = null)}
            >
              {@render icon(k.d, 17)}
            </button>
          {/each}
        </div>
      </div>
      <div class="hub front">
        <button class="shutter" bind:this={shutter} aria-label="Capture: {chosen.label}" onclick={capture}>
          <span class="disc">
            {#key kind}<span class="pop">{@render icon(chosen.d, 26)}</span>{/key}
          </span>
        </button>
      </div>

      <button class={["moon", "top", { on: pointer, na: !waits(kind) }]} role="switch" aria-checked={pointer} aria-label="Mouse pointer in captures" title="Mouse pointer" onclick={togglePointer}>
        {@render icon(ICONS.pointer, 15)}
      </button>
      <button class={["moon", "low", { on: delay, na: !waits(kind) }]} aria-label="Delay: {delay ? `${delay} seconds` : 'off'}" title="Delay" onclick={cycleDelay}>
        {#key delay}<span class="pop">{#if delay}{delay}s{:else}{@render icon(ICONS.clock, 15)}{/if}</span>{/key}
      </button>

      <div class={["pile", { fan: overPile }]} role="group" aria-label="Newest captures" onpointerenter={() => (overPile = true)} onpointermove={() => (overPile = true)} onpointerleave={() => (overPile = false)}>
        {#each captures.map((c) => ({ c, z: pile.indexOf(c.id) })) as { c, z } (c.id)}
          <div class={["leaf", `z${z}`, { fly: c.id === fresh && z === 0 }]}>
            <!-- svelte-ignore a11y_no_static_element_interactions: a mouse gesture; Copy does the same by button -->
            <div class={["pic", { dragging: dragging && z === 0 }]} onpointerdown={(e) => z === 0 && drag(e, c.id)}>
              {#key c.thumb_rev}<img src="{convertFileSrc(c.thumb)}?v={c.thumb_rev}" alt={nameOf(c)} draggable="false" onerror={(e) => ((e.currentTarget as HTMLElement).style.visibility = "hidden")} />{/key}
              {#if z === 0}
                <div class="acts">
                  <button class={{ ok: copied === c.id }} aria-label="Copy" title="Copy" onclick={() => copy(c.id)}>{@render icon(copied === c.id ? ICONS.check : ICONS.copy, 15)}</button>
                  <button aria-label="Edit" title="Edit" onclick={() => leave("library_edit", { id: c.id })}>{@render icon(ICONS.edit, 15)}</button>
                  <button aria-label="Pin" title="Pin on screen" onclick={() => pin(c.id)}>{@render icon(ICONS.pin, 15)}</button>
                </div>
              {/if}
            </div>
            {#if z === 1 || z === 2}
              <button class="behind" aria-label="Bring {nameOf(c)} forward" title="Bring forward" onclick={() => ((front = c.id), (fresh = null))}></button>
            {/if}
          </div>
        {:else}
          <div class="none">Your captures<br />land here</div>
        {/each}
      </div>
    </div>

    <div class="caption">
      <span class="what" aria-live="polite">
        {#if say}<b>{say}</b>{:else}<b>{shown.label}</b><span class="keys">{keys(shortcutText(shown.id))}</span>{/if}
      </span>
      {#if say.length < 24}<span class="small">{settingsText}</span>{/if}
    </div>

    <div class="foot">
      <button onclick={() => leave("open_library")}>{@render icon(ICONS.library, 15)}Library<span class="small">{total}</span></button>
      <span class="gap"></span>
      {#if update}<button class="update" onclick={() => leave("update_window")}>Update to {update}</button>{/if}
      <button aria-label="Settings" title="Settings" onclick={() => leave("open_settings")}>
        <svg class="ic" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="6.6" /><circle cx="12" cy="12" r="2.4" />
          <path stroke-width="3" d="M19 12h2.6M16.9 16.9l1.9 1.9M12 19v2.6M7.1 16.9l-1.9 1.9M5 12H2.4M7.1 7.1 5.2 5.2M12 5V2.4M16.9 7.1l1.9-1.9" />
        </svg>
      </button>
      <button aria-label="Quit GrabThat" title="Quit GrabThat" onclick={() => leave("quit_app")}>{@render icon(ICONS.power, 16)}</button>
    </div>
  </div>
</div>

<style>
  :global(html[data-view="menu"]),
  :global(html[data-view="menu"] body) {
    margin: 0;
    background: transparent;
    overflow: hidden;
  }
  /* The sizes here match panel.rs. */
  .room {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    padding: 6px 32px 48px;
  }
  .panel {
    --panel: light-dark(#fbfbfd, #2a2a2d);
    --well: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.07));
    --hover: light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.13));
    --line: light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.12));
    --petal: light-dark(#e6e6ea, #434347);
    --lift: light-dark(#d2d2d9, #5c5c62);
    --moon: light-dark(#b5daff, #255a94);
    --dot: light-dark(#a3a3aa, #636368);
    --muted: light-dark(#55555a, #c0c0c6);
    box-sizing: border-box;
    position: relative;
    height: 244px;
    padding: 12px 14px 8px;
    border-radius: 18px;
    opacity: 0;
    background: var(--panel);
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22)),
      0 10px 28px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.5));
    color: var(--text);
    font: 13px/18px -apple-system, BlinkMacSystemFont, sans-serif;
    display: flex;
    flex-direction: column;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .panel.ready {
    opacity: 1;
  }
  .panel:focus {
    outline: none;
  }
  button {
    font: inherit;
    color: inherit;
    border: 0;
    margin: 0;
    padding: 0;
    background: transparent;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .ic {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .small {
    font-size: 11.5px;
    line-height: 14px;
    color: var(--muted);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .pop {
    display: flex;
    animation: pop 0.3s cubic-bezier(0.3, 1.6, 0.5, 1) both;
  }
  @keyframes pop {
    from {
      transform: scale(0.5);
    }
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 22px;
    /* Over the orbit's corner, which reaches up beside it. */
    position: relative;
    z-index: 8;
    align-self: center;
  }
  .glyph {
    display: flex;
    color: var(--tangerine);
  }

  .duo {
    position: relative;
    height: 166px;
    margin-top: -18px;
  }

  /* The orbit: 66 px around the capture button. */
  .hub {
    position: absolute;
    left: 66px;
    top: 84px;
    width: 0;
    height: 0;
  }
  .kinds {
    z-index: 6;
  }
  .front {
    z-index: 7;
  }
  /* Where the pointer opens the kinds: over the dots, then over all they open to. */
  .reach {
    position: absolute;
    z-index: 5;
    left: 98px;
    top: 14px;
    width: 50px;
    height: 140px;
  }
  .out .reach {
    left: 60px;
    top: 0;
    width: 104px;
    height: 166px;
  }
  .path {
    position: absolute;
    left: 0;
    top: 0;
    overflow: visible;
    pointer-events: none;
  }
  .path circle {
    fill: none;
    stroke: var(--muted);
    stroke-opacity: 0.3;
    transition:
      stroke 0.25s,
      stroke-opacity 0.25s;
  }
  .out .path circle {
    stroke: var(--tangerine);
    stroke-opacity: 0.7;
  }
  .shutter {
    position: absolute;
    left: -38px;
    top: -38px;
    width: 76px;
    height: 76px;
    box-sizing: border-box;
    border: 3px solid var(--tangerine);
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .disc {
    flex: none;
    width: 61px;
    height: 61px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--tangerine);
    color: var(--ink);
    transition:
      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),
      background 0.2s;
  }
  .shutter:hover .disc {
    transform: scale(1.07);
    background: #f56a24;
  }
  .shutter:active .disc {
    transform: scale(0.86);
    transition-duration: 0.08s;
  }

  /* Each kind is a dot at rest, and opens to a button farther along the orbit. */
  .petal {
    --turn: var(--rest);
    --size: 0.2;
    position: absolute;
    left: -18px;
    top: -18px;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--dot);
    pointer-events: none;
    transform: rotate(var(--turn)) translateX(66px) rotate(calc(-1 * var(--turn))) scale(var(--size));
    transition:
      transform 0.36s cubic-bezier(0.3, 1.5, 0.5, 1),
      background 0.15s;
  }
  .petal .ic {
    opacity: 0;
    transition: opacity 0.15s;
  }
  .petal.sel {
    background: var(--azure);
  }
  .out .petal {
    --turn: var(--open);
    --size: 1;
    pointer-events: auto;
    background: var(--petal);
    box-shadow:
      0 0 0 1px var(--line),
      0 4px 10px rgba(0, 0, 0, 0.18);
    transition-delay: calc(var(--i) * 0.03s), 0s;
  }
  .out .petal .ic {
    opacity: 1;
  }
  .out .petal:hover {
    --size: 1.16;
    background: var(--lift);
    transition-delay: 0s;
  }
  .out .petal:active {
    --size: 0.94;
    transition-delay: 0s;
  }
  .out .petal.sel {
    background: var(--moon);
  }

  .moon {
    position: absolute;
    z-index: 7;
    left: 0;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--petal);
    box-shadow: 0 0 0 4px var(--panel); /* a break in the orbit's line */
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition:
      background 0.18s,
      transform 0.3s cubic-bezier(0.3, 1.7, 0.5, 1);
  }
  .moon.top {
    top: 27px;
  }
  .moon.low {
    top: 111px;
  }
  .moon.on {
    background: var(--moon);
  }
  .moon.na {
    background: var(--petal);
    color: var(--muted);
  }
  .moon:hover {
    transform: scale(1.13);
  }
  .moon:active {
    transform: scale(0.92);
  }

  /* The pile leans to the right, and fans out under the pointer. */
  .pile {
    position: absolute;
    left: 158px;
    top: 34px;
    width: 140px;
    height: 98px;
    transition:
      transform 0.36s cubic-bezier(0.3, 1.2, 0.4, 1),
      opacity 0.25s;
  }
  .out .pile {
    transform: translateX(18px) scale(0.94);
    opacity: 0.4;
  }
  .leaf {
    position: absolute;
    inset: 0;
    transition:
      transform 0.42s cubic-bezier(0.3, 1.3, 0.4, 1),
      opacity 0.3s;
  }
  .z0 {
    z-index: 4;
  }
  .z1 {
    z-index: 3;
    transform: translate(29px, 3px) rotate(4deg) scale(0.95);
  }
  .z2 {
    z-index: 2;
    transform: translate(54px, 9px) rotate(8deg) scale(0.9);
  }
  .z3 {
    z-index: 1;
    opacity: 0;
    pointer-events: none;
    transform: translate(60px, 11px) rotate(9deg) scale(0.85);
  }
  .fan .z1 {
    transform: translate(40px, 3px) rotate(4deg) scale(0.96);
  }
  .fan .z2 {
    transform: translate(74px, 9px) rotate(8deg) scale(0.92);
  }
  .fly {
    animation: fly 0.55s cubic-bezier(0.25, 1.2, 0.4, 1) both;
  }
  @keyframes fly {
    from {
      transform: translateX(-150px) scale(0.2);
      opacity: 0;
    }
  }
  .pic {
    position: relative;
    height: 100%;
    border-radius: 10px;
    overflow: hidden;
    background: light-dark(#ececf0, #38383c);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14)),
      0 3px 10px rgba(0, 0, 0, 0.16);
    transition: opacity 0.15s;
  }
  .pic.dragging {
    opacity: 0.55;
  }
  .pic img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }
  .acts {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    transition: background 0.18s;
  }
  .acts button {
    width: 27px;
    height: 27px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.95);
    color: #1d1d1f;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transform: translateY(8px) scale(0.85);
    transition:
      opacity 0.16s,
      transform 0.26s cubic-bezier(0.3, 1.6, 0.5, 1),
      background 0.12s;
  }
  .acts button:nth-child(2) {
    transition-delay: 0.03s, 0.03s, 0s;
  }
  .acts button:nth-child(3) {
    transition-delay: 0.06s, 0.06s, 0s;
  }
  .fan .pic:hover .acts,
  .acts:has(:focus-visible) {
    background: rgba(0, 0, 0, 0.5);
  }
  .fan .pic:hover .acts button,
  .acts:has(:focus-visible) button {
    opacity: 1;
    transform: none;
  }
  .acts button:hover {
    background: #b5daff;
  }
  .fan .pic:hover .acts button:active {
    transform: scale(0.9);
  }
  .acts button.ok {
    background: var(--azure);
    color: #fff;
  }
  .behind {
    position: absolute;
    inset: 0;
    border-radius: 10px;
  }
  .behind:hover {
    background: rgba(30, 140, 255, 0.16);
  }
  .none {
    box-sizing: border-box;
    height: 100%;
    margin-left: 28px;
    border: 1.5px dashed var(--dot);
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }

  .caption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    height: 20px;
    margin-top: 4px;
  }
  .what {
    display: flex;
    align-items: baseline;
    gap: 7px;
    min-width: 0;
    white-space: nowrap;
  }
  .what b {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .keys {
    color: var(--muted);
    letter-spacing: 0.05em;
  }

  .foot {
    display: flex;
    align-items: center;
    margin: 2px -6px 0;
  }
  .foot button {
    height: 28px;
    padding: 0 8px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 7px;
    transition: background 0.15s;
  }
  .foot button:hover {
    background: var(--hover);
  }
  .foot .update {
    height: 24px;
    margin-right: 4px;
    padding: 0 10px;
    border-radius: 12px;
    background: var(--soft);
    font-size: 12px;
  }
  .foot .update:hover {
    background: var(--soft-hover);
  }
  .gap {
    flex: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .panel,
    .panel :global(*) {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
