<script lang="ts">
  // The editor's tools: the user's picks along the top bar, the rest under More (like Snagit).
  // "Customize toolbar" in More lets tools be dragged along the bar and in and out of More.
  // Tools that don't fit the window (`limit`) wait at the top of More without losing their place.
  import { tick, untrack } from "svelte";
  import { still } from "../motion";
  import BarButton from "../BarButton.svelte";
  import type { Tool } from "./doc";
  import { defaultLayout, loadLayout, moveTool, only, saveLayout, type Layout, type Zone } from "./toolbar";

  type Item = { id: Tool; label: string; key: string; icon: string };
  let {
    tools,
    tool,
    fresh,
    landed,
    pick,
    limit,
    tight,
    bare,
    extra,
    onlayout,
  }: {
    tools: Item[];
    tool: Tool;
    /** One that was just added, and whether it has landed in its place. */
    fresh: Tool | null;
    landed: boolean;
    pick: (t: Tool) => void;
    /** Most tools the bar has room for. */
    limit: number;
    tight: boolean;
    /** Icons only, when room is short. */
    bare: boolean;
    /** Buttons from the rest of the bar that wait under More in a very small window. */
    extra: { label: string; d: string; act: () => unknown; tip: string; off: boolean }[];
    /** Called with the number of tools the user wants in the bar, whenever the layout changes. */
    onlayout: (wanted: number) => void;
  } = $props();

  /** Read again if a tool is found. */
  const ids = $derived(tools.map((t) => t.id));
  let layout = $derived<Layout>(loadLayout(ids));
  let open = $state(false);
  let editing = $state(false);
  let root = $state<HTMLDivElement>();
  let moreBtn = $state<HTMLButtonElement>();
  let pop = $state<HTMLDivElement>();
  let left = $state(0);
  let top = $state(0);
  let drag = $state.raw<{ id: Tool; x: number; y: number; from: Layout } | null>(null);

  const WIDTH = 316;
  const item = (id: Tool) => tools.find((t) => t.id === id)!;
  const shown = $derived(layout.bar.slice(0, limit));
  const spilled = $derived(layout.bar.slice(limit));
  const under = $derived([...spilled, ...layout.more]);
  // A tool in use from More shows on the More button.
  const current = $derived(under.includes(tool) ? item(tool) : null);

  $effect(() => onlayout(layout.bar.length));

  // ---- A tool just added ---------------------------------------------------------------------------

  const buttons = () => [...(root?.querySelectorAll<HTMLElement>(".tool") ?? [])];
  /** Where each button was before the new one. */
  let before = new Map<HTMLElement, number>();
  $effect.pre(() => {
    if (fresh) before = untrack(() => new Map(buttons().map((b) => [b, b.getBoundingClientRect().left])));
  });
  // The bar has its new size at once, so fitting it to the window isn't thrown off. The others
  // slide from where they were to make room.
  $effect(() => {
    if (!fresh || still()) return;
    const frame = requestAnimationFrame(() => {
      for (const b of buttons()) {
        const by = (before.get(b) ?? NaN) - b.getBoundingClientRect().left;
        if (Math.abs(by) > 0.5) b.animate([{ transform: `translateX(${by}px)` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.3, 1.2, .4, 1)" });
      }
    });
    return () => cancelAnimationFrame(frame);
  });

  function place() {
    if (!moreBtn) return;
    const r = moreBtn.getBoundingClientRect();
    left = Math.min(Math.max(8, r.left + r.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8);
    top = r.bottom + 8;
  }
  // The button shifts as tools come and go; the menu stays put during a drag so that targets
  // don't move under the pointer.
  $effect(() => {
    void [shown, tight, bare];
    if (open && !drag) place();
  });

  function close() {
    open = false;
    editing = false;
    drag = null;
  }

  function choose(id: Tool) {
    if (editing) return;
    pick(id);
    close();
  }

  function set(next: Layout, save = true) {
    layout = next;
    if (save) saveLayout(next);
  }

  /** Moves a tool to a place in the bar or in More, as numbered on screen. */
  function put(l: Layout, id: Tool, zone: Zone, index: number): Layout {
    const waiting = zone === "more" ? spilled.filter((t) => t !== id).length : 0;
    return moveTool(l, id, zone, index - waiting);
  }

  // ---- Dragging (pointer events: the web view's own drag and drop is taken by file drops) ----

  function grab(e: PointerEvent, id: Tool) {
    if (!editing || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
    drag = { id, x: e.clientX, y: e.clientY, from: layout };
  }

  const slots = (box: HTMLElement | undefined, id: Tool) =>
    [...(box?.querySelectorAll<HTMLElement>("[data-tool]") ?? [])].filter((el) => el.dataset.tool !== id).map((el) => el.getBoundingClientRect());

  const inside = (r: DOMRect | undefined, x: number, y: number, pad: number) =>
    !!r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;

  function onMove(e: PointerEvent) {
    if (!drag) return;
    const { clientX: x, clientY: y } = e;
    const id = drag.id;
    drag = { ...drag, x, y };
    let next: Layout | null = null;
    if (inside(pop?.getBoundingClientRect(), x, y, 0)) {
      const before = slots(pop, id).filter((r) => y > r.bottom || (y >= r.top && x > r.left + r.width / 2)).length;
      next = put(layout, id, "more", before);
    } else if (inside(root?.getBoundingClientRect(), x, y, 6)) {
      next = put(layout, id, "bar", slots(root, id).filter((r) => x > r.left + r.width / 2).length);
    }
    if (next && JSON.stringify(next) !== JSON.stringify(layout)) set(next, false);
  }

  function onUp() {
    if (!drag) return;
    drag = null;
    saveLayout(layout);
  }

  async function onKey(e: KeyboardEvent) {
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (e.key === "Escape") {
      stop();
      if (drag) {
        set(drag.from);
        drag = null;
      } else {
        close();
        moreBtn?.focus();
      }
      return;
    }
    const id = (e.target as HTMLElement).dataset?.tool as Tool | undefined;
    if (!editing || !id || drag || !e.key.startsWith("Arrow")) return;
    stop();
    const zone: Zone = shown.includes(id) ? "bar" : "more";
    const at = (zone === "bar" ? shown : under).indexOf(id);
    if (e.key === "ArrowLeft") set(put(layout, id, zone, at - 1));
    else if (e.key === "ArrowRight") set(put(layout, id, zone, at + 1));
    else if (e.key === "ArrowDown" && zone === "bar") set(put(layout, id, "more", spilled.length));
    else if (e.key === "ArrowUp" && zone === "more") set(put(layout, id, "bar", shown.length));
    await tick();
    document.querySelector<HTMLElement>(`[data-tool="${id}"]`)?.focus();
  }

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop?.contains(t) && !root?.contains(t)) close();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
    };
  });
</script>

<svelte:window onpointermove={onMove} onpointerup={onUp} onpointercancel={onUp} />

{#snippet picture(d: string)}
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
{/snippet}

{#snippet button(t: Item)}
  <button
    class={["tool", { on: !editing && tool === t.id, edit: editing, held: drag?.id === t.id, coming: fresh === t.id && !landed, fresh: fresh === t.id && landed }]}
    data-tool={t.id}
    aria-label={t.label}
    aria-pressed={tool === t.id}
    title={editing ? `Drag to move ${t.label}` : `${t.label}  ${t.key}`}
    onpointerdown={(e) => grab(e, t.id)}
    onclick={() => choose(t.id)}
  >
    {@render picture(t.icon)}
    <span>{t.label}</span>
  </button>
{/snippet}

<div class={["tools", { tight, bare, editing }]} role="toolbar" aria-label="Tools" bind:this={root}>
  {#each shown as id (id)}{@render button(item(id))}{/each}
  <button
    bind:this={moreBtn}
    class={["tool", "morebtn", { on: !!current && !editing, open, fresh: !!fresh && landed && under.includes(fresh) }]}
    aria-label={current ? `More tools, ${current.label} in use` : "More tools"}
    aria-haspopup="true"
    aria-expanded={open}
    title={current ? `${current.label}, from More` : "More tools"}
    onclick={() => (open ? close() : (open = true))}
  >
    {#if current && !editing}{@render picture(current.icon)}{:else}
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
    {/if}
    <span class="more"><span class="word">{current && !editing ? current.label : "More"}</span><svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5L4 5.5L7 2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
  </button>
</div>

{#if open}
  <div bind:this={pop} class={["pop", { editing }]} role="group" aria-label="More tools" style:left="{left}px" style:top="{top}px" style:width="{WIDTH}px">
    {#if extra.length && !editing}
      <div class="extra">{#each extra as b (b.label)}<BarButton {...b} />{/each}</div>
    {/if}
    {#if editing}<p class="tip">Drag tools along the bar, or in and out of here.</p>{/if}
    <div class="grid">
      {#each under as id (id)}{@render button(item(id))}{/each}
      {#if !under.length}<p class="none">Every tool is in the toolbar.</p>{/if}
    </div>
    <div class="foot">
      {#if editing}
        <button class="link" onclick={() => set(only(defaultLayout(), ids))}>Reset</button>
        <button class="link done" onclick={close}>Done</button>
      {:else}
        <button class="link" onclick={() => (editing = true)}>Customize toolbar…</button>
      {/if}
    </div>
  </div>
{/if}
{#if drag}
  <div class="tool ghost" style:left="{drag.x}px" style:top="{drag.y}px" aria-hidden="true">
    {@render picture(item(drag.id).icon)}
    <span>{item(drag.id).label}</span>
  </div>
{/if}

<style>
  button {
    font: inherit;
    color: inherit;
    border: 0;
    padding: 0;
    background: none;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 1px;
    border-radius: 10px;
  }
  .tools.editing {
    outline: 1px dashed rgba(30, 140, 255, 0.9);
    outline-offset: 2px;
  }
  .tool {
    flex: none;
    width: 54px;
    height: 48px;
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    color: var(--text-2);
  }
  .tool span {
    font-size: 11px;
    line-height: 1;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .tools.tight .tool {
    width: 46px;
  }
  .tools.tight .tool span {
    font-size: 9.5px;
  }
  /* The chosen tool keeps its colour under the pointer. */
  .tool:hover:not(:disabled, .on),
  .tool.open:not(.on) {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  /* A soft azure wash, with the icon and word in azure. */
  .tool.on {
    background: var(--soft);
    color: var(--text);
  }
  .tool.on span {
    font-weight: 600;
  }
  /* Just added: it isn't there until it lands (StackEntrance.svelte), with a small jump. */
  .tool.coming:not(.morebtn) {
    opacity: 0;
  }
  .tool.fresh {
    position: relative;
    z-index: 1;
    animation: land 0.48s cubic-bezier(0.3, 1.4, 0.5, 1);
  }
  @keyframes land {
    from {
      transform: scale(0.5);
    }
    50% {
      transform: scale(1.25);
    }
  }
  .tool.edit {
    cursor: grab;
    touch-action: none;
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
  }
  .tool.held {
    opacity: 0.3;
  }
  .tool.ghost {
    position: fixed;
    z-index: 60;
    transform: translate(-50%, -50%) scale(1.06);
    pointer-events: none;
    background: var(--bg-raised-2);
    color: var(--text);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.5);
  }
  /* The More button names the tool picked from it, so it widens to fit a long name (Spotlight). */
  .tool.morebtn,
  .tools.tight .tool.morebtn {
    width: auto;
    min-width: 54px;
    padding: 0 7px;
    box-sizing: border-box;
  }
  .tools.tight .tool.morebtn {
    min-width: 46px;
  }
  /* Icons only: the names are in their tips. */
  .tools.bare .tool {
    width: 36px;
    height: 40px;
  }
  .tools.bare .tool > span:not(.more),
  .tools.bare .word {
    display: none;
  }
  .tools.bare .tool.morebtn {
    width: 44px;
    min-width: 44px;
    flex-direction: row;
    gap: 3px;
  }
  .extra {
    display: flex;
    gap: 4px;
    margin-bottom: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .more {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .pop {
    position: fixed;
    z-index: 50;
    box-sizing: border-box;
    padding: 8px;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.98), rgba(44, 44, 47, 0.98));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
    color: var(--text-2);
  }
  .tip,
  .none {
    margin: 2px 4px 8px;
    font-size: 12px;
    color: var(--text-4);
  }
  .none {
    grid-column: 1 / -1;
    margin: 14px 4px;
    text-align: center;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
  }
  .grid .tool {
    width: 100%;
  }
  .editing .grid {
    /* Room to drop into, even when it's empty. */
    min-height: 100px;
    align-content: start;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .link {
    padding: 5px 9px;
    border-radius: 7px;
    font-size: 12px;
    color: light-dark(#3a3a3c, #d1d1d6);
  }
  .link:hover {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .done {
    background: var(--soft);
    color: var(--text);
    font-weight: 600;
  }
  .done:hover {
    background: var(--soft-hover);
  }
</style>
