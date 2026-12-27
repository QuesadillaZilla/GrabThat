<script lang="ts">
  // The panel under the menu bar icon (PRD SH-9, SH-10; its window: src-tauri/src/panel.rs; the
  // numbers: docs/MENU-AND-CARD-SPEC.md). The capture button takes the kind of capture its icon
  // shows. The kinds are dots on an orbit around it, and open when the pointer rests on them;
  // choosing one only changes what the button takes. On the right, the newest captures lie in a
  // pile to scroll through, which ends with a card that opens the Library.
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick } from "svelte";
  import { pngUrl } from "./blobUrl";
  import { Browse } from "./browse.svelte";
  import { dragOut } from "./dragOut";
  import type { Ed } from "./editor/ed.svelte";
  import { onEvent } from "./events";
  import { fades, refuse } from "./fades.svelte";
  import Glyph from "./Glyph.svelte";
  import { DELAYS, DOT_STEP, dotAt, inBand, inBloom, isNews, kindAt, nextDelay, polar, waits, type Kind } from "./menuPanel";
  import MoonButton from "./MoonButton.svelte";
  import NewGlow from "./NewGlow.svelte";
  import { MENU_POSES, poseStyle } from "./pile";
  import { keys } from "./platform";
  import PilePicture from "./PilePicture.svelte";
  import { ARROW, arrowAt, popoverPath } from "./popover";
  import Slip from "./Slip.svelte";
  import { updates, watchUpdates } from "./updates.svelte";
  import Wordmark from "./Wordmark.svelte";

  type Capture = { id: number; thumb: string; thumb_rev: number; name: string; app: string; title: string; /** Unix ms. */ taken: number; missing: boolean; edited: boolean; width: number; height: number; scale: number; /** Grabbed text: the start of it. It has no picture. */ slip: string | null };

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
  /** The panel's size, as in panel.rs. */
  const W = 384;
  const H = 202;
  /** A card in the pile, before the pile is drawn smaller (.pile). */
  const CARD_W = 174;
  const CARD_H = 108;
  /** How many captures the pile holds, before the card that opens the Library. */
  const PILE = 10;
  /** Resting on the dots for this long opens them, and leaving for this long closes them (ms). */
  const HOLD = 100;
  const LINGER = 140;

  let kind = $state<Kind>("region");
  let delay = $state(0);
  let pointer = $state(false);
  let captures = $state<Capture[]>([]);
  /** Large, sharp starts of the very tall and very wide captures, by id. */
  let starts = $state<Record<number, string>>({});
  /** The newest capture when the menu was last open, and the newer one it points out this time. */
  let seen: number | null = null;
  let news = $state<number | null>(null);
  let introTimers: ReturnType<typeof setTimeout>[] = [];
  /** The dots are open. Kept here, like the pile's hover, rather than as :hover, which stays on
      when the window goes from under the pointer. */
  let near = $state(false);
  let overPile = $state(false);
  /** The keyboard is on the orbit. */
  let keyed = $state(false);
  let over = $state<Kind | null>(null);
  let pileEl = $state<HTMLElement>();
  let copied = $state<number | null>(null);
  let dragging = $state(false);
  let say = $state("");
  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  /** Just scrolled to another kind with the dots closed: its name shows for a moment. */
  let turning = $state(false);
  let turnTimer: ReturnType<typeof setTimeout> | undefined;
  /** The icon at the top right whose word is out. Kept here for the same reason as `near`. */
  let word = $state<"library" | "settings" | null>(null);
  let settingsWord = $state<HTMLElement>();
  let panel = $state<HTMLElement>();
  /** Where the menu bar icon's middle is, along the panel's top edge: the arrow points there. */
  let iconAt = $state(W / 2);
  const outline = $derived(popoverPath(W, H, iconAt));
  /** Hidden between openings, so the last one never flashes before the next comes in. */
  let ready = $state(false);
  let petals = $state<HTMLElement>();
  let shutter = $state<HTMLElement>();

  const chosen = $derived(KINDS.find((k) => k.id === kind)!);
  const shown = $derived(KINDS.find((k) => k.id === (over ?? kind))!);
  const update = $derived(updates.release && !updates.skipped ? updates.release.version : null);
  /** A message, or the kind's name while the dots are open, takes the logo's place. */
  const telling = $derived(!!say || near || keyed || turning);
  /** What it says. It stays as it was while it fades out. */
  let line = $state("");
  $effect.pre(() => {
    if (telling) line = say || shown.label;
  });
  /** How far the word on the right icon reaches past it: Library steps that far aside. It's the
      word, and the 6 more its pill has beside the icon. */
  let reach = $state(0);
  $effect(() => {
    void update; // another word
    reach = (settingsWord?.scrollWidth ?? 0) + 6;
  });
  const browse = new Browse(() => captures.length);
  /** The card that opens the Library is in front, or as good as: `at` waits for the pile to stop. */
  const atEnd = $derived(Math.round(browse.pos) === captures.length);
  /** The pile's nudge as the menu opens. Moving through the pile, or a new capture joining it, ends it. */
  let nudges: Animation[] = [];
  const newest = $derived(captures[0]?.id); // on its own, as the list is read again at every opening
  $effect(() => {
    void [browse.pos, newest];
    nudges.forEach((a) => a.cancel());
    nudges = [];
  });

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
  // edits on, so a copy, a pin or a drag never shows what was hidden. Loaded and
  // made when first needed.
  let editor: Promise<Ed> | undefined;
  const io = async () => {
    editor ??= import("./editor/ed.svelte").then((m) => m.createEditor());
    editor.catch(() => (editor = undefined)); // so the next try can load it
    return (await editor).io;
  };

  async function loadCaptures() {
    try {
      const items = await invoke<Capture[]>("library_list", { query: { favourites: false, limit: PILE + 4 } });
      captures = items.filter((c) => !c.missing).slice(0, PILE);
      loadStarts();
    } catch (e) {
      console.error("captures not listed", e);
    }
  }

  /** A long page or a toolbar only shows its start, for which the usual small picture is too
      coarse. Edited ones keep it: the file on disk doesn't have what was hidden. */
  async function loadStarts() {
    const odd = captures.filter((c) => !c.edited && c.slip === null && (c.width / c.height < 0.25 || c.width / c.height > 6));
    for (const id of Object.keys(starts).map(Number))
      if (!odd.some((c) => c.id === id)) {
        URL.revokeObjectURL(starts[id]);
        delete starts[id];
      }
    for (const c of odd)
      if (!starts[c.id])
        await invoke<ArrayBuffer>("library_start", { id: c.id }).then(
          (png) => (starts[c.id] = pngUrl(png)),
          (e) => console.error("no closer picture", e),
        );
  }

  /** Whether the dots have introduced themselves; true until the settings say otherwise. */
  let introduced = true;
  async function loadSettings() {
    try {
      const s = await invoke<{ menuKind: string | null; menuDelay: number; showPointer: boolean; menuSeen: boolean }>("settings_get");
      kind = KINDS.find((k) => k.id === s.menuKind)?.id ?? "region";
      delay = DELAYS.includes(s.menuDelay) ? s.menuDelay : 0;
      pointer = s.showPointer;
      introduced = s.menuSeen;
    } catch (e) {
      console.error("settings not read", e);
    }
  }

  function rest() {
    calm();
    introTimers.forEach(clearTimeout);
    clearTimeout(turnTimer);
    near = overPile = keyed = dragging = turning = false;
    over = copied = word = news = null;
    browse.reset();
    say = "";
  }

  /** The first time ever, the dots open for a moment, to show what they are. */
  function introduce() {
    introduced = true;
    invoke("panel_seen").catch((e) => console.error("not remembered", e));
    introTimers = [setTimeout(() => (near = true), 700), setTimeout(() => (near = false), 2600)];
  }

  /** The panel drops out of the menu bar icon, then its parts settle: the capture button dips, the
      orbit comes out from behind it as one ring with its dots and moons on it and knocks
      the pile into place. Everything can be clicked from the start. */
  function enter() {
    if (!panel || !moving()) return;
    const spring = "cubic-bezier(0.3, 1.5, 0.5, 1)";
    const run = (what: string, frames: Keyframe[], duration: number, delay: number, easing: string) =>
      panel!.querySelectorAll(what).forEach((el) => el.animate(frames, { duration, delay, easing, fill: "backwards" }));
    panel.style.transformOrigin = `${arrowAt(iconAt, W)}px ${-ARROW}px`; // the arrow's tip stays put
    panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, easing: "ease-out" });
    panel.animate([{ transform: "scale(0.86, 0.72)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(0.2, 1.25, 0.35, 1)" });
    run(".shut", [{ transform: "none" }, { transform: "scale(0.92)", offset: 0.3, easing: spring }, { transform: "none" }], 460, 0, "ease-out");
    // One ring: the line, the dots and the moons share a start, a pace and a path from the middle.
    const ring = (what: string, from: string, extra: Keyframe = {}) => run(what, [{ ...extra, transform: from }, extra], 480, 130, "cubic-bezier(0.3, 1.45, 0.5, 1)");
    ring(".path circle", "scale(0.3)");
    ring(".petal", "rotate(var(--turn)) translateX(20px) rotate(calc(-1 * var(--turn))) scale(calc(var(--size) * 0.35))");
    // Behind the capture button until they're out. Its middle is 50 across and 43 down or up from theirs.
    ring(".moon.top", "translate(35px, 30px) scale(0.35)", { zIndex: 5 });
    ring(".moon.low", "translate(35px, -30px) scale(0.35)", { zIndex: 5 });
    // The pile waits as a neat stack by the orbit. As the ring arrives it nudges the whole pile over, and
    // the cards fan out on the way.
    // The wait is part of the animation: WebKit drops a few frames when one starts after a delay.
    const nudge = (from: string, to: string): Keyframe[] => [{ transform: from }, { transform: from, offset: 215 / 735, easing: "cubic-bezier(0.35, 1.45, 0.5, 1)" }, { transform: to }];
    nudges = [];
    panel.querySelectorAll<HTMLElement>(".leaf").forEach((el, i) => {
      if (i > 3) return;
      // Both ends spelled out, and its own layer throughout, or WebKit draws every step on the page and stalls.
      el.style.willChange = "transform";
      const a = el.animate(nudge(`translate(-32px, 0px) rotate(0deg) scale(${MENU_POSES[i + 1][3] * 0.94})`, el.style.transform), 735);
      a.onfinish = a.oncancel = () => (el.style.willChange = "");
      nudges.push(a);
    });
    panel.querySelectorAll(".none").forEach((el) => el.animate(nudge("translateX(-32px) scale(0.94)", "none"), 735));
    run(".head", [{ transform: "translateY(-5px)", opacity: 0 }, { transform: "none", opacity: 1 }], 240, 70, "ease-out");
  }

  /** The newest capture glows for a moment, the first time it's in the open menu. */
  function look() {
    if (isNews(captures[0], seen, Date.now())) news = captures[0].id;
    seen = Math.max(seen ?? 0, captures[0]?.id ?? 0);
  }

  async function opened(from: number) {
    rest();
    iconAt = from;
    const settings = loadSettings();
    look();
    ready = true;
    await tick();
    enter();
    // The panel itself, so nothing looks chosen until a key is used.
    panel?.focus();
    if (!introduced) introduce();
    await Promise.all([settings, loadCaptures()]);
    if (ready) look(); // the list can have been a moment behind
  }

  onMount(() => {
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
      rest();
      Object.values(starts).forEach((u) => URL.revokeObjectURL(u));
    };
  });

  let holding: ReturnType<typeof setTimeout> | undefined;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  function calm() {
    clearTimeout(holding);
    clearTimeout(leaving);
    holding = leaving = undefined;
  }
  function open(on: boolean) {
    calm();
    near = on;
    if (!on) over = null;
  }
  /** Where the pointer is on the dial. */
  function spot(e: PointerEvent) {
    const b = shutter!.getBoundingClientRect();
    return polar(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
  }
  /** Passing over the dots does nothing; resting on them opens them. */
  function track(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    const p = spot(e);
    if (near) {
      if (inBloom(p)) {
        clearTimeout(leaving);
        leaving = undefined;
      } else depart();
    } else if (!inBand(p)) {
      clearTimeout(holding);
      holding = undefined;
    } else holding ??= setTimeout(() => open(true), HOLD);
  }
  function depart() {
    clearTimeout(holding);
    holding = undefined;
    if (near) leaving ??= setTimeout(() => open(false), LINGER);
  }
  /** A press on a closed dot chooses it at once, and opens them. */
  function press(e: PointerEvent) {
    const p = spot(e);
    if (near) return void (inBloom(p) || open(false));
    const i = dotAt(p);
    if (i >= 0) choose(KINDS[i].id);
    if (inBand(p)) open(true);
  }

  /** Scrolling over the dial steps through the kinds, one for each small push. */
  let turned = 0;
  let turnedAt = 0;
  function turn(e: WheelEvent) {
    e.preventDefault();
    const now = performance.now();
    if (now - turnedAt > 260) turned = 0;
    if (now - turnedAt < 130 && !turned) return;
    turned += e.deltaMode === 1 ? e.deltaY * 20 : e.deltaY;
    if (Math.abs(turned) < 24) return;
    over = null;
    step(Math.sign(turned));
    turning = true;
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => (turning = false), 1000);
    turned = 0;
    turnedAt = now;
  }
  function step(by: number, around = true): number {
    const i = kindAt(KINDS.indexOf(chosen) + by, KINDS.length, around);
    choose(KINDS[i].id);
    return i;
  }
  const onDial = (el: HTMLElement) => {
    const o = { passive: false };
    el.addEventListener("wheel", turn, o);
    return () => el.removeEventListener("wheel", turn);
  };

  const save = () => invoke("panel_set", { kind, delay }).catch((e) => tell(`Couldn't save that: ${e}`, 4000));

  function choose(k: Kind) {
    if (k === kind) return;
    kind = k;
    save();
  }

  function cycleDelay(e: MouseEvent & { currentTarget: HTMLElement }) {
    if (!waits(kind)) return refuse(e.currentTarget);
    delay = nextDelay(delay);
    save();
  }

  function togglePointer(e: MouseEvent & { currentTarget: HTMLElement }) {
    if (!waits(kind)) return refuse(e.currentTarget);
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

  /** Pointing at an icon, or reaching it with the keyboard, slides its word out. */
  const wordy = (id: "library" | "settings") => ({
    onpointerenter: () => (word = id),
    onpointerleave: () => (word = null),
    onfocus: (e: FocusEvent) => (e.currentTarget as HTMLElement).matches(":focus-visible") && (word = id),
    onblur: () => (word = null),
  });

  async function copy({ id, slip }: Capture) {
    try {
      await (slip !== null ? invoke("library_copy_info", { id, what: "text" }) : (await io()).copyCapture(id));
      copied = id;
      tell(slip !== null ? "Text copied" : "Copied");
    } catch (e) {
      tell(`Couldn't copy it: ${e}`, 4000);
    }
  }

  async function pin(id: number) {
    try {
      await (await io()).pinCapture(id);
      tell("Pinned on top");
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
        return [await (await io()).dragFile(id)];
      },
      failed: (p) => tell(`Couldn't drag it out: ${p}`, 4000),
      ended: (taken) => {
        dragging = false;
        if (taken) invoke("panel_close", { back: true });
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
    const t = e.target as HTMLElement;
    // The pile has the arrow keys while the pointer is over it, or once it's been clicked.
    if (overPile || pileEl?.contains(t)) return void browse.key(e);
    // From the kinds, the capture button, or before anything has the keyboard.
    const petal = !!petals?.contains(t);
    if (!petal && t !== shutter && t.closest("button")) return;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (by) {
      e.preventDefault();
      over = null;
      petals?.querySelectorAll("button")[step(by, false)].focus();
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
  <div class={["panel", { ready }]} role="dialog" aria-label="GrabThat" tabindex="-1" bind:this={panel}>
    <!-- A macOS popover's outline, shadow, edge and the light just inside it. -->
    <svg class="skin" width={W} height={H} aria-hidden="true">
      <defs>
        <clipPath id="inside"><path d={outline} /></clipPath>
        <linearGradient id="light" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={H}>
          <stop class="top" offset="0" /><stop class="side" offset="0.14" /><stop class="side" offset="0.9" /><stop class="low" offset="1" />
        </linearGradient>
      </defs>
      <path class="edge" d={outline} />
      <path class="body" d={outline} />
      <g clip-path="url(#inside)">
        <path class="rim" stroke-width="2" d={outline} />
        <path class="rim" stroke-width="1" d={outline} />
      </g>
    </svg>
    <div class={["head", { telling }]}>
      <div class="logo">
        <span class="glyph"><Glyph size={21} /></span>
        <Wordmark width={84} />
      </div>
      <b class={["what", { long: line.length > 24 }]} aria-live="polite" title={say.length > 24 ? say : null}>{line}</b>
      <div class="tools" style:--reach="{reach}px">
        <button class={["opens", { on: word === "library", aside: word === "settings" }]} aria-label="Library" {...wordy("library")} onclick={() => leave("open_library")}>
          {@render icon(ICONS.library, 15)}
          <span class="words"><span>Library</span></span>
        </button>
        <!-- While a newer version is out, the gear is the way to it. Settings is still on ⌘, and in the icon's plain menu. -->
        <button
          class={["opens", { on: word === "settings", update }]}
          title={update ? `See what's new in GrabThat ${update}` : keys("Settings  ⌘,")}
          aria-label={update ? `Update to v${update}` : "Settings"}
          {...wordy("settings")}
          onclick={() => leave(update ? "update_window" : "open_settings")}
        >
          <svg class="ic" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="6.6" /><circle cx="12" cy="12" r="2.4" />
            <path stroke-width="3" d="M19 12h2.6M16.9 16.9l1.9 1.9M12 19v2.6M7.1 16.9l-1.9 1.9M5 12H2.4M7.1 7.1 5.2 5.2M12 5V2.4M16.9 7.1l1.9-1.9" />
          </svg>
          <span class="words"><span bind:this={settingsWord}>{update ? `Update to v${update}` : "Settings"}</span></span>
        </button>
        <button class="quit" aria-label="Quit GrabThat" title="Quit GrabThat" onclick={() => leave("quit_app")}>{@render icon(ICONS.power, 16)}</button>
      </div>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions: the pointer only opens and closes the kinds here; they're buttons of their own -->
    <div class={["duo", { out: near || keyed }]} onpointermove={track} onpointerleave={depart} onpointerdown={press}>
      <div class="dial" {@attach onDial}>
        <div class="hub">
          <svg class="path" width="2" height="2" aria-hidden="true"><circle r="66" /></svg>
          <div
            class="kinds"
            role="radiogroup"
            aria-label="What to capture"
            tabindex="-1"
            bind:this={petals}
            onfocusin={(e) => (keyed = (e.target as HTMLElement).matches(":focus-visible"))}
            onfocusout={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) keyed = false;
            }}
          >
            {#each KINDS as k, i (k.id)}
              <button
                class={["petal", { sel: k.id === kind }]}
                style:--rest="{(i - 2) * DOT_STEP}deg"
                style:--open="{(i - 2) * 31}deg"
                role="radio"
                aria-checked={k.id === kind}
                aria-label={k.label}
                title={k.label}
                tabindex={k.id === kind ? 0 : -1}
                onclick={() => choose(k.id)}
                onpointerenter={() => (over = k.id)}
                onpointerleave={() => (over = null)}
              >
                {@render icon(k.d, 20)}
              </button>
            {/each}
          </div>
          <div class="grab">
            <MoonButton bind:el={shutter} d={chosen.d} delay={waits(kind) ? delay : 0} size={{ ring: 76, disc: 62, icon: 25 }} label="Grab: {chosen.label}" onclick={capture} />
          </div>
        </div>

        <button class={["moon", "top", { on: pointer, na: !waits(kind) }]} role="switch" aria-checked={pointer} aria-disabled={!waits(kind)} aria-label="Include the mouse pointer" title={waits(kind) ? "Pointer" : "No pointer here"} onclick={togglePointer} {@attach fades(() => waits(kind), () => pointer)}>
          {@render icon(ICONS.pointer, 16)}
        </button>
        <button class={["moon", "low", { on: delay, na: !waits(kind) }]} aria-disabled={!waits(kind)} aria-label="Delay: {delay ? `${delay} seconds` : 'off'}" title={waits(kind) ? "Delay" : "No delay here"} onclick={cycleDelay} {@attach fades(() => waits(kind), () => delay, true)}>
          {#key delay}<span class="pop">{#if waits(kind) && delay}{delay}s{:else}{@render icon(ICONS.clock, 16)}{/if}</span>{/key}
        </button>
      </div>

      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions: the arrow keys browse it (onKey) -->
      <div
        class={["pile", { fan: overPile, quiet: browse.quiet, gliding: browse.gliding }]}
        role="group"
        aria-label="Recent captures. Use the arrow keys to browse."
        tabindex={captures.length ? 0 : -1}
        bind:this={pileEl}
        {@attach browse.attach}
        onpointerenter={() => (overPile = true)}
        onpointermove={(e) => ((overPile = true), browse.stir(e.clientX, e.clientY))}
        onpointerleave={() => (overPile = false)}
      >
        {#each captures as c, i (c.id)}
          <div class={["leaf", { front: i === browse.at }]} style={poseStyle(i - browse.pos, MENU_POSES)} inert={i < browse.at || i > browse.at + 3}>
            <!-- svelte-ignore a11y_no_static_element_interactions: a mouse gesture; Copy does the same by button -->
            <div class={["pic", { dragging: dragging && i === browse.at }]} onpointerdown={(e) => i === browse.at && drag(e, c.id)}>
              {#if c.slip !== null}<Slip text={c.slip} />{:else}{#key `${c.thumb_rev}${starts[c.id] ?? ""}`}
                <PilePicture src={starts[c.id] ?? `${convertFileSrc(c.thumb)}?v=${c.thumb_rev}`} w={c.edited ? null : c.width} h={c.edited ? null : c.height} perPoint={c.scale} cardW={CARD_W} cardH={CARD_H} seed={c.id} alt={nameOf(c)} />
              {/key}{/if}
              {#if i === browse.at}
                <div class="acts">
                  <button class={{ ok: copied === c.id }} aria-label={c.slip !== null ? "Copy Text" : "Copy"} title={c.slip !== null ? "Copy Text" : "Copy"} onclick={() => copy(c)}>{@render icon(copied === c.id ? ICONS.check : ICONS.copy, 17)}</button>
                  {#if c.slip === null}
                    <button aria-label="Edit" title="Edit" onclick={() => leave("library_edit", { id: c.id })}>{@render icon(ICONS.edit, 17)}</button>
                    <button aria-label="Pin" title="Pin" onclick={() => pin(c.id)}>{@render icon(ICONS.pin, 17)}</button>
                  {/if}
                </div>
              {/if}
            </div>
            {#if c.id === news}<NewGlow wait={0.25} />{/if}
            {#if i > browse.at}
              <button class="behind" aria-label="Bring {nameOf(c)} forward" title="Bring forward" tabindex="-1" onclick={() => browse.go(i)}></button>
            {/if}
          </div>
        {:else}
          <div class="none">Your captures<br />land here</div>
        {/each}
        {#if captures.length}
          <div class={["leaf", "end", { front: atEnd }]} style={poseStyle(captures.length - browse.pos, MENU_POSES)} inert={captures.length > Math.round(browse.pos) + 3}>
            <button class="pic" aria-label="Open Library" onclick={() => (atEnd ? leave("open_library") : browse.go(captures.length))}>
              {@render icon(ICONS.library, 26)}
              <span class="go">Open Library</span>
            </button>
          </div>
        {/if}
      </div>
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
    padding: 12px 48px 66px;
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
    --behind: light-dark(#e3e4e9, #3b3b40);
    --rim: light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.3));
    box-sizing: border-box;
    position: relative;
    isolation: isolate; /* keeps .skin behind the rest, and in the panel */
    height: 202px;
    padding: 11px 20px 20px; /* 15 above what is drawn in the top row, as below it */
    border-radius: 20px;
    opacity: 0;
    color: var(--text);
    font: 13px/18px -apple-system, BlinkMacSystemFont, sans-serif;
    display: flex;
    flex-direction: column;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .skin {
    position: absolute;
    left: 0;
    top: 0;
    z-index: -1;
    overflow: visible;
    filter: drop-shadow(0 4px 8px light-dark(rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.3)));
  }
  .skin .body {
    fill: var(--panel);
  }
  .skin .edge {
    stroke: light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.8));
    stroke-width: 1;
    fill: none;
  }
  .skin .rim {
    stroke: url(#light);
    fill: none;
  }
  /* The light is strongest along the top. */
  .skin .top {
    stop-color: light-dark(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.18));
  }
  .skin .side {
    stop-color: light-dark(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.114));
  }
  .skin .low {
    stop-color: light-dark(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.1));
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
  .pop {
    display: flex;
    animation: pop 0.3s cubic-bezier(0.3, 1.6, 0.5, 1) both;
  }
  @keyframes pop {
    from {
      transform: scale(0.5);
    }
  }

  /* The logo is centered over the capture button, and what replaces it sits on the same middle:
     at least as wide as the dial's left part, a long message grows to the right from there. */
  .head {
    position: relative;
    z-index: 9;
    flex: none;
    height: 24px;
    pointer-events: none; /* its empty part lies over the dial */
  }
  .logo {
    position: absolute;
    left: 0;
    width: 132px;
    height: 24px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: opacity 0.15s;
  }
  .glyph {
    display: flex;
    color: var(--tangerine);
  }
  .what {
    position: absolute;
    left: 0;
    top: 3px;
    box-sizing: border-box;
    min-width: 132px;
    max-width: 258px;
    text-align: center;
    font-weight: 600;
    opacity: 0;
    transition: opacity 0.15s;
  }
  .what.long {
    top: -6px;
    width: 258px;
    text-align: left;
    font-size: 11px;
    line-height: 12px;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-box-pack: center;
    height: 36px;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }
  .telling .logo {
    opacity: 0;
  }
  .telling .what {
    opacity: 1;
  }

  /* Library and Settings are icons whose words slide out to the left, like Settings and Report a
     Bug in the title strip (TitleActions). What's to their left moves over by as much. */
  .tools {
    position: absolute;
    right: -6px; /* the last icon itself ends at the padding */
    top: 0;
    display: flex;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    pointer-events: auto;
  }
  .tools button {
    position: relative;
    width: 24px;
    height: 24px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .tools .ic {
    position: relative;
    z-index: 1;
  }
  .tools .opens {
    transition:
      z-index 0s 0.22s,
      transform 0.22s ease;
  }
  .tools .aside {
    transform: translateX(calc(-1 * var(--reach)));
  }
  .tools .on {
    z-index: 1;
    transition-delay: 0s;
  }
  .words {
    position: absolute;
    top: 0;
    right: 0;
    width: max-content;
    height: 100%;
    padding-right: 30px;
    border-radius: 12px;
    background: light-dark(#d5d5da, #48484d); /* solid, to cover what's under it */
    display: grid;
    grid-template-columns: 0fr;
    align-items: center;
    opacity: 0;
    pointer-events: none;
    transition:
      grid-template-columns 0.22s ease,
      opacity 0.15s ease;
  }
  .words span {
    min-width: 0;
    overflow: hidden;
    text-indent: 11px; /* the space before the word, folded away with it */
  }
  .on .words {
    grid-template-columns: 1fr;
    opacity: 1;
  }
  .tools .quit {
    color: var(--muted);
  }
  .tools .quit:hover {
    background: var(--hover);
  }
  /* An update is out: the gear sits on a soft tangerine, as a setting that's on sits on azure,
     with a ring that comes and goes. Its word comes out in the same color. */
  .tools .update {
    background: var(--tangerine-soft);
    font-weight: 600;
  }
  .update .words {
    background: var(--tangerine-soft);
  }
  .update::before {
    content: "";
    position: absolute;
    z-index: -1;
    inset: 0;
    border-radius: 50%;
    background: var(--tangerine);
    opacity: 0.2;
    transform: scale(1.3);
    transition: opacity 0.15s;
  }
  .ready .update:not(.on)::before {
    animation: ring 1.8s ease-in-out infinite alternate;
  }
  @keyframes ring {
    from {
      opacity: 0.4;
      transform: none;
    }
    to {
      opacity: 0.16;
      transform: scale(1.42);
    }
  }
  .update.on::before {
    opacity: 0;
  }

  .duo {
    position: relative;
    flex: none;
    margin-top: -6px; /* its top is empty until the dots open */
    height: 153px;
  }
  .dial {
    position: absolute;
    z-index: 5;
    left: 0;
    top: 0;
    width: 150px;
    height: 153px;
  }

  /* The orbit: 66 around the capture button. */
  .hub {
    position: absolute;
    left: 66px;
    top: 87px;
    width: 0;
    height: 0;
  }
  .kinds:focus {
    outline: none;
  }
  .grab {
    position: absolute;
    z-index: 7;
    left: -38px;
    top: -38px;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    background: var(--panel); /* hides the ring that comes out from behind it */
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
    vector-effect: non-scaling-stroke;
  }

  /* Each kind is a dot at rest, and opens to a button farther along the orbit. */
  .petal {
    --turn: var(--rest);
    --size: 0.2;
    position: absolute;
    z-index: 6;
    left: -20px;
    top: -20px;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--dot);
    pointer-events: none;
    transform: rotate(var(--turn)) translateX(66px) rotate(calc(-1 * var(--turn))) scale(var(--size));
    /* Closing: all together, quick at first and then slowly into place. */
    transition:
      transform 0.5s cubic-bezier(0.16, 0.8, 0.24, 1),
      background 0.3s;
  }
  .petal .ic {
    opacity: 0;
    transition: opacity 0.2s;
  }
  .petal.sel {
    --size: 0.32;
    background: var(--azure);
  }
  .out .petal {
    --turn: var(--open);
    --size: 0.78;
    pointer-events: auto;
    background: var(--petal);
    box-shadow:
      0 0 0 1px var(--line),
      0 4px 10px rgba(0, 0, 0, 0.18);
    transition:
      transform 0.33s cubic-bezier(0.2, 0, 0.2, 1),
      background 0.19s;
  }
  .out .petal .ic {
    opacity: 1;
    transition: opacity 0.19s;
  }
  .out .petal:hover {
    --size: 0.88;
    background: var(--lift);
    transition-delay: 0s;
  }
  .out .petal:active {
    --size: 0.74;
    transition-delay: 0s;
  }
  .out .petal.sel {
    background: var(--moon);
  }

  .moon {
    position: absolute;
    z-index: 7;
    left: 0;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--petal);
    box-shadow: 0 0 0 4px var(--panel); /* a break in the orbit's line */
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition:
      background 0.18s,
      color 0.5s ease-in-out,
      transform 0.3s cubic-bezier(0.3, 1.7, 0.5, 1);
  }
  .moon.top {
    top: 28px;
  }
  .moon.low {
    top: 114px;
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

  /* Drawn a little smaller than its own sizes, which the cards and their places share. */
  .pile {
    position: absolute;
    left: 169px;
    top: 38px;
    width: 174px;
    height: 108px;
    scale: 0.94;
    transition:
      transform 0.35s cubic-bezier(0.3, 1.2, 0.4, 1),
      opacity 0.25s;
  }
  .pile:focus {
    outline: none;
  }
  .out .pile {
    transform: translateX(13px) scale(0.94);
    opacity: 0.4;
  }
  .leaf {
    position: absolute;
    inset: 0;
    transition:
      transform 0.5s cubic-bezier(0.3, 1.4, 0.45, 1),
      opacity 0.25s;
  }
  .gliding .leaf {
    transition: none;
    will-change: transform, opacity;
  }
  .pic {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 12px;
    overflow: hidden;
    background: var(--behind);
    box-shadow:
      0 0 0 1px var(--rim),
      0 5px 14px rgba(0, 0, 0, 0.26);
    transition: opacity 0.15s;
  }
  .front .pic {
    box-shadow:
      0 0 0 1px var(--rim),
      0 12px 22px light-dark(rgba(0, 0, 0, 0.26), rgba(0, 0, 0, 0.38));
  }
  .pile:focus:not(.fan) .front .pic {
    box-shadow:
      0 0 0 2px var(--azure),
      0 12px 22px rgba(0, 0, 0, 0.38);
  }
  .end .pic {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: var(--petal);
  }
  .go {
    padding: 4px 12px;
    border-radius: 12px;
    background: var(--moon);
    font-size: 12px;
    line-height: 16px;
    font-weight: 600;
  }
  .pic.dragging {
    opacity: 0.55;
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
    width: 31px; /* 29 as drawn */
    height: 31px;
    border-radius: 9px;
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
  /* After a moment, and never while it's being scrolled. */
  .fan:not(.quiet) .pic:hover .acts,
  .acts:has(:focus-visible) {
    background: rgba(0, 0, 0, 0.5);
    transition-delay: 0.16s;
  }
  .quiet .acts:not(:has(:focus-visible)) {
    pointer-events: none;
    transition: none;
  }
  .quiet .acts:not(:has(:focus-visible)) button {
    transition: none;
  }
  .fan:not(.quiet) .pic:hover .acts button,
  .acts:has(:focus-visible) button {
    opacity: 1;
    transform: none;
    transition-delay: 0.18s;
  }
  .fan:not(.quiet) .pic:hover .acts button:hover {
    transition-delay: 0s;
  }
  .acts button:hover {
    background: #b5daff;
  }
  .fan:not(.quiet) .pic:hover .acts button:active {
    transform: scale(0.9);
  }
  .acts button.ok {
    background: var(--azure);
    color: #fff;
  }
  .behind {
    position: absolute;
    inset: 0;
    border-radius: 12px;
  }
  .behind:hover {
    background: rgba(30, 140, 255, 0.16);
  }
  .none {
    box-sizing: border-box;
    height: 100%;
    border: 2px dashed var(--dot);
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .panel,
    .panel :global(*) {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
