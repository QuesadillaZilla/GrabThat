<script lang="ts">
  // Scrolling capture's panel (PRD IC-10): how tall the picture is so far, Auto-scroll, Done
  // and Cancel. It is left out of the capture, so it can sit over the area.
  import { can } from "./can";
  import { keys } from "./platform";
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { onEvent } from "./events";
  import CloseX from "./CloseX.svelte";

  type Status = {
    state: "ready" | "moving" | "still" | "lost";
    width: number;
    height: number;
    auto: boolean;
    note: string | null;
    /** Auto-scroll needs Accessibility: explaining why, or waiting for it to be turned on. */
    ask: "why" | "waiting" | null;
  };

  let s = $state<Status>({ state: "ready", width: 0, height: 0, auto: false, note: null, ask: null });

  const message = $derived(
    s.note ??
      (s.state === "lost"
        ? "Too fast. Scroll back up a little."
        : s.auto
          ? "Scrolling to the end…"
          : s.state === "ready"
            ? "Scroll down slowly"
            : "Keep scrolling, or press Done"),
  );

  // A failure leaves the panel as it was; the app's status events say what's really going on.
  const act = (action: "auto" | "done" | "cancel" | "allow" | "later") =>
    invoke("scroll_control", { action }).catch((e) => console.error("scroll control failed", action, e));

  onMount(() => {
    return onEvent<Status>("scroll:status", (p) => (s = p), true);
  });
</script>

<div class="panel" role="group" aria-label="Scrolling capture">
  {#if s.ask}
    <div class="text" role="status">
      {#if s.ask === "why"}
        <b>Let GrabThat scroll for you?</b>
        <span class="why">macOS calls this Accessibility. You can also keep scrolling by hand.</span>
      {:else}
        <b>Turn on GrabThat in the list</b>
        <span class="why">It's in System Settings, under Accessibility. Then come back here.</span>
      {/if}
    </div>
    <button onclick={() => act("later")}>Not Now</button>
    {#if s.ask === "why"}<button class="primary" onclick={() => act("allow")}>Allow…</button>{/if}
  {:else}
    <span class={["dot", s.state]} aria-hidden="true"></span>
    <div class="text">
      <span class={["msg", { warn: s.state === "lost", long: !!s.note }]} role="status">{message}</span>
      {#if !s.note}<span class="size">{s.width} × {s.height}</span>{/if}
    </div>
    {#if can.autoScroll}<button onclick={() => act("auto")} aria-pressed={s.auto}>{s.auto ? "Pause" : "Auto-scroll"}</button>{/if}
    <button class="primary" onclick={() => act("done")} title={keys("Finish (Return)")}>Done</button>
  {/if}
  <button class="close" onclick={() => act("cancel")} title="Cancel (Esc)" aria-label="Cancel the scrolling capture">
    <CloseX />
  </button>
</div>

<style>
  :global(html[data-view="scroll"]),
  :global(html[data-view="scroll"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .panel {
    /* The margin leaves room for the shadow. */
    position: fixed;
    inset: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    border-radius: 14px;
    background: rgba(28, 28, 30, 0.94);
    box-shadow:
      0 0 0 1px rgba(255, 255, 255, 0.12),
      0 3px 8px rgba(0, 0, 0, 0.35);
    color: #f2f2f7;
    font:
      500 12px/1.25 -apple-system,
      BlinkMacSystemFont,
      system-ui,
      sans-serif;
    user-select: none;
    -webkit-user-select: none;
    cursor: default;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #8e8e93;
  }
  .dot.moving,
  .dot.still {
    background: #30d158;
  }
  .dot.lost {
    background: #ff9f0a;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .msg.warn {
    color: #ffb340;
  }
  .msg.long {
    font-size: 10.5px;
  }
  .text b {
    font-weight: 600;
  }
  .why {
    font-size: 11px;
    font-weight: 400;
    color: #c7c7cc;
  }
  .size {
    color: #aeaeb2;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  button {
    flex: none;
    font: inherit;
    color: #f2f2f7;
    background: rgba(255, 255, 255, 0.12);
    border: 0;
    border-radius: 8px;
    padding: 7px 11px;
    cursor: pointer;
  }
  button:hover {
    background: rgba(255, 255, 255, 0.2);
  }
  .primary {
    background: var(--soft);
    color: var(--text);
  }
  .primary:hover {
    background: var(--soft-hover);
  }
  .close {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 50%;
    color: #aeaeb2;
  }
</style>
