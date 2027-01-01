<script lang="ts">
  // The panel under the menu bar icon (PRD SH-9, SH-10; its window: src-tauri/src/panel.rs; the
  // numbers: docs/MENU-AND-CARD-SPEC.md). The capture button takes the kind of capture its icon
  // shows. The kinds are small icons on an orbit around it, and grow when the pointer rests on them;
  // choosing one only changes what the button takes. Ripples run from the button to the newest
  // captures, a pile to scroll through that ends with a card that opens the Library. What can be
  // done with the front one sits on its bottom edge.
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick, untrack } from "svelte";
  import { pngUrl } from "./blobUrl";
  import { Browse } from "./browse.svelte";
  import { dragOut } from "./dragOut";
  import type { Ed } from "./editor/ed.svelte";
  import { onEvent } from "./events";
  import { fades, refuse } from "./fades.svelte";
  import Glyph from "./Glyph.svelte";
  import { DELAYS, dotAt, inBand, inBloom, isNews, kindAt, nextDelay, OPENED, polar, RESTING, RIPPLES, turnedOver, waits, type Kind } from "./menuPanel";
  import MoonButton from "./MoonButton.svelte";
  import NewGlow from "./NewGlow.svelte";
  import { MENU_POSES, poseStyle } from "./pile";
  import { stayUnder } from "./pillStay";
  import { cmd, keys } from "./platform";
  import CaptureList from "./CaptureList.svelte";
  import ClockMenu from "./ClockMenu.svelte";
  import { can } from "./can";
  import { drags, loosePath, sidePath, SIDEBAR, type Edge, type Opened, type SideTab } from "./side";
  import PilePicture from "./PilePicture.svelte";
  import PopoverSkin from "./PopoverSkin.svelte";
  import { ARROW, arrowAt, popoverPath } from "./popover";
  import Slip from "./Slip.svelte";
  import { updates, watchUpdates } from "./updates.svelte";
  import Wordmark from "./Wordmark.svelte";
  import { still } from "./motion";

  type Capture = { id: number; thumb: string; thumb_rev: number; name: string; app: string; title: string; given: string; /** Unix ms. */ taken: number; missing: boolean; edited: boolean; width: number; height: number; scale: number; /** Grabbed text: the start of it. It has no picture. */ slip: string | null };

  // The same icons as the capture screen and the Capture button's menu.
  const KINDS: { id: Kind; label: string; name: string; d: string }[] = [
    { id: "region", label: "Region", name: "Capture Region", d: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" },
    { id: "window", label: "Window", name: "Capture Window", d: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18" },
    { id: "full", label: "Screen", name: "Capture Screen", d: "M3 4h18v13H3zM8 21h8M12 17v4" },
    { id: "scroll", label: "Scrolling", name: "Scrolling Capture", d: "M7 3h10v18H7zM12 8v7M9.5 12.5 12 15l2.5-2.5" },
    { id: "text", label: "Text", name: "Grab Text", d: "M5 7V5h14v2M12 5v14M9 19h6" },
  ];
  const ICONS = {
    pointer: "M6 3.5 18.5 12.5 12.7 13.4 9.8 18.8z",
    clock: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    check: "M5 12.5l4.5 4.5L19 7.5",
    edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
    pin: "M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6",
    repeat: "M4 11a8 8 0 0 1 13.7-5.7L20 7.5M20 3.5v4h-4M20 13a8 8 0 0 1-13.7 5.7L4 16.5M4 20.5v-4h4",
    library: "M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z",
    back: "M9 5L4.5 9.5L9 14M5 9.5H14.5a5 5 0 0 1 0 10H9",
    power: "M12 3v8M7 6a8 8 0 1 0 10 0",
    right: "M9 6l6 6-6 6",
    left: "M15 6l-6 6 6 6",
  };
  /** With a side tab it's the sidebar: the same parts, standing up against the screen's edge, with the
      pile on top and the ring below, and drawn bigger. */
  const tall = can.sideTab;
  const USUAL = tall ? 1.35 : 1;
  /** As it's drawn now: Settings has a slider for it. */
  let bigger = $state(USUAL);
  /** The panel's size, as in panel.rs and side.rs. */
  const W = tall ? SIDEBAR[0] / USUAL : 384;
  const H = tall ? SIDEBAR[1] / USUAL : 202;
  /** The capture button's middle. */
  const MID = tall ? [W / 2, 258] : [86, 116];
  /** A card in the pile, before the pile is drawn smaller (.pile). */
  const CARD_W = 174;
  const CARD_H = 108;
  /** The front capture's buttons on its bottom edge, as distances from the card's middle: at rest,
      and while the pointer is over the pile. */
  const ACTS_REST = [20, 46, 72];
  const ACTS_OUT = [9, 40, 72];
  /** How many captures the pile holds, before the card that goes back to the top. */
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
  /** The pointer is over the dial, which has the arrow keys then. */
  let overDial = false;
  /** The keyboard is on the orbit. */
  let keyed = $state(false);
  /** What's pointed at: its icon and name take the logo's place. */
  let over = $state<Kind | "pointer" | "delay" | "repeat" | "copy" | "edit" | "pin" | "library" | "settings" | "keep" | "tuck" | null>(null);
  /** The front card is changing: its buttons tuck in behind it, and come out on the next one. */
  let tucked = $state(false);
  /** Just scrolled the pile: dots say how far along it is. */
  let counting = $state(false);
  let pileEl = $state<HTMLElement>();
  let copied = $state<number | null>(null);
  let dragging = $state(false);
  let say = $state("");
  /** The message's icon, if it has one. */
  let sign = $state<string | null>(null);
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
  /** The sidebar: its side, whether it's being dragged, and whether it has just come under the pointer,
      which may be about to click what was there before. */
  let side = $state<Edge>("right");
  let loose = $state(false);
  let settling = $state(false);
  const outline = $derived(!tall ? popoverPath(W, H, iconAt) : loose ? loosePath(W, H, 20) : sidePath(W, H, 20, side));
  let settled: ReturnType<typeof setTimeout> | undefined;
  /** The side tab's settings. Its pin is one of them. */
  let sideTab = $state<SideTab | null>(null);
  /** The capture menu is open in its place. */
  let listing = $state<"capture" | "clock" | null>(null);
  /** Hidden between openings, so the last one never flashes before the next comes in. */
  let ready = $state(false);
  let petals = $state<HTMLElement>();
  let shutter = $state<HTMLElement>();

  const chosen = $derived(KINDS.find((k) => k.id === kind)!);
  /** The name and icon of what's pointed at, or of the kind that's set. */
  const shown = $derived.by((): { text: string; d: string | null } => {
    if (say) return { text: say, d: sign };
    const no = !waits(kind);
    switch (over) {
      case "pointer":
        return { text: no ? "No Pointer Here" : pointer ? "Pointer On" : "Pointer Off", d: ICONS.pointer };
      case "delay":
        return { text: no ? "No Delay Here" : delay ? `${delay} Second Delay` : "No Delay", d: ICONS.clock };
      case "repeat":
        return { text: "Repeat Last Region", d: ICONS.repeat };
      case "copy":
        return { text: captures[browse.at]?.slip === null ? "Copy" : "Copy Text", d: ICONS.copy };
      case "edit":
        return { text: "Edit", d: ICONS.edit };
      case "pin":
        return { text: "Pin to Screen", d: ICONS.pin };
      case "library":
        return { text: "Library", d: null };
      case "settings":
        return { text: update ? `Update to v${update}` : "Settings", d: null };
      case "keep":
        return { text: sideTab?.keepOpen ? "Stays Open" : "Keep Open", d: null };
      case "tuck":
        return { text: "Tuck Away", d: null };
    }
    const k = KINDS.find((k) => k.id === over) ?? chosen;
    return { text: k.name, d: k.d };
  });
  const update = $derived(updates.release && !updates.skipped ? updates.release.version : null);
  /** A message, or the name of what's pointed at, takes the logo's place. */
  const telling = $derived(!!say || near || keyed || turning || over !== null);
  /** What it says. It stays as it was while it fades out. */
  let line = $state<{ text: string; d: string | null }>({ text: "", d: null });
  $effect.pre(() => {
    if (telling) line = shown;
  });
  /** How far the word on the right icon reaches past it: Library steps that far aside. It's the
      word, and the 6 more its pill has beside the icon. */
  let reach = $state(0);
  /** How far aside Library stays while it's pointed at, so its pill is under the pointer. */
  let held = $state(0);
  $effect(() => {
    void update; // another word
    reach = (settingsWord?.scrollWidth ?? 0) + 6;
  });
  const browse = new Browse(() => captures.length);
  /** The card after the last capture is in front, or as good as: `at` waits for the pile to stop. */
  const atEnd = $derived(Math.round(browse.pos) === captures.length);
  let tuck: ReturnType<typeof setTimeout> | undefined;
  let fade: ReturnType<typeof setTimeout> | undefined;
  let was = { at: 0, gliding: false };
  $effect.pre(() => {
    const now = { at: browse.at, gliding: browse.gliding };
    if (now.at === was.at && now.gliding === was.gliding) return;
    clearTimeout(tuck);
    clearTimeout(fade);
    tucked = now.gliding || !was.gliding;
    // Brought forward by a click: the cards ease to their places meanwhile.
    if (tucked && !now.gliding) tuck = setTimeout(() => (tucked = false), 230);
    counting = ready;
    if (!now.gliding) fade = setTimeout(() => (counting = false), 1200);
    was = now;
  });
  /** The pile's nudge as the menu opens. Moving through the pile, or a new capture joining it, ends it. */
  let nudges: Animation[] = [];
  const newest = $derived(captures[0]?.id); // on its own, as the list is read again at every opening
  $effect(() => {
    void [browse.pos, newest];
    nudges.forEach((a) => a.cancel());
    nudges = [];
  });

  /** The capture in front, unless that's the card at the end. */
  const front = $derived(captures[browse.at] as Capture | undefined);
  /** The end card has none of the captures' buttons, and one that goes from under the pointer never says so. */
  const ended = $derived(!front);
  $effect.pre(() => {
    void ended;
    untrack(() => {
      if (over === "copy" || over === "edit" || over === "pin") over = null;
    });
  });
  /** How far a card has come to the front, 0 to 1. One that's leaving counts as there. */
  const nearness = (i: number) => Math.min(1, Math.max(0, 1 - (i - browse.pos)));
  /** The cards behind the front one are a little faded, so it's clear which one the buttons are for. */
  const veil = (i: number) => (0.42 * Math.max(0, Math.min(1, i - browse.pos))).toFixed(3);

  /** Where on the dial, as it stands in the sidebar. */
  const angle = tall ? turnedOver : (a: number) => a;
  const nameOf = (c: Capture) => c.given || c.title || c.app || c.name;
  const moving = () => !still();

  function tell(text: string, ms = 1700, d: string | null = null) {
    say = text;
    sign = d;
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

  /** A list that came while the panel was closed. Drawing it then, before the panel had ever been
      on screen, left WebKit's 60-a-second screen timer running for good. */
  let waiting: Capture[] | null = null;
  function draw(list: Capture[]) {
    waiting = null;
    captures = list;
    loadStarts();
  }

  /** Reads the list, and draws it now or once the panel opens. */
  async function loadCaptures(now = false) {
    try {
      const items = await invoke<Capture[]>("library_list", { query: { favourites: false, limit: PILE + 4 } });
      const list = items.filter((c) => !c.missing).slice(0, PILE);
      if (now || ready) draw(list);
      else waiting = list;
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
      const s = await invoke<{ menuKind: string | null; menuDelay: number; showPointer: boolean; menuSeen: boolean; sideTab: SideTab }>("settings_get");
      kind = KINDS.find((k) => k.id === s.menuKind)?.id ?? "region";
      delay = DELAYS.includes(s.menuDelay) ? s.menuDelay : 0;
      pointer = s.showPointer;
      introduced = s.menuSeen;
      sideTab = s.sideTab;
    } catch (e) {
      console.error("settings not read", e);
    }
  }

  function rest() {
    calm();
    introTimers.forEach(clearTimeout);
    clearTimeout(turnTimer);
    overDial = false;
    near = overPile = keyed = dragging = turning = false;
    over = copied = word = news = null;
    browse.reset();
    clearTimeout(tuck);
    clearTimeout(fade);
    was = { at: 0, gliding: false };
    tucked = counting = false;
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
    panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, easing: "ease-out" });
    if (tall) {
      // Out of the tab. It doesn't spring past its place, which would show a gap at the screen's edge.
      panel.style.transformOrigin = `${side === "right" ? W : 0}px ${iconAt}px`;
      panel.animate([{ transform: "scale(0.3, 0.5)" }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" });
    } else {
      panel.style.transformOrigin = `${arrowAt(iconAt, W)}px ${-ARROW}px`; // the arrow's tip stays put
      panel.animate([{ transform: "scale(0.86, 0.72)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(0.2, 1.25, 0.35, 1)" });
    }
    run(".shut", [{ transform: "none" }, { transform: "scale(0.92)", offset: 0.3, easing: spring }, { transform: "none" }], 460, 0, "ease-out");
    // One ring: the line, the dots and the moons share a start, a pace and a path from the middle.
    const ring = (what: string, from: string, extra: Keyframe = {}) => run(what, [{ ...extra, transform: from }, extra], 480, 130, "cubic-bezier(0.3, 1.45, 0.5, 1)");
    ring(".path circle", "scale(0.3)");
    ring(".petal", "rotate(var(--turn)) translateX(20px) rotate(calc(-1 * var(--turn))) scale(calc(var(--size) * 0.35))");
    // The ripples follow it outward, one after another.
    panel.querySelectorAll(".ripple").forEach((el, i) => el.animate([{ transform: "scale(0.7)", opacity: 0 }, { transform: "none" }], { duration: 520, delay: 190 + i * 70, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)", fill: "backwards" }));
    run(".act", [{ transform: "translate(var(--x), calc(var(--y) - 12px)) scale(0)" }, {}], 300, 560, spring);
    // Behind the capture button until they're out. Its middle is 50 across and 43 down or up from theirs,
    // or the other way about in the sidebar.
    ring(".moon.top", tall ? "translate(30px, 35px) scale(0.35)" : "translate(35px, 30px) scale(0.35)", { zIndex: 5 });
    ring(".moon.low", tall ? "translate(-30px, 35px) scale(0.35)" : "translate(35px, -30px) scale(0.35)", { zIndex: 5 });
    const away = tall ? "translate(0px, 24px)" : "translate(-32px, 0px)";
    // The pile waits as a neat stack by the orbit. As the ring arrives it nudges the whole pile over, and
    // the cards fan out on the way.
    // The wait is part of the animation: WebKit drops a few frames when one starts after a delay.
    const nudge = (from: string, to: string): Keyframe[] => [{ transform: from }, { transform: from, offset: 215 / 735, easing: "cubic-bezier(0.35, 1.45, 0.5, 1)" }, { transform: to }];
    nudges = [];
    panel.querySelectorAll<HTMLElement>(".leaf").forEach((el, i) => {
      if (i > 3) return;
      // Both ends spelled out, and its own layer throughout, or WebKit draws every step on the page and stalls.
      el.style.willChange = "transform";
      const a = el.animate(nudge(`${away} rotate(0deg) scale(${MENU_POSES[i + 1][3] * 0.92})`, el.style.transform), 735);
      a.onfinish = a.oncancel = () => (el.style.willChange = "");
      nudges.push(a);
    });
    panel.querySelectorAll(".none").forEach((el) => el.animate(nudge(`${away} scale(0.92)`, "none"), 735));
    run(".head", [{ transform: "translateY(-5px)", opacity: 0 }, { transform: "none", opacity: 1 }], 240, 70, "ease-out");
  }

  /** The newest capture glows for a moment, the first time it's in the open menu. */
  function look() {
    if (isNews(captures[0], seen, Date.now())) news = captures[0].id;
    seen = Math.max(seen ?? 0, captures[0]?.id ?? 0);
  }

  async function opened(how: number | Opened) {
    rest();
    if (typeof how === "number") iconAt = how;
    else {
      side = how.side;
      bigger = USUAL * how.scale;
      iconAt = how.from / bigger;
      listing = how.what === "sidebar" ? null : how.what;
      settling = true;
      clearTimeout(settled);
      settled = setTimeout(() => (settling = false), 500);
      if (listing) return void (ready = true);
    }
    const settings = loadSettings();
    if (waiting) draw(waiting);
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
    loadCaptures(true).then(() => (seen ??= captures[0]?.id ?? 0));
    // Opened before the page was listening, right after launch.
    if (!tall) getCurrentWindow().isVisible().then((on) => void (on && !ready && opened(W / 2)), () => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes come in bursts: a new capture, its thumbnail, then its text.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => loadCaptures(), 250);
    };
    const off = [
      onEvent<number | Opened>("menu:open", opened),
      onEvent<number>("side:scale", (s) => (bigger = USUAL * s)),
      onEvent<SideTab>("side:changed", (s) => {
        sideTab = s;
        side = s.side;
      }),
      onEvent("menu:closed", () => {
        rest();
        ready = false;
        listing = null;
      }),
      onEvent("library:changed", soon),
      onEvent("capture:done", soon),
    ];
    return () => {
      off.forEach((f) => f());
      clearTimeout(timer);
      clearTimeout(sayTimer);
      clearTimeout(settled);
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
    const p = polar((e.clientX - b.left - b.width / 2) / bigger, (e.clientY - b.top - b.height / 2) / bigger);
    if (!tall) return p;
    const a = turnedOver(p.a);
    return { r: p.r, a: a > 180 ? a - 360 : a };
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
    if (i === KINDS.length) return void repeat();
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
  /** The arrow keys go back to the pile, even if they were just used here. */
  function offDial() {
    overDial = false;
    if (petals?.contains(document.activeElement)) panel?.focus();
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

  const repeat = () => invoke("panel_capture", { kind: "repeat", delay: 0 }).catch((e) => tell(String(e), 4000));

  /** Pointing at a button, or reaching it with the keyboard, shows its name where the logo is. */
  const names = (id: NonNullable<typeof over>) => ({
    onpointerenter: () => (over = id),
    onpointerleave: () => (over = null),
    onfocus: (e: FocusEvent) => (e.currentTarget as HTMLElement).matches(":focus-visible") && (over = id),
    onblur: () => (over = null),
  });

  /** The sidebar is pinned open. */
  const stays = () => tall && !!sideTab?.keepOpen;

  /** Closes the panel, then does something that brings up a window of GrabThat's. */
  async function leave(command: string, args?: Record<string, unknown>) {
    try {
      if (!stays()) await invoke("panel_close", { back: false });
      await invoke(command, args);
    } catch (e) {
      console.error(`${command} failed`, e);
    }
  }

  /** Pointing at an icon, or reaching it with the keyboard, slides its word out. */
  const wordy = (id: "library" | "settings") => ({
    onpointerenter: (e: PointerEvent) => {
      held = id === "library" ? stayUnder(e, reach) : 0;
      word = id;
    },
    onpointerleave: () => {
      held = 0;
      word = null;
    },
    onfocus: (e: FocusEvent) => (e.currentTarget as HTMLElement).matches(":focus-visible") && (word = id),
    onblur: () => (word = null),
  });

  async function copy({ id, slip }: Capture) {
    try {
      await (slip !== null ? invoke("library_copy_info", { id, what: "text" }) : (await io()).copyCapture(id));
      copied = id;
      tell(slip !== null ? "Text copied" : "Copied", 1700, ICONS.check);
    } catch (e) {
      tell(`Couldn't copy it: ${e}`, 4000);
    }
  }

  async function pin(id: number) {
    try {
      await (await io()).pinCapture(id);
      tell("Pinned on top", 1700, ICONS.pin);
    } catch (e) {
      tell(`Couldn't pin it: ${e}`, 4000);
    }
  }

  /** The pin: the sidebar stays after a click elsewhere, and comes back after a capture. */
  function keep() {
    if (!sideTab) return;
    sideTab.keepOpen = !sideTab.keepOpen;
    invoke("side_set", { sideTab: $state.snapshot(sideTab) }).catch((e) => tell(`Couldn't save that: ${e}`, 4000));
  }
  const byLogo = drags((on) => (loose = on));
  /** The arrow keys on the logo. */
  function shift(e: KeyboardEvent) {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    invoke("side_step", { x: by[0], y: by[1] }).catch((e) => tell(`Couldn't move it: ${e}`, 4000));
  }

  /** Drag the front capture into another app or a folder. */
  let pressed = { x: 0, y: 0 };
  function drag(e: PointerEvent, id: number) {
    pressed = { x: e.screenX, y: e.screenY };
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
        if (taken && !stays()) invoke("panel_close", { back: true });
      },
    });
  }

  /** A click on the front capture goes on to the one behind it. A drag that came to nothing isn't one. */
  function onward(e: MouseEvent, i: number) {
    if (Math.hypot(e.screenX - pressed.x, e.screenY - pressed.y) < 4) browse.go(i + 1);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      invoke("panel_close", { back: true });
      return;
    }
    if (cmd(e) && e.key === ",") {
      e.preventDefault();
      leave("open_settings");
      return;
    }
    if (listing || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    // The arrow keys go through the pile, unless the pointer is over the dial or Tab has reached it.
    if (overPile || pileEl?.contains(t)) return void browse.key(e);
    const petal = !!petals?.contains(t);
    if (!overDial && !petal && t !== shutter && captures.length && browse.key(e)) return;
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

{#snippet gear()}
  <svg class="ic" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="6.6" /><circle cx="12" cy="12" r="2.4" />
    <path stroke-width="3" d="M19 12h2.6M16.9 16.9l1.9 1.9M12 19v2.6M7.1 16.9l-1.9 1.9M5 12H2.4M7.1 7.1 5.2 5.2M12 5V2.4M16.9 7.1l1.9-1.9" />
  </svg>
{/snippet}

{#snippet act(what: "copy" | "edit" | "pin", at: number, c: Capture)}
  <button
    class={["act", { ok: what === "copy" && copied === c.id }]}
    style:--at="{ACTS_REST[at]}px"
    style:--out="{ACTS_OUT[at]}px"
    aria-label={{ copy: c.slip === null ? "Copy" : "Copy Text", edit: "Edit", pin: "Pin to screen" }[what]}
    onclick={() => (what === "copy" ? copy(c) : what === "pin" ? pin(c.id) : leave("library_edit", { id: c.id }))}
    {...names(what)}
  >
    {@render icon(what === "copy" && copied === c.id ? ICONS.check : ICONS[what], 20)}
  </button>
{/snippet}

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events: a click beside the panel, on its shadow, closes it; so does Esc -->
<div class={["room", tall && !listing && ["tall", side], { beside: listing }]} style:--bigger={bigger} onpointerdown={(e) => e.target === e.currentTarget && invoke("panel_close", { back: true })}>
  {#if listing === "capture"}<CaptureList {side} failed={(e) => console.error("capture failed", e)} />
  {:else if listing}<ClockMenu {side} failed={(e) => console.error("the menu couldn't do that", e)} />{:else}
  <div class={["panel", { ready, settling }]} role="dialog" aria-label="GrabThat" tabindex="-1" bind:this={panel}>
    <PopoverSkin d={outline} w={W} h={H} />
    <div class={["ripples", { faint: near || keyed }]} aria-hidden="true">
      <svg width={W} height={H}>
        <defs>
          <radialGradient id="room"><stop offset="0.72" /><stop offset="1" stop-opacity="0" /></radialGradient>
          <mask id="rooms" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <rect width={W} height={H} fill="#fff" />
            {#if tall}<ellipse cx={W / 2} cy="16" rx={W} ry="44" fill="url(#room)" />{:else}
              <ellipse cx="86" cy="23" rx="86" ry="24" fill="url(#room)" />
              <ellipse cx="328" cy="23" rx="66" ry="24" fill="url(#room)" />
            {/if}
          </mask>
        </defs>
        <g mask="url(#rooms)">
          {#each RIPPLES as r, i (r)}<circle class="ripple" cx={MID[0]} cy={MID[1]} {r} style:transform-origin="{MID[0]}px {MID[1]}px" style:stroke-opacity={0.11 - i * 0.013} />{/each}
        </g>
      </svg>
    </div>
    <div class={["head", { telling: telling && !loose }]}>
      {#if tall}
        <button class="grip" aria-label="Move the sidebar. Drag it, or use the arrow keys" title="Drag to move" onkeydown={shift} {...byLogo}></button>
      {/if}
      <div class="logo">
        <span class="glyph"><Glyph size={tall ? 20 : 21} /></span>
        <Wordmark width={tall ? 75 : 84} />
      </div>
      <b class={["what", { long: line.text.length > 24 }]} aria-live="polite" title={say.length > 24 ? say : null}>
        {#if line.d && !tall && line.text.length <= 24}{@render icon(line.d, 16)}{/if}<span>{line.text}</span>
      </b>
      {#if tall}
        <div class="tools">
          <button aria-label="Library" onclick={() => leave("open_library")} {...names("library")}>{@render icon(ICONS.library, 15)}</button>
          <button class={{ update }} aria-label={update ? `Update to v${update}` : "Settings"} onclick={() => leave(update ? "update_window" : "open_settings")} {...names("settings")}>{@render gear()}</button>
          <button class={{ kept: sideTab?.keepOpen }} aria-label="Keep open" aria-pressed={!!sideTab?.keepOpen} onclick={keep} {...names("keep")}>{@render icon(ICONS.pin, 15)}</button>
          <button aria-label="Tuck away" onclick={() => invoke("panel_close", { back: true })} {...names("tuck")}>{@render icon(ICONS[side], 15)}</button>
        </div>
      {:else}
      <div class="tools" style:--reach="{reach}px" style:--held="{held}px">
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
          {@render gear()}
          <span class="words"><span bind:this={settingsWord}>{update ? `Update to v${update}` : "Settings"}</span></span>
        </button>
        <button class="quit" aria-label="Quit GrabThat" title="Quit GrabThat" onclick={() => leave("quit_app")}>{@render icon(ICONS.power, 16)}</button>
      </div>
      {/if}
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions: the pointer only opens and closes the kinds here; they're buttons of their own -->
    <div class={["duo", { out: near || keyed }]} onpointermove={track} onpointerleave={depart} onpointerdown={press}>
      <div class="dial" {@attach onDial} onpointerenter={() => (overDial = true)} onpointerleave={offDial}>
        <!-- svelte-ignore a11y_no_static_element_interactions: only follows the keyboard between the buttons in it -->
        <div
          class="hub"
          onfocusin={(e) => (keyed = !!(e.target as HTMLElement).closest(".petal") && (e.target as HTMLElement).matches(":focus-visible"))}
          onfocusout={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) keyed = false;
          }}
        >
          <!-- Open between the kinds, whose places run together. -->
          <svg class="path" width="2" height="2" aria-hidden="true"><path d={tall ? "M45 48.3A66 66 0 1 0 -64.3 14.8" : "M48.3 45A66 66 0 1 1 14.8 -64.3"} /></svg>
          <div
            class="kinds"
            role="radiogroup"
            aria-label="What to capture"
            tabindex="-1"
            bind:this={petals}
          >
            {#each KINDS as k, i (k.id)}
              <button
                class={["petal", { sel: k.id === kind }]}
                style:--rest="{angle(RESTING[i])}deg"
                style:--open="{angle(OPENED[i])}deg"
                role="radio"
                aria-checked={k.id === kind}
                aria-label={k.label}
                tabindex={k.id === kind ? 0 : -1}
                onclick={() => choose(k.id)}
                {...names(k.id)}
              >
                {@render icon(k.d, 20)}
              </button>
            {/each}
          </div>
          <button class="petal again" style:--rest="{angle(RESTING[5])}deg" style:--open="{angle(OPENED[5])}deg" aria-label="Repeat last region" onclick={repeat} {...names("repeat")}>{@render icon(ICONS.repeat, 20)}</button>
          <div class="grab">
            <MoonButton bind:el={shutter} d={chosen.d} delay={waits(kind) ? delay : 0} size={{ ring: 76, disc: 62, icon: 25 }} label="Grab: {chosen.label}" onclick={capture} />
          </div>
        </div>

        <button class={["moon", "top", { on: pointer, na: !waits(kind) }]} role="switch" aria-checked={pointer} aria-disabled={!waits(kind)} aria-label="Include the mouse pointer" {...names("pointer")} onclick={togglePointer} {@attach fades(() => waits(kind), () => pointer)}>
          {@render icon(ICONS.pointer, 16)}
        </button>
        <button class={["moon", "low", { on: delay, na: !waits(kind) }]} aria-disabled={!waits(kind)} aria-label="Delay: {delay ? `${delay} seconds` : 'off'}" {...names("delay")} onclick={cycleDelay} {@attach fades(() => waits(kind), () => delay, true)}>
          {#key delay}<span class="pop">{#if waits(kind) && delay}{delay}s{:else}{@render icon(ICONS.clock, 16)}{/if}</span>{/key}
        </button>
      </div>

      <!-- Only Tab stops here. After a click the panel keeps the keys, or the next arrow key would bring up the ring. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions: the arrow keys browse it (onKey) -->
      <div
        class={["pile", { fan: overPile, gliding: browse.gliding }]}
        role="group"
        aria-label="Recent captures. Use the arrow keys to browse."
        tabindex={captures.length ? 0 : -1}
        bind:this={pileEl}
        {@attach browse.attach}
        onfocus={(e) => e.currentTarget.matches(":focus-visible") || panel?.focus()}
        onpointerenter={() => (overPile = true)}
        onpointermove={(e) => ((overPile = true), browse.stir(e.clientX, e.clientY))}
        onpointerleave={() => (overPile = false)}
      >
        {#each captures as c, i (c.id)}
          <div class={["leaf", { front: i === browse.at }]} style="{poseStyle(i - browse.pos, MENU_POSES)};--veil:{veil(i)};--near:{nearness(i)}" inert={i < browse.at || i > browse.at + 3}>
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events: mouse gestures; Copy and the arrow keys do the same -->
            <div class={["pic", { dragging: dragging && i === browse.at }]} onpointerdown={(e) => i === browse.at && drag(e, c.id)} onclick={(e) => i === browse.at && onward(e, i)}>
              {#if c.slip !== null}<Slip text={c.slip} />{:else}{#key `${c.thumb_rev}${starts[c.id] ?? ""}`}
                <PilePicture src={starts[c.id] ?? `${convertFileSrc(c.thumb)}?v=${c.thumb_rev}`} w={c.edited ? null : c.width} h={c.edited ? null : c.height} perPoint={c.scale} cardW={CARD_W} cardH={CARD_H} seed={c.id} alt={nameOf(c)} />
              {/key}{/if}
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
          <div class={["leaf", "end", { front: atEnd }]} style="{poseStyle(captures.length - browse.pos, MENU_POSES)};--veil:{veil(captures.length)};--near:{nearness(captures.length)}" inert={captures.length > Math.round(browse.pos) + 3}>
            <div class="pic" inert={!atEnd}>
              <button class="half" onclick={() => browse.nudge(-Infinity)}>
                {@render icon(ICONS.back, 26)}
                <span>Back to<br />Top</span>
              </button>
              <!-- Not on a quick click right after another: that's still going through the pile. -->
              <button class="half" onclick={(e) => e.detail < 2 && leave("open_library")}>
                {@render icon(ICONS.library, 22)}
                <span>Open<br />Library</span>
              </button>
            </div>
            {#if !atEnd}
              <button class="behind" aria-label="Go to the end" title="Bring forward" tabindex="-1" onclick={() => browse.go(captures.length)}></button>
            {/if}
          </div>
          {#if front}
            <div class={["acts", { tucked }]} role="group" aria-label="This capture">
              {#if front.slip === null}
                {@render act("edit", 0, front)}
                {@render act("copy", 1, front)}
                {@render act("pin", 2, front)}
              {:else}{@render act("copy", 2, front)}{/if}
            </div>
          {/if}
          <div class={["count", { on: counting }]} aria-hidden="true">
            {#each { length: captures.length + 1 }, i}<i class={{ on: i === Math.round(browse.pos) }}></i>{/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
  {/if}
</div>

<style>
  @property --swell {
    syntax: "<number>";
    inherits: true;
    initial-value: 0;
  }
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
    isolation: isolate; /* keeps PopoverSkin behind the rest, and in the panel */
    height: 202px;
    padding: 11px 20px 20px; /* 15 above what is drawn in the top row, as below it */
    border-radius: 20px;
    opacity: 0;
    color: var(--text);
    font: 13px/18px -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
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
  /* ---- The sidebar (side.rs has its sizes) ----
     The same parts, turned: the pile on top, and the ring around the capture button below it. */
  .room.tall {
    padding: 24px 0 48px 48px;
  }
  .room.tall.left {
    padding: 24px 48px 48px 0;
  }
  .room.beside {
    padding: 24px 24px 48px;
  }
  .tall .panel {
    zoom: var(--bigger);
    height: 354px;
    padding: 0;
    font-family: system-ui, sans-serif;
  }
  .tall .settling .dial {
    pointer-events: none;
  }
  .tall .ripples {
    border-radius: 0;
    clip-path: inset(0 round 20px 0 0 20px);
  }
  .tall.left .ripples {
    clip-path: inset(0 round 0 20px 20px 0);
  }
  .tall .head {
    position: absolute;
    left: 13px;
    right: 6px;
    top: 11px;
  }
  .grip {
    position: absolute;
    left: -13px;
    top: -11px;
    width: 122px;
    height: 44px;
    border-radius: 20px 0 0;
    pointer-events: auto;
    cursor: grab;
    touch-action: none;
  }
  .grip:active {
    cursor: grabbing;
  }
  .grip:focus-visible {
    outline-offset: -4px;
  }
  .tall .logo {
    width: 112px;
    justify-content: flex-start;
    gap: 6px;
    pointer-events: none;
  }
  .tall .what {
    min-width: 0;
    max-width: 112px;
    justify-content: flex-start;
    text-align: left;
    font-size: 11.5px;
    pointer-events: none;
  }
  .tall .what.long {
    max-width: none;
    width: 108px;
    font-size: 10px;
    line-height: 11.5px;
  }
  .tall .tools {
    right: 0;
    top: 2px;
    gap: 1.7px;
  }
  .tall .tools button {
    width: 20px;
    height: 20px;
  }
  .tall .tools button:hover {
    background: var(--hover);
  }
  .tall .tools .kept,
  .tall .tools .kept:hover {
    background: var(--moon);
  }
  .tall .tools .update {
    background: var(--tangerine-soft);
  }
  .tall .duo {
    position: absolute;
    inset: 0;
    margin: 0;
    height: auto;
  }
  .tall .dial {
    top: 184px;
    width: 100%;
    height: 170px;
  }
  .tall .hub {
    left: 50%;
    top: 74px;
  }
  .tall .moon.top {
    top: 8px;
    left: 48px;
  }
  .tall .moon.low {
    top: 8px;
    left: 134px;
  }
  .tall .pile {
    left: 20px;
    top: 64px;
  }
  /* The ring opens downward here, clear of the pile. */
  .tall .out .pile,
  .tall .duo.out .pile {
    transform: none;
    opacity: 1;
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
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }
  .what.long {
    white-space: normal;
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
     Bug in the title strip (TitleActions), and stay out over the whole pill. What's to their left
     moves over by as much. */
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
  .tools .on:first-child {
    transform: translateX(calc(-1 * var(--held)));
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
    pointer-events: auto;
  }
  /* The gap up to the icon that stepped aside, so the pointer goes straight from one to the other. */
  .opens + .opens .words::before {
    content: "";
    position: absolute;
    inset: 0 100% 0 -6px;
  }
  /* Reached by Tab with its word out: the ring goes around the whole pill. */
  .tools .on:focus-visible {
    outline: none;
  }
  .on:focus-visible .words {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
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

  /* Circles around the capture button's own middle, evenly apart, the orbit being the first.
     They leave room round the logo and the icons at the top. */
  .ripples {
    position: absolute;
    inset: 0;
    border-radius: 20px;
    overflow: hidden;
    pointer-events: none;
    transition: opacity 0.25s;
  }
  .ripples.faint {
    opacity: 0.4;
  }
  .ripple {
    fill: none;
    stroke: var(--muted);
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
  .path path {
    fill: none;
    stroke: var(--muted);
    stroke-opacity: 0.3;
    vector-effect: non-scaling-stroke;
  }

  /* Each kind is a small icon at rest, and grows to a button farther along the orbit. */
  .petal {
    --turn: var(--rest);
    --size: 0.56;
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
    background: var(--petal);
    pointer-events: none;
    transform: rotate(var(--turn)) translateX(66px) rotate(calc(-1 * var(--turn))) scale(var(--size));
    /* Closing: all together, quick at first and then slowly into place. */
    transition:
      transform 0.5s cubic-bezier(0.16, 0.8, 0.24, 1),
      background 0.3s;
  }
  .petal.sel {
    --size: 0.66;
    background: var(--moon);
  }
  .petal.again {
    color: light-dark(#b84a10, #ff9d6b); /* it takes a capture, like the button */
  }
  .out .petal {
    --turn: var(--open);
    --size: 0.7;
    pointer-events: auto;
    background: var(--petal);
    box-shadow:
      0 0 0 1px var(--line),
      0 4px 10px rgba(0, 0, 0, 0.18);
    transition:
      transform 0.33s cubic-bezier(0.2, 0, 0.2, 1),
      background 0.19s;
  }
  .out .petal:hover {
    --size: 0.77;
    background: var(--lift);
    transition-delay: 0s;
  }
  .out .petal:active {
    --size: 0.66;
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
    box-shadow: 0 0 0 5px var(--panel); /* a break in the orbit's line */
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
    left: 167px; /* halfway between the kinds and the panel's edge */
    top: 39px;
    width: 174px;
    height: 108px;
    scale: 0.92;
    --swell: 0;
    transition:
      --swell 0.32s cubic-bezier(0.3, 1.6, 0.5, 1),
      transform 0.35s cubic-bezier(0.3, 1.2, 0.4, 1),
      opacity 0.25s;
  }
  /* The front capture swells a little for as long as you point at it or its buttons. The pile holds
     that, not the capture, so the next one comes to the front already swollen. */
  .fan,
  .pile:has(.acts :focus-visible) {
    --swell: 1;
  }
  .pile:focus {
    outline: none;
  }
  .out .pile {
    transform: translateX(6px);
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
    transform: scale(calc(1 + 0.035 * var(--swell) * var(--near)));
    transform-origin: 78% 100%; /* by its buttons, which stay where they are */
    transition:
      opacity 0.15s,
      box-shadow 0.25s;
  }
  .pic::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--panel);
    opacity: var(--veil);
    pointer-events: none;
    transition: opacity 0.35s;
  }
  .gliding .pic::after {
    transition: none;
  }
  .front .pic {
    box-shadow:
      0 0 0 1px var(--rim),
      0 12px 22px light-dark(rgba(0, 0, 0, 0.26), rgba(0, 0, 0, 0.38));
  }
  .pile:focus-visible .front .pic {
    box-shadow:
      0 0 0 2px var(--azure),
      0 12px 22px rgba(0, 0, 0, 0.38);
  }
  .end .pic {
    display: flex;
    background: var(--petal);
  }
  /* The end card's two sides: back to the newest, and the Library. */
  .half {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 12px;
    line-height: 15px;
    font-weight: 600;
    transition: background 0.15s;
  }
  .half + .half {
    box-shadow: inset 1px 0 0 var(--line);
  }
  .half:hover {
    background: var(--lift);
  }
  .half:focus-visible {
    outline-offset: -4px;
    border-radius: 12px;
  }
  .half :global(svg) {
    height: 26px;
  }
  .pic.dragging {
    opacity: 0.55;
  }
  /* On the front card's bottom edge, tilted with it. */
  .acts {
    position: absolute;
    z-index: 7;
    left: 50%;
    top: 50%;
    width: 0;
    height: 0;
    transform: rotate(-5deg);
  }
  .act {
    --x: var(--at);
    --y: 54px;
    --size: 0.52;
    position: absolute;
    left: -20px;
    top: -20px;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--petal);
    box-shadow:
      0 0 0 1px light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.16)),
      0 2px 6px rgba(0, 0, 0, 0.2);
    transform: translate(var(--x), var(--y)) scale(var(--size));
    transition:
      transform 0.36s cubic-bezier(0.3, 1.5, 0.45, 1),
      background 0.19s;
  }
  .act:nth-child(2) {
    transition-delay: 0.03s, 0s;
  }
  .act:nth-child(3) {
    transition-delay: 0.06s, 0s;
  }
  .act .ic {
    transform: scale(1.18);
  }
  .fan .act,
  .acts:has(:focus-visible) .act {
    --x: var(--out);
    --size: 0.7;
  }
  .fan .act:hover {
    --size: 0.78;
    background: var(--lift);
    transition-delay: 0s;
  }
  .fan .act:active {
    --size: 0.64;
  }
  .fan .act.ok,
  .act.ok {
    background: var(--azure);
    color: #fff;
  }
  .acts.tucked .act {
    transform: translate(var(--x), calc(var(--y) - 12px)) scale(0);
    transition: transform 0.14s ease-in;
    pointer-events: none;
  }
  /* How far along the pile is, for a moment after it moves. */
  .count {
    position: absolute;
    left: 0;
    right: 0;
    top: 128px;
    display: flex;
    justify-content: center;
    gap: 5px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s;
  }
  .count.on {
    opacity: 1;
  }
  .count i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: light-dark(#b4b4bb, #636368);
    transition: background 0.2s;
  }
  .count i.on {
    background: var(--azure);
  }
  .behind {
    position: absolute;
    inset: 0;
    border-radius: 12px;
  }
  .none {
    box-sizing: border-box;
    height: 100%;
    border: 2px dashed var(--dot);
    background: var(--panel); /* over the ripples */
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }
</style>
