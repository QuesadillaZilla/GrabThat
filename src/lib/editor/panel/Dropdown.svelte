<script lang="ts">
  // A button that opens a floating menu under it (above it if there's no room below). The
  // menu is fixed-position so the panel's scrolling doesn't clip it; it closes on a click
  // outside, Escape, or scrolling.
  import { getContext, tick, type Snippet } from "svelte";

  let {
    label,
    cls = "",
    width = 220,
    face,
    menu,
  }: {
    label: string;
    cls?: string;
    width?: number;
    face: Snippet;
    menu: Snippet<[() => void]>;
  } = $props();

  /** In the slim strip the menu opens to the left, clear of the buttons under this one. */
  const beside = getContext<boolean>("menus-beside") ?? false;
  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
  let pop = $state<HTMLDivElement>();
  let pos = $state({ x: 0, y: 0, max: 0 });

  /** Keeps the menu between the top and bottom bars, which are in front of it. One that's too
   *  long for that scrolls. */
  function place() {
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const room = btn.closest(".body")?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const top = room.top + 8;
    const bottom = room.bottom - 8;
    const h = Math.min(pop ? pop.scrollHeight + 2 : 200, bottom - top); // 2: its border
    const within = (y: number) => Math.max(top, Math.min(y, bottom - h));
    if (beside) {
      pos = { x: Math.max(8, r.left - width - 18), y: within(r.top - 8), max: bottom - top };
      return;
    }
    const x = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const up = r.bottom + 6 + h > bottom && r.top - 6 - h > top;
    pos = { x, y: within(up ? r.top - 6 - h : r.bottom + 6), max: bottom - top };
  }

  function toggle() {
    open = !open;
    if (open) {
      place();
      tick().then(place); // again once the menu has its real height
    }
  }
  const close = () => (open = false);

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop?.contains(t) && !btn?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        e.preventDefault();
        close();
        btn?.focus();
      }
    };
    const scroll = (e: Event) => {
      if (!pop?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
    };
  });
</script>

<button bind:this={btn} class={["dd", cls, { open }]} aria-label={label} aria-haspopup="true" aria-expanded={open} title={label} onclick={toggle}>
  {@render face()}
  <svg class="caret" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5L4 5.5L7 2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
</button>
{#if open}
  <div bind:this={pop} class="pop" role="menu" aria-label={label} style:left="{pos.x}px" style:top="{pos.y}px" style:width="{width}px" style:max-height="{pos.max}px">
    {@render menu(close)}
  </div>
{/if}

<style>
  /* Plain buttons: these components sit outside the editor's own button reset. */
  button {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .dd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--text-2);
    border-radius: 8px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    background: var(--bg-raised);
    cursor: default;
  }
  .dd:hover,
  .dd.open {
    background: var(--bg-raised-2);
  }
  .dd.open {
    border-color: rgba(30, 140, 255, 0.8);
  }
  .caret {
    flex-shrink: 0;
    color: var(--text-4);
  }
  .pop {
    position: fixed;
    z-index: 50;
    padding: 8px;
    box-sizing: border-box;
    overflow-y: auto;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.98), rgba(44, 44, 47, 0.98));
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
    color: var(--text-2);
  }
</style>
