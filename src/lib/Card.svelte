<script module lang="ts">
  export type Action = "edit" | "save" | "pin" | "copy_image" | "again" | "dismiss";
  export type Done = {
    id: number;
    width: number;
    height: number;
    scale: number;
    app: string;
    kind: string;
    text: string | null;
    lines: number;
    /** Where those lines are in the picture: x, y, width, height, as fractions of its size. */
    marks: [number, number, number, number][];
    problem: string | null;
    /** It joins the captures already on the card. */
    joins: boolean;
    /** What the card shows, counted up: closing it names this, so it can't close a newer one. */
    shown: number;
  };
</script>

<script lang="ts">
  // The after-capture card (PRD IC-7, IC-25; its window: src-tauri/src/capture/card.rs; the
  // numbers: docs/MENU-AND-CARD-SPEC.md). Captures taken while it's up land on a pile, newest in
  // front, to scroll through; Edit, Save and Pin act on the front one and take it off. Every
  // capture is already in the Library, so nothing here can lose one. The card goes by itself, and
  // waits while the pointer is on it. Text and failures have CardNote.svelte instead,
  // which shares the styles marked :global here.
  import { fileName } from "./paths";
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { pngUrl } from "./blobUrl";
  import { Browse } from "./browse.svelte";
  import CardNote from "./CardNote.svelte";
  import CloseX from "./CloseX.svelte";
  import { dragOut } from "./dragOut";
  import { answerPings, onEvent } from "./events";
  import NewGlow from "./NewGlow.svelte";
  import { CARD_POSES, poseStyle } from "./pile";
  import PilePicture from "./PilePicture.svelte";
  import { still } from "./motion";
  import { rightish } from "./platform";
  import { Pointed } from "./pointed.svelte";

  type Item = { id: number; w: number; h: number; scale: number; app: string; src: string | null; gone: boolean; /** Seconds from when it arrives until it glows; 0 once it has. */ glow: number };

  const ONE = 5000;
  const MANY = 8000;
  /** How long it stays after the last capture was saved or all were copied, or edited or pinned. */
  const SAVED_FOR = 2500;
  const LEFT_FOR = 900;
  /** The landing, and the shorter one for captures less than a second apart. */
  const LAND = 1170;
  const LAND_QUICK = 460;
  const QUICK = 1000;
  /** Copied text says when its scan is over (1.9 s); this is in case it never does. */
  const SCAN_MOST = 4000;
  const SAY = 1100;
  const life = (n: number) => (n > 1 ? MANY : ONE);

  /** Newest first. One taken off stays, marked, until it has dropped away. */
  let items = $state<Item[]>([]);
  /** Anything but a plain capture. */
  let note = $state.raw<Done | null>(null);
  let thumb = $state<string | null>(null);
  let savedAs = $state<string | null>(null);
  let shown = 0;
  let landed = 0; // when the last capture arrived
  /** The newest capture, which is the one on the clipboard. It may have left the pile since. */
  let newest = $state(0);
  let run = $state(0);
  let landing = $state<"no" | "full" | "quick">("no");
  /** How many Copy all copied; the pile has squared up. */
  let done = $state(0);
  /** What just happened, instead of the count. */
  let said = $state("");
  let problem = $state<string | null>(null);

  let hovering = $state(false);
  /** The pointer is over the pile, not just the card. */
  let onPile = $state(false);
  /** Another capture is being taken: the card waits to see if it joins. */
  let capturing = $state(false);
  let dragging = $state(false);
  /** A button is at work, such as Save's window. */
  let busy = $state(false);
  /** It has left the screen, or is about to. */
  let away = $state(false);
  let root = $state<HTMLElement>();
  const pointed = new Pointed();
  let landTimer: ReturnType<typeof setTimeout> | undefined;
  let sayTimer: ReturnType<typeof setTimeout> | undefined;

  const live = $derived(items.filter((i) => !i.gone));
  const browse: Browse = new Browse(() => (done ? 0 : live.length - 1));
  const front = $derived(live[Math.min(browse.at, live.length - 1)]);
  const copied = $derived(front?.id === newest);
  const title = $derived(
    said || (done ? `All ${done} copied` : live.length < 2 ? (copied ? "Copied" : "Grabbed") : browse.at ? `${browse.at + 1} of ${live.length}` : `${live.length} grabbed`),
  );

  /** The countdown: how long it was and what's left. A new object starts it over. */
  let clock = $state.raw({ ms: ONE, left: ONE });
  const held = $derived(away || hovering || capturing || dragging || busy || landing !== "no" || (!!note?.problem && !savedAs));
  $effect(() => {
    const c = clock;
    if (held) return;
    const since = Date.now();
    const timer = setTimeout(ranOut, c.left);
    return () => {
      clearTimeout(timer);
      c.left = Math.max(0, c.left - (Date.now() - since));
    };
  });
  const restart = (ms: number) => (clock = { ms, left: ms });

  // The arrow keys, only while the pointer is over a pile.
  const keys = $derived(onPile && live.length > 1 && !done && !note);
  $effect(() => {
    if (!keys) return;
    invoke("card_keys", { on: true }).catch((e) => console.error("no arrow keys", e));
    return () => void invoke("card_keys", { on: false }).catch(() => {});
  });

  function dismiss() {
    invoke("card_dismiss", { shown }).catch((e) => console.error("the card didn't close", e));
  }

  /** Its time is up. The app remembers the pile for a while, so what's on it stays here too: the next
   *  capture may bring it back. `gone` says when that's over. */
  function ranOut() {
    away = true;
    invoke("card_dismiss", { shown, ranOut: true }).catch((e) => console.error("the card didn't close", e));
  }

  function forget(list: Item[]) {
    for (const i of list) if (i.src) URL.revokeObjectURL(i.src);
  }

  async function show(d: Done) {
    invoke("card_taken", { shown: d.shown }).catch((e) => console.error("not said to be shown", e));
    if (d.shown === shown) return; // told twice
    shown = d.shown;
    away = false;
    // The card is reused, and a hidden window gets no mouseleave.
    if (!d.joins) {
      hovering = onPile = false;
      pointed.at(null);
    }
    busy = dragging = false;
    savedAs = problem = null;
    clearTimeout(sayTimer);
    said = "";
    done = 0;
    browse.reset();
    clearTimeout(landTimer);
    if (thumb) URL.revokeObjectURL(thumb);
    thumb = null;
    if (!d.id || d.problem) {
      note = d;
      run++;
      // Copied text is scanned off its picture first; the countdown starts after.
      landing = d.text && !still() ? "full" : "no";
      if (landing !== "no") landTimer = setTimeout(() => (landing = "no"), SCAN_MOST);
      forget(items);
      items = [];
      restart(ONE);
      const scan = landing !== "no";
      const src = d.id ? await picture(d.id) : scan ? await picture(null) : null;
      if (shown === d.shown) {
        thumb = src;
        if (scan && !src) landing = "no"; // just the slip, then
      } else if (src) URL.revokeObjectURL(src);
      return;
    }
    note = null;
    const now = Date.now();
    const soon = d.joins && now - landed < QUICK;
    landed = now;
    newest = d.id;
    const calm = still();
    // As the capture touches down, while the tangerine outline is still fading: one glow, not two.
    // The menu's starts at a touch as well, the ring's on the pile.
    const item: Item = { id: d.id, w: d.width, h: d.height, scale: d.scale, app: d.app, src: null, gone: false, glow: calm ? 0 : soon ? 0.06 : 0.58 };
    if (!d.joins) forget(items);
    items = [item, ...(d.joins ? items.filter((i) => !i.gone) : [])];
    run++;
    landing = calm ? "no" : soon ? "quick" : "full";
    landTimer = setTimeout(() => (landing = "no"), soon ? LAND_QUICK : LAND);
    restart(life(live.length));
    const src = await picture(d.id);
    const mine = items.find((i) => i.id === d.id);
    if (mine) mine.src = src;
    else if (src) URL.revokeObjectURL(src);
  }

  /** The card has left the screen and nothing can join it any more: nothing of the captures stays in
   *  memory. */
  function gone(what: number) {
    if (what !== shown) return;
    away = true;
    clearTimeout(landTimer);
    clearTimeout(sayTimer);
    landing = "no";
    pointed.at(null);
    browse.reset();
    forget(items);
    items = [];
    note = null;
    if (thumb) URL.revokeObjectURL(thumb);
    thumb = null;
  }

  /** A capture on the card, or with null what Grab Text read. */
  const picture = (id: number | null) =>
    (id === null ? invoke<ArrayBuffer>("card_grabbed") : invoke<ArrayBuffer>("card_picture", { id })).then(pngUrl, (e) => {
      console.error("no picture for the card", e);
      return null;
    });

  const SAID: Partial<Record<Action, string>> = { edit: "Opening", save: "Saved", pin: "Pinned" };
  const DID: Record<Action, string> = { edit: "open the editor", save: "save it", pin: "pin it", copy_image: "copy the image", again: "try again", dismiss: "close the card" };

  async function act(action: Action) {
    if (action === "dismiss") return dismiss();
    if (busy) return;
    if (action === "again") {
      busy = true; // until the card has gone
      return void invoke("card_try_again", { shown }).catch((e) => ((busy = false), failed(`Couldn't try again: ${e}`)));
    }
    browse.rest();
    const id = note ? note.id : front?.id;
    if (id === undefined) return;
    const mine = shown;
    problem = null;
    busy = true;
    try {
      const saved = await invoke<string | null>("card_action", { action, id });
      // Something newer may have come up meanwhile. This one has still left the pile.
      if (shown === mine) busy = false;
      if (action === "save" && !saved) return; // cancelled: it's still here, and the countdown carries on
      if (note) {
        if (shown !== mine) return;
        if (!saved) return dismiss();
        savedAs = fileName(saved);
        return void restart(SAVED_FOR);
      }
      took(id, SAID[action]!, action === "save" ? SAVED_FOR : LEFT_FOR);
    } catch (e) {
      console.error("card action failed", action, e);
      if (shown !== mine) return;
      busy = false;
      failed(`Couldn't ${DID[action]}: ${e}`);
    }
  }

  function failed(what: string) {
    problem = what;
    restart(life(live.length));
  }

  /** A capture was edited, saved or pinned: it drops off the pile, or the card says so and goes. */
  function took(id: number, what: string, stay: number) {
    const item = live.find((i) => i.id === id);
    if (!item) return;
    clearTimeout(sayTimer);
    said = what;
    if (live.length < 2) return void restart(stay);
    sayTimer = setTimeout(() => (said = ""), SAY);
    drop(item);
  }

  /** Takes one off the pile, which has others. What's in front stays there, unless it's this. */
  function drop(item: Item) {
    const at = live.indexOf(item) < browse.at ? browse.at - 1 : browse.at;
    item.gone = true;
    browse.go(at);
    restart(life(live.length));
    setTimeout(() => {
      forget(items.filter((i) => i.id === item.id));
      items = items.filter((i) => i.id !== item.id);
    }, 500);
  }

  /** One was edited in the editor. What's here is from before that, so it goes. */
  function edited(id: number) {
    if (note) return void (note.id === id && dismiss());
    const item = live.find((i) => i.id === id);
    if (!item) return;
    if (live.length < 2) dismiss();
    else drop(item);
  }

  async function copyAll() {
    if (busy || done || live.length < 2) return;
    browse.rest();
    const mine = shown;
    problem = null;
    busy = true;
    try {
      const ids = live.map((i) => i.id).reverse(); // in the order they were taken
      await invoke("card_copy_all", { ids });
      if (shown !== mine) return;
      browse.go(0);
      clearTimeout(sayTimer);
      said = "";
      done = ids.length;
      restart(SAVED_FOR);
    } catch (e) {
      if (shown === mine) failed(`Couldn't copy them: ${e}`);
    } finally {
      if (shown === mine) busy = false;
    }
  }

  /** Drag the front picture into another app or a folder, or the whole pile: from the squared-up
   *  one after Copy all, or from that button. */
  function drag(e: PointerEvent, all = !!done) {
    if (e.button !== 0 || rightish(e)) return; // never a drag
    const mine = shown;
    const ids = note ? [note.id] : all ? live.map((i) => i.id).reverse() : front ? [front.id] : [];
    if (!ids.length) return;
    pressed = { x: e.screenX, y: e.screenY };
    problem = null;
    dragging = true;
    dragOut(e, {
      lazy: all && !done, // the button is mostly clicked
      prepare: () => invoke<string[]>("card_drag", { ids }),
      failed: (p) => shown === mine && failed(`Couldn't drag it out: ${p}`),
      ended: (taken) => {
        if (shown !== mine) return;
        dragging = false;
        if (taken && (note || ids.length === live.length)) dismiss();
      },
    });
  }

  /** A click on the front picture opens it in the editor; a press that moved was a drag. The second
   *  click of two is still on its way there. */
  let pressed = { x: 0, y: 0 };
  function click(e: MouseEvent) {
    if (Math.hypot(e.screenX - pressed.x, e.screenY - pressed.y) < 4 && said !== SAID.edit) act("edit");
  }

  onMount(() => {
    const off = [
      onEvent<Done>("card:show", show, true),
      answerPings(),
      // Told by the page's own mouse events and by the app, which sees the pointer even while
      // another app is active and the page gets no mouse events at all.
      onEvent<boolean>("card:hover", (on) => (hovering = on)),
      onEvent<boolean>("card:pile", (on) => (onPile = on)),
      onEvent<number>("card:edited", edited),
      onEvent<number>("card:gone", gone),
      onEvent<[number, number] | null>("card:pointer", (at) => pointed.at(at, root)),
      onEvent<boolean>("card:busy", (on) => (capturing = on)),
      onEvent<string>("card:key", (key) => keys && browse.nudge(key === "ArrowDown" || key === "ArrowRight" ? 1 : -1)),
    ];
    return () => {
      off.forEach((f) => f());
      clearTimeout(landTimer);
      clearTimeout(sayTimer);
    };
  });
</script>

{#snippet icon(d: string)}
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions: hovering only holds the countdown -->
<div class="card" bind:this={root} role="group" aria-label="Latest capture" onmouseenter={() => (hovering = true)} onmouseleave={() => (hovering = false)}>
  {#if note}
    {#key run}<CardNote info={note} scanning={landing !== "no"} scanned={() => (landing = "no")} {thumb} {savedAs} {problem} {dragging} {busy} {act} {drag} {click} />{/key}
  {:else}
    <div class={["shot", landing, { filed: done, gliding: browse.gliding }]} {@attach browse.attach} onwheel={() => (landing = "no")}>
      <span class="spot" aria-hidden="true"></span>
      {#each items as c, i (c.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events: mouse gestures; Edit and Save do the same by button -->
        <div
          class={["pic", { fly: i === 0 && landing !== "no", back: i > 0, dragging: dragging && (done || c === front) }]}
          style={done
            ? `transform:translate(${3 * live.indexOf(c)}px,${-5 * live.indexOf(c)}px) rotate(-3deg);opacity:${live.indexOf(c) < 4 ? 1 : 0};z-index:${Math.max(0, 4 - live.indexOf(c))}`
            : poseStyle(c.gone ? -1 : live.indexOf(c) - browse.pos, CARD_POSES)}
          data-tip={done ? `Click to edit the front one, or drag all ${done} into another app or a folder` : "Click to edit, or drag into another app or a folder"}
          onpointerdown={(e) => drag(e)}
          onclick={click}
        >
          {#if c.src}<span class="inside"><PilePicture src={c.src} w={c.w} h={c.h} perPoint={c.scale} cardW={168} cardH={104} seed={c.id} alt={c !== front || done ? "" : live.length > 1 ? `Capture preview, the front one of ${live.length}` : "Capture preview"} /></span>{/if}
          {#if c.glow && c.id === newest}<NewGlow wait={c.glow} over={() => (c.glow = 0)} />{/if}
        </div>
      {/each}
      {#if landing === "full"}{#key run}<span class="snip" aria-hidden="true"></span>{/key}{/if}
    </div>

    <div class="words" role="status">
      <b>{#if !said && (done || (copied && live.length < 2))}{@render icon("M5 12.5l5 5L19.5 7")}{/if}{title}</b>
      {#if problem}<span class="problem" data-tip={problem}>{problem}</span>
      {:else if done}<span>Ready to paste</span>
      {:else if front}
        {#if copied}<span>{live.length < 2 ? "Ready to paste" : "Latest is copied"}</span>{/if}
        <span>{front.w} × {front.h} px</span>
        {#if !copied}<span>{front.app}</span>{/if}
      {/if}
    </div>
    <button class="close" aria-label="Dismiss" data-tip="Dismiss" onclick={dismiss}><CloseX /></button>
    <div class={["actions", { four: live.length > 1 && !done }]}>
      <button class="primary" disabled={busy} onclick={() => act("edit")}>{@render icon("M4 20l4-1 11-11-3-3L5 16z")}Edit</button>
      {#if live.length > 1 && !done}
        <button disabled={busy} data-tip="Click to copy them, or drag them all into another app or a folder" onclick={copyAll} onpointerdown={(e) => drag(e, true)}>
          {@render icon("M9 9h11v11H9zM5 15H4V4h11v1")}Copy all {live.length}
        </button>
      {/if}
      <button disabled={busy} onclick={() => act("save")}>{@render icon("M12 4v11M7 10l5 5 5-5M5 20h14")}Save</button>
      <button disabled={busy} onclick={() => act("pin")}>{@render icon("M9 4h6l-1 6 3 3H7l3-3zM12 13v7")}Pin</button>
    </div>
  {/if}
  {#key clock}
    <div class="bar" hidden={!!note?.problem && !savedAs} aria-hidden="true"><div data-time class={["fill", { paused: held }]} style:animation-duration="{clock.ms}ms"></div></div>
  {/key}
</div>
{#if pointed.tip}<div class="tip" aria-hidden="true" style:left="{pointed.tip.x}px" style:top="{pointed.tip.y}px" {@attach pointed.fit}>{pointed.tip.text}</div>{/if}

<style>
  :global(html[data-view="card"]),
  :global(html[data-view="card"] body) {
    margin: 0;
    background: transparent;
    overflow: hidden;
  }
  /* The sizes and the room around it match capture/card.rs. */
  .card {
    --muted: light-dark(#515154, #c7c7cc);
    --rim: light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.28));
    position: fixed;
    left: 24px;
    top: 72px;
    width: 344px;
    height: 138px;
    border-radius: 16px;
    /* Behind it is macOS's own blur (place_glass in platform/mac/card/slide.rs), so what's on screen shows
       through, frosted. */
    background: light-dark(rgba(248, 248, 250, 0.88), rgba(40, 40, 42, 0.84));
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.14)),
      inset 0 0 0 1px light-dark(rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.04)),
      0 6px 14px rgba(0, 0, 0, 0.18);
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 13px/18px -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  :global(html[data-solid]) .card {
    background: light-dark(rgb(246, 246, 248), rgb(40, 40, 42));
  }

  /* Where the front picture lies while one lands; at rest the pile is a little lower and to the
     left, with no dashes. */
  .shot {
    position: absolute;
    left: 36px;
    top: -43px;
    width: 168px;
    height: 104px;
    scale: 0.9;
    transform-origin: 0 0;
    translate: -8px 16px;
    transition: translate 0.55s cubic-bezier(0.35, 1.25, 0.45, 1);
  }
  .shot.full,
  .shot.quick {
    translate: 0 0;
    transition: translate 0.2s cubic-bezier(0.3, 0.8, 0.3, 1);
  }
  .spot,
  .snip {
    position: absolute;
    left: -22px;
    top: 38px;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    border-radius: 12px;
    pointer-events: none;
  }
  .spot {
    border: 1.5px dashed var(--muted);
    opacity: 0;
    transition: opacity 0.3s;
  }
  .full .spot,
  .quick .spot {
    opacity: 0.8;
    transition-duration: 0.18s;
  }
  .snip {
    z-index: 7;
    border: 2px dashed var(--tangerine);
    background: rgba(236, 94, 23, 0.16);
    transform-origin: 0 0;
    opacity: 0;
    animation: draw 0.95s 0.22s;
  }
  @keyframes draw {
    0% {
      opacity: 1;
      transform: scale(0.06);
      animation-timing-function: cubic-bezier(0.3, 0.8, 0.3, 1);
    }
    30% {
      opacity: 1;
      transform: none;
    }
    40% {
      opacity: 1;
      transform: scale(0.97);
    }
    62%,
    100% {
      opacity: 0;
      transform: none;
    }
  }
  .pic {
    position: absolute;
    inset: 0;
    border-radius: 12px;
    background: light-dark(#e3e4e9, #3b3b40);
    box-shadow:
      0 0 0 1px var(--rim),
      0 8px 18px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.34));
    cursor: grab;
    transition:
      transform 0.45s cubic-bezier(0.3, 1.3, 0.4, 1),
      opacity 0.25s,
      filter 0.15s;
  }
  .inside {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    overflow: hidden;
  }
  .pic.dragging {
    cursor: grabbing;
    filter: opacity(0.55);
  }
  .gliding .pic {
    transition: none;
    will-change: transform, opacity;
  }
  .filed .pic {
    transition-duration: 0.5s;
  }
  .full .back {
    transition-delay: 0.72s;
  }
  .quick .back {
    transition-delay: 0.1s;
  }
  .full .fly {
    animation: land 0.95s 0.22s both;
  }
  .quick .fly {
    animation: drop 0.44s both;
  }
  @keyframes land {
    0%,
    34% {
      opacity: 0;
      transform: translate(-22px, 38px) scale(0.5);
      animation-timing-function: cubic-bezier(0.2, 1.5, 0.4, 1);
    }
    38% {
      opacity: 1;
    }
    58% {
      opacity: 1;
      transform: translate(-22px, 38px);
      animation-timing-function: cubic-bezier(0.3, 1.7, 0.5, 1);
    }
  }
  @keyframes drop {
    0% {
      opacity: 0;
      transform: translate(-22px, 38px) scale(0.5);
      animation-timing-function: cubic-bezier(0.2, 1.5, 0.4, 1);
    }
    20% {
      opacity: 1;
    }
    40% {
      transform: translate(-22px, 38px);
      animation-timing-function: cubic-bezier(0.3, 1.7, 0.5, 1);
    }
  }

  .card :global(.words) {
    position: absolute;
    left: 200px;
    top: 14px;
    width: 132px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    white-space: nowrap;
  }
  .card :global(.words b) {
    max-width: 106px; /* beside the close button */
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .card :global(.words b svg) {
    margin-right: 4px;
    vertical-align: -2px;
    stroke-width: 2.6;
  }
  .card :global(.words span) {
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .card :global(.words .problem) {
    color: light-dark(#8f4a00, #ffd8a0);
    font-size: 11px;
    line-height: 14px;
    white-space: normal;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .card :global(button) {
    font: inherit;
    color: inherit;
    border: 0;
    margin: 0;
    padding: 0;
    cursor: default;
  }
  .card :global(button:focus-visible) {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .card :global(:is(.close, .actions button)) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.11));
    transition: background 0.12s;
  }
  /* `data-over` (pointed.svelte.ts) in place of :hover, which a page only has while its app is active. */
  .card :global(:is(.close, .actions button)[data-over]) {
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.18));
  }
  .card :global(.close) {
    position: absolute;
    right: 10px;
    top: 10px;
    width: 24px;
    height: 24px;
    border-radius: 12px;
    color: var(--muted);
  }
  .card :global(.actions) {
    position: absolute;
    left: 12px;
    right: 12px;
    top: 88px;
    display: flex;
    gap: 6px;
  }
  .card :global(.actions button) {
    flex: 1;
    height: 32px;
    border-radius: 16px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  /* Four in a row, with Copy all: as wide as their words need, and the rest shared out. */
  .actions.four button {
    flex: auto;
  }
  .card :global(.actions .primary) {
    background: light-dark(rgba(30, 140, 255, 0.34), rgba(30, 140, 255, 0.46));
    font-weight: 600;
  }
  .card :global(.actions .primary[data-over]) {
    background: light-dark(rgba(30, 140, 255, 0.44), rgba(30, 140, 255, 0.58));
  }
  .tip {
    position: fixed;
    z-index: 20;
    box-sizing: border-box;
    width: max-content;
    max-width: 232px;
    padding: 3px 7px;
    border-radius: 5px;
    background: light-dark(#f6f6f8, #3a3a3d);
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.25), rgba(255, 255, 255, 0.22)),
      0 2px 6px rgba(0, 0, 0, 0.22);
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 11px/14px -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    overflow-wrap: anywhere;
    pointer-events: none;
  }
  .bar {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 9px;
    height: 3px;
    border-radius: 2px;
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.12));
    overflow: hidden;
  }
  .fill {
    height: 3px;
    background: light-dark(rgba(0, 0, 0, 0.35), rgba(255, 255, 255, 0.45));
    transform-origin: left;
    animation: countdown linear forwards;
  }
  .fill.paused {
    animation-play-state: paused;
  }
  @keyframes countdown {
    to {
      transform: scaleX(0);
    }
  }
</style>
