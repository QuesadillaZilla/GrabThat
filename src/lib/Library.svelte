<script lang="ts">
  // Library window (PRD LB-1–4/6/7): every capture, newest first, searchable by the text in it.
  // Sidebar of collections, timeline, apps and tags; a grid grouped by day; Quick Look; an
  // action bar; tagging; and importing images (File menu, paste or drop).
  import { still } from "./motion";
  import DayCalendar from "./DayCalendar.svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { Menu, PredefinedMenuItem } from "@tauri-apps/api/menu";
  import { onMount, tick, untrack } from "svelte";
  import { shortcutText, watchShortcuts } from "$lib/shortcuts.svelte";
  import { dragOut } from "./dragOut";
  import { stackState } from "./dev";
  import { onEvent } from "./events";
  import { pillScroll } from "./pillScroll";
  import { cardRow, dayAt, dayKey, dayLabel, fileSize, givenName, groupByDay, nameOf, ordered, snippetParts, type Sort } from "./library";
  import { can } from "./can";
  import { names } from "./names";
  import { cmd, keys, os } from "./platform";
  import { pngUrl } from "./blobUrl";
  import { printFiles, shareFiles } from "./share";
  import { ws } from "./viewState.svelte";
  import BarStart from "./BarStart.svelte";
  import TitleStrip from "./TitleStrip.svelte";
  import Glyph from "./Glyph.svelte";
  import Slip from "./Slip.svelte";
  import SortToggle, { savedSort, savedUp } from "./SortToggle.svelte";
  import CaptureInfo from "./CaptureInfo.svelte";
  import SizeSlider from "./SizeSlider.svelte";

  // The library is a view of the editor window; it sits over the editor while shown.
  let { hidden = false }: { hidden?: boolean } = $props();

  type Item = {
    id: number;
    path: string;
    thumb: string;
    /** Changes when the preview file does (e.g. after editing), to refresh the image. */
    thumb_rev: number;
    name: string;
    app: string;
    /** The title of the window it shows; empty if it had none. */
    title: string;
    /** The name the user gave it; empty if none. */
    given: string;
    /** The file's size. */
    bytes: number;
    /** The website it shows, by name ("docs.google.com"); empty if none was saved. */
    site: string;
    taken: number;
    /** When its annotations last changed; the capture time if never edited. */
    modified: number;
    width: number;
    height: number;
    scale: number;
    favourite: boolean;
    /** Has annotations, which aren't in the file at `path` (the untouched capture). */
    edited: boolean;
    /** The file at `path` was moved, renamed or deleted outside GrabThat. */
    missing: boolean;
    ocr: number;
    tags: string[];
    /** Grabbed text: the start of it. It has no picture. */
    slip: string | null;
    snippet: string | null;
    /** The title with what matched a search marked, like `snippet`. */
    title_hit: string | null;
    site_hit: string | null;
    given_hit: string | null;
  };
  type Imported = { added: number; duplicates: number; skipped: number };
  type Facets = {
    total: number;
    favourites: number;
    /** How many are grabbed text; the rest are images. */
    texts: number;
    stacks: number;
    apps: [string, number][];
    tags: [string, number][];
    /** Captures per local day, "2026-12-21", newest first. */
    days: [string, number][];
    pending: number;
  };
  type Scope =
    | { kind: "all" }
    | { kind: "favourites" }
    | { kind: "type"; type: "image" | "text" | "stack" }
    | { kind: "app"; app: string }
    | { kind: "tag"; tag: string };
  const TYPES = { image: "Images", text: "Text", stack: "Tolerance Stacks" };

  let items = $state<Item[]>([]);
  let facets = $state<Facets>({ total: 0, favourites: 0, texts: 0, stacks: 0, apps: [], tags: [], days: [], pending: 0 });
  let scope = $state<Scope>({ kind: "all" });
  let text = $state("");
  let sort = $state<Sort>(savedSort("grabthat.librarySort"));
  let up = $state(savedUp("grabthat.librarySort"));
  const byDate = $derived(sort === "taken" || sort === "modified");
  // Renaming a capture: F2, a second slow click on its name, or its menu.
  let naming = $state<number | null>(null);
  let nameText = $state("");
  let slow: ReturnType<typeof setTimeout> | undefined;
  let pickedAt = 0;
  function startName(id: number) {
    const it = items.find((i) => i.id === id);
    if (!it) return;
    selected = [id];
    nameText = nameOf(it);
    naming = id;
  }
  /** Names it. In a list by name it moves, so it's brought back into view. */
  async function saveName(id: number, given: string) {
    if (!(await run(() => invoke("library_rename", { id, given })))) return false;
    await refresh();
    await tick();
    // Clicking elsewhere saves too: the keyboard stays where that click put it.
    if (document.activeElement === document.body) itemEl(id)?.focus({ preventScroll: true });
    itemEl(id)?.scrollIntoView({ block: "nearest" });
    return true;
  }
  function endName(save: boolean) {
    const id = naming;
    if (id === null) return;
    naming = null;
    const it = items.find((i) => i.id === id);
    if (!it) return;
    const was = it.given;
    const given = givenName(nameText, it);
    if (!save || given === was) return void itemEl(id)?.focus({ preventScroll: true });
    saveName(id, given).then((ok) => {
      if (!ok) return;
      say(given ? `Renamed to “${given}”` : "Back to its old name", () => {
        toast = toastUndo = null;
        saveName(id, was);
      });
    });
  }
  function nameClick(e: MouseEvent, it: Item) {
    clearTimeout(slow);
    if (cmd(e) || e.shiftKey || selected.length !== 1 || selected[0] !== it.id || performance.now() - pickedAt < 500) return;
    slow = setTimeout(() => startName(it.id), 350);
  }
  // How big the cards are. The width is what's remembered, so they keep their size as the
  // window changes; the slider's stops are how many fit in a row.
  const GAP = 14, SMALLEST = 118, LARGEST = 486, USUAL = 210;
  const CARD = "grabthat.libraryCard";
  let winW = $state(innerWidth);
  /** Too narrow for both in the heading: the slider is in the Sort menu. */
  const tight = $derived(winW < 620);
  let gridW = $state(0);
  let cardW = $state(+(localStorage.getItem(CARD) ?? USUAL) || USUAL);
  const row = $derived(cardRow(gridW, cardW, GAP, SMALLEST, LARGEST));
  const size = $derived({ stops: row.most - row.fewest + 1, at: row.most - row.across, set: setSize });
  /** The chosen card, or else the first in view, stays where it is on the screen. */
  async function setSize(at: number) {
    const n = Math.min(row.most, Math.max(row.fewest, row.most - at));
    if (n === row.across || !grid) return;
    const box = grid.getBoundingClientRect();
    const seen = (el: HTMLElement | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return !!r && r.bottom > box.top + 70 && r.top < box.bottom;
    };
    const own = selected.length ? itemEl(selected.at(-1)!) : null;
    const keep = seen(own) ? own! : grid.scrollTop < 10 ? null : ([...grid.querySelectorAll<HTMLElement>(".item")].find(seen) ?? null);
    const was = keep?.getBoundingClientRect().top ?? 0;
    cardW = Math.floor((gridW + GAP) / n) - GAP;
    localStorage.setItem(CARD, String(cardW));
    await tick();
    if (keep) grid.scrollTop += keep.getBoundingClientRect().top - was;
  }
  function watchWidth(el: HTMLElement) {
    const o = new ResizeObserver(([e]) => {
      if (e.contentRect.width) gridW = e.contentRect.width;
    });
    o.observe(el);
    return () => o.disconnect();
  }

  // The heading stays while the captures scroll, and names the day they're at. The next day's
  // label rises into it, pushing the one before out: tied to the scrolling, not timed.
  /** How far under the title (px) a day's label starts to rise in. */
  const REACH = 38;
  /** A day's label (h2) next to the title (h1), in size. */
  const SMALL = 13 / 20;
  let headingEl = $state<HTMLElement>();
  let moved = $state(false);
  /** Which group the heading names (-1: the collection), and how far the next one has come. */
  let at = $state({ day: -1, next: 0 });
  type Title = { key: string; label: string; date: string; n: number };
  const titles = $derived.by((): Title[] => {
    const all = { key: "all", label: scopeTitle, date: "", n: items.length };
    const of = (i: number) => (i < 0 ? all : groups[i]?.label ? { key: groups[i].key, label: groups[i].label, date: groups[i].date, n: groups[i].items.length } : null);
    return [of(at.day) ?? all, at.next > 0 ? of(at.day + 1) : null].filter((t) => t !== null);
  });
  function follow() {
    if (!grid) return;
    moved = grid.scrollTop > 2;
    if (landed && !gliding && Math.abs(grid.scrollTop - landed.top) > 2) landed = null;
    const aim = headingEl?.querySelector(".aim");
    if (!aim) return; // searching: there are no days
    const mid = (r: DOMRect) => r.top + r.height / 2;
    const days = [...grid.querySelectorAll<HTMLElement>("h2[data-day]")].map((h) => mid(h.getBoundingClientRect()));
    const now = dayAt(days, mid(aim.getBoundingClientRect()), REACH);
    if (now.day !== at.day || now.next !== at.next) at = now;
  }
  // The calendar goes to a day; it doesn't filter. The day it went to keeps its ring until you
  // scroll on, also when the list ends before that day can reach the top.
  let landed = $state<{ day: string; top: number } | null>(null);
  let gliding = 0;
  /** `key` is a day, or a month or year, which goes to the first of its days in the list. */
  async function goTo(key: string) {
    navOpen = false;
    const listed = () => (!searching && sort === "taken" ? groups.find((g) => g.key.startsWith(key)) : undefined);
    if (!listed()) {
      text = "";
      sort = "taken";
      // Not in this app, tag or such: it's among all of them.
      if (!items.some((i) => dayKey(i.taken).startsWith(key))) scope = { kind: "all" };
      const before = facets.days.filter(([d]) => (up ? d < key || d.startsWith(key) : d >= key)).reduce((n, [, c]) => n + c, 0);
      most = Math.max(most, before + 200);
      await refresh();
      await tick();
    }
    const g = listed();
    if (g) glideTo(g.key);
  }
  /** Scrolls until the day's label is where the heading names it. A long way is mostly skipped. */
  function glideTo(day: string) {
    const label = grid?.querySelector<HTMLElement>(`h2[data-day="${day}"]`);
    const aim = headingEl?.querySelector(".aim");
    if (!grid || !label || !aim) return;
    const el = grid;
    const mid = (e: Element) => ((r) => r.top + r.height / 2)(e.getBoundingClientRect());
    const end = () => (groups[0]?.key === day ? 0 : Math.min(el.scrollHeight - el.clientHeight, Math.max(0, Math.ceil(el.scrollTop + mid(label) - mid(aim)))));
    cancelAnimationFrame(gliding);
    const to = end();
    landed = { day, top: to };
    const near = el.clientHeight * 0.9;
    const from = Math.abs(to - el.scrollTop) > near ? to - Math.sign(to - el.scrollTop) * near : el.scrollTop;
    const done = () => {
      gliding = 0;
      el.scrollTop = end();
      landed = { day, top: el.scrollTop };
      follow();
    };
    if (still() || from === to) return done();
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, now - start) / 420);
      if (k === 1) return done();
      el.scrollTop = from + (to - from) * (1 - (1 - k) ** 4);
      gliding = requestAnimationFrame(step);
    };
    gliding = requestAnimationFrame(step);
  }
  /** Your own scrolling takes over from a glide. */
  function takeOver() {
    if (!gliding) return;
    cancelAnimationFrame(gliding);
    gliding = 0;
    landed = null;
    follow();
  }

  // The list changed under it: a new sort, a search, another collection, bigger cards.
  $effect(() => {
    void groups;
    void row;
    tick().then(follow);
  });
  /** The time the list is sorted and grouped by. */
  const when = (it: Item) => (sort === "modified" ? it.modified : it.taken);
  let sections = $state({ types: true, timeline: true, apps: true, tags: true });
  /** The tag popover, for these captures. */
  let tagging = $state<number[] | null>(null);
  let tagText = $state("");
  let tagInput = $state<HTMLInputElement>();
  /** A sidebar tag being renamed, and the name typed so far. */
  let renaming = $state<string | null>(null);
  let renameText = $state("");
  let importing = $state(false);
  let dropping = $state(false);
  let selected = $state<number[]>([]);
  let anchorId: number | null = null;
  let looking = $state<number | null>(null); // Quick Look
  /** Info is open beside Quick Look's picture. It stays from one capture to the next. */
  let infoBeside = $state(false);
  /** In Quick Look, Info goes beside the picture if there's room; otherwise it's a window. */
  const roomBeside = $derived(winW >= 860);
  function showInfo(id: number) {
    if (looking !== null && roomBeside) infoBeside = !infoBeside;
    else ws.info = id;
  }
  let loaded = $state(false);
  let toast = $state<string | null>(null);
  /** What the message's Undo button does, if it has one. */
  let toastUndo = $state<(() => void) | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped per capture when its thumbnail is (re)made, to refresh the <img>. */
  let thumbVersion = $state<Record<number, number>>({});
  let missingThumb = $state<Record<number, boolean>>({});
  let searchInput = $state<HTMLInputElement>();
  let grid = $state<HTMLElement>();
  // The grid's own scroll bar: a pill drawn over its 33 px right margin, since the web view's
  // can't fade or round its ends. It shows while scrolling, with the pointer at that edge, or
  // while it's held; leaving the grid fades it at once. Styled by `.pill-y` below.
  const gridScroll = pillScroll({ axis: "y", inset: 6, min: 36 });

  const searching = $derived(text.trim().length > 0);
  const lookItem = $derived(looking === null ? null : (items.find((i) => i.id === looking) ?? null));
  const selItems = $derived(items.filter((i) => selected.includes(i.id)));
  const one = $derived(selItems.length === 1 ? selItems[0] : null);
  const favLabel = $derived(selItems.length && selItems.every((i) => i.favourite) ? "Unfavorite" : "Favorite");
  const scopeTitle = $derived(
    scope.kind === "all"
      ? "All Captures"
      : scope.kind === "favourites"
        ? "Favorites"
        : scope.kind === "type"
          ? TYPES[scope.type]
          : scope.kind === "app"
            ? scope.app
            : scope.tag,
  );

  /** "2026", "December 2026", "Monday, December 21, 2026". */
  /** Day groups for browsing, keyed by the day; a single flat list while searching (ranked
      newest first). Grouping sorts too, so switching the sort regroups at once, before the new
      list arrives. */
  const shown = $derived(ordered(items, sort, up));
  const groups = $derived.by(() => {
    if (searching || !byDate) return [{ key: "results", label: "", date: "", items: shown }];
    const g = groupByDay(items, when);
    return up ? g.reverse().map((x) => ({ ...x, items: [...x.items].reverse() })) : g;
  });

  /** The day being looked at, for the calendar: the one in the heading, or the first at the top. */
  const viewing = $derived(searching || sort !== "taken" ? null : (landed?.day ?? groups[Math.max(0, at.day)]?.key ?? null));

  let seq = 0;
  /** How many captures are listed. A jump to a day further back asks for more. */
  let most = 2000;
  async function refresh() {
    const mine = ++seq;
    const query = {
      text: text.trim() || null,
      app: scope.kind === "app" ? scope.app : null,
      tag: scope.kind === "tag" ? scope.tag : null,
      kind: scope.kind === "type" ? scope.type : null,
      favourites: scope.kind === "favourites",
      limit: most,
      sort,
      up,
    };
    try {
      const [list, f, stack] = await Promise.all([
        invoke<Item[]>("library_list", { query }),
        invoke<Facets>("library_facets"),
        stackState().catch(() => null),
      ]);
      if (mine !== seq) return; // a newer search finished first
      items = ordered(list, sort, up);
      // Switched off on the Dev page, nothing tells of the tool here either.
      facets = stack === false ? { ...f, stacks: 0 } : f;
      if (stack === false && scope.kind === "type" && scope.type === "stack") scope = { kind: "all" };
      selected = selected.filter((id) => list.some((i) => i.id === id));
      if (looking !== null && !list.some((i) => i.id === looking)) looking = null;
    } catch (e) {
      console.error("library refresh failed", e);
    }
    loaded = true;
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  function refreshSoon(delay = 250) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, delay);
  }

  // Re-run the query whenever its inputs change (typing is debounced a little).
  $effect(() => {
    void text;
    void scope;
    void sort;
    void up;
    refreshSoon(searching ? 120 : 0);
  });

  // Coming back to the library: pick up anything captured meanwhile.
  $effect(() => {
    if (!hidden) refreshSoon(0);
  });

  function timeLabel(ms: number) {
    const d = new Date(ms);
    const t = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    if (!searching && byDate) return t; // the day is in the heading
    return row.wide < 200 ? dayLabel(ms) : `${dayLabel(ms)}, ${t}`; // both don't fit on a small card
  }

  function thumbSrc(it: Item) {
    return `${convertFileSrc(it.thumb)}?v=${it.thumb_rev}-${thumbVersion[it.id] ?? 0}`;
  }

  // Previews with edits are drawn by the editor. One from when they were smaller (480 × 300) is
  // made again the first time it's shown larger than that, one at a time.
  const sharpened = new Set<number>();
  let sharpening: Promise<unknown> = Promise.resolve();
  function sharpen(it: Item, img: HTMLImageElement) {
    const old = img.naturalWidth <= 480 && img.naturalHeight <= 300 && (img.naturalWidth === 480 || img.naturalHeight === 300);
    if (!it.edited || it.missing || !old || row.wide * devicePixelRatio <= 480 || sharpened.has(it.id)) return;
    sharpened.add(it.id);
    sharpening = sharpening.then(() => ws.remakeThumb?.(it.id)).catch((e) => console.error("preview not made larger", e));
  }

  // ---- Selection ----------------------------------------------------------------------------

  function clickItem(e: MouseEvent, it: Item) {
    if (!(selected.length === 1 && selected[0] === it.id)) pickedAt = performance.now();
    if (cmd(e)) {
      selected = selected.includes(it.id) ? selected.filter((x) => x !== it.id) : [...selected, it.id];
      anchorId = it.id;
    } else if (e.shiftKey && anchorId !== null) {
      const a = items.findIndex((i) => i.id === anchorId);
      const b = items.findIndex((i) => i.id === it.id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      selected = items.slice(lo, hi + 1).map((i) => i.id);
    } else {
      selected = [it.id];
      anchorId = it.id;
    }
  }

  /** In a small window the sidebar is put away, and opens over the captures until you pick. */
  let navOpen = $state(false);
  let navEl = $state<HTMLElement>();
  let navButton = $state<HTMLElement>();
  $effect(() => {
    void scope;
    navOpen = false;
  });
  $effect(() => {
    if (!navOpen) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!navEl?.contains(t) && !navButton?.contains(t)) navOpen = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || renaming) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      navOpen = false;
      navButton?.focus();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });

  function columns() {
    const first = grid?.querySelector<HTMLElement>(".item");
    if (!grid || !first) return 1;
    return Math.max(1, Math.round(grid.querySelector(".cells")!.clientWidth / (first.offsetWidth + 14)));
  }

  /** The one grid item Tab stops on (a roving tabindex): the last selected, or the first. */
  const tabStop = $derived(selected.at(-1) ?? items[0]?.id ?? null);
  const itemEl = (id: number) => grid?.querySelector<HTMLElement>(`.item[data-id="${id}"]`);

  /** Moves the selection; the keyboard focus goes along when it's in the grid (or `focus`). */
  async function moveSelection(delta: number, focus = false) {
    if (!items.length) return;
    const cur = selected.length ? items.findIndex((i) => i.id === selected[selected.length - 1]) : -1;
    const next = Math.min(items.length - 1, Math.max(0, cur < 0 ? 0 : cur + delta));
    selected = [items[next].id];
    anchorId = items[next].id;
    if (looking !== null) looking = items[next].id;
    const follow = focus || !!grid?.contains(document.activeElement);
    await tick();
    const el = itemEl(items[next].id);
    if (follow) el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }

  /** Return and Space on the focused item, as on a button: open it, or Quick Look it. The
      page's own keys (onKey) do the same for the selection; these are for the item itself. */
  function itemKey(e: KeyboardEvent, it: Item) {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter") open(it.id);
    else if (e.key === " ") looking = it.id;
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** Tabbing onto an item selects it, so Space, Return and the rest act on what has the focus.
      Only for the keyboard: a click focuses too, and ⌘-click must not lose the selection. */
  function focusItem(e: FocusEvent, it: Item) {
    if (!(e.currentTarget as HTMLElement).matches(":focus-visible") || selected.includes(it.id)) return;
    selected = [it.id];
    anchorId = it.id;
  }

  // ---- Actions ------------------------------------------------------------------------------

  function say(msg: string, undo: (() => void) | null = null) {
    toast = msg;
    toastUndo = undo;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = toastUndo = null), undo ? 8000 : 2200);
  }

  async function run(f: () => Promise<unknown>, done?: string) {
    try {
      await f();
      if (done) say(done);
      return true;
    } catch (e) {
      say(String(e));
      return false;
    }
  }

  const edit = (id: number) => run(() => invoke("library_edit", { id }));
  const isText = (id: number) => items.find((i) => i.id === id)?.slip != null;
  /** Grabbed text copies as text; anything else as its finished image. */
  const copy = (id: number) => (isText(id) ? run(() => invoke("library_copy_info", { id, what: "text" }), "Text copied") : run(() => ws.copyCapture!(id), "Copied to the clipboard"));
  /** What a double-click or Return does: text is for reading, an image for editing. */
  const open = (id: number) => (isText(id) ? void (looking = id) : edit(id));
  /** The file is the untouched capture: say so when this one has edits. */
  const ORIGINAL = "This file is the original, without your edits";
  const reveal = (id: number) => run(() => invoke("library_reveal", { id }), items.find((i) => i.id === id)?.edited ? ORIGINAL : undefined);

  // Quick Look shows the finished image. An edited capture's file still has everything that was
  // redacted, so it's never shown; the edited preview stands in while the full image is drawn.
  let look = $state<{ id: number; src: string; text?: string } | null>(null);
  const lookKey = $derived(lookItem && !hidden ? `${lookItem.id} ${lookItem.edited} ${lookItem.thumb_rev}` : null);
  $effect(() => {
    if (!lookKey) return void (look = null);
    const it = untrack(() => $state.snapshot(lookItem)!);
    if (it.slip !== null) {
      look = { id: it.id, src: "", text: it.slip }; // its start, until the rest is here
      let gone = false;
      invoke<{ text: string }>("library_info", { id: it.id }).then(
        (i) => gone || (look = { id: it.id, src: "", text: i.text }),
        (e) => say(String(e)),
      );
      return () => (gone = true);
    }
    if (it.missing || !it.edited) {
      look = { id: it.id, src: it.missing ? thumbSrc(it) : convertFileSrc(it.path) };
      return;
    }
    let url: string | null = null;
    let gone = false;
    look = it.thumb.endsWith("-edited.png") ? { id: it.id, src: untrack(() => thumbSrc(it)) } : null;
    (async () => {
      const img = await untrack(() => ws.finished!(it.id));
      if (!img || gone) return;
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")!.putImageData(img, 0, 0);
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
      if (!blob || gone) return;
      url = URL.createObjectURL(blob);
      look = { id: it.id, src: url };
    })().catch((e) => say(String(e)));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  });

  // Quick Look is modal: the focus goes into it as it opens, stays in it, and goes back to the
  // grid's selected item (which ← → may have changed meanwhile) as it closes.
  let lookEl = $state<HTMLElement>();
  $effect(() => {
    if (!lookEl) return;
    const from = document.activeElement as HTMLElement | null;
    lookEl.focus();
    return () => {
      const id = selected.at(-1);
      tick().then(() => {
        if (document.activeElement && document.activeElement !== document.body && !lookEl?.contains(document.activeElement)) return;
        (id !== undefined ? itemEl(id) : null)?.focus({ preventScroll: true }) ?? from?.focus({ preventScroll: true });
      });
    };
  });

  /** Tab and ⇧Tab go round Quick Look's buttons rather than out to the page behind. */
  function trapTab(e: KeyboardEvent) {
    if (e.key !== "Tab" || !lookEl) return;
    const all = [...lookEl.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")];
    if (!all.length) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(at + (e.shiftKey ? -1 : 1) + all.length + (at < 0 && e.shiftKey ? 1 : 0)) % all.length].focus();
  }

  async function favourite(ids: number[]) {
    const on = !ids.every((id) => items.find((i) => i.id === id)?.favourite);
    for (const id of ids) {
      const it = items.find((i) => i.id === id);
      if (it) it.favourite = on;
      await invoke("library_favourite", { id, on }).catch((e) => say(String(e)));
    }
    refreshSoon();
  }

  async function trash(ids: number[]) {
    if (!ids.length) return;
    const idx = items.findIndex((i) => i.id === ids[0]);
    let token: number | null;
    try {
      token = await invoke<number | null>("library_trash", { ids });
    } catch (e) {
      say(String(e));
      refreshSoon(0); // some may have gone
      return;
    }
    say(ids.length === 1 ? `Moved to the ${names.trash}` : `Moved ${ids.length} captures to the ${names.trash}`, token === null ? null : () => untrash(token, ids));
    const rest = items.filter((i) => !ids.includes(i.id));
    const next = rest[Math.min(idx, rest.length - 1)];
    selected = next ? [next.id] : [];
    if (looking !== null) looking = next ? next.id : null;
    refreshSoon(0);
  }

  /** Undo for a move to the Trash: the captures come back with their edits and tags. */
  async function untrash(token: number, ids: number[]) {
    await run(() => invoke("library_untrash", { token }), ids.length === 1 ? "Put back" : `Put back ${ids.length} captures`);
    await refresh();
    selected = ids.filter((id) => items.some((i) => i.id === id));
  }

  // ---- Dragging out ---------------------------------------------------------------------------

  /** Our own captures are being dragged, so dropping them back here isn't an import. */
  let draggingOut = false;

  /** Each app's own icon, by name; null when the Mac has no app of that name now. */
  const appIcons = $state<Record<string, string | null>>({});
  $effect(() => {
    for (const [app] of facets?.apps ?? []) {
      if (untrack(() => app in appIcons)) continue;
      appIcons[app] = null;
      invoke<ArrayBuffer>("app_icon", { name: app }).then(
        (png) => png?.byteLength && (appIcons[app] = pngUrl(png)),
        (e) => console.error("app icon failed", app, e),
      );
    }
  });

  let shareButton = $state<HTMLElement>();
  let sharing = false;
  /** Opens the Mac's share menu for captures, with their edits, beside the Share button. */
  const share = (ids: number[]) => handOver(ids, false);
  /** Opens the print window for them, in the order they're shown. */
  const print = (ids: number[]) => handOver(ids, true);
  async function handOver(ids: number[], toPrint: boolean) {
    if (sharing) return;
    const all = items.filter((i) => ids.includes(i.id));
    const there = all.filter((i) => !i.missing);
    if (!there.length) return say(all.length === 1 ? "The original file is missing" : "Their original files are missing");
    sharing = true;
    try {
      const files: string[] = [];
      for (const it of there) {
        if (there.length > 1) say(`Getting captures ready… ${files.length + 1} of ${there.length}`);
        files.push(await ws.dragFile!(it.id, toPrint));
      }
      const lost = all.length - there.length;
      if (lost) say(`${lost} left out: ${lost === 1 ? "its original file is" : "their original files are"} missing`);
      else if (there.length > 1) toast = null;
      await (toPrint ? printFiles(files) : shareFiles(files, shareButton));
    } catch (e) {
      say(`Couldn't ${toPrint ? "print" : "share"}: ${e}`);
    } finally {
      sharing = false;
    }
  }
  ws.sharePicked = () => share(selected);
  ws.printPicked = () => print(selected);

  /** Dragging a capture into another app; one that's selected brings the rest of the selection. */
  function onDrag(e: PointerEvent, it: Item) {
    if ((e.target as HTMLElement).closest("button")) return;
    dragOut(e, {
      lazy: true,
      prepare: async (held) => {
        draggingOut = true;
        if (!selected.includes(it.id)) {
          selected = [it.id];
          anchorId = it.id;
        }
        const all = $state.snapshot(selItems);
        const ids = all.filter((i) => !i.missing).map((i) => i.id);
        if (!ids.length) throw all.length === 1 ? "the original file is missing" : "their original files are missing";
        const files: string[] = [];
        let next = 0;
        let done = 0;
        // A few at a time: full-size images take a lot of memory.
        const work = async () => {
          while (next < ids.length && held()) {
            const n = next++;
            files[n] = await ws.dragFile!(ids[n]);
            done++;
            if (ids.length > 1 && held()) say(`Getting captures ready… ${done} of ${ids.length}`);
          }
        };
        await Promise.all([work(), work(), work()]);
        if (!held()) {
          if (ids.length > 1) say("Let go too soon. Keep holding until the pictures appear.");
          return null;
        }
        const lost = all.length - ids.length;
        if (lost) say(`${lost} left out: ${lost === 1 ? "its original file is" : "their original files are"} missing`);
        return files;
      },
      ended: () => (draggingOut = false),
      failed: (p) => say(`Couldn't drag out: ${p}`),
    });
  }

  // ---- Tags (PRD LB-4) ----------------------------------------------------------------------

  function openTags(ids: number[]) {
    if (!ids.length) return;
    tagging = [...ids];
    tagText = "";
    tick().then(() => tagInput?.focus());
  }

  /** How many of the captures being tagged have this tag. */
  function tagCount(tag: string) {
    const t = tag.toLowerCase();
    return (tagging ?? []).filter((id) => items.find((i) => i.id === id)?.tags.some((x) => x.toLowerCase() === t)).length;
  }

  /** Whether all, some or none of the captures being tagged have this tag. */
  function tagState(tag: string): "all" | "some" | "none" {
    const n = tagCount(tag);
    return n && n === tagging?.length ? "all" : n ? "some" : "none";
  }

  async function setTags(ids: number[], add: string[], remove: string[]) {
    // Show the change at once; the refresh brings the stored spelling.
    for (const id of ids) {
      const it = items.find((i) => i.id === id);
      if (!it) continue;
      const rm = remove.map((t) => t.toLowerCase());
      it.tags = it.tags.filter((t) => !rm.includes(t.toLowerCase()));
      for (const t of add) if (!it.tags.some((x) => x.toLowerCase() === t.toLowerCase())) it.tags.push(t);
    }
    await run(() => invoke("library_set_tags", { ids, add, remove }));
    refreshSoon(0);
  }

  /** Clicking a tag in the popover: add it to all of them, or take it off if all have it. */
  function toggleTag(tag: string) {
    if (!tagging) return;
    const all = tagCount(tag) === tagging.length;
    setTags(tagging, all ? [] : [tag], all ? [tag] : []);
  }

  function addTyped() {
    const t = tagText.trim().replace(/\s+/g, " ");
    if (!t || !tagging) return;
    setTags(tagging, [t], []);
    tagText = "";
  }

  /** Tags to offer in the popover: what's typed narrows them down. */
  const tagChoices = $derived.by(() => {
    const q = tagText.trim().toLowerCase();
    const names = facets.tags.map(([t]) => t);
    // Tags on these captures that the facets don't know yet (just added).
    for (const id of tagging ?? []) for (const t of items.find((i) => i.id === id)?.tags ?? []) if (!names.some((n) => n.toLowerCase() === t.toLowerCase())) names.push(t);
    return names.filter((t) => !q || t.toLowerCase().includes(q));
  });
  const typedIsNew = $derived(!!tagText.trim() && !tagChoices.some((t) => t.toLowerCase() === tagText.trim().toLowerCase()));
  /** The popover's rows: matching tags, then "Add …" for a new one. */
  const tagRows = $derived<{ tag: string; add: boolean }[]>([
    ...tagChoices.map((tag) => ({ tag, add: false })),
    ...(typedIsNew ? [{ tag: tagText.trim(), add: true }] : []),
  ]);
  /** The highlighted row (Return picks it): the first match while typing. */
  let tagActive = $state(-1);
  $effect(() => {
    void tagText;
    tagActive = tagText.trim() ? 0 : -1;
  });

  function pickRow(r: { tag: string; add: boolean }) {
    if (r.add) addTyped();
    else {
      toggleTag(r.tag);
      tagText = "";
    }
  }

  function startRename(tag: string) {
    renaming = tag;
    renameText = tag;
  }

  async function finishRename(save: boolean) {
    const from = renaming;
    renaming = null;
    const to = renameText.trim();
    if (!save || !from || !to || to === from) return;
    await run(() => invoke("library_rename_tag", { from, to }), `Renamed “${from}” to “${to}”`);
    if (scope.kind === "tag" && scope.tag.toLowerCase() === from.toLowerCase()) scope = { kind: "tag", tag: to };
    refreshSoon(0);
  }

  async function removeTag(tag: string) {
    await run(() => invoke("library_rename_tag", { from: tag, to: "" }), `Removed the tag “${tag}”`);
    if (scope.kind === "tag" && scope.tag.toLowerCase() === tag.toLowerCase()) scope = { kind: "all" };
    refreshSoon(0);
  }

  async function tagMenu(e: MouseEvent, tag: string) {
    e.preventDefault();
    const menu = await Menu.new({
      items: [
        { id: "rename", text: "Rename Tag…", action: () => startRename(tag) },
        { id: "remove", text: "Remove Tag from All Captures", action: () => removeTag(tag) },
      ],
    });
    await menu.popup();
  }

  /** Focuses and selects the rename field as it appears. */
  function selectAll(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  // ---- Import (PRD LB-7) ---------------------------------------------------------------------

  function importDone(r: Imported) {
    const parts = [];
    if (r.added) parts.push(`Imported ${r.added} ${r.added === 1 ? "image" : "images"}`);
    if (r.duplicates) parts.push(`${r.duplicates} already in your Library`);
    if (r.skipped) parts.push(`${r.skipped} not ${r.skipped === 1 ? "an image" : "images"} GrabThat can read`);
    say(parts.join(" · ") || "Nothing to import");
    if (r.added) {
      scope = { kind: "all" };
      text = "";
    }
    refreshSoon(0);
  }

  async function importImages(paths?: string[]) {
    if (importing) return;
    importing = true;
    try {
      const r = paths
        ? await invoke<Imported>("library_import", { paths })
        : await invoke<Imported | null>("library_import_pick");
      if (r) importDone(r);
    } catch (e) {
      say(String(e));
    } finally {
      importing = false;
    }
  }

  ws.importImages = () => importImages();
  ws.revealPicked = () => {
    const id = selected.at(-1);
    if (id !== undefined) reveal(id);
  };
  $effect(() => {
    ws.hasChosen = selected.length > 0;
  });

  /** ⌘V: adds the clipboard's image, or image files copied in Finder, as new captures. */
  async function pasteImage() {
    if (importing) return;
    importing = true;
    try {
      importDone(await invoke<Imported>("library_paste"));
    } catch (e) {
      say(String(e));
    } finally {
      importing = false;
    }
  }

  /** Right-click: a native menu for the capture (and the rest of the selection). */
  async function contextMenu(e: MouseEvent, it: Item) {
    e.preventDefault();
    if (!selected.includes(it.id)) {
      selected = [it.id];
      anchorId = it.id;
    }
    const ids = [...selected];
    const single = ids.length === 1;
    const allFav = ids.every((id) => items.find((i) => i.id === id)?.favourite);
    const sep = () => PredefinedMenuItem.new({ item: "Separator" });
    const menu = await Menu.new({
      items: [
        ...(it.slip === null ? [{ id: "edit", text: "Open in Editor", enabled: single, action: () => edit(it.id) }] : []),
        { id: "look", text: names.look, enabled: single, action: () => (looking = it.id) },
        { id: "info", text: "Get Info", enabled: single, action: () => (ws.info = it.id) },
        { id: "rename", text: "Rename", enabled: single, action: () => startName(it.id) },
        await sep(),
        { id: "copy", text: it.slip === null ? "Copy Image" : "Copy Text", enabled: single, action: () => copy(it.id) },
        ...(can.share ? [{ id: "share", text: "Share…", action: () => share(ids) }] : []),
        ...(can.print ? [{ id: "print", text: "Print…", action: () => print(ids) }] : []),
        { id: "reveal", text: names.reveal, action: () => reveal(it.id) },
        {
          id: "path",
          text: "Copy File Path",
          enabled: single,
          action: () => invoke("library_copy_path", { id: it.id }).then(() => say(it.edited ? `File path copied. ${ORIGINAL}` : "File path copied"), (e) => say(String(e))),
        },
        await sep(),
        { id: "fav", text: allFav ? "Remove from Favorites" : "Add to Favorites", action: () => favourite(ids) },
        { id: "tags", text: "Tags…", action: () => openTags(ids) },
        await sep(),
        { id: "trash", text: single ? `Move to ${names.trash}` : `Move ${ids.length} Captures to ${names.trash}`, action: () => trash(ids) },
      ],
    });
    await menu.popup();
  }

  function onKey(e: KeyboardEvent) {
    if (hidden) return;
    if (tagging) {
      if (e.key === "Escape") {
        e.preventDefault();
        tagging = null;
      }
      return;
    }
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    if (cmd(e) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      searchInput?.focus();
      searchInput?.select();
      return;
    }
    if (cmd(e) && e.key.toLowerCase() === "o") {
      e.preventDefault();
      ws.openFile?.(say);
      return;
    }
    if (typing) {
      if (e.key === "Escape" && e.target === searchInput) {
        if (text) text = "";
        else searchInput?.blur();
      } else if (e.key === "ArrowDown" && e.target === searchInput && items.length) {
        e.preventDefault();
        searchInput?.blur();
        moveSelection(0, true);
      }
      return;
    }
    // Space and Return on a focused button (or link, or text box) are that control's: without
    // this, Return on Settings opened the editor too, and Space opened Quick Look instead.
    const control = e.target instanceof Element && e.target.closest("button, a[href], textarea, [contenteditable='true'], [contenteditable='']");
    if (control && (e.key === " " || e.key === "Enter")) return;
    const one = selected.length ? selected[selected.length - 1] : null;
    if (cmd(e) && "+=-".includes(e.key)) {
      e.preventDefault();
      setSize(size.at + (e.key === "-" ? -1 : 1));
    } else if (e.key === "F2" && selected.length === 1 && one !== null) {
      e.preventDefault();
      startName(one);
    } else if (e.key === " ") {
      e.preventDefault();
      looking = looking !== null ? null : one;
    } else if (e.key === "Escape") {
      if (looking !== null) looking = null;
      else selected = [];
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === "ArrowDown" && looking === null) {
      e.preventDefault();
      moveSelection(columns());
    } else if (e.key === "ArrowUp" && looking === null) {
      e.preventDefault();
      moveSelection(-columns());
    } else if (e.key === "Enter" && one !== null) {
      open(one);
    } else if (cmd(e) && !e.shiftKey && e.key.toLowerCase() === "i" && one !== null) {
      e.preventDefault();
      showInfo(one);
    } else if (e.key.toLowerCase() === "t" && !cmd(e) && selected.length) {
      e.preventDefault();
      openTags(selected);
    } else if ((e.key === "Delete" && os !== "mac") || ((e.key === "Backspace" || e.key === "Delete") && cmd(e))) {
      e.preventDefault();
      trash(selected);
    } else if (cmd(e) && !e.shiftKey && e.key.toLowerCase() === "z" && toastUndo) {
      e.preventDefault();
      toastUndo();
    } else if (cmd(e) && e.key.toLowerCase() === "c" && looking !== null && getSelection()?.toString()) {
      return; // some words of a text, picked in Quick Look: the web view copies those
    } else if (cmd(e) && e.key.toLowerCase() === "c" && one !== null) {
      e.preventDefault();
      copy(one);
    } else if (cmd(e) && e.key.toLowerCase() === "v") {
      e.preventDefault();
      pasteImage();
    } else if (cmd(e) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      selected = items.map((i) => i.id);
    }
  }

  onMount(() => {
    const unChanged = onEvent<number | null>("library:changed", (id) => {
      if (id) {
        thumbVersion[id] = (thumbVersion[id] ?? 0) + 1;
        missingThumb[id] = false;
      }
      refreshSoon(400);
    });
    watchShortcuts();
    const unCapture = onEvent("capture:done", () => refreshSoon(100));
    const unStyles = onEvent("styles:changed", () => refreshSoon(0));
    window.addEventListener("keydown", onKey);
    const onFocus = () => refreshSoon(0);
    window.addEventListener("focus", onFocus);
    // Images or folders dropped on the library are imported.
    let own = false;
    const unDrop = getCurrentWebview().onDragDropEvent((e) => {
      if (hidden) return;
      const t = e.payload.type;
      if (t === "enter") own = draggingOut;
      if (own) return;
      if (t === "enter" || t === "over") dropping = true;
      else if (t === "leave") dropping = false;
      else if (t === "drop") {
        dropping = false;
        if (e.payload.paths.length) importImages(e.payload.paths);
      }
    });
    return () => {
      unDrop.then((f) => f());
      unChanged();
      unCapture();
      unStyles();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFocus);
    };
  });
</script>

{#snippet dayName(d: { label: string; date: string })}{d.label}{#if d.date}<span class="date">, {d.date}</span>{/if}{/snippet}

{#snippet caret(open: boolean)}
  <svg class={["caret", { open }]} width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l9 7-9 7z" /></svg>
{/snippet}

{#snippet nameField(it: Item)}
  <input
    class="naming"
    bind:value={nameText}
    placeholder={it.title || it.app}
    spellcheck="false"
    autocomplete="off"
    aria-label="Name"
    {@attach selectAll}
    onclick={(e) => e.stopPropagation()}
    ondblclick={(e) => e.stopPropagation()}
    onpointerdown={(e) => e.stopPropagation()}
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === "Enter") endName(true);
      else if (e.key === "Escape") endName(false);
    }}
    onblur={() => endName(true)}
  />
{/snippet}

<!-- At the end of a tile's line: what the list is sorted by, or the time. -->
{#snippet aside(it: Item)}{#if sort === "pixels"}{it.slip === null ? `${it.width} × ${it.height}` : "Text"}{:else if sort === "bytes"}{fileSize(it.bytes)}{:else}{timeLabel(when(it))}{/if}{/snippet}

<!-- Text with the words that matched a search marked. -->
{#snippet marked(text: string)}
  {#each snippetParts(text) as p, i (i)}{#if p.hit}<mark>{p.t}</mark>{:else}{p.t}{/if}{/each}
{/snippet}

{#snippet icon(name: string)}
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if name === "all"}<rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    {:else if name === "image"}<rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="9.7" r="1.6" /><path d="M4 17l5-4.5 3.5 3 3-2.5 5 4" />
    {:else if name === "text"}<path d="M5 7V5h14v2M12 5v14M9 19h6" />
    {:else if name === "stack"}<path d="M4 4.5v6M4 7.5h15M16 4.5l3 3-3 3M20 13.5v6M20 16.5H9M12 13.5l-3 3 3 3" />
    {:else if name === "star"}<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
    {:else if name === "app"}<rect x="4" y="4" width="16" height="16" rx="4" />
    {:else if name === "look"}<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" />
    {:else if name === "finder"}<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    {:else if name === "copy"}<rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    {:else if name === "share"}<path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" />
    {:else if name === "edit"}<path d="M4 20l4-1 11-11-3-3L5 16z" />
    {:else if name === "trash"}<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    {:else if name === "search"}<circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" />
    {:else if name === "close"}<path d="M6 6l12 12M18 6L6 18" />
    {:else if name === "left"}<path d="M15 5l-7 7 7 7" />
    {:else if name === "right"}<path d="M9 5l7 7-7 7" />
    {:else if name === "tag"}<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3-8.7 8.7z" /><circle cx="8.2" cy="8.2" r="1.4" />
    {:else if name === "info"}<circle cx="12" cy="12" r="8.5" /><path d="M12 11.2v5M12 7.9v.1" />
    {:else if name === "import"}<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15" />
    {/if}
  </svg>
{/snippet}

<svelte:window bind:innerWidth={winW} />

<!-- What can be done with the captures selected: under them, and in Quick Look. -->
{#snippet tools(inLook: boolean)}
  {#if one && one.slip !== null}
    <button class="primary" onclick={() => copy(one.id)} title={keys("⌘C")}>{@render icon("copy")}<span class="lbl">Copy Text</span></button>
  {:else if one}
    <button class="primary" onclick={() => edit(one.id)} title={keys("Return")}>{@render icon("edit")}<span class="lbl">Open in Editor</span></button>
  {:else}
    <span class="count">{selItems.length} selected</span>
  {/if}
  {#if one}
    {#if !inLook}<button onclick={() => (looking = one.id)} title={`${names.look}  Space`} aria-label={names.look}>{@render icon("look")}<span class="lbl">{names.look}</span></button>{/if}
    <button class={{ on: inLook && infoBeside && roomBeside }} onclick={() => showInfo(one.id)} title={keys("Info  ⌘I")} aria-label="Info" aria-pressed={inLook && roomBeside ? infoBeside : undefined}>{@render icon("info")}<span class="lbl">Info</span></button>
    <button onclick={() => reveal(one.id)} title={names.reveal} aria-label={names.reveal}>{@render icon("finder")}<span class="lbl">{names.reveal}</span></button>
    {#if one.slip === null}
      <button onclick={() => copy(one.id)} title={keys("Copy  ⌘C")} aria-label="Copy">{@render icon("copy")}<span class="lbl">Copy</span></button>
    {/if}
  {/if}
  {#if can.share}
    <button bind:this={shareButton} onclick={() => share(selected)} title="Share" aria-label="Share">{@render icon("share")}<span class="lbl">Share</span></button>
  {/if}
  <button class={{ fav: favLabel === "Unfavorite" }} onclick={() => favourite(selected)} title={favLabel} aria-label={favLabel}>
    {@render icon("star")}<span class="lbl">{favLabel}</span>
  </button>
  <button class={{ on: tagging !== null }} onclick={() => (tagging ? (tagging = null) : openTags(selected))} title="Tags  T" aria-label="Tags">
    {@render icon("tag")}<span class="lbl">Tags</span>
  </button>
  <button class="danger" onclick={() => trash(selected)} title={keys(`Move to the ${names.trash}  ⌘⌫`)} aria-label="Move to {names.trash}">{@render icon("trash")}<span class="lbl">Move to {names.trash}</span></button>
{/snippet}

<div class={["library", { hidden }]} aria-hidden={hidden}>
  <TitleStrip sub={scopeTitle} />
  <header data-tauri-drag-region class={os}>
    <BarStart here="library" bare={ws.iconsOnly} />
    <label class="search">
      {@render icon("search")}
      <input
        bind:this={searchInput}
        bind:value={text}
        placeholder="Search text, titles, websites and apps"
        spellcheck="false"
        autocomplete="off"
        aria-label="Search the library"
      />
      {#if text}
        <button class="clear" aria-label="Clear the search" onclick={() => (text = "")}>{@render icon("close")}</button>
      {/if}
    </label>
    <div class="end" data-tauri-drag-region>
      {#if importing || facets.pending > 0}
        <span class="status" title={importing ? undefined : `Text is read on this ${names.computer}, in the background`}>
          <span class="spin" aria-hidden="true"></span>
          {#if importing}Importing…{:else}Reading text in {facets.pending} {facets.pending === 1 ? "capture" : "captures"}{/if}
        </span>
      {/if}
    </div>
  </header>

  <div class="body">
    <nav aria-label="Collections" class={{ shown: navOpen }} bind:this={navEl}>
      <button class={["nav", { on: scope.kind === "all" }]} onclick={() => (scope = { kind: "all" })}>
        {@render icon("all")}<span>All Captures</span><em>{facets.total}</em>
      </button>
      <button class={["nav", { on: scope.kind === "favourites" }]} onclick={() => (scope = { kind: "favourites" })}>
        {@render icon("star")}<span>Favorites</span><em>{facets.favourites}</em>
      </button>
      {#if facets.total}
        <button class="section" aria-expanded={sections.types} onclick={() => (sections.types = !sections.types)}>
          {@render caret(sections.types)}Types
        </button>
        {#if sections.types}
          <!-- Tolerance stacks are a surprise in the editor: nothing tells of them before the first. -->
          {#each [["image", facets.total - facets.texts], ["text", facets.texts], ["stack", facets.stacks]] as const as [type, n] (type)}
            {#if type !== "stack" || n || (scope.kind === "type" && scope.type === type)}
            <button class={["nav", { on: scope.kind === "type" && scope.type === type }]} onclick={() => (scope = { kind: "type", type })}>
              {@render icon(type)}<span>{TYPES[type]}</span><em>{n}</em>
            </button>
            {/if}
          {/each}
        {/if}
      {/if}
      {#if facets.days.length}
        <button class="section" aria-expanded={sections.timeline} onclick={() => (sections.timeline = !sections.timeline)}>
          {@render caret(sections.timeline)}Timeline
        </button>
        {#if sections.timeline}
          <DayCalendar days={facets.days} {viewing} go={goTo} />
        {/if}
      {/if}
      {#if facets.apps.length}
        <button class="section" aria-expanded={sections.apps} onclick={() => (sections.apps = !sections.apps)}>
          {@render caret(sections.apps)}Apps
        </button>
        {#if sections.apps}
          {#each facets.apps as [app, n] (app)}
            <button
              class={["nav", { on: scope.kind === "app" && scope.app === app }]}
              onclick={() => (scope = { kind: "app", app })}
            >
              {#if appIcons[app]}<img class="app-icon" src={appIcons[app]} alt="" draggable="false" />{:else}{@render icon("app")}{/if}<span>{app}</span><em>{n}</em>
            </button>
          {/each}
        {/if}
      {/if}
      {#if facets.tags.length}
        <button class="section" aria-expanded={sections.tags} onclick={() => (sections.tags = !sections.tags)}>
          {@render caret(sections.tags)}Tags
        </button>
        {#if sections.tags}
          {#each facets.tags as [tag, n] (tag)}
            {#if renaming === tag}
              <input
                class="rename"
                bind:value={renameText}
                {@attach selectAll}
                aria-label="New name for the tag {tag}"
                onkeydown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") finishRename(true);
                  else if (e.key === "Escape") finishRename(false);
                }}
                onblur={() => finishRename(true)}
              />
            {:else}
              <button
                class={["nav", { on: scope.kind === "tag" && scope.tag.toLowerCase() === tag.toLowerCase() }]}
                onclick={() => (scope = { kind: "tag", tag })}
                ondblclick={() => startRename(tag)}
                oncontextmenu={(e) => tagMenu(e, tag)}
                title="Double-click to rename"
              >
                {@render icon("tag")}<span>{tag}</span><em>{n}</em>
              </button>
            {/if}
          {/each}
        {/if}
      {/if}
    </nav>

    <main bind:this={grid} onscroll={follow} onwheel={takeOver} onpointerdown={takeOver} {@attach gridScroll} {@attach watchWidth} style:--card="{cardW}px" onclick={(e) => { if (e.target === e.currentTarget) selected = []; }} role="presentation">
      <div class={["heading", { moved }]} bind:this={headingEl}>
        <button class="round aside" bind:this={navButton} aria-label="Collections" title="Collections" aria-expanded={navOpen} onclick={() => (navOpen = !navOpen)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18v14H3zM9 5v14" /></svg>
        </button>
        {#if searching}
          <h1>{items.length} {items.length === 1 ? "result" : "results"} for “{text.trim()}”</h1>
          <span class="sub">in {scopeTitle}</span>
        {:else}
          <!-- Where a title sits, for `follow` to measure from; the titles move. -->
          <div class="places">
            <span class="aim" aria-hidden="true">&nbsp;</span>
            {#each titles as t, i (t.key)}
              <div class="place" aria-hidden={i > 0} style:transform="translateY({(i - at.next) * REACH}px)" style:opacity={i ? 0.6 + 0.4 * at.next : 1 - at.next}>
                <h1 style:transform="scale({i ? SMALL + (1 - SMALL) * at.next : 1})">{@render dayName(t)}</h1>
                <span class="sub" style:opacity={i ? Math.max(0, at.next * 2 - 1) : 1}>{t.n} {t.n === 1 ? "capture" : "captures"}</span>
              </div>
            {/each}
          </div>
        {/if}
        <span class="grow"></span>
        {#if !tight}<SizeSlider {...size} /><span class="rule"></span>{/if}
        <SortToggle bind:value={sort} bind:up key="grabthat.librarySort" size={tight ? size : undefined} />
      </div>

      {#if loaded && !items.length}
        <div class="empty">
          {#if searching}
            <p>No captures {scope.kind === "all" ? "" : `in ${scopeTitle} `}contain “{text.trim()}”.</p>
            {#if facets.pending > 0}<p class="sub">Text is still being read in {facets.pending} {facets.pending === 1 ? "capture" : "captures"}.</p>{/if}
            {#if scope.kind !== "all"}
              <button class="pill" onclick={() => (scope = { kind: "all" })}>Search all captures</button>
            {/if}
          {:else if scope.kind === "favourites"}
            <p>Star a capture to keep it here.</p>
          {:else if scope.kind === "type" && facets.total}
            <p>{scope.type === "text" ? "Text you copy with Grab Text is kept here." : scope.type === "stack" ? "No tolerance stacks now." : "No images yet."}</p>
          {:else if scope.kind === "tag"}
            <p>No captures are tagged “{scope.tag}”.</p>
          {:else}
            <div class="spot"><Glyph size={64} /></div>
            <p class="title">No captures yet</p>
            <p>Your captures are saved here. Search for any text in them to find one again.</p>
            <p class="sub">
              {#if shortcutText("region")}Press <kbd>{shortcutText("region")}</kbd> to grab something, or drop{:else}Drop{/if} or paste images here to import them.
            </p>
          {/if}
        </div>
      {/if}

      {#each groups as g, gi (g.key)}
        <section>
          {#if g.label}<h2 data-day={g.key} class={{ risen: gi <= at.day || (gi === at.day + 1 && at.next > 0) }}>{@render dayName(g)}</h2>{/if}
          <div class={["cells", { first: !g.label, small: row.wide < 170 }]}>
            {#each g.items as it (it.id)}
              <div
                class={["item", { on: selected.includes(it.id) }]}
                data-id={it.id}
                role="button"
                tabindex={it.id === tabStop ? 0 : -1}
                aria-pressed={selected.includes(it.id)}
                onfocus={(e) => focusItem(e, it)}
                onclick={(e) => clickItem(e, it)}
                onkeydown={(e) => itemKey(e, it)}
                onpointerdown={(e) => onDrag(e, it)}
                ondblclick={() => { clearTimeout(slow); open(it.id); }}
                oncontextmenu={(e) => contextMenu(e, it)}
              >
                <div class="shot">
                  {#if it.slip !== null}
                    <div class="slip"><Slip text={it.slip} dense /></div>
                  {:else if !missingThumb[it.id]}
                    <img
                      src={thumbSrc(it)}
                      alt=""
                      loading="lazy"
                      draggable="false"
                      onerror={() => (missingThumb[it.id] = true)}
                      onload={(e) => sharpen(it, e.currentTarget as HTMLImageElement)}
                    />
                  {:else}
                    <span class="wait" aria-hidden="true"></span>
                  {/if}
                  <button
                    class={["star", { fav: it.favourite }]}
                    aria-label={it.favourite ? "Remove from favorites" : "Add to favorites"}
                    onclick={(e) => { e.stopPropagation(); favourite([it.id]); }}
                  >{@render icon("star")}</button>
                  <button class="tile-x" aria-label="Move to the {names.trash}" title="Move to the {names.trash}" onclick={(e) => { e.stopPropagation(); trash([it.id]); }}>
                    {@render icon("trash")}
                  </button>
                </div>
                <div class="cap">
                  {#if naming === it.id}{@render nameField(it)}{:else}
                    <span class="name" role="presentation" onclick={(e) => nameClick(e, it)} title={it.given && it.title ? `${it.given}\n${it.title}` : nameOf(it)}>{@render marked((it.given ? it.given_hit : it.title_hit) ?? nameOf(it))}</span>
                  {/if}
                </div>
                <div class="cap under">
                  {#if appIcons[it.app]}<img class="app-icon" src={appIcons[it.app]} alt="" draggable="false" />{/if}
                  <span class="from">{it.app}{#if it.site}{it.app ? " · " : ""}{@render marked(it.site_hit ?? it.site)}{/if}</span>
                  <span class="when" title={sort === "modified" && it.modified !== it.taken ? "Edited" : byDate ? "Captured" : undefined}>{@render aside(it)}</span>
                </div>
                {#if it.snippet && it.snippet.includes("\u0001")}
                  <p class="snippet">{@render marked(it.snippet)}</p>
                {:else if it.missing}
                  <span class="meta lost" title="Not found: {it.path}. Put the file back to open it again; your edits and tags are kept.">Original file missing</span>
                {/if}
                {#if it.tags.length}
                  <div class="chips">
                    {#each it.tags as t (t)}
                      <button
                        class="chip"
                        onclick={(e) => { e.stopPropagation(); scope = { kind: "tag", tag: t }; }}
                        title="Show captures tagged “{t}”"
                      >{t}</button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        </section>
      {/each}
    </main>
  </div>

  {#if selItems.length && !lookItem}
    <div class="bar" role="toolbar" aria-label="Selection">{@render tools(false)}</div>
  {/if}

  {#if tagging}
    <div class="scrim" role="presentation" onclick={() => (tagging = null)}></div>
    <div class={["tagpop", { mid: lookItem, aside: lookItem && infoBeside && roomBeside }]} role="dialog" aria-label="Tags">
      <div class="tp-head">
        Tags for {tagging.length === 1 ? "this capture" : `${tagging.length} captures`}
      </div>
      <input
        bind:this={tagInput}
        bind:value={tagText}
        placeholder={facets.tags.length ? "Find or add a tag" : "Add a tag, e.g. Invoices"}
        spellcheck="false"
        autocomplete="off"
        aria-label="Tag name"
        onkeydown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = tagRows.length;
            if (n) tagActive = e.key === "ArrowDown" ? (tagActive + 1) % n : tagActive <= 0 ? n - 1 : tagActive - 1;
          } else if (e.key === "Enter") {
            e.preventDefault();
            const r = tagRows[tagActive];
            if (r) pickRow(r);
          }
        }}
      />
      <div class="tp-list">
        {#each tagRows as r, i (r.add ? "+" + r.tag : r.tag)}
          {#if r.add}
            <button class={["tp-row new", { act: i === tagActive }]} onclick={() => pickRow(r)}>
              <span class="tp-box">+</span><span>Add “{r.tag}”</span>
            </button>
          {:else}
            <button class={["tp-row", { act: i === tagActive }]} onclick={() => pickRow(r)} aria-pressed={tagState(r.tag) === "all"}>
              <span class={["tp-box", tagState(r.tag)]}>{tagState(r.tag) === "all" ? "✓" : tagState(r.tag) === "some" ? "–" : ""}</span>
              <span>{r.tag}</span>
            </button>
          {/if}
        {/each}
        {#if !tagRows.length}
          <p class="tp-empty">{keys("Type a name and press Return to add a tag.")}</p>
        {/if}
      </div>
    </div>
  {/if}

  {#if dropping}
    <div class="drop" aria-hidden="true">
      <div>{@render icon("import")}<b>Drop to import</b><span>PNG, JPEG, WebP, HEIC, TIFF, GIF or a folder of them. Copies go into Pictures › GrabThat.</span></div>
    </div>
  {/if}

  {#if lookItem}
    <div class="look" role="dialog" aria-label={names.look} aria-modal="true" tabindex="-1" bind:this={lookEl} onkeydown={trapTab}>
      <div class="look-top">
        <button class="round" aria-label="Close" onclick={() => (looking = null)}>{@render icon("close")}</button>
        <div class="look-title">
          <b title={lookItem.title || undefined}>{nameOf(lookItem)}</b>
          <span>{(lookItem.given || lookItem.title) && lookItem.app ? `${lookItem.app} · ` : ""}{lookItem.site ? `${lookItem.site} · ` : ""}{dayLabel(lookItem.taken)}, {new Date(lookItem.taken).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{lookItem.slip === null ? ` · ${lookItem.width} × ${lookItem.height} px` : ""}</span>
        </div>
      </div>
      <div class="look-body">
        <div class="look-stage">
          <button class="round nav-l" aria-label="Previous" onclick={() => moveSelection(-1)}>{@render icon("left")}</button>
          {#if look?.id === lookItem.id && look.text !== undefined}
            <div class="reading">
              <div class="page">{look.text}</div>
            </div>
          {:else if look?.id === lookItem.id}<img src={look.src} alt="Capture by {lookItem.app || 'GrabThat'}" draggable="false" onpointerdown={(e) => onDrag(e, lookItem)} />{/if}
          <button class="round nav-r" aria-label="Next" onclick={() => moveSelection(1)}>{@render icon("right")}</button>
          <div class="bar" role="toolbar" aria-label="Tools">{@render tools(true)}</div>
        </div>
        {#if infoBeside && roomBeside}<CaptureInfo id={lookItem.id} beside close={() => (infoBeside = false)} />{/if}
      </div>
    </div>
  {/if}

  {#if toast}<div class="toast" role="status">{toast}{#if toastUndo}<button onclick={toastUndo} title={keys("Undo  ⌘Z")}>Undo</button>{/if}</div>{/if}
</div>

<style>
  :global(html[data-view="library"]),
  :global(html[data-view="library"] body) {
    margin: 0;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
  }
  .meta.lost {
    color: light-dark(#b25000, #ff9f0a);
  }
  .library {
    --nav: 221px; /* the sidebar's room */
    position: fixed;
    inset: 0;
    z-index: 5;
    background: var(--backdrop);
    display: flex;
    flex-direction: column;
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
    user-select: none;
    -webkit-user-select: none;
  }
  button,
  input {
    font: inherit;
    color: inherit;
  }
  button {
    border: 0;
    background: none;
    cursor: default;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  kbd {
    font: 500 11px/1 -apple-system, system-ui, sans-serif;
    padding: 3px 5px;
    border-radius: 5px;
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    color: var(--text-4);
  }

  .library.hidden {
    visibility: hidden;
    pointer-events: none;
  }
  /* ---- Top bar ---- */
  header {
    position: relative;
    z-index: 3; /* above the sidebar, so the Capture menu opens in front of it */
    height: 56px; /* the editor's, so nothing moves between them */
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 20px; /* the Mac's usual 20 px window margin */
    box-shadow: 0 4px 14px light-dark(rgba(0, 0, 0, 0.06), rgba(0, 0, 0, 0.3));
  }
  /* The editor's frosted glass (app.html's shared layers), on a layer behind the bar's
     contents: a blur on the bar itself would stop the Capture menu's own blur from seeing
     anything outside the bar. */
  header::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--glass);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    pointer-events: none;
  }
  .end {
    flex: 1 1 0;
    align-self: stretch;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    min-width: max-content;
  }
  .search {
    flex: 0 1 460px;
    height: 32px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 0 11px;
    border-radius: 10px;
    background: light-dark(#fff, rgba(0, 0, 0, 0.32));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.18));
    color: var(--text-5);
  }
  .search:focus-within {
    border-color: var(--azure);
    box-shadow: 0 0 0 3px rgba(30, 140, 255, 0.25);
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: none;
    color: light-dark(#1d1d1f, #f2f2f7);
  }
  .search input::placeholder {
    color: var(--text-5);
  }
  .clear {
    width: 22px;
    height: 22px;
    justify-content: center;
    border-radius: 11px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
  }
  .spacer {
    flex: 1;
    align-self: stretch;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--text-4);
    font-size: 12px;
    white-space: nowrap;
  }
  .spin {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 2px solid light-dark(rgba(0, 0, 0, 0.126), rgba(255, 255, 255, 0.18));
    border-top-color: var(--azure);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .pill {
    height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
    font-weight: 500;
  }
  .pill:hover {
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  .pill.primary {
    background: var(--soft);
    border-color: transparent;
    color: var(--text);
  }
  /* ---- Sidebar ---- */
  .body {
    position: relative; /* for the scroll bar */
    flex: 1;
    min-height: 0;
    display: flex;
  }
  /* Transparency off (Settings): solid. */
  :global(html[data-solid]) header::before,
  :global(html[data-solid]) nav {
    background: var(--glass-solid);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  :global(html[data-solid]) .bar {
    background: light-dark(rgb(250, 250, 252), rgb(44, 44, 47));
  }
  nav {
    width: 200px;
    flex-shrink: 0;
    padding: 12px 10px;
    margin: 16px 0 20px 20px; /* a floating panel like the editor's, at the window's 20 px margin */
    border-radius: 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--glass);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    box-shadow: var(--glass-rim), var(--glass-shadow);
    overflow-y: auto;
    overflow-x: hidden;
  }
  .aside {
    display: none;
  }
  @media (max-width: 760px) {
    .library {
      --nav: 0px;
    }
    .bar {
      width: max-content;
    }
    nav {
      position: absolute;
      z-index: 2;
      top: 0;
      bottom: 0;
      left: 0;
      background: var(--bg-panel);
      visibility: hidden;
    }
    nav.shown {
      visibility: visible;
    }
    .aside {
      display: inline-flex;
      flex: none;
    }
  }
  .section {
    margin: 14px 0 4px;
    padding: 2px 8px;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-5);
  }
  .caret {
    flex-shrink: 0;
    transition: transform 0.12s;
    color: var(--text-5);
  }
  .caret.open {
    transform: rotate(90deg);
  }
  .nav {
    box-sizing: border-box;
    flex-shrink: 0;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    gap: 9px;
    color: light-dark(#3a3a3c, #d1d1d6);
    width: 100%;
  }
  .nav span {
    flex: 1;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .app-icon {
    width: 19px;
    height: 19px;
    margin: 0 -2px; /* the icons' own clear edge, so they line up with the drawn ones */
    flex-shrink: 0;
  }
  .nav em {
    font-style: normal;
    font-size: 12px;
    color: var(--text-5);
    font-variant-numeric: tabular-nums;
  }
  .nav:hover {
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
  }
  .nav.on {
    background: rgba(30, 140, 255, 0.22);
    color: var(--text);
  }
  .nav.on em {
    color: light-dark(#0b5cc0, #c7dcff);
  }

  /* ---- Grid ---- */
  main {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    /* A 33 px right margin: the scroll bar (.pill-y) sits centred in it. */
    padding: 0 33px 90px 22px;
    scroll-padding-top: 62px;
  }
  .body :global(.pill-y:not(.float)) {
    right: 13px; /* centred in the 33 px margin right of the grid */
  }
  .body :global(.pill-y:not(.float):hover) {
    right: 12px;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }
  .heading > * {
    white-space: nowrap;
  }
  /* Stays at the top while the captures scroll away under its soft edge. */
  .heading {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0 -33px 0 -22px;
    padding: 16px 33px 10px 22px;
  }
  /* The page's own background, fading out at the bottom so the cards slip away under it. */
  .heading::before {
    content: "";
    position: absolute;
    inset: 0 0 -10px;
    z-index: -1;
    background: var(--backdrop) fixed;
    -webkit-mask-image: linear-gradient(#000 calc(100% - 18px), transparent);
    mask-image: linear-gradient(#000 calc(100% - 18px), transparent);
    opacity: 0;
    pointer-events: none;
  }
  .heading.moved::before {
    opacity: 1;
  }
  .places {
    position: relative;
    display: grid;
    min-width: 0;
  }
  .aim {
    grid-area: 1 / 1;
    width: 0;
    font-size: 20px;
    visibility: hidden;
  }
  .place {
    grid-area: 1 / 1;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .place h1 {
    transform-origin: left center;
  }
  /* The heading shows this day's name now. */
  .risen {
    visibility: hidden;
  }
  @media (min-width: 761px) {
    nav {
      position: relative;
      z-index: 2; /* its shadow falls on the heading, as on the page */
    }
  }
  section:first-of-type h2 {
    margin-top: 10px;
  }
  h1 {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    margin: 0;
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.01em;
  }
  .sub {
    color: var(--text-5);
  }
  @media (max-width: 760px) {
    .heading .sub {
      display: none;
    }
  }
  .heading .grow {
    flex: 1;
  }
  h2 {
    margin: 18px 0 10px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-4);
  }
  .date {
    font-weight: 500;
    color: var(--text-5);
  }
  .rule {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
  }
  /* Small cards keep the picture, the name, the app's icon and the time. */
  .small .from,
  .small .chips {
    display: none;
  }
  .small .name {
    font-size: 12px;
  }
  .small .when {
    font-size: 11px;
  }
  .small .under .app-icon + .from + .when {
    margin-left: auto;
  }
  .cells.first {
    margin-top: 16px;
  }
  .cells {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card, 210px)), 1fr));
    gap: 14px;
  }
  /* Each capture is a white tile on the grey backdrop, like the picture in the editor. */
  .item {
    padding: 7px 7px 9px;
    border-radius: 12px;
    background: var(--tile);
    box-shadow: var(--tile-shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
    outline: none;
  }
  .item:hover {
    box-shadow: 0 3px 10px light-dark(rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.4));
  }
  .item.on {
    background: color-mix(in srgb, var(--azure) 16%, var(--tile));
    box-shadow: inset 0 0 0 1.5px var(--azure);
  }
  /* Reached with the keyboard: a ring outside the selection's, so it's clear which one has the focus. */
  .item:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .shot {
    position: relative;
    aspect-ratio: 16 / 10;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
    box-shadow: 0 0 0 1px light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .shot img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  /* Grabbed text: the corner card's slip, but flat and filling the tile, to be read. */
  .slip {
    position: absolute;
    inset: 0;
  }
  .wait {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 2px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    border-top-color: light-dark(rgba(0, 0, 0, 0.28), rgba(255, 255, 255, 0.4));
    animation: spin 1s linear infinite;
  }
  /* On hover: Favorite top left, Move to the Trash top right, both chips of the panels' glass
     with the soft azure tint under the pointer (the editor's recent bar has the same ×). */
  .star,
  .tile-x {
    position: absolute;
    top: 6px;
    justify-content: center;
    border-radius: 50%;
    color: var(--text);
    background: light-dark(rgba(250, 250, 252, 0.82), rgba(41, 41, 44, 0.8));
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    box-shadow:
      var(--glass-rim),
      0 1px 3px light-dark(rgba(0, 0, 0, 0.18), rgba(0, 0, 0, 0.4));
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .star {
    left: 6px;
    width: 26px;
    height: 26px;
  }
  /* Off the first words of a text. */
  .slip ~ .star {
    inset: auto 6px 6px auto;
  }
  .tile-x {
    right: 6px;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
  }
  .star:hover,
  .tile-x:hover {
    background: var(--soft);
  }
  .item:hover .star,
  .item:hover .tile-x,
  .star.fav {
    opacity: 1;
  }
  .star.fav {
    color: light-dark(#8a6a00, #ffd60a);
  }
  .star.fav :global(svg),
  .bar .fav :global(svg) {
    color: light-dark(#8a6a00, #ffd60a);
    fill: #ffd60a;
  }
  .cap {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 0 2px;
  }
  .cap .app-icon {
    align-self: center;
    margin: -2px -3px -2px -2px; /* the icon's own clear edge; it adds no height to the card */
  }
  .name {
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .under {
    margin-top: -3px;
    font-size: 12px;
    color: var(--text-4);
  }
  .under .app-icon {
    width: 16px;
    height: 16px;
  }
  .from {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Its text sits exactly where the name was: nothing on the tile moves. */
  .naming {
    flex: none;
    min-width: 0;
    box-sizing: border-box;
    width: calc(100% + 4px);
    height: 20px;
    margin: -2px;
    padding: 0 3px;
    border: 0;
    border-radius: 5px;
    outline: 2px solid var(--azure);
    outline-offset: 0;
    background: var(--bg-sunk);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    line-height: 20px;
    user-select: text;
    -webkit-user-select: text;
  }
  .cap .naming {
    flex: 1;
    font-size: 13px;
    font-weight: 600;
  }
  .site {
    margin-left: 6px;
    font-weight: 400;
    color: var(--text-4);
  }
  .when {
    margin-left: auto;
    flex-shrink: 0;
    color: var(--text-5);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .meta {
    padding: 0 2px;
    color: var(--text-5);
    font-size: 12px;
  }
  .title-line,
  .look-title b {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .snippet {
    margin: 0;
    padding: 0 2px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--text-4);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  mark {
    background: rgba(255, 214, 10, 0.28);
    color: var(--text);
    border-radius: 3px;
    padding: 0 1px;
  }
  .empty {
    margin-top: 80px;
    text-align: center;
    color: light-dark(#3a3a3c, #d1d1d6);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .empty p {
    margin: 0;
  }
  /* The dashed spot waiting for a first capture. */
  .empty .spot {
    width: 280px;
    height: 150px;
    margin-bottom: 14px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px dashed light-dark(rgba(30, 140, 255, 0.55), rgba(30, 140, 255, 0.7));
    border-radius: 16px;
    background: rgba(30, 140, 255, 0.07);
    color: var(--azure);
  }
  .empty .title {
    font-size: 17px;
    font-weight: 600;
    color: var(--text);
  }
  .empty .pill {
    margin-top: 10px;
  }

  /* ---- Selection bar ---- */
  .bar {
    position: fixed;
    left: calc(50% + var(--nav) / 2); /* the middle of the captures */
    bottom: 18px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 5px;
    border-radius: 14px;
    /* Frosted glass like the editor's bars: the captures show through, blurred. */
    background: light-dark(rgba(250, 250, 252, 0.74), rgba(44, 44, 47, 0.7));
    -webkit-backdrop-filter: blur(24px) saturate(1.8);
    backdrop-filter: blur(24px) saturate(1.8);
    border: 0.5px solid light-dark(rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.12));
    box-shadow: 0 12px 34px light-dark(rgba(0, 0, 0, 0.18), rgba(0, 0, 0, 0.45));
    white-space: nowrap;
  }
  .look-stage .bar {
    position: absolute;
    left: 50%;
  }
  .bar .count {
    padding: 0 10px 0 8px;
    color: var(--text-4);
    font-variant-numeric: tabular-nums;
  }
  .bar button {
    height: 32px;
    padding: 0 11px;
    border-radius: 9px;
  }
  .bar button:hover {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .bar .danger:hover {
    color: light-dark(#d70015, #ff6961);
  }
  /* The editor's soft tint: azure behind, normal text colour on it. */
  .bar .primary {
    margin-right: 4px;
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .bar .primary:hover {
    background: var(--soft-hover);
  }
  /* Narrow windows: icons only, except the main action. */
  @media (max-width: 1260px) {
    .bar button:not(.primary) .lbl {
      display: none;
    }
    .bar button:not(.primary) {
      padding: 0 9px;
    }
  }

  /* ---- Tags ---- */
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 0 2px;
  }
  .chip {
    font-size: 11px;
    line-height: 18px;
    padding: 0 7px;
    border-radius: 999px;
    background: rgba(30, 140, 255, 0.18);
    color: light-dark(#0b6fe0, #8ec5ff);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip:hover {
    background: rgba(30, 140, 255, 0.32);
    color: var(--text);
  }
  .rename {
    margin: 1px 0;
    height: 28px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--azure);
    background: var(--bg-sunk);
    color: var(--text);
    font: inherit;
    outline: none;
  }
  .bar button.on {
    background: light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 11;
  }
  .tagpop {
    position: fixed;
    z-index: 12;
    left: calc(50% + var(--nav) / 2); /* the middle of the captures */
    bottom: 70px;
    transform: translateX(-50%);
    width: 280px;
    padding: 10px;
    border-radius: 14px;
    background: light-dark(rgba(250, 250, 252, 0.97), rgba(44, 44, 47, 0.97));
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .tagpop.mid {
    left: 50%;
  }
  .tagpop.mid.aside {
    left: calc(50% - 167px); /* half the Info panel: over the bar */
  }
  .tp-head {
    padding: 0 4px;
    font-weight: 600;
  }
  .tagpop input {
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.25));
    color: var(--text);
    font: inherit;
    outline: none;
  }
  .tagpop input:focus {
    border-color: var(--azure);
  }
  .tp-list {
    max-height: 240px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }
  .tp-row {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 30px;
    padding: 0 6px;
    border-radius: 7px;
    text-align: left;
  }
  .tp-row span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tp-row:hover,
  .tp-row.act {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .tp-row.act {
    box-shadow: inset 0 0 0 1px rgba(30, 140, 255, 0.6);
  }
  .tp-row.new {
    color: light-dark(#0b6fe0, #64b5ff);
  }
  .tp-box {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    border-radius: 5px;
    border: 1.5px solid light-dark(rgba(0, 0, 0, 0.21), rgba(255, 255, 255, 0.3));
    display: grid;
    place-items: center;
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
  }
  .tp-box.all,
  .tp-box.some {
    background: var(--azure);
    border-color: var(--azure);
    color: #fff;
  }
  .tp-row.new .tp-box {
    border-style: dashed;
  }
  .tp-empty {
    margin: 4px 6px;
    color: var(--text-5);
    font-size: 12px;
  }
  .drop {
    position: fixed;
    inset: 8px;
    z-index: 30;
    border: 2px dashed var(--azure);
    border-radius: 16px;
    background: rgba(30, 140, 255, 0.12);
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .drop div {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    max-width: 340px;
    text-align: center;
    padding: 22px 26px;
    border-radius: 16px;
    background: light-dark(rgba(250, 250, 252, 0.92), rgba(30, 30, 32, 0.92));
  }
  .drop :global(svg) {
    width: 30px;
    height: 30px;
    color: light-dark(#0b6fe0, #64b5ff);
  }
  .drop b {
    font-size: 15px;
  }
  .drop span {
    color: var(--text-4);
    font-size: 12px;
  }

  /* ---- Quick Look ---- */
  .look {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
    background: light-dark(rgba(250, 250, 252, 0.92), rgba(18, 18, 20, 0.92));
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
  }
  .look:focus {
    outline: none;
  }
  .look-top {
    height: 60px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px 0 86px;
  }
  .look-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .look-title span {
    color: var(--text-5);
    font-size: 12px;
  }
  .round {
    width: 30px;
    height: 30px;
    justify-content: center;
    border-radius: 15px;
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .round:hover {
    background: light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
  }
  .look-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .look-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 8px 20px 84px; /* the picture ends above the bar */
  }
  /* A grabbed text, with its button right under it. */
  .reading {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    width: min(680px, calc(100% - 100px));
    max-height: 100%;
  }
  /* The whole of it, to read or select from. */
  .page {
    box-sizing: border-box;
    width: 100%;
    min-height: 0;
    overflow: auto;
    padding: 26px 30px;
    border-radius: 14px;
    background: light-dark(#fff, #f4f1ea);
    color: #26262a;
    font: 13px/20px ui-monospace, Menlo, monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 2;
    cursor: text;
    user-select: text;
    -webkit-user-select: text;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5), 0 0 0 1px light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .look-stage img {
    max-width: calc(100% - 100px);
    max-height: 100%;
    object-fit: contain;
    border-radius: 6px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5), 0 0 0 1px light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }

  .toast {
    position: fixed;
    top: 64px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 20;
    padding: 8px 14px;
    border-radius: 999px;
    background: light-dark(rgba(250, 250, 252, 0.95), rgba(50, 50, 54, 0.95));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  }
  .toast button {
    margin-left: 10px;
    padding: 2px 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    font: inherit;
    font-weight: 600;
    color: light-dark(var(--azure-deep), #6db5ff);
  }
  .toast button:hover {
    background: light-dark(rgba(30, 140, 255, 0.14), rgba(30, 140, 255, 0.28));
  }
</style>
