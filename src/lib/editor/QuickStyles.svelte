<script module lang="ts">
  import type { StyledTool } from "./styles";
  /** As many to a row as leaves the pictures big and few looks on a page of their own. */
  const COLS: Partial<Record<StyledTool, number>> = { callout: 4, text: 4, shape: 4, step: 4, highlighter: 4, spotlight: 2 };
  const cols = (t: StyledTool) => COLS[t] ?? 3;
  const ROWS = 2;
  /** Room around the pages for the ring of a look the keyboard is on, as in the styles below. */
  const RING = 3;
</script>

<script lang="ts">
  // A tool's Quick Styles, two rows to a page: a named picture for each, then the ones you've saved
  // yourself, with a bookmark. Scroll or click a dot for another page. Click one of yours to
  // use it, double-click to rename it, drag to change the order; right-click has Remove too (PRD ED-18).
  import { tick } from "svelte";
  import { Menu } from "@tauri-apps/api/menu";
  import CloseX from "../CloseX.svelte";
  import { menuScale } from "../menuSize";
  import { faint, quickSvg, SCENES } from "./preview";
  import { NAME_MAX } from "./styleNames";
  import { hasStyle, QUICK, sameLook, styleKeys, type Look, type Own, type Quick, type Styles } from "./styles";
  import { isStackLook } from "./stack";
  import type { Ed } from "./ed.svelte";

  let { ed, t }: { ed: Ed; t: StyledTool } = $props();
  const st = $derived(ed.st);
  const now = $derived(st.lookOf(t));
  const own = $derived(ed.own.of(t));
  const is = (o: Look, now: Look) => !styleKeys(o).some((k) => st.mixed(k)) && sameLook(o, now);
  /** The style of your own in use, if it's one of those. */
  const mine = $derived(own.find((o) => is(o.look, now)) ?? own.find((o) => is({ ...o.look, text: now.text }, now)) ?? null);
  /** Each with its look: the style over the tool's current one. */
  const tiles = $derived(
    (QUICK[t] as Quick<Look>[]).map((q) => ({
      q,
      on: !mine && !styleKeys(q.style).some((k) => st.mixed(k)) && hasStyle(now, q.style),
      look: { ...st.styles[t], ...q.style } as Styles[StyledTool],
    })),
  );
  const lookOf = (o: Own) => ({ ...st.styles[t], ...o.look }) as Styles[StyledTool];
  const failed = (e: unknown) => st.flash(`Couldn't save your looks: ${e}`, 5000);

  // ---- Pages -------------------------------------------------------------------------------------

  const by = $derived(cols(t) * ROWS);
  const count = $derived(Math.ceil((tiles.length + own.length) / by));
  /** The page one of yours is on, by its place among them. */
  const pageOf = (i: number) => Math.floor((tiles.length + i) / by);
  const pages = $derived(
    Array.from({ length: count }, (_, p) => {
      const [from, to] = [p * by, (p + 1) * by];
      return { tiles: tiles.slice(from, to), own: shown.slice(Math.max(0, from - tiles.length), Math.max(0, to - tiles.length)) };
    }),
  );
  let strip = $state<HTMLElement>();
  let at = $state(0);
  // Every page is as tall as the tallest: long names take two lines. Set before the page is turned
  // below, which goes by it. It holds while a look is renamed or dragged.
  $effect(() => {
    void [t, own];
    if (!strip || editing || dragging) return;
    const box = strip;
    const all = [...box.querySelectorAll<HTMLElement>(".quick")];
    const size = () => {
      const tall = Math.max(...all.map((q) => q.offsetHeight));
      if (tall) box.style.setProperty("--tall", `${tall + 2 * RING}px`);
    };
    size();
    const seen = new ResizeObserver(size);
    for (const q of all) seen.observe(q);
    return () => seen.disconnect();
  });
  const page = $derived(Math.min(at, count - 1));

  function turnTo(p: number, smooth = true) {
    if (!strip) return;
    const still = !smooth || matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({ top: p * strip.clientHeight, behavior: still ? "instant" : "smooth" });
  }
  function onscroll() {
    if (!strip) return;
    at = Math.round(strip.scrollTop / strip.clientHeight);
    if (drag) pull(drag.cx, drag.cy);
  }

  // The look in use is on the page that shows: another item's, or one that was just saved.
  let last: { t: StyledTool; use: Own | string | undefined } | undefined;
  $effect(() => {
    const on = tiles.findIndex((q) => q.on);
    const use = mine ?? tiles[on]?.q.name;
    if (!strip || (last?.t === t && last.use === use)) return;
    const same = last?.t === t;
    last = { t, use };
    if (use) turnTo(mine ? pageOf(own.indexOf(mine)) : Math.floor(on / by), same);
    else if (!same) turnTo(0, false);
  });

  // ---- Renaming ----------------------------------------------------------------------------------

  let editing = $state.raw<{ o: Own; t: StyledTool } | null>(null);
  let draft = $state("");
  const focus = (el: HTMLInputElement) => el.select();
  function rename(o: Own) {
    editing = { o, t };
    draft = o.name;
  }
  async function done() {
    const e = editing;
    if (!e) return;
    editing = null;
    try {
      // That name finds the Stack tool. The look keeps the one it had.
      if (e.t === "arrow" && draft.trim() !== e.o.name && isStackLook({ name: draft })) await ed.stack.take(lookOf(e.o) as Styles["arrow"], strip?.querySelectorAll(".own")[own.indexOf(e.o)] ?? null);
      else await ed.own.rename(e.t, e.o, draft);
    } catch (e) {
      failed(e);
    }
  }

  async function forget(o: Own) {
    const at = own.indexOf(o);
    try {
      await ed.own.remove(t, o);
      const tool = t;
      st.flash(`Removed "${o.name}"`, 8000, () => {
        ed.own.putBack(tool, o, at).then(() => st.flash("Put back"), failed);
      });
    } catch (e) {
      failed(e);
    }
  }

  async function menu(e: MouseEvent, o: Own) {
    e.preventDefault();
    const m = await Menu.new({
      items: [
        { id: "rename", text: "Rename…", action: () => rename(o) },
        { id: "remove", text: "Remove", action: () => forget(o) },
      ],
    });
    await m.popup();
  }

  // ---- Changing the order (pointer events: the web view's own drag and drop is taken by file drops) ----

  type Place = { x: number; y: number };
  /** `from`, `now` and `slots` are places in the pages, in their own pixels, so they hold when a page turns. */
  let drag = $state.raw<{ o: Own; t: StyledTool; cx: number; cy: number; from: Place; now: Place; to: number; slots: Place[] } | null>(null);
  /** The drag, once it has moved. */
  const held = $derived(drag && drag.to >= 0 ? drag : null);
  const dragging = $derived(!!held);
  /** A drag just ended: the click that follows isn't one. */
  let moved = false;
  const shown = $derived.by(() => {
    if (!drag || drag.to < 0 || drag.t !== t) return own;
    const { o, to } = drag;
    return own.filter((x) => x !== o).toSpliced(to, 0, o);
  });

  /** A place in the window, as one in the pages. */
  function inPages(x: number, y: number): Place {
    const r = strip!.getBoundingClientRect();
    return { x: (x - r.x) / menuScale(), y: (y - r.y) / menuScale() + strip!.scrollTop };
  }
  function grab(e: PointerEvent, o: Own) {
    moved = false;
    if (e.button !== 0 || own.length < 2 || !strip) return;
    const slots = [...strip.querySelectorAll(".own")].map((c) => {
      const r = c.getBoundingClientRect();
      return inPages(r.x + r.width / 2, r.y + r.height / 2);
    });
    drag = { o, t, cx: e.clientX, cy: e.clientY, from: inPages(e.clientX, e.clientY), now: { x: 0, y: 0 }, to: -1, slots };
  }
  function pull(cx: number, cy: number) {
    if (!drag || !strip) return;
    const p = inPages(cx, cy);
    const { from, slots } = drag;
    if (drag.to < 0 && Math.hypot(p.x - from.x, p.y - from.y) < 5) return;
    moved = true;
    // The place whose middle is nearest to the pointer.
    const far = slots.map((s) => Math.hypot(s.x - p.x, s.y - p.y));
    const to = far.indexOf(Math.min(...far));
    drag = { ...drag, cx, cy, now: p, to };
    lean(cy);
  }
  // Drawn from the place it has now, so it stays under the pointer. Rows may have changed height.
  $effect(() => {
    const el = held && strip?.querySelector<HTMLElement>(".held");
    if (!held || !el) return;
    const was = held.slots[own.indexOf(held.o)];
    const x = held.now.x - held.from.x + was.x - (el.offsetLeft + el.offsetWidth / 2);
    const y = held.now.y - held.from.y + was.y - (el.offsetTop + el.offsetHeight / 2);
    el.style.translate = `${x}px ${y}px`;
    return () => (el.style.translate = "");
  });
  /** Held at the top or bottom, a dragged one turns the page. */
  const EDGE = 14;
  let side = 0;
  let turning: ReturnType<typeof setInterval> | undefined;
  function lean(cy: number | null) {
    const r = strip?.getBoundingClientRect();
    const to = cy === null || !r ? 0 : cy < r.top + EDGE ? -1 : cy > r.bottom - EDGE ? 1 : 0;
    if (to === side) return;
    side = to;
    clearInterval(turning);
    if (to) turning = setInterval(() => turnTo(Math.max(pageOf(0), Math.min(count - 1, page + to))), 600);
  }
  function drop(keep: boolean) {
    const d = drag;
    if (!d) return;
    drag = null;
    lean(null);
    setTimeout(() => (moved = false));
    if (keep && d.to >= 0) ed.own.move(d.t, d.o, d.to).catch(failed);
  }
  $effect(() => () => clearInterval(turning));

  /** The arrow keys with ⌥ move a style too. */
  async function key(e: KeyboardEvent, o: Own) {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!by || !e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const to = Math.min(own.length - 1, Math.max(0, own.indexOf(o) + by));
    try {
      await ed.own.move(t, o, to);
    } catch (e) {
      return failed(e);
    }
    // Maybe on another page now, which can't have the keyboard until it shows.
    turnTo(pageOf(to), false);
    at = pageOf(to);
    await tick();
    strip?.querySelectorAll<HTMLElement>(".own .q")[to]?.focus({ preventScroll: true });
  }
</script>

<svelte:window
  onpointermove={(e) => pull(e.clientX, e.clientY)}
  onpointerup={() => drop(true)}
  onpointercancel={() => drop(false)}
  onkeydowncapture={(e) => {
    if (e.key !== "Escape" || !drag) return;
    e.stopImmediatePropagation();
    drop(false);
  }}
/>

<div class={["pages", { more: count > 1 }]}>
  <div class="strip" data-bar="own" bind:this={strip} {onscroll}>
    {#each pages as p, i (i)}
      <div class="page" inert={i !== page}>
        <div class={["quick", t, { scenes: SCENES.includes(t) }]} style:--n={cols(t)}>
          {#each p.tiles as { q, on, look } (q.name)}
            <button class={["q", faint(t, look), { on }]} title={q.name} aria-label="{q.name} look" aria-pressed={on} onclick={() => ed.s.applyQuick(t, q.style)}>
              {@html quickSvg(t, look)}
              <span>{q.short ?? q.name}</span>
            </button>
          {/each}
          {#each p.own as o (o)}
            <div class={["own", { held: held?.o === o }]}>
              {#if editing?.o === o}
                <div class={["q", "on", faint(t, lookOf(o))]}>
                  {@html quickSvg(t, lookOf(o))}
                  <input
                    {@attach focus}
                    bind:value={draft}
                    maxlength={NAME_MAX}
                    spellcheck="false"
                    aria-label="Name of this look"
                    onblur={done}
                    onkeydown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") done();
                      else if (e.key === "Escape") editing = null;
                    }}
                  />
                </div>
              {:else}
                <button
                  class={["q", faint(t, lookOf(o)), { on: mine === o }]}
                  title="{o.name}. Double-click to rename"
                  aria-label="{o.name}, your look"
                  aria-pressed={mine === o}
                  onpointerdown={(e) => grab(e, o)}
                  onclick={() => {
                    if (!moved) ed.s.applyQuick(t, { ...o.look });
                  }}
                  ondblclick={() => rename(o)}
                  oncontextmenu={(e) => menu(e, o)}
                  onkeydown={(e) => key(e, o)}
                >
                  {@html quickSvg(t, lookOf(o))}
                  <span>{o.name}</span>
                </button>
                <svg class="mark" viewBox="0 0 8 10" aria-hidden="true"><path d="M1 0h6a1 1 0 0 1 1 1v9L4 7.2 0 10V1a1 1 0 0 1 1-1z" /></svg>
                <button class="x" title="Remove this look" aria-label="Remove {o.name}" onclick={() => forget(o)}><CloseX /></button>
              {/if}
            </div>
          {/each}
        </div>
      </div>
    {/each}
  </div>
  {#if count > 1}
    <div class="dots" role="group" aria-label="Pages of looks">
      {#each pages as _, i (i)}
        <button class={{ on: i === page }} title="Page {i + 1} of {count}" aria-label="Page {i + 1} of {count}" aria-current={i === page} onclick={() => turnTo(i)}></button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .pages {
    position: relative;
  }
  /* Room for the dots, which are mostly in the panel's own margin. */
  .pages.more {
    margin-left: 6px;
  }
  .more .strip,
  .more .page {
    height: var(--tall);
  }
  /* A little wider than what's in it, for the ring around a look the keyboard is on. */
  .strip {
    position: relative;
    margin: -3px;
    overflow: hidden auto;
    scroll-snap-type: y mandatory;
  }
  .page {
    box-sizing: border-box;
    min-width: 0;
    padding: 3px;
    scroll-snap-align: start;
    scroll-snap-stop: always;
  }
  .dots {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .dots button {
    width: 14px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    display: grid;
    place-items: center;
    background: none;
  }
  .dots button::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-3);
    opacity: 0.22;
  }
  .dots button:hover::before {
    opacity: 0.75;
  }
  .dots button.on::before {
    background: var(--soft);
    opacity: 1;
  }
  .dots button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -1px;
  }
  .own {
    position: relative;
    display: grid;
    min-width: 0;
  }
  .held {
    z-index: 2;
    opacity: 0.85;
    pointer-events: none;
  }
  .mark {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 7px;
    height: 9px;
    overflow: visible;
    fill: light-dark(#8e8e93, #a1a1a6);
    /* Apart from a picture under it, dark or light. */
    stroke: light-dark(#f5f5f7, #29292b);
    stroke-width: 2.5px;
    paint-order: stroke;
    pointer-events: none;
  }
  .x {
    position: absolute;
    top: -1px;
    right: -1px;
    width: 17px;
    height: 17px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #55555a);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
    color: var(--text-3);
    opacity: 0;
  }
  .x :global(svg) {
    width: 8px;
    height: 8px;
  }
  .own:hover .x,
  .x:focus-visible {
    opacity: 1;
  }
  .own:hover .mark,
  .own:has(.x:focus-visible) .mark {
    opacity: 0;
  }
  .x:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    height: 15px;
    margin: -1px 0;
    padding: 0 2px;
    border: 0;
    border-radius: 4px;
    outline: 1.5px solid var(--azure);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: center;
  }
</style>
